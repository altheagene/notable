"""Share links: private by default, viewable by anyone with the link, copyable when logged in."""
import app as notable
from conftest import make_stack

PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='


def share(client, headers, stack_id, mode='on'):
    reply = client.post('/sharestack', headers=headers, json={'stack_id': stack_id, 'mode': mode})
    reply.raise_for_status()
    return reply.json()['share_token']


def test_stacks_are_private_until_shared(client, user):
    stack_id = make_stack(client, user)
    assert client.post('/getstack', headers=user, json={'stack_id': stack_id}).json()[0]['share_token'] is None


def test_anyone_with_the_link_can_view(client, user):
    stack_id = make_stack(client, user)
    token = share(client, user, stack_id)
    view = client.post('/shared/view', json={'token': token}).json()   # no log-in
    assert view['title'] == 'Biology' and view['owner'].startswith('u_')   # username, never a real name
    assert [c['question'] for c in view['cards']] == ['Q1', 'Q2', 'Q3']
    assert view['is_owner'] is False
    assert 'stack_id' not in view and 'user_id' not in view
    assert client.post('/shared/view', headers=user, json={'token': token}).json()['is_owner'] is True


def test_turning_sharing_off_or_renewing_kills_the_old_link(client, user):
    stack_id = make_stack(client, user)
    first = share(client, user, stack_id)
    assert share(client, user, stack_id) == first          # turning on again keeps the link
    second = share(client, user, stack_id, 'new')
    assert second != first
    assert client.post('/shared/view', json={'token': first}).status_code == 404
    share(client, user, stack_id, 'off')
    assert client.post('/shared/view', json={'token': second}).status_code == 404


def test_bad_tokens(client):
    for token in ['', 'x' * 22, '../../etc/passwd', None, 12]:
        assert client.post('/shared/view', json={'token': token}).status_code == 404


def test_only_the_owner_can_share(client, user, other_user):
    stack_id = make_stack(client, user)
    reply = client.post('/sharestack', headers=other_user, json={'stack_id': stack_id, 'mode': 'on'})
    assert reply.status_code == 404


def test_copy_is_independent(client, user, other_user):
    stack_id = make_stack(client, user)
    card = client.post('/getcards', headers=user, json={'stack_id': stack_id}).json()[0]['card_id']
    client.post('/editcard', headers=user, json={'card_id': card, 'type': 'image', 'value': PNG}).raise_for_status()
    token = share(client, user, stack_id)

    copy_id = client.post('/shared/copy', headers=other_user, json={'token': token}).json()['stack_id']
    copied = client.post('/getcards', headers=other_user, json={'stack_id': copy_id}).json()
    original = client.post('/getcards', headers=user, json={'stack_id': stack_id}).json()
    assert [c['question'] for c in copied] == ['Q1', 'Q2', 'Q3']
    assert copied[0]['image'] and copied[0]['image'] != original[0]['image']   # its own image file

    # Deleting the original leaves the copy (and its image) intact.
    client.post('/deletestack', headers=user, json={'stack_id': stack_id}).raise_for_status()
    copied_again = client.post('/getcards', headers=other_user, json={'stack_id': copy_id}).json()
    assert len(copied_again) == 3
    assert client.get(copied_again[0]['image']).status_code == 200


def test_copy_needs_a_login_and_counts(client, user, other_user):
    stack_id = make_stack(client, user)
    token = share(client, user, stack_id)
    assert client.post('/shared/copy', json={'token': token}).status_code == 401
    client.post('/shared/copy', headers=other_user, json={'token': token}).raise_for_status()
    client.post('/shared/copy', headers=user, json={'token': token}).raise_for_status()   # own copy doesn't count
    assert client.post('/shared/view', json={'token': token}).json()['copies'] == 1


def test_demo_guests_cannot_share(client):
    guest = {'Authorization': f"Bearer {client.post('/demo').json()['token']}"}
    stack_id = client.post('/getstacks', headers=guest).json()[0]['stack_id']
    assert client.post('/sharestack', headers=guest, json={'stack_id': stack_id, 'mode': 'on'}).status_code == 403
