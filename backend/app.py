import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import smtplib
import time
from contextlib import asynccontextmanager
from email.mime.text import MIMEText

import redis
from dotenv import load_dotenv
from redis.backoff import NoBackoff
from redis.retry import Retry
from fastapi import Body, Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from openai import OpenAI

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env'))

import db  # noqa: E402  (reads its settings from the environment loaded above)
from db import execute, execute_many, fetch_all, fetch_one, transaction  # noqa: E402
from media import (  # noqa: E402
    CONTENT_TYPES, delete_media, media_path, normalize_image_value, save_data_url
)

log = logging.getLogger('notable')


def require_env(name):
    value = os.getenv(name)
    if not value:
        raise RuntimeError(f'Missing required environment variable {name} (see backend/.env.example)')
    return value


API_KEY = os.getenv('OPENROUTER_API_KEY')
client = OpenAI(api_key=API_KEY, base_url='https://openrouter.ai/api/v1')

# Signs the auth tokens handed to the frontend server. Rotating it logs everyone out.
SECRET_KEY = require_env('SECRET_KEY').encode()
TOKEN_TTL_SECONDS = 60 * 60 * 24

r = redis.Redis(
    host=os.getenv('REDIS_HOST', 'localhost'),
    port=int(os.getenv('REDIS_PORT', '6379')),
    db=0,
    decode_responses=True,
    # Fail fast if Redis is down: on Windows a refused connection takes ~2s per
    # address, and the default client retries on timeouts.
    socket_connect_timeout=0.5,
    socket_timeout=2,
    retry=Retry(NoBackoff(), 0),
)


@asynccontextmanager
async def lifespan(app):
    run_schema_updates()
    yield


# The browser never talks to this API directly: every request is proxied by the
# React Router server, which attaches the user's token. So no CORS is needed.
#
# Handlers are plain `def` (not `async def`) on purpose: the database, Redis and
# OpenAI clients all block, and FastAPI runs sync handlers in a thread pool so
# one slow call doesn't stall every other request.
app = FastAPI(lifespan=lifespan)


@app.exception_handler(Exception)
async def unhandled_error(request: Request, exc: Exception):
    log.exception('Unhandled error on %s', request.url.path)
    return JSONResponse(status_code=500, content={'detail': 'Internal server error'})


def required(data: dict, *names):
    """Pull required fields out of a JSON body, or answer 400 naming the missing ones."""
    missing = [name for name in names if name not in data]
    if missing:
        raise HTTPException(status_code=400, detail=f'Missing field(s): {", ".join(missing)}')
    values = tuple(data[name] for name in names)
    return values[0] if len(values) == 1 else values


# Longest text each field can hold. Keep in sync with LIMITS in app/config.js.
MAX_TITLE = 60          # card_stack.stack_title VARCHAR(60)
MAX_DESCRIPTION = 200   # card_stack.stack_description VARCHAR(200)
MAX_TAGS = 10           # card_stack.tags holds them as a JSON list (VARCHAR(400))
MAX_TAG_LENGTH = 24
MAX_FOLDER_NAME = 40    # folders.folder_name VARCHAR(100); kept short to fit the folder
MAX_CARD_TEXT = 5000    # card_stack_questions.question / answer (TEXT)


def check_length(label, value, limit):
    if value is not None and len(str(value)) > limit:
        raise HTTPException(status_code=400, detail=f'{label} is too long (max {limit} characters)')


# ------------------------------- AUTH HELPERS -------------------------------- #
# ============================================================================== #

def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode()


def _unb64(data: str) -> bytes:
    return base64.urlsafe_b64decode(data + '=' * (-len(data) % 4))


def issue_token(user_id: int) -> str:
    payload = f'{user_id}.{int(time.time()) + TOKEN_TTL_SECONDS}'
    signature = hmac.new(SECRET_KEY, payload.encode(), hashlib.sha256).digest()
    return f'{_b64(payload.encode())}.{_b64(signature)}'


def read_token(token: str):
    try:
        payload_b64, signature_b64 = token.split('.')
        payload = _unb64(payload_b64)
        expected = hmac.new(SECRET_KEY, payload, hashlib.sha256).digest()
        if not hmac.compare_digest(expected, _unb64(signature_b64)):
            return None
        user_id, expires = payload.decode().split('.')
        if int(expires) < time.time():
            return None
        return int(user_id)
    except (ValueError, UnicodeDecodeError):
        return None


