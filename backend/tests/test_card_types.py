"""Multiple-choice and true/false cards."""
from app import _clean_cards
from conftest import make_stack


def cards_of(client, headers, stack_id):
    return client.post('/getcards', headers=headers, json={'stack_id': stack_id}).json()


def test_new_cards_are_flashcards(client, user):
    card = cards_of(client, user, make_stack(client, user))[0]
    assert card['card_type'] == 'basic' and card['wrong_answers'] == []


def test_turn_a_card_into_multiple_choice(client, user):
    stack_id = make_stack(client, user)
    card = cards_of(client, user, stack_id)[0]['card_id']
    client.post('/editcard', headers=user, json={'card_id': card, 'type': 'card_type', 'value': 'choice'}).raise_for_status()
    saved = client.post('/editcard', headers=user, json={
        'card_id': card, 'type': 'wrong_answers', 'value': ['  Mars ', 'Venus', 'mars', '']}).json()
    assert saved['value'] == ['Mars', 'Venus']                 # trimmed, no repeats, no blanks
    stored = cards_of(client, user, stack_id)[0]
    assert stored['card_type'] == 'choice' and stored['wrong_answers'] == ['Mars', 'Venus']


def test_bad_types_and_answers_are_refused(client, user):
    card = cards_of(client, user, make_stack(client, user))[0]['card_id']
    bad = [
        {'type': 'card_type', 'value': 'essay'},
        {'type': 'wrong_answers', 'value': 'Mars'},
        {'type': 'wrong_answers', 'value': ['a', 'b', 'c', 'd', 'e', 'f']},
        {'type': 'wrong_answers', 'value': [1, 2]},
        {'type': 'wrong_answers', 'value': ['x' * 501]},
    ]
    for body in bad:
        assert client.post('/editcard', headers=user, json={'card_id': card, **body}).status_code == 400, body


def test_add_typed_cards_in_bulk(client, user):
    stack_id = make_stack(client, user, cards=())
    client.post('/add_multiple_cards', headers=user, json={'stack_id': stack_id, 'cards': [
        {'question': 'Largest planet?', 'answer': 'Jupiter', 'card_type': 'choice', 'wrong_answers': ['Mars', 'Earth']},
        {'question': 'The Sun is a star.', 'answer': 'True', 'card_type': 'truefalse'},
        {'question': 'H2O?', 'answer': 'Water'},
    ]}).raise_for_status()
    cards = cards_of(client, user, stack_id)
    assert [c['card_type'] for c in cards] == ['choice', 'truefalse', 'basic']
    assert cards[0]['wrong_answers'] == ['Mars', 'Earth'] and cards[1]['wrong_answers'] == []


def test_types_survive_study_sharing_and_copying(client, user, other_user):
    stack_id = make_stack(client, user, cards=())
    client.post('/add_multiple_cards', headers=user, json={'stack_id': stack_id, 'cards': [
        {'question': 'Largest planet?', 'answer': 'Jupiter', 'card_type': 'choice', 'wrong_answers': ['Mars']},
    ]}).raise_for_status()
    study = client.post('/studystack', headers=user, json={'stack_id': stack_id}).json()
    assert study['cards'][0]['wrong_answers'] == ['Mars']
    token = client.post('/sharestack', headers=user, json={'stack_id': stack_id, 'mode': 'on'}).json()['share_token']
    assert client.post('/shared/view', json={'token': token}).json()['cards'][0]['card_type'] == 'choice'
    copy_id = client.post('/shared/copy', headers=other_user, json={'token': token}).json()['stack_id']
    assert cards_of(client, other_user, copy_id)[0]['wrong_answers'] == ['Mars']


def test_ai_cards_get_their_type():
    cards = _clean_cards([
        {'question': 'Largest planet?', 'answer': 'Jupiter', 'wrong': ['Mars', 'jupiter', 'Venus', 'Venus']},
        {'question': 'The Moon is a planet.', 'answer': 'false.'},
        {'question': 'H2O is called', 'answer': 'water'},
        {'question': 'Is Pluto a planet?', 'answer': 'False', 'wrong': ['True', 'Maybe', 'Sometimes']},
    ])
    assert cards[0] == {'question': 'Largest planet?', 'answer': 'Jupiter', 'card_type': 'choice', 'wrong_answers': ['Mars', 'Venus']}
    assert cards[1]['card_type'] == 'truefalse' and cards[1]['answer'] == 'False'
    assert 'card_type' not in cards[2]
    assert cards[3] == {'question': 'Is Pluto a planet?', 'answer': 'False', 'card_type': 'truefalse'}
