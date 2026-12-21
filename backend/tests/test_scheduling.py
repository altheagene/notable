"""Adaptive review scheduling (SM-2 style ease per card) and the stats page."""
from datetime import date, datetime, timedelta

import app as notable
from conftest import make_stack

TODAY = date(2026, 6, 1)


def row(step=0, ease=2.5, gap=0, due=TODAY, lapses=0, seen=None):
    return {'step': step, 'ease': ease, 'interval_days': gap, 'due_on': due, 'lapses': lapses,
            'reviews': 1, 'last_reviewed_at': seen}


def test_gaps_grow_with_ease():
    streak, ease, gap, due, _ = notable.next_review(1, None, True, TODAY)
    assert (streak, gap, due) == (1, 1, TODAY + timedelta(days=1))
    _, _, gap, _, _ = notable.next_review(1, row(step=1, gap=1), True, TODAY)
    assert gap == 3
    # From the third right answer on, the gap is the last one × the card's ease (± a little jitter).
    _, _, gap, _, _ = notable.next_review(1, row(step=2, gap=3, seen=datetime(2026, 5, 29)), True, TODAY)
    assert 7 <= gap <= 8
    _, _, easy, _, _ = notable.next_review(1, row(step=3, gap=10, ease=3.0, seen=datetime(2026, 5, 22)), True, TODAY)
    _, _, hard, _, _ = notable.next_review(1, row(step=3, gap=10, ease=1.3, seen=datetime(2026, 5, 22)), True, TODAY)
    assert hard < 15 < 28 < easy


def test_a_miss_lowers_ease_and_restarts():
    streak, ease, gap, due, lapses = notable.next_review(1, row(step=4, gap=30, ease=2.5, lapses=1), False, TODAY)
    assert (streak, gap, due, lapses) == (0, 1, TODAY + timedelta(days=1), 2)
    assert ease == 2.3
    # Ease never drops below the floor.
    assert notable.next_review(1, row(ease=1.3), False, TODAY)[1] == 1.3


def test_cramming_and_late_reviews():
    early = row(step=3, gap=10, due=TODAY + timedelta(days=4))
    assert notable.next_review(1, early, True, TODAY)[2:4] == (10, TODAY + timedelta(days=4))
    # Remembered 40 days after a planned 10-day gap: the real 40 days counts.
    late = row(step=3, gap=10, due=TODAY - timedelta(days=30), seen=datetime(2026, 4, 22))
    assert notable.next_review(1, late, True, TODAY)[2] >= 95


def test_gaps_are_capped_and_spread():
    huge = row(step=9, gap=300, ease=3.0, seen=datetime(2025, 8, 5))
    assert notable.next_review(1, huge, True, TODAY)[2] == notable.MAX_GAP_DAYS
    gaps = {notable.next_review(card, row(step=3, gap=10, seen=datetime(2026, 5, 22)), True, TODAY)[2] for card in range(40)}
    assert len(gaps) > 1   # same history, different cards → not all due the same day


def test_stats(client, user):
    stack_id = make_stack(client, user, cards=(('Q1', 'A1'), ('Q2', 'A2'), ('Q3', 'A3'), ('Q4', 'A4')))
    cards = client.post('/getcards', headers=user, json={'stack_id': stack_id}).json()
    marks = [{'card_id': c['card_id'], 'correct': i != 0} for i, c in enumerate(cards[:3])]
    client.post('/recordstudy', headers=user, json={
        'stack_id': stack_id, 'correct': 2, 'total': 3, 'seconds': 90, 'marks': marks}).raise_for_status()

    got = client.post('/stats', headers=user).json()
    assert got['calendar'][-1] == {'day': got['today'], 'cards': 3}
    assert len(got['calendar']) % 7 in range(1, 8) and date.fromisoformat(got['calendar'][0]['day']).weekday() == 0
    assert got['totals'] == {'cards': 3, 'accuracy': 67, 'minutes': 2, 'days': 1}
    assert got['streak'] == 1
    assert got['stages'] == {'new': 1, 'learning': 3, 'settling': 0, 'known': 0}
    assert sum(day['cards'] for day in got['forecast']) == 3 and got['forecast'][1]['cards'] == 3
    assert [w['question'] for w in got['weakest']] == ['Q1']
    assert client.post('/stats').status_code == 401


def test_stats_for_a_new_user(client, user):
    got = client.post('/stats', headers=user).json()
    assert got['totals']['accuracy'] is None and got['weakest'] == [] and got['streak'] == 0