def current_user(authorization: str = Header(default='')) -> int:
    scheme, _, token = authorization.partition(' ')
    user_id = read_token(token) if scheme.lower() == 'bearer' else None
    if user_id is None:
        raise HTTPException(status_code=401, detail='Not authenticated')
    return user_id


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f'scrypt${_b64(salt)}${_b64(digest)}'


def verify_password(password: str, stored: str) -> bool:
    if not stored:
        return False
    if stored.startswith('scrypt$'):
        _, salt, digest = stored.split('$')
        candidate = hashlib.scrypt(password.encode(), salt=_unb64(salt), n=2**14, r=8, p=1)
        return hmac.compare_digest(candidate, _unb64(digest))
    # Accounts created before hashing was added still hold plain text.
    # They are re-hashed on their next successful login.
    return hmac.compare_digest(password.encode(), stored.encode())


def require_stack(stack_id, user_id):
    if not fetch_one(
        'SELECT stack_id FROM card_stack WHERE stack_id = %s AND user_id = %s',
        (stack_id, user_id)
    ):
        raise HTTPException(status_code=404, detail='Stack not found')


def require_folder(folder_id, user_id):
    if not fetch_one(
        'SELECT folder_id FROM folders WHERE folder_id = %s AND user_id = %s',
        (folder_id, user_id)
    ):
        raise HTTPException(status_code=404, detail='Folder not found')


def folder_name_from(data):
    name = str(required(data, 'folder_name')).strip()
    if not name:
        raise HTTPException(status_code=400, detail='Folder name is required')
    check_length('Folder name', name, MAX_FOLDER_NAME)
    return name


def require_card(card_id, user_id):
    if not fetch_one(
        '''
        SELECT cq.card_id FROM card_stack_questions cq
        JOIN card_stack c ON c.stack_id = cq.stack_id
        WHERE cq.card_id = %s AND c.user_id = %s
        ''',
        (card_id, user_id)
    ):
        raise HTTPException(status_code=404, detail='Card not found')


_redis_down_until = 0.0


def rate_limited(key, limit, window_seconds) -> bool:
    """Count one attempt against `key`; True once `limit` is exceeded in the window.

    If Redis is unreachable, rate limiting is skipped (logged), and Redis isn't
    tried again for 30 seconds so every request doesn't wait on a dead server.
    """
    global _redis_down_until
    if time.time() < _redis_down_until:
        return False
    try:
        attempts = r.incr(key)
        if attempts == 1:
            r.expire(key, window_seconds)
        return attempts > limit
    except redis.RedisError as e:
        _redis_down_until = time.time() + 30
        log.warning('Rate limiting unavailable for 30s (Redis): %s', e)
        return False


# ---------------------------LOGIN/REGISTER ROUTES------------------------------#
# ==============================================================================#

OTP_DIGITS = 6
OTP_TTL_SECONDS = 300
OTP_MAX_ATTEMPTS = 5
VERIFIED_EMAIL_TTL_SECONDS = 1800


def generate_otp():
    return f'{secrets.randbelow(10 ** OTP_DIGITS):0{OTP_DIGITS}d}'


def store_otp(to_email, otp):
    r.set(f'otp:{to_email}', otp, ex=OTP_TTL_SECONDS)
    r.delete(f'otp_attempts:{to_email}')


def send_email(to_email, otp):
    my_email = require_env('SMTP_EMAIL')
    my_password = require_env('SMTP_PASSWORD')

    message = MIMEText(f'Your Verification code is : {otp}')
    message['Subject'] = 'Verification code for Notable'
    message['From'] = my_email
    message['To'] = to_email

    with smtplib.SMTP_SSL('smtp.gmail.com', 465) as server:
        server.login(my_email, my_password)
        server.send_message(message)


def normalize_email(email) -> str:
    return str(email or '').strip().lower()


