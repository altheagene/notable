"""Creator profiles and finding creators on Explore. Only people who published can be found."""
import uuid

from conftest import login, make_stack, signup
from test_explore import FIVE, explore, publish, tag


def published_creator(client, title='Volcanoes'):
    username = f'cr_{uuid.uuid4().hex[:8]}'
    headers = login(client, signup(client, username))
    stack_id = make_stack(client, headers, cards=FIVE, title=title)
    tag(client, headers, stack_id, 'Geography')
    publish(client, headers, stack_id).raise_for_status()
    return username, headers, stack_id


def test_a_creator_profile_lists_only_their_public_stacks(client):
    username, headers, _ = published_creator(client)
    make_stack(client, headers, cards=FIVE, title='My private notes')          # never published
    profile = client.post('/creator', json={'username': '@' + username})
    assert profile.status_code == 200
    body = profile.json()
    assert body['username'] == username and body['stacks'] == 1
    assert [stack['title'] for stack in body['stack_list']] == ['Volcanoes']
    assert 'email' not in str(body) and 'first_name' not in str(body)


def test_people_without_a_public_stack_have_no_profile(client):
    quiet = signup(client)
    assert client.post('/creator', json={'username': quiet}).status_code == 404
    assert client.post('/creator', json={'username': 'nobody_by_this_name_xyz'}).status_code == 404
    assert explore(client, q=quiet)['creators'] == []                         # not findable either


def test_unpublishing_hides_the_profile(client):
    username, headers, stack_id = published_creator(client)
    publish(client, headers, stack_id, public=False).raise_for_status()
    assert client.post('/creator', json={'username': username}).status_code == 404


def test_explore_finds_creators_and_their_stacks(client):
    username, _, _ = published_creator(client, title='Plate tectonics')
    by_name = explore(client, q=username[:6])
    assert username in [creator['username'] for creator in by_name['creators']]
    by_at = explore(client, q='@' + username)
    assert [stack['title'] for stack in by_at['stacks']] == ['Plate tectonics']
    assert by_at['stacks'][0]['username'] == username
    assert explore(client, q='Plate tectonics', offset=24)['creators'] == []   # only on the first page


def test_stack_page_links_to_the_owner_only_when_public(client):
    username, headers, stack_id = published_creator(client)
    token = client.post('/getstack', headers=headers, json={'stack_id': stack_id}).json()[0]['share_token']
    assert client.post('/shared/view', json={'token': token}).json()['username'] == username
    publish(client, headers, stack_id, public=False).raise_for_status()
    client.post('/sharestack', headers=headers, json={'stack_id': stack_id, 'mode': 'on'}).raise_for_status()
    token = client.post('/getstack', headers=headers, json={'stack_id': stack_id}).json()[0]['share_token']
    assert client.post('/shared/view', json={'token': token}).json()['username'] == ''
