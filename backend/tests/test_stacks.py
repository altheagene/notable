"""Stacks, cards and folders, and that nobody can reach someone else's."""
from conftest import make_stack


def cards_of(client, headers, stack_id):
    return client.post('/getcards', headers=headers, json={'stack_id': stack_id}).json()


def test_create_stack_with_cards(client, user):
    stack_id = make_stack(client, user)
    cards = cards_of(client, user, stack_id)
    assert [c['question'] for c in cards] == ['Q1', 'Q2', 'Q3']
    titles = [s['stack_title'] for s in client.post('/getstacks', headers=user).json()]
    assert 'Biology' in titles


def test_edit_reorder_and_delete_cards(client, user):
    stack_id = make_stack(client, user)
    first, second, third = (c['card_id'] for c in cards_of(client, user, stack_id))

    client.post('/editcard', headers=user, json={'card_id': first, 'type': 'answer', 'value': 'New'}).raise_for_status()
    client.post('/reordercards', headers=user, json={'stack_id': stack_id, 'card_ids': [third, first, second]}).raise_for_status()
    client.post('/deletecard', headers=user, json={'card_id': second}).raise_for_status()

    cards = cards_of(client, user, stack_id)
    assert [c['card_id'] for c in cards] == [third, first]
    assert cards[1]['answer'] == 'New'


def test_edit_card_rejects_unknown_fields(client, user):
    stack_id = make_stack(client, user)
    card = cards_of(client, user, stack_id)[0]['card_id']
    reply = client.post('/editcard', headers=user, json={'card_id': card, 'type': 'stack_id', 'value': '1'})
    assert reply.status_code == 400


def test_folders(client, user):
    stack_id = make_stack(client, user)
    folder = client.post('/createfolder', headers=user, json={'folder_name': 'Exams'}).json()['folder']
    client.post('/movestack', headers=user, json={'stack_id': stack_id, 'folder_id': folder['folder_id']}).raise_for_status()
    folders = client.post('/getfolders', headers=user).json()['response']
    assert any(f['folder_id'] == folder['folder_id'] and f['stack_count'] == 1 for f in folders)


def test_delete_stack(client, user):
    stack_id = make_stack(client, user)
    client.post('/deletestack', headers=user, json={'stack_id': stack_id}).raise_for_status()
    assert stack_id not in [s['stack_id'] for s in client.post('/getstacks', headers=user).json()]


def test_other_users_cannot_touch_my_stack(client, user, other_user):
    stack_id = make_stack(client, user)
    card = cards_of(client, user, stack_id)[0]['card_id']

    attempts = [
        ('/getstack', {'stack_id': stack_id}),
        ('/getcards', {'stack_id': stack_id}),
        ('/studystack', {'stack_id': stack_id}),
        ('/editcard', {'card_id': card, 'type': 'answer', 'value': 'hacked'}),
        ('/deletecard', {'card_id': card}),
        ('/addcard', {'stack_id': stack_id, 'question': 'x', 'answer': 'y'}),
        ('/deletestack', {'stack_id': stack_id}),
    ]
    for path, body in attempts:
        reply = client.post(path, headers=other_user, json=body)
        assert reply.status_code in (403, 404), f'{path} answered {reply.status_code}'

    # And the owner's stack is untouched.
    cards = cards_of(client, user, stack_id)
    assert len(cards) == 3 and cards[0]['answer'] == 'A1'