@app.post('/register')
def register(data: dict = Body(...)):
    email = normalize_email(data.get('email'))
    if not email:
        return {'success': False}

    # One code per minute per address, so the endpoint can't be used to spam inboxes.
    if not r.set(f'otp_cooldown:{email}', 1, ex=60, nx=True):
        return {'success': False, 'error': 'Please wait a minute before requesting another code.'}

    if fetch_one('SELECT user_id FROM users WHERE email = %s', (email,)):
        return {'success': False}

    otp = generate_otp()
    store_otp(email, otp)
    send_email(email, otp)

    return {'success': True}


@app.post('/verifyemail')
def verifyemail(data: dict = Body(...)):
    email = normalize_email(data.get('email'))
    user_otp = str(data.get('code', ''))

    stored_otp = r.get(f'otp:{email}')
    if stored_otp is None:
        return {'success': False}

    if rate_limited(f'otp_attempts:{email}', OTP_MAX_ATTEMPTS, OTP_TTL_SECONDS):
        # Too many guesses: burn the code so a new one has to be requested.
        r.delete(f'otp:{email}')
        return {'success': False, 'error': 'Too many attempts. Request a new code.'}

    if hmac.compare_digest(stored_otp, user_otp):
        r.delete(f'otp:{email}', f'otp_attempts:{email}')
        r.set(f'verified_email:{email}', 1, ex=VERIFIED_EMAIL_TTL_SECONDS)
        return {'success': True}
    return {'success': False}


@app.post('/checkemail')
def check_email(data: dict = Body(...)):
    email = normalize_email(data.get('email'))
    return {'exists': fetch_one('SELECT user_id FROM users WHERE email = %s', (email,)) is not None}


@app.post('/checkusername')
def check_username(data: dict = Body(...)):
    username = data.get('username')
    return {'exists': fetch_one('SELECT user_id FROM users WHERE username = %s', (username,)) is not None}


@app.post('/createaccount')
def create_account(data: dict = Body(...)):
    email = normalize_email(data.get('email'))
    username = str(data.get('username') or '').strip()
    password = str(data.get('user_password') or '')

    if not r.get(f'verified_email:{email}'):
        raise HTTPException(status_code=403, detail='Email address has not been verified')
    if not username or len(password) < 8:
        raise HTTPException(status_code=400, detail='Username and a password of at least 8 characters are required')

    with transaction() as cur:
        cur.execute('SELECT user_id FROM users WHERE username = %s OR email = %s FOR UPDATE', (username, email))
        if cur.fetchall():
            raise HTTPException(status_code=409, detail='Username or email already in use')

        # The account type is decided here, never by the client.
        cur.execute("SELECT category_id FROM user_categories WHERE category_name = 'end_users'")
        category = cur.fetchone()
        if not category:
            raise HTTPException(status_code=500, detail='User category missing')

        cur.execute(
            '''
            INSERT INTO users
            (category_id, birthday, first_name, last_name, gender, email, username, user_password)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            ''',
            (
                category['category_id'],
                data.get('birthday'),
                data.get('firstName'),
                data.get('lastName'),
                data.get('gender'),
                email,
                username,
                hash_password(password),
            )
        )
    r.delete(f'verified_email:{email}')

    return True


@app.post('/verifylogin')
def verify_login(data: dict = Body(...)):
    username = str(data.get('username') or '')
    user_password = str(data.get('user_password') or '')

    if rate_limited(f'login_attempts:{username}', 10, 900):
        raise HTTPException(status_code=429, detail='Too many login attempts. Try again later.')

    user = fetch_one('SELECT user_id, user_password FROM users WHERE username = %s', (username,))

    stored = user['user_password'] if user else None
    if stored and not stored.startswith('scrypt$'):
        # Legacy plain-text password: check it the way the old code did, inside
        # MySQL. The table's collation ignores case and accents, so users who
        # always typed it that way can still get in. It is re-hashed below with
        # exactly what they typed, and compared exactly from then on.
        ok = fetch_one(
            'SELECT user_id FROM users WHERE user_id = %s AND user_password = %s',
            (user['user_id'], user_password)
        ) is not None
    else:
        ok = bool(stored) and verify_password(user_password, stored)

    if not ok:
        return {'correct_password': False}

    if not user['user_password'].startswith('scrypt$'):
        execute(
            'UPDATE users SET user_password = %s WHERE user_id = %s',
            (hash_password(user_password), user['user_id'])
        )

    return {
        'correct_password': True,
        'user_id': user['user_id'],
        'token': issue_token(user['user_id']),
    }


