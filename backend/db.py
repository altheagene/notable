"""MySQL access for the Notable API.

A small pool of connections. Reads run as one round trip each (autocommit, no
ping, no session reset); writes that need several statements run inside
transaction(), which commits on success and rolls back on error. Errors are
raised instead of being swallowed, so callers (and the HTTP client) see real
failures.

Why not mysql-connector's own pool: on every checkout it pings the server, and on
every return it resets the session and sets the time zone again, so one query cost
four or five round trips. With the database in another region that was most of
each page's load time.
"""
import os
import queue
import threading
import time
from contextlib import contextmanager

from dotenv import load_dotenv
import mysql.connector
from mysql.connector import errors as mysql_errors

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env'))

DATABASE = os.getenv('MYSQL_DATABASE', 'notable_db')

POOL_SIZE = int(os.getenv('MYSQL_POOL_SIZE', '10'))
POOL_WAIT_SECONDS = 10
# A connection idle for longer than this is checked with a ping before use, in case
# the server (or a proxy in between) closed it. Busy connections skip the ping.
IDLE_PING_SECONDS = 30

_idle = queue.LifoQueue()   # (connection, last_used) pairs; most recently used first
_slots = threading.BoundedSemaphore(POOL_SIZE)


class PoolTimeout(RuntimeError):
    pass


# Hosted databases such as TiDB Cloud only accept encrypted connections.
# MYSQL_SSL=1 turns on TLS with full certificate and host-name checks, using the
# system's trusted certificates (or the file in MYSQL_SSL_CA).
SYSTEM_CA_FILE = '/etc/ssl/certs/ca-certificates.crt'


def _tls_options():
    if os.getenv('MYSQL_SSL', '0').strip().lower() not in ('1', 'true', 'yes'):
        return {}
    return {
        'ssl_ca': os.getenv('MYSQL_SSL_CA') or SYSTEM_CA_FILE,
        'ssl_verify_cert': True,
        'ssl_verify_identity': True,
    }


def _connect():
    return mysql.connector.connect(
        host=os.getenv('MYSQL_HOST', 'localhost'),
        port=int(os.getenv('MYSQL_PORT', '3306')),
        user=os.environ['MYSQL_USER'],
        password=os.environ['MYSQL_PASSWORD'],
        database=DATABASE,
        # Times are stored in UTC. This makes CURRENT_TIMESTAMP defaults UTC too,
        # whatever time zone the database server runs in. Set once per connection.
        time_zone='+00:00',
        autocommit=True,
        **_tls_options(),
    )


def _checkout():
    """A live connection: a recently used one as is, an idle one after a ping, or a new one."""
    while True:
        try:
            conn, last_used = _idle.get_nowait()
        except queue.Empty:
            return _connect()
        if time.monotonic() - last_used < IDLE_PING_SECONDS:
            return conn
        try:
            conn.ping(reconnect=False)
            return conn
        except mysql_errors.Error:
            _discard(conn)   # closed while idle; try the next one


def _discard(conn):
    try:
        conn.close()
    except Exception:
        pass


@contextmanager
def _connection():
    """Borrow a connection, waiting for a free slot if all POOL_SIZE are in use."""
    if not _slots.acquire(timeout=POOL_WAIT_SECONDS):
        raise PoolTimeout('Timed out waiting for a database connection')
    conn = None
    try:
        conn = _checkout()
        yield conn
    except mysql_errors.Error:
        # After a database error the connection's state is unknown: don't reuse it.
        # (Other errors, like a 400 raised mid-transaction, leave it rolled back and fine.)
        if conn is not None:
            _discard(conn)
            conn = None
        raise
    finally:
        if conn is not None:
            _idle.put((conn, time.monotonic()))
        _slots.release()


@contextmanager
def transaction():
    """Yield a dictionary cursor; commit if the block succeeds, roll back if it raises."""
    with _connection() as conn:
        conn.start_transaction()
        cursor = conn.cursor(dictionary=True)
        try:
            yield cursor
            conn.commit()
        except BaseException:
            try:
                conn.rollback()
            except Exception:
                pass
            raise
        finally:
            cursor.close()


def _run(sql, params, read):
    """One statement on its own (autocommit), as a single round trip. A read that
    hits a connection the server had dropped is tried once more on a fresh one."""
    for attempt in (1, 2):
        try:
            with _connection() as conn:
                cursor = conn.cursor(dictionary=True)
                try:
                    cursor.execute(sql, params)
                    if read:
                        return cursor.fetchall()
                    return cursor.rowcount, cursor.lastrowid
                finally:
                    cursor.close()
        except (mysql_errors.OperationalError, mysql_errors.InterfaceError):
            if not read or attempt == 2:
                raise


def fetch_all(sql, params=()):
    return _run(sql, params, read=True)


def fetch_one(sql, params=()):
    rows = fetch_all(sql, params)
    return rows[0] if rows else None


def execute(sql, params=()):
    """Run one write. Returns (rowcount, lastrowid)."""
    return _run(sql, params, read=False)


def execute_many(sql, rows):
    with transaction() as cur:
        cur.executemany(sql, rows)
        return cur.rowcount
