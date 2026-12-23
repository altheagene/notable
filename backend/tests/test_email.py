"""Real email through Brevo, and keeping simulated email safe on a public site."""
import json

import pytest

import app as notable
from conftest import signup


class FakeReply:
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def read(self): return b'{"messageId": "x"}'


@pytest.fixture
def brevo(monkeypatch):
    """Turn on Brevo mode and capture what would be sent instead of calling Brevo."""
    sent = []

    def urlopen(request, timeout=None):
        sent.append({'url': request.full_url, 'headers': dict(request.header_items()), 'body': json.loads(request.data)})
        return FakeReply()
    monkeypatch.setattr(notable, 'EMAIL_MODE', 'brevo')
    monkeypatch.setattr(notable, 'SIMULATE_EMAIL', False)
    monkeypatch.setattr(notable, 'BREVO_API_KEY', 'test-key')
    monkeypatch.setattr(notable, 'EMAIL_FROM_NAME', 'Notable')
    monkeypatch.setattr(notable, 'EMAIL_FROM_ADDRESS', 'sender@example.com')
    monkeypatch.setattr(notable.urllib.request, 'urlopen', urlopen)
    return sent


def test_sign_up_code_goes_out_through_brevo(client, brevo):
    assert client.post('/register', json={'email': 'new.person@example.com'}).json() == {'success': True}
    assert len(brevo) == 1
    mail = brevo[0]
    assert mail['url'] == 'https://api.brevo.com/v3/smtp/email'
    assert mail['headers']['Api-key'] == 'test-key'
    assert mail['body']['sender'] == {'name': 'Notable', 'email': 'sender@example.com'}
    assert mail['body']['to'] == [{'email': 'new.person@example.com'}]
    assert 'verification code' in mail['body']['subject']
    # Nothing lands in the simulated inbox, and the inbox endpoint is gone.
    assert client.post('/dev/outbox', json={'address': 'new.person@example.com'}).status_code == 404


def test_a_brevo_failure_is_reported_and_can_be_retried(client, brevo, monkeypatch):
    def refuse(request, timeout=None):
        raise notable.urllib.error.HTTPError(request.full_url, 401, 'Unauthorized', {}, None)
    monkeypatch.setattr(notable.urllib.request, 'urlopen', refuse)
    reply = client.post('/register', json={'email': 'retry@example.com'}).json()
    assert reply['success'] is False and 'Try again' in reply['error']
    # The one-a-minute limit was released, so trying again right away is allowed.
    monkeypatch.setattr(notable.urllib.request, 'urlopen', lambda r, timeout=None: FakeReply())
    assert client.post('/register', json={'email': 'retry@example.com'}).json() == {'success': True}


def test_public_simulated_email_hides_everything_but_sign_up_codes(client, monkeypatch):
    username = signup(client)                          # an existing account (signed up locally)
    email = f'{username}@example.com'
    monkeypatch.setattr(notable, 'LOCKED_SIMULATION', True)

    # Password reset is refused outright, so no reset link can be read by a stranger.
    reply = client.post('/forgot_password', json={'identifier': username})
    assert reply.status_code == 503 and 'real email' in reply.json()['detail']

    # Signing up again with a taken address sends "you already have an account",
    # which the public inbox must not show (it would reveal who has an account).
    notable._memory_counts.clear()
    notable.kv_delete(f'otp_cooldown:{email}')
    client.post('/register', json={'email': email})
    assert client.post('/dev/outbox', json={'address': email}).json()['messages'] == []

    # A brand-new address still gets its sign-up code on screen, so the demo site works.
    client.post('/register', json={'email': 'fresh@example.com'})
    messages = client.post('/dev/outbox', json={'address': 'fresh@example.com'}).json()['messages']
    assert len(messages) == 1 and messages[0]['purpose'] == 'signup'