# -------------------------CREATE FOLDER/ MY STACKS  ROUTES---------------------------#
# ==============================================================================#

@app.post('/api/ai')
def ask_api(data: dict = Body(...), user_id: int = Depends(current_user)):
    prompt = required(data, 'prompt')
    object_prompt = (
        "STRICTLY reply in valid JSON only. "
        "The JSON must have the following top-level keys: "
        "`stackTitle` (string), `stackDescription` (string), `cards` (array of objects). "
        "Each object in `cards` must have exactly two string keys: `question` and `answer`. "
        "Do not include any text outside the JSON. "
        "Generate flashcards for the topic: "
    )

    prompt = str(prompt).strip()
    if not prompt:
        raise HTTPException(status_code=400, detail='Type a topic to generate a stack.')
    check_length('Topic', prompt, MAX_DESCRIPTION)

    try:
        completion = client.chat.completions.create(
            model="meta-llama/llama-3.1-8b-instruct",
            messages=[{'role': 'user', 'content': object_prompt + prompt}]
        )
    except Exception:
        logging.exception('AI request failed')
        raise HTTPException(status_code=502, detail="The stack generator isn't available right now. Try again in a minute.")

    try:
        parsed = json.loads(completion.choices[0].message.content)
    except (json.JSONDecodeError, TypeError, IndexError, AttributeError):
        raise HTTPException(status_code=502, detail='The AI returned an unreadable response. Try again.')
    cards = parsed.get('cards') if isinstance(parsed, dict) else None
    if not isinstance(cards, list) or not cards:
        raise HTTPException(status_code=502, detail="The AI didn't return any cards. Try a more specific topic.")
    return {'response': parsed}


@app.post('/getstacks')
def get_stacks(user_id: int = Depends(current_user)):
    return fetch_all(
        '''
        SELECT c.*, COUNT(cq.card_id) as length
        FROM card_stack c
        LEFT JOIN card_stack_questions cq on cq.stack_id = c.stack_id
        WHERE c.user_id = %s
        GROUP BY c.stack_id
        ''',
        (user_id,)
    )


@app.post('/deletestack')
def delete_stack(data: dict = Body(...), user_id: int = Depends(current_user)):
    stack_id = required(data, 'stack_id')
    with transaction() as cur:
        cur.execute(
            'SELECT cover_image FROM card_stack WHERE stack_id = %s AND user_id = %s FOR UPDATE',
            (stack_id, user_id)
        )
        stack = cur.fetchone()
        if not stack:
            raise HTTPException(status_code=404, detail='Stack not found')
        cur.execute('SELECT image FROM card_stack_questions WHERE stack_id = %s AND image IS NOT NULL', (stack_id,))
        images = [row['image'] for row in cur.fetchall()]
        # Cards go with it via ON DELETE CASCADE (see run_schema_updates).
        cur.execute('DELETE FROM card_stack WHERE stack_id = %s', (stack_id,))
    delete_media(stack['cover_image'], *images)
    return True


@app.post('/createfolder')
def create_folder(data: dict = Body(...), user_id: int = Depends(current_user)):
    folder_name = folder_name_from(data)
    folder_description = str(data.get('folder_description') or '').strip()
    check_length('Description', folder_description, MAX_DESCRIPTION)
    _, folder_id = execute(
        'INSERT INTO folders (user_id, folder_name, folder_description) VALUES (%s, %s, %s)',
        (user_id, folder_name, folder_description)
    )
    return {'success': True, 'folder': {
        'folder_id': folder_id, 'folder_name': folder_name,
        'folder_description': folder_description, 'stack_count': 0,
    }}


@app.post('/renamefolder')
def rename_folder(data: dict = Body(...), user_id: int = Depends(current_user)):
    folder_id = required(data, 'folder_id')
    folder_name = folder_name_from(data)
    require_folder(folder_id, user_id)
    execute('UPDATE folders SET folder_name = %s WHERE folder_id = %s AND user_id = %s',
            (folder_name, folder_id, user_id))
    return {'success': True}


