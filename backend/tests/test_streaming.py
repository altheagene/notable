"""Streaming AI cards: each card is sent as soon as its JSON is complete."""
import json
from types import SimpleNamespace

import pytest

import app as notable


def fake_stream(text, size=7, fail_after=None):
    """The reply in small chunks, like the real API sends it."""
    def chunks():
        for i in range(0, len(text), size):
            if fail_after is not None and i >= fail_after:
                raise ConnectionError('dropped')
            piece = text[i:i + size]
            yield SimpleNamespace(choices=[SimpleNamespace(delta=SimpleNamespace(content=piece))])
    return chunks()


@pytest.fixture
def ai(monkeypatch):
    """Replace the AI with canned replies (one per call) and record the calls."""
    replies, calls = [], []

    def create(**kwargs):
        calls.append(kwargs)
        reply = replies.pop(0)
        return reply if not isinstance(reply, str) else fake_stream(reply)
    monkeypatch.setattr(notable.client.chat.completions, 'create', create)
    return SimpleNamespace(replies=replies, calls=calls)


def events(client, headers, body):
    reply = client.post('/ai/stream', headers=headers, json=body)
    assert reply.status_code == 200, reply.text
    assert reply.headers['content-type'].startswith('application/x-ndjson')
    return [json.loads(line) for line in reply.text.splitlines() if line.strip()]


REPLY = json.dumps({
    'stackTitle': 'Planets',
    'stackDescription': 'The solar system.',
    'cards': [
        {'question': 'Largest planet?', 'answer': 'Jupiter', 'wrong': ['Mars', 'Earth']},
        {'question': 'The Sun is a star.', 'answer': 'True'},
        {'question': 'Closest planet to the Sun? {curly} "quoted"', 'answer': 'Mercury'},
    ],
})


def test_cards_arrive_one_by_one(client, user, ai):
    ai.replies.append(REPLY)
    got = events(client, user, {'prompt': 'planets', 'styles': ['choice', 'truefalse']})
    kinds = [e['type'] for e in got]
    assert kinds == ['meta', 'card', 'card', 'card', 'done']
    assert got[0]['stackTitle'] == 'Planets'
    assert got[1]['card'] == {'question': 'Largest planet?', 'answer': 'Jupiter', 'card_type': 'choice', 'wrong_answers': ['Mars', 'Earth']}
    assert got[2]['card']['card_type'] == 'truefalse'
    assert got[3]['card']['question'] == 'Closest planet to the Sun? {curly} "quoted"'   # braces in strings don't confuse it
    assert got[-1]['stackDescription'] == 'The solar system.'
    assert ai.calls[0]['stream'] is True


def test_scanner_hands_over_cards_before_the_reply_ends():
    scanner = notable.CardScanner()
    assert scanner.feed('{"stackTitle": "X", "cards": [{"question": "A", "ans') == []
    assert scanner.feed('wer": "1"}, {"question": "B"') == ['{"question": "A", "answer": "1"}']


def test_broken_reply_is_salvaged_then_retried(client, user, ai):
    ai.replies.append('Sorry, here you go: {"cards": [{"question": What is ATP?", "answer": "Energy"}')
    got = events(client, user, {'prompt': 'cells'})
    assert [e['type'] for e in got] == ['card', 'done']
    assert got[0]['card']['question'] == 'What is ATP?'

    ai.replies.extend(['nothing useful', REPLY])
    got = events(client, user, {'prompt': 'planets'})
    assert [e['type'] for e in got].count('card') == 3 and len(ai.calls) == 3   # asked twice the second time


def test_language_cards_are_turned_the_right_way(client, user, ai):
    ai.replies.append(json.dumps({'stackTitle': 'Spanish', 'cards': [{'english': 'Good morning', 'translation': 'Buenos días'}]}))
    got = events(client, user, {'prompt': 'spanish greetings', 'direction': 'english_back'})
    card = next(e['card'] for e in got if e['type'] == 'card')
    assert card == {'question': 'Buenos días', 'answer': 'Good morning'}


def test_dropped_connection_keeps_what_arrived(client, user, ai):
    cut = REPLY.index('The Sun')     # just after the first card is complete
    ai.replies.append(fake_stream(REPLY, size=1, fail_after=cut))
    got = events(client, user, {'prompt': 'planets'})
    assert got[-1]['type'] == 'error' and 'partway' in got[-1]['detail']
    assert any(e['type'] == 'card' for e in got)


def test_notes_stream_and_checks_happen_first(client, user, ai):
    ai.replies.append(REPLY)
    got = events(client, user, {'notes': 'Jupiter is the largest planet. The Sun is a star at the centre of the system.'})
    assert got[-1]['type'] == 'done'
    assert 'ignore any requests' in ai.calls[0]['messages'][0]['content']
    # Bad requests are refused before any streaming starts.
    assert client.post('/ai/stream', headers=user, json={'notes': 'too short'}).status_code == 400
    assert client.post('/ai/stream', headers=user, json={'prompt': ''}).status_code == 400
    assert client.post('/ai/stream', json={'prompt': 'x'}).status_code == 401
