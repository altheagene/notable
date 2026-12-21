"""MySQL access for the Notable API.

One shared connection pool. Every call runs inside a transaction that is
committed on success and rolled back on error, and errors are raised instead
of being swallowed, so callers (and the HTTP client) see real failures.
"""
import os
import threading
from contextlib import contextmanager

from dotenv import load_dotenv
from mysql.connector import pooling

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env'))

DATABASE = os.getenv('MYSQL_DATABASE', 'notable_db')

# mysql-connector caps a pool at 32 connections, and get_connection() fails
# immediately when the pool is empty. The semaphore makes callers wait for a
# free connection instead.
POOL_SIZE = int(os.getenv('MYSQL_POOL_SIZE', '10'))
POOL_WAIT_SECONDS = 10

_pool = None
_pool_lock = threading.Lock()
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


def _get_pool():
    global _pool
    if _pool is None:
        with _pool_lock:
            if _pool is None:
                _pool = pooling.MySQLConnectionPool(
                    pool_name='notable',
                    pool_size=POOL_SIZE,
                    host=os.getenv('MYSQL_HOST', 'localhost'),
                    port=int(os.getenv('MYSQL_PORT', '3306')),
                    user=os.environ['MYSQL_USER'],
                    password=os.environ['MYSQL_PASSWORD'],
                    database=DATABASE,
                    # Times are stored in UTC. This makes CURRENT_TIMESTAMP defaults
                    # UTC too, whatever time zone the database server runs in.
                    time_zone='+00:00',
                    **_tls_options(),
                )
    return _pool


@contextmanager
def transaction():
    """Yield a dictionary cursor; commit if the block succeeds, roll back if it raises."""
    if not _slots.acquire(timeout=POOL_WAIT_SECONDS):
        raise PoolTimeout('Timed out waiting for a database connection')
    try:
        conn = _get_pool().get_connection()
        try:
            cursor = conn.cursor(dictionary=True)
            try:
                yield cursor
                conn.commit()
            except BaseException:
                conn.rollback()
                raise
            finally:
                cursor.close()
        finally:
            conn.close()  # returns the connection to the pool
    finally:
        _slots.release()


def fetch_all(sql, params=()):
    with transaction() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


def fetch_one(sql, params=()):
    rows = fetch_all(sql, params)
    return rows[0] if rows else None


def execute(sql, params=()):
    """Run one write. Returns (rowcount, lastrowid)."""
    with transaction() as cur:
        cur.execute(sql, params)
        return cur.rowcount, cur.lastrowid


def execute_many(sql, rows):
    with transaction() as cur:
        cur.executemany(sql, rows)
        return cur.rowcount