@app.post('/deletefolder')
def delete_folder(data: dict = Body(...), user_id: int = Depends(current_user)):
    """Deletes the folder only; its stacks move back to the main shelf."""
    folder_id = required(data, 'folder_id')
    with transaction() as cur:
        cur.execute('SELECT folder_id FROM folders WHERE folder_id = %s AND user_id = %s FOR UPDATE',
                    (folder_id, user_id))
        if not cur.fetchone():
            raise HTTPException(status_code=404, detail='Folder not found')
        cur.execute('UPDATE card_stack SET folder_id = NULL WHERE folder_id = %s AND user_id = %s',
                    (folder_id, user_id))
        cur.execute('DELETE FROM folders WHERE folder_id = %s', (folder_id,))
    return {'success': True}


@app.post('/movestack')
def move_stack(data: dict = Body(...), user_id: int = Depends(current_user)):
    """folder_id null takes the stack out of its folder."""
    stack_id = required(data, 'stack_id')
    folder_id = data.get('folder_id')
    require_stack(stack_id, user_id)
    if folder_id is not None:
        require_folder(folder_id, user_id)
    execute('UPDATE card_stack SET folder_id = %s WHERE stack_id = %s AND user_id = %s',
            (folder_id, stack_id, user_id))
    return {'success': True}


@app.post('/getfolders')
def get_folders(user_id: int = Depends(current_user)):
    return {'response': fetch_all(
        '''
        SELECT f.*, COUNT(c.stack_id) AS stack_count
        FROM folders f
        LEFT JOIN card_stack c ON c.folder_id = f.folder_id AND c.user_id = f.user_id
        WHERE f.user_id = %s
        GROUP BY f.folder_id
        ORDER BY f.folder_id
        ''',
        (user_id,)
    )}


# -------------------------- CREATE STACK ROUTES -----------------------------
# ============================================================================

@app.post('/editstack')
def edit_stack(data: dict = Body(...), user_id: int = Depends(current_user)):
    stack_id, title, description = required(data, 'stack_id', 'title', 'description')
    check_length('Title', title, MAX_TITLE)
    check_length('Description', description, MAX_DESCRIPTION)
    require_stack(stack_id, user_id)
    execute(
        'UPDATE card_stack SET stack_title = %s, stack_description = %s WHERE stack_id = %s AND user_id = %s',
        (title, description, stack_id, user_id)
    )
    return {'updated': True}


@app.post("/createstack")
def save_stack(data: dict = Body(...), user_id: int = Depends(current_user)):
    stack_title, stack_description, bg_color, border_color = required(
        data, 'stack_title', 'stack_description', 'bg_color', 'border_color'
    )
    check_length('Title', stack_title, MAX_TITLE)
    check_length('Description', stack_description, MAX_DESCRIPTION)
    folder_id = data.get('folder_id')
    if folder_id is not None:
        require_folder(folder_id, user_id)
    _, stack_id = execute(
        '''
        INSERT INTO card_stack
        (stack_title, stack_description, user_id, bg_color, border_color, folder_id)
        VALUES (%s, %s, %s, %s, %s, %s)
        ''',
        (stack_title, stack_description, user_id, bg_color, border_color, folder_id)
    )
    return {'id': stack_id}


@app.post('/getstack')
def get_stack(data: dict = Body(...), user_id: int = Depends(current_user)):
    stack_id = required(data, 'stack_id')
    result = fetch_all(
        '''
        SELECT stack_title, stack_description, bg_color, border_color, cover_image, tags FROM card_stack
        WHERE stack_id = %s AND user_id = %s
        ''',
        (stack_id, user_id)
    )
    if not result:
        raise HTTPException(status_code=404, detail='Stack not found')
    for row in result:
        row['tags'] = parse_tags(row.get('tags'))
    return result


def parse_tags(stored):
    try:
        tags = json.loads(stored) if stored else []
    except (TypeError, ValueError):
        return []
    return [tag for tag in tags if isinstance(tag, str)] if isinstance(tags, list) else []


