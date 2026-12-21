"""Reading cards out of the AI's replies, which are often not quite valid JSON."""
from app import _clean_cards, orient_cards, parse_ai_cards


def test_plain_json():
    parsed = parse_ai_cards('{"stackTitle": "Cells", "cards": [{"question": "What is ATP?", "answer": "Energy"}]}')
    assert parsed['stackTitle'] == 'Cells' and parsed['cards'][0]['answer'] == 'Energy'


def test_json_inside_a_fence_and_chatter():
    text = 'Sure! Here are your cards:\n```json\n{"cards": [{"question": "2+2", "answer": "4"}]}\n```\nEnjoy.'
    assert parse_ai_cards(text)['cards'] == [{'question': '2+2', 'answer': '4'}]


def test_one_broken_card_does_not_lose_the_rest():
    text = '{"stackTitle": "Cells", "cards": [{"question": What is ATP?", "answer": "Energy"}, {"question": "DNA?", "answer": "Genes"}]'
    cards = parse_ai_cards(text)['cards']
    assert [c['answer'] for c in cards] == ['Energy', 'Genes']
    assert cards[0]['question'] == 'What is ATP?'


def test_nothing_usable():
    assert parse_ai_cards('I cannot help with that.') is None


def test_clean_cards_drops_empty_and_labels():
    cards = _clean_cards([
        {'question': 'Fill in the blank: The powerhouse of the cell is the ___', 'answer': 'mitochondria'},
        {'question': '', 'answer': 'orphan'},
        'not a card',
    ])
    assert cards == [{'question': 'The powerhouse of the cell is the _____', 'answer': 'mitochondria'}]


def test_clean_cards_restores_a_lost_blank():
    cards = _clean_cards([{'question': 'The process plants use to make food is known as', 'answer': 'photosynthesis'}])
    assert cards[0]['question'].endswith('_____.')


def test_language_direction():
    parsed = {'cards': [{'english': 'Good morning', 'translation': 'Buenos días'}]}
    assert orient_cards(parsed, 'english_front')['cards'][0] == {'question': 'Good morning', 'answer': 'Buenos días'}
    assert orient_cards(parsed, 'english_back')['cards'][0] == {'question': 'Buenos días', 'answer': 'Good morning'}
    assert orient_cards(parsed, None) is parsed
