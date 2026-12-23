"""Quizzes, the review schedule, the daily goal and streaks."""
from conftest import make_stack


def test_quiz_schedules_cards_and_counts_today(client, user):
    stack_id = make_stack(client, user)
    cards = client.post('/getcards', headers=user, json={'stack_id': stack_id}).json()
    marks = [{'card_id': c['card_id'], 'correct': i != 0} for i, c in enumerate(cards)]
    client.post('/recordstudy', headers=user, json={
        'stack_id': stack_id, 'correct': 2, 'total': 3, 'seconds': 40, 'marks': marks,
    }).raise_for_status()

    summary = client.post('/reviewsummary', headers=user).json()
    assert summary['today_cards'] == 3
    assert summary['streak'] == 1


def test_bad_marks_are_refused(client, user):
    stack_id = make_stack(client, user)
    reply = client.post('/recordstudy', headers=user, json={
        'stack_id': stack_id, 'correct': 1, 'total': 1, 'seconds': 5, 'marks': [{'oops': 1}]})
    assert reply.status_code == 400


def test_cannot_mark_someone_elses_cards(client, user, other_user):
    theirs = make_stack(client, other_user)
    card = client.post('/getcards', headers=other_user, json={'stack_id': theirs}).json()[0]['card_id']
    mine = make_stack(client, user)
    client.post('/recordstudy', headers=user, json={
        'stack_id': mine, 'correct': 1, 'total': 1, 'seconds': 5, 'marks': [{'card_id': card, 'correct': True}]})
    # Whatever the reply, their card must not have been put on anyone's schedule by me.
    import app as notable
    row = notable.fetch_one('SELECT user_id FROM card_schedule WHERE card_id = %s', (card,))
    assert row is None


def test_daily_goal(client, user):
    client.post('/dailygoal', headers=user, json={'goal': 30}).raise_for_status()
    assert client.post('/reviewsummary', headers=user).json()['goal'] == 30
    assert client.post('/dailygoal', headers=user, json={'goal': 7}).status_code == 400


def test_summary_says_when_cards_are_next_due(client, user):
    stack_id = make_stack(client, user)
    cards = client.post('/getcards', headers=user, json={'stack_id': stack_id}).json()
    marks = [{'card_id': c['card_id'], 'correct': True} for c in cards]
    client.post('/recordstudy', headers=user, json={
        'stack_id': stack_id, 'correct': 3, 'total': 3, 'seconds': 30, 'marks': marks}).raise_for_status()
    summary = client.post('/reviewsummary', headers=user).json()
    assert summary['due'] == 0 and summary['scheduled'] == 3
    assert summary['next']['cards'] == 3 and summary['next']['day'] > summary['today']
    assert summary['goal'] == 20                                   # the default goal