@app.post('/edittags')
def edit_tags(data: dict = Body(...), user_id: int = Depends(current_user)):
    """Replaces a stack's tags. Blank and repeated tags (ignoring case) are dropped."""
    stack_id, tags = required(data, 'stack_id', 'tags')
    if not isinstance(tags, list) or not all(isinstance(tag, str) for tag in tags):
        raise HTTPException(status_code=400, detail='Tags must be a list of words')
    clean, seen = [], set()
    for tag in tags:
        tag = ' '.join(tag.split())
        if not tag or tag.lower() in seen:
            continue
        check_length('Tag', tag, MAX_TAG_LENGTH)
        seen.add(tag.lower())
        clean.append(tag)
    if len(clean) > MAX_TAGS:
        raise HTTPException(status_code=400, detail=f'A stack can have up to {MAX_TAGS} tags')
    require_stack(stack_id, user_id)
    execute('UPDATE card_stack SET tags = %s WHERE stack_id = %s AND user_id = %s',
            (json.dumps(clean, ensure_ascii=False), stack_id, user_id))
    return {'tags': clean}


# Cards are shown in this order everywhere; new cards must sort after it.
CARD_ORDER = 'ORDER BY COALESCE(card_order, card_id), card_id'


@app.post('/add_multiple_cards')
def add_multiple_cards(data: dict = Body(...), user_id: int = Depends(current_user)):
    stack_id, cards = required(data, 'stack_id', 'cards')
    require_stack(stack_id, user_id)

    rows = []
    for index, card in enumerate(cards):
        if not isinstance(card, dict) or 'question' not in card or 'answer' not in card:
            raise HTTPException(status_code=400, detail='Each card needs a question and an answer')
        check_length('Question', card['question'], MAX_CARD_TEXT)
        check_length('Answer', card['answer'], MAX_CARD_TEXT)
        rows.append((stack_id, card['question'], card['answer'], index))

    if rows:
        execute_many(
            'INSERT INTO card_stack_questions (stack_id, question, answer, card_order) VALUES (%s, %s, %s, %s)',
            rows
        )
    return {'success': True}


@app.post('/addcard')
def add_card(data: dict = Body(...), user_id: int = Depends(current_user)):
    stack_id = required(data, 'stack_id')

    with transaction() as cur:
        # Lock the stack row so two quick "add card" clicks can't get the same position.
        cur.execute(
            'SELECT stack_id FROM card_stack WHERE stack_id = %s AND user_id = %s FOR UPDATE',
            (stack_id, user_id)
        )
        if not cur.fetchone():
            raise HTTPException(status_code=404, detail='Stack not found')

        cur.execute(
            '''
            SELECT COALESCE(MAX(COALESCE(card_order, card_id)), -1) + 1 AS next_order
            FROM card_stack_questions
            WHERE stack_id = %s
            ''',
            (stack_id,)
        )
        next_order = cur.fetchone()['next_order']
        cur.execute(
            'INSERT INTO card_stack_questions (stack_id, card_order) VALUES (%s, %s)',
            (stack_id, next_order)
        )
        card_id = cur.lastrowid

    return {'card_id': card_id}


@app.post('/editcard')
def edit_card(data: dict = Body(...), user_id: int = Depends(current_user)):
    card_id, field, value = required(data, 'card_id', 'type', 'value')

    if field not in ('question', 'answer', 'image'):
        raise HTTPException(status_code=400, detail='type must be question, answer or image')
    require_card(card_id, user_id)

    if field == 'image':
        image_url = replace_image(
            'SELECT image AS old FROM card_stack_questions WHERE card_id = %s FOR UPDATE',
            'UPDATE card_stack_questions SET image = %s WHERE card_id = %s',
            card_id, value
        )
        return {'success': True, 'value': image_url}

    check_length(field.capitalize(), value, MAX_CARD_TEXT)
    # `field` is one of the column names checked above, never raw input.
    execute(f'UPDATE card_stack_questions SET `{field}` = %s WHERE card_id = %s', (value, card_id))
    return {'success': True}


def replace_image(select_old_sql, update_sql, row_id, value):
    """Store `value` (a data URL, a /media/ URL, or empty) for one row and delete the
    file it replaces. If the database write fails, the newly written file is removed."""
    new_url = normalize_image_value(value)
    created_file = str(value or '').startswith('data:')
    try:
        with transaction() as cur:
            cur.execute(select_old_sql, (row_id,))
            old_url = cur.fetchone()['old']
            cur.execute(update_sql, (new_url, row_id))
    except BaseException:
        if created_file:
            delete_media(new_url)
        raise
    if old_url != new_url:
        delete_media(old_url)
    return new_url


