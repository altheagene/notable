"""Publishing to Explore, searching it, and reports."""
import uuid

import app as notable
from conftest import login, make_stack, signup

FIVE = tuple((f'Q{n}', f'A{n}') for n in range(1, 6))


def publish(client, headers, stack_id, public=True):
    return client.post('/publishstack', headers=headers, json={'stack_id': stack_id, 'public': public})


def tag(client, headers, stack_id, *tags):
    client.post('/edittags', headers=headers, json={'stack_id': stack_id, 'tags': list(tags)}).raise_for_status()


def explore(client, **query):
    reply = client.post('/explore', json=query)
    reply.raise_for_status()
    return reply.json()


def titles(result):
    return [stack['title'] for stack in result['stacks']]


def test_explore_starts_with_the_notable_team_stacks(client):
    result = explore(client, q='@notable')        # other tests may have published stacks too
    assert len(result['stacks']) >= 12
    assert all(stack['official'] and stack['owner'] == 'Notable team' for stack in result['stacks'])
    assert {'Biology', 'Science'} <= {topic['name'] for topic in result['topics']}
    # Nobody can log in to the team account.
    team = notable.fetch_one('SELECT username, user_password, email FROM users WHERE is_official = 1')
    assert team['user_password'] is None and team['email'] is None
    assert client.post('/verifylogin', json={'username': team['username'], 'user_password': ''}).json()['correct_password'] is False


def test_publishing_needs_a_title_five_cards_and_a_topic(client, user):
    stack_id = make_stack(client, user)                    # 3 cards, no tags
    reply = publish(client, user, stack_id)
    assert reply.status_code == 400
    assert 'at least 5 cards' in reply.json()['detail'] and 'a topic tag' in reply.json()['detail']
    client.post('/add_multiple_cards', headers=user, json={
        'stack_id': stack_id, 'cards': [{'question': 'Q4', 'answer': 'A4'}, {'question': 'Q5', 'answer': 'A5'}]})
    tag(client, user, stack_id, 'Marine biology')
    reply = publish(client, user, stack_id)
    assert reply.status_code == 200 and reply.json()['visibility'] == 'public'
    token = reply.json()['share_token']                    # publishing turned the link on
    assert client.post('/shared/view', json={'token': token}).json()['public'] is True
    assert client.post('/getstack', headers=user, json={'stack_id': stack_id}).json()[0]['visibility'] == 'public'


def test_search_topics_and_unpublishing(client, user):
    word = uuid.uuid4().hex[:8]
    stack_id = make_stack(client, user, cards=FIVE, title=f'Tide pools {word}')
    tag(client, user, stack_id, 'Oceanography')
    publish(client, user, stack_id).raise_for_status()

    assert titles(explore(client, q=word)) == [f'Tide pools {word}']
    assert f'Tide pools {word}' in titles(explore(client, topic='oceanography'))   # any case
    assert f'Tide pools {word}' not in titles(explore(client, topic='Ocean'))       # whole tags only
    assert explore(client, q='100%_')['stacks'] == []                               # LIKE wildcards are literal
    found = explore(client, q=word)['stacks'][0]
    assert found['cards'] == 5 and found['official'] is False and 'stack_id' not in found

    publish(client, user, stack_id, public=False).raise_for_status()
    assert explore(client, q=word)['stacks'] == []
    # Off Explore, but the link still works for people who have it.
    assert client.post('/shared/view', json={'token': found['token']}).status_code == 200

    # Turning the link off also keeps it off Explore after publishing again.
    publish(client, user, stack_id).raise_for_status()
    client.post('/sharestack', headers=user, json={'stack_id': stack_id, 'mode': 'off'})
    assert explore(client, q=word)['stacks'] == []


def test_saves_drive_trending_and_most_saved(client, user, other_user):
    word = uuid.uuid4().hex[:8]
    quiet = make_stack(client, user, cards=FIVE, title=f'Quiet {word}')
    popular = make_stack(client, user, cards=FIVE, title=f'Popular {word}')
    for stack_id in (quiet, popular):
        tag(client, user, stack_id, 'Testing')
        publish(client, user, stack_id).raise_for_status()
    token = explore(client, q=f'Popular {word}')['stacks'][0]['token']
    client.post('/shared/copy', headers=other_user, json={'token': token}).raise_for_status()

    assert titles(explore(client, q=word, sort='trending'))[0] == f'Popular {word}'
    assert titles(explore(client, q=word, sort='saved'))[0] == f'Popular {word}'
    assert titles(explore(client, q=word, sort='newest'))[0] == f'Popular {word}'   # published last
    top = explore(client, q=f'Popular {word}')['stacks'][0]
    assert top['copies'] == 1 and top['saves_this_week'] == 1


def test_demo_guests_cannot_publish_or_report(client, user):
    guest = {'Authorization': f"Bearer {client.post('/demo').json()['token']}"}
    stack_id = client.post('/getstacks', headers=guest, json={}).json()[0]['stack_id']
    assert publish(client, guest, stack_id).status_code == 403
    token = explore(client)['stacks'][0]['token']
    assert client.post('/shared/report', headers=guest, json={'token': token, 'reason': 'spam'}).status_code == 403


def test_three_reports_take_a_stack_off_explore_for_good(client, user):
    word = uuid.uuid4().hex[:8]
    stack_id = make_stack(client, user, cards=FIVE, title=f'Reported {word}')
    tag(client, user, stack_id, 'Testing')
    publish(client, user, stack_id).raise_for_status()
    token = explore(client, q=word)['stacks'][0]['token']

    assert client.post('/shared/report', headers=user, json={'token': token, 'reason': 'spam'}).status_code == 400
    reporters = [login(client, signup(client)) for _ in range(3)]
    assert client.post('/shared/report', headers=reporters[0], json={'token': token, 'reason': 'nope'}).status_code == 400
    for _ in range(2):   # the same person reporting twice counts once
        client.post('/shared/report', headers=reporters[0], json={'token': token, 'reason': 'spam'}).raise_for_status()
    client.post('/shared/report', headers=reporters[1], json={'token': token, 'reason': 'wrong'}).raise_for_status()
    assert titles(explore(client, q=word)) == [f'Reported {word}']
    client.post('/shared/report', headers=reporters[2], json={'token': token, 'reason': 'inappropriate'}).raise_for_status()
    assert explore(client, q=word)['stacks'] == []

    # The owner can't put it back, even by turning the link off and on.
    assert publish(client, user, stack_id).status_code == 403
    client.post('/sharestack', headers=user, json={'stack_id': stack_id, 'mode': 'off'})
    client.post('/sharestack', headers=user, json={'stack_id': stack_id, 'mode': 'on'})
    assert publish(client, user, stack_id).status_code == 403
