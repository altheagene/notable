"""The 'Try the demo' guest accounts."""
import app as notable


def start(client):
    token = client.post('/demo').json()['token']
    return {'Authorization': f'Bearer {token}'}


def test_demo_account_is_filled_in(client):
    guest = start(client)
    assert client.post('/me', headers=guest).json()['demo_expires_at']
    assert len(client.post('/getstacks', headers=guest).json()) == 6
    summary = client.post('/reviewsummary', headers=guest).json()
    assert summary['streak'] == notable.DEMO_STREAK_DAYS and summary['due'] > 0


def test_demo_cannot_change_password_email_or_delete(client):
    guest = start(client)
    assert client.post('/changepassword', headers=guest, json={'current_password': 'x', 'new_password': 'y'}).status_code == 403
    assert client.post('/changeemail/start', headers=guest, json={'password': 'x', 'email': 'a@b.co'}).status_code == 403
    assert client.post('/deleteaccount', headers=guest, json={'password': 'x'}).status_code == 403


def test_demo_ai_allowance(client):
    guest = start(client)
    user_id = notable.session_user(guest['Authorization'].split()[1])
    for _ in range(notable.DEMO_AI_PER_USER[0]):
        notable.hit(f'demo_ai:{user_id}', 3600)
    reply = client.post('/api/ai', headers=guest, json={'prompt': 'mitosis'})
    assert reply.status_code == 429


def test_expired_demos_are_erased(client):
    guest = start(client)
    user_id = notable.session_user(guest['Authorization'].split()[1])
    notable.execute('UPDATE users SET demo_expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE user_id = %s', (user_id,))
    notable.remove_expired_demos()
    assert notable.fetch_one('SELECT user_id FROM users WHERE user_id = %s', (user_id,)) is None
    assert notable.fetch_one('SELECT COUNT(*) AS n FROM card_stack WHERE user_id = %s', (user_id,))['n'] == 0


def test_starting_demos_is_rate_limited(client):
    ip = {'X-Client-IP': '198.51.100.9'}
    codes = [client.post('/demo', headers=ip).status_code for _ in range(notable.DEMO_PER_IP[0] + 1)]
    assert codes[-1] == 429 and codes[0] == 200