@app.post('/edit_color')
def edit_color(data: dict = Body(...), user_id: int = Depends(current_user)):
    stack_id, bg_color, border_color = required(data, 'stack_id', 'bg_color', 'border_color')
    require_stack(stack_id, user_id)
    with transaction() as cur:
        cur.execute('SELECT cover_image FROM card_stack WHERE stack_id = %s FOR UPDATE', (stack_id,))
        old_cover = cur.fetchone()['cover_image']
        cur.execute(
            '''
            UPDATE card_stack
            SET bg_color = %s, border_color = %s, cover_image = NULL
            WHERE stack_id = %s
            ''',
            (bg_color, border_color, stack_id)
        )
    delete_media(old_cover)
    return True


@app.post('/edit_cover')
def edit_cover(data: dict = Body(...), user_id: int = Depends(current_user)):
    stack_id, cover_image = required(data, 'stack_id', 'cover_image')
    require_stack(stack_id, user_id)
    cover_url = replace_image(
        'SELECT cover_image AS old FROM card_stack WHERE stack_id = %s FOR UPDATE',
        'UPDATE card_stack SET cover_image = %s WHERE stack_id = %s',
        stack_id, cover_image
    )
    return {'success': True, 'value': cover_url}


@app.post('/getcards')
def get_cards(data: dict = Body(...), user_id: int = Depends(current_user)):
    stack_id = required(data, 'stack_id')
    require_stack(stack_id, user_id)
    return fetch_all(f'SELECT * FROM card_stack_questions WHERE stack_id = %s {CARD_ORDER}', (stack_id,))


@app.post('/reordercards')
def reorder_cards(data: dict = Body(...), user_id: int = Depends(current_user)):
    stack_id, card_ids = required(data, 'stack_id', 'card_ids')
    require_stack(stack_id, user_id)

    # One transaction: the stack is either fully reordered or left as it was.
    execute_many(
        'UPDATE card_stack_questions SET card_order = %s WHERE card_id = %s AND stack_id = %s',
        [(index, card_id, stack_id) for index, card_id in enumerate(card_ids)]
    )
    return {'success': True}


@app.post('/deletecard')
def delete_card(data: dict = Body(...), user_id: int = Depends(current_user)):
    card_id = required(data, 'card_id')
    require_card(card_id, user_id)
    with transaction() as cur:
        cur.execute('SELECT image FROM card_stack_questions WHERE card_id = %s FOR UPDATE', (card_id,))
        image = cur.fetchone()['image']
        cur.execute('DELETE FROM card_stack_questions WHERE card_id = %s', (card_id,))
    delete_media(image)
    return True


# ========================= MEDIA ============================
# ============================================================

@app.get('/media/{name}')
def get_media(name: str):
    # No login check: file names are random 128-bit values, so only someone
    # who was given the URL can fetch an image.
    path = media_path(name)
    if not path or not os.path.isfile(path):
        raise HTTPException(status_code=404, detail='Not found')
    return FileResponse(
        path,
        media_type=CONTENT_TYPES[name.rsplit('.', 1)[1]],
        headers={
            # A name is never reused for different content, so cache forever.
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
        }
    )


# ========================= STUDY ROUTES ============================
# ===================================================================

@app.post('/studystack')
def study_stack(data: dict = Body(...), user_id: int = Depends(current_user)):
    stack_id = required(data, 'stack_id')

    stack_details = fetch_one(
        'SELECT stack_title, stack_description FROM card_stack WHERE stack_id = %s AND user_id = %s',
        (stack_id, user_id)
    )
    if not stack_details:
        raise HTTPException(status_code=404, detail='Stack not found')

    cards = fetch_all(f'SELECT * FROM card_stack_questions WHERE stack_id = %s {CARD_ORDER}', (stack_id,))

    return {'stack_details': stack_details, 'cards': cards}


# ========================= SCHEMA UPDATES ============================
# =====================================================================
# Small, idempotent changes applied at startup. Each checks first, so running
# them again is a no-op.

