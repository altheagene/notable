"""Sign-up, log-in, sessions and the limits that protect them."""
from conftest import PASSWORD, login, signup


def test_health(client):
    reply = client.get('/health').json()
    assert reply['status'] == 'ok' and reply['database'] is True


def test_signup_and_login(client):
    username = signup(client)
    headers = login(client, username)
    me = client.post('/me', headers=headers).json()
    assert me['username'] == username


def test_login_with_email_works(client):
    username = signup(client)
    login(client, f'{username}@example.com')


def test_wrong_password_is_refused(client):
    username = signup(client)
    reply = client.post('/verifylogin', json={'username': username, 'user_password': 'nope'}).json()
    assert reply == {'correct_password': False}


def test_wrong_code_is_refused(client):
    email = 'wrongcode@example.com'
    client.post('/register', json={'email': email})
    reply = client.post('/verifyemail', json={'email': email, 'code': '000000x'}).json()
    assert reply['success'] is False


def test_signup_token_works_once(client):
    email = 'once@example.com'
    client.post('/register', json={'email': email})
    code = client.post('/dev/outbox', json={'address': email}).json()['messages'][0]['code']
    token = client.post('/verifyemail', json={'email': email, 'code': code}).json()['signup_token']
    form = {'email': email, 'username': 'once_user', 'firstName': 'A', 'lastName': 'B',
            'birthday': '2000-01-01', 'gender': '', 'user_password': PASSWORD, 'signup_token': token}
    assert client.post('/createaccount', json=form).status_code == 200
    again = client.post('/createaccount', json={**form, 'username': 'once_user2'})
    assert again.status_code == 403


def test_weak_password_is_refused(client):
    email = 'weak@example.com'
    client.post('/register', json={'email': email})
    code = client.post('/dev/outbox', json={'address': email}).json()['messages'][0]['code']
    token = client.post('/verifyemail', json={'email': email, 'code': code}).json()['signup_token']
    reply = client.post('/createaccount', json={
        'email': email, 'username': 'weak_user', 'firstName': 'A', 'lastName': 'B',
        'birthday': '2000-01-01', 'gender': '', 'user_password': 'short', 'signup_token': token})
    assert reply.status_code == 400


def test_endpoints_need_a_session(client):
    assert client.post('/getstacks').status_code == 401
    assert client.post('/getstacks', headers={'Authorization': 'Bearer made-up'}).status_code == 401


def test_logout_ends_the_session(client, user):
    assert client.post('/getstacks', headers=user).status_code == 200
    client.post('/logout', headers=user)
    assert client.post('/getstacks', headers=user).status_code == 401


def test_repeated_wrong_passwords_are_locked_out(client):
    username = signup(client)
    ip = {'X-Client-IP': '203.0.113.7'}
    for _ in range(10):
        client.post('/verifylogin', headers=ip, json={'username': username, 'user_password': 'guess'})
    locked = client.post('/verifylogin', headers=ip, json={'username': username, 'user_password': PASSWORD})
    assert locked.status_code == 429


def test_logging_out_other_devices_applies_at_once(client):
    username = signup(client)
    laptop, phone = login(client, username), login(client, username)
    assert client.post('/getstacks', headers=phone).status_code == 200   # phone's login is now remembered
    client.post('/logout_others', headers=laptop).raise_for_status()
    assert client.post('/getstacks', headers=phone).status_code == 401
    assert client.post('/getstacks', headers=laptop).status_code == 200
