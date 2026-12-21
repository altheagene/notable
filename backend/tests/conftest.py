"""Shared set-up: a throwaway `notable_test` database, rebuilt for every test run.

Uses the MySQL server from backend/.env (or the MYSQL_* variables CI sets), but never
the real database. Redis is switched off so rate limits start empty every run.
"""
import os
import sys
import uuid

import mysql.connector
import pytest
from dotenv import load_dotenv

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND)
load_dotenv(os.path.join(BACKEND, '.env'))

TEST_DB = os.environ.get('TEST_MYSQL_DATABASE', 'notable_test')
os.environ['MYSQL_DATABASE'] = TEST_DB
os.environ['EMAIL_MODE'] = 'simulate'
os.environ['PWNED_CHECK'] = '0'          # no network calls from tests
os.environ.pop('OPENROUTER_API_KEY', None)
os.environ.setdefault('OPENROUTER_API_KEY', 'test-key-unused')

# Start from an empty database: the app builds its tables on start-up.
_admin = mysql.connector.connect(
    host=os.getenv('MYSQL_HOST', 'localhost'), port=int(os.getenv('MYSQL_PORT', '3306')),
    user=os.environ['MYSQL_USER'], password=os.environ['MYSQL_PASSWORD'],
)
_cur = _admin.cursor()
_cur.execute(f'DROP DATABASE IF EXISTS `{TEST_DB}`')
_cur.execute(f'CREATE DATABASE `{TEST_DB}` CHARACTER SET utf8mb4')
_admin.close()

import app as notable  # noqa: E402  (must come after the environment is set)
from fastapi.testclient import TestClient  # noqa: E402

notable._redis_usable = lambda: False     # in-memory limits only


@pytest.fixture(scope='session')
def client():
    with TestClient(notable.app) as c:    # runs start-up: tables, schema updates
        yield c


@pytest.fixture(autouse=True)
def fresh_limits():
    """Every test starts with empty rate-limit counters and inbox."""
    with notable._memory_lock:
        notable._memory_counts.clear()
        notable._outbox.clear()
    yield


PASSWORD = 'correct horse battery staple 42'


def signup(client, username=None, password=PASSWORD):
    """The real sign-up flow: email → code from the simulated inbox → account."""
    username = username or f'u_{uuid.uuid4().hex[:10]}'
    email = f'{username}@example.com'
    assert client.post('/register', json={'email': email}).json()['success']
    messages = client.post('/dev/outbox', json={'address': email}).json()['messages']
    code = messages[0]['code']
    verified = client.post('/verifyemail', json={'email': email, 'code': code}).json()
    assert verified['success'], verified
    created = client.post('/createaccount', json={
        'email': email, 'username': username, 'firstName': 'Test', 'lastName': 'User',
        'birthday': '2000-01-01', 'gender': '', 'user_password': password,
        'signup_token': verified['signup_token'],
    })
    assert created.status_code == 200, created.text
    return username


def login(client, username, password=PASSWORD):
    reply = client.post('/verifylogin', json={'username': username, 'user_password': password}).json()
    assert reply['correct_password'], reply
    return {'Authorization': f"Bearer {reply['token']}"}


@pytest.fixture
def user(client):
    """A signed-in user's auth headers."""
    return login(client, signup(client))


@pytest.fixture
def other_user(client):
    return login(client, signup(client))


def make_stack(client, headers, cards=(('Q1', 'A1'), ('Q2', 'A2'), ('Q3', 'A3')), title='Biology'):
    stack_id = client.post('/createstack', headers=headers, json={
        'stack_title': title, 'stack_description': '', 'bg_color': '#C5E4F8', 'border_color': '#5BA8DC',
    }).json()['id']
    if cards:
        client.post('/add_multiple_cards', headers=headers, json={
            'stack_id': stack_id, 'cards': [{'question': q, 'answer': a} for q, a in cards],
        }).raise_for_status()
    return stack_id