def _column(table, column):
    return fetch_one(
        '''
        SELECT CHARACTER_MAXIMUM_LENGTH AS size FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = %s AND TABLE_NAME = %s AND COLUMN_NAME = %s
        ''',
        (db.DATABASE, table, column)
    )


def _move_inline_images(table, key, column):
    """Convert stored data URLs into files. Returns how many rows still hold one
    (images that could not be read are left in place and logged)."""
    last_id, left_behind = 0, 0
    while True:
        rows = fetch_all(
            f"SELECT {key} AS id, `{column}` AS value FROM {table} "
            f"WHERE `{column}` LIKE 'data:%%' AND {key} > %s ORDER BY {key} LIMIT 20",
            (last_id,)
        )
        if not rows:
            return left_behind
        for row in rows:
            last_id = row['id']
            try:
                url = save_data_url(row['value'])
            except HTTPException as e:
                log.warning('Could not move %s.%s for %s=%s: %s', table, column, key, row['id'], e.detail)
                left_behind += 1
                continue
            execute(f'UPDATE {table} SET `{column}` = %s WHERE {key} = %s', (url, row['id']))


def run_schema_updates():
    if not _column('card_stack_questions', 'image'):
        execute('ALTER TABLE card_stack_questions ADD COLUMN image LONGTEXT NULL')

    if not _column('card_stack_questions', 'card_order'):
        execute('ALTER TABLE card_stack_questions ADD COLUMN card_order INT NULL')

    if not _column('card_stack', 'tags'):
        execute('ALTER TABLE card_stack ADD COLUMN tags VARCHAR(400) NULL')

    if not _column('card_stack', 'cover_image'):
        execute('ALTER TABLE card_stack ADD COLUMN cover_image LONGTEXT NULL')

    # Card text was VARCHAR(300); TEXT holds up to 65,535 bytes.
    for column in ('question', 'answer'):
        info = _column('card_stack_questions', column)
        if info and info['size'] < 65535:
            execute(f'ALTER TABLE card_stack_questions MODIFY COLUMN `{column}` TEXT NULL')

    # Images used to be stored inline as base64 data URLs. Move them to files.
    for table, key, column in (('card_stack_questions', 'card_id', 'image'), ('card_stack', 'stack_id', 'cover_image')):
        if _move_inline_images(table, key, column) == 0:
            info = _column(table, column)
            if info and info['size'] != 255:
                execute(f'ALTER TABLE {table} MODIFY COLUMN `{column}` VARCHAR(255) NULL')

    # Hashed passwords are ~90 characters; the original column was VARCHAR(50).
    password = _column('users', 'user_password')
    if password and password['size'] < 255:
        execute('ALTER TABLE users MODIFY COLUMN user_password VARCHAR(255) NULL')

    # Deleting a stack deletes its cards.
    fk = fetch_one(
        '''
        SELECT rc.CONSTRAINT_NAME AS name, rc.DELETE_RULE AS rule
        FROM information_schema.REFERENTIAL_CONSTRAINTS rc
        JOIN information_schema.KEY_COLUMN_USAGE k
          ON k.CONSTRAINT_SCHEMA = rc.CONSTRAINT_SCHEMA AND k.CONSTRAINT_NAME = rc.CONSTRAINT_NAME
        WHERE rc.CONSTRAINT_SCHEMA = %s AND k.TABLE_NAME = 'card_stack_questions'
          AND k.COLUMN_NAME = 'stack_id' AND k.REFERENCED_TABLE_NAME = 'card_stack'
        ''',
        (db.DATABASE,)
    )
    if not fk or fk['rule'] != 'CASCADE':
        if fk:
            execute(f"ALTER TABLE card_stack_questions DROP FOREIGN KEY `{fk['name']}`")
        execute(
            '''
            ALTER TABLE card_stack_questions
            ADD CONSTRAINT fk_cards_stack FOREIGN KEY (stack_id)
            REFERENCES card_stack (stack_id) ON DELETE CASCADE
            '''
        )


if __name__ == '__main__':
    import uvicorn
    uvicorn.run('app:app', host='127.0.0.1', reload=True, port=8000)
