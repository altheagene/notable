"""Image storage for card photos and stack covers.

Images are saved as files under MEDIA_DIR with random 128-bit names, and the
database stores only their URL ("/media/<name>"). The names are unguessable, so
an image is only reachable by someone who was given its URL.
"""
import base64
import binascii
import os
import re
import secrets

from fastapi import HTTPException

MEDIA_DIR = os.getenv('MEDIA_DIR') or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'media')
MEDIA_URL_PREFIX = '/media/'
MAX_IMAGE_BYTES = 5 * 1024 * 1024

# MIME type -> (file extension, check on the first bytes of the file)
IMAGE_TYPES = {
    'image/jpeg': ('jpg', lambda b: b.startswith(b'\xff\xd8\xff')),
    'image/png': ('png', lambda b: b.startswith(b'\x89PNG\r\n\x1a\n')),
    'image/gif': ('gif', lambda b: b[:6] in (b'GIF87a', b'GIF89a')),
    'image/webp': ('webp', lambda b: b[:4] == b'RIFF' and b[8:12] == b'WEBP'),
}
CONTENT_TYPES = {ext: mime for mime, (ext, _) in IMAGE_TYPES.items()}

NAME_PATTERN = re.compile(r'^[0-9a-f]{32}\.(jpg|png|gif|webp)$')
DATA_URL_PATTERN = re.compile(r'^data:(image/[a-z+.-]+);base64,(.*)$', re.S)


def save_data_url(data_url: str) -> str:
    """Decode an image data URL, check it really is an image, save it, return its URL."""
    match = DATA_URL_PATTERN.match(data_url)
    if not match:
        raise HTTPException(status_code=400, detail='Image must be a base64 data URL')
    mime, payload = match.groups()
    if mime not in IMAGE_TYPES:
        raise HTTPException(status_code=400, detail='Images must be JPEG, PNG, GIF or WebP')
    if len(payload) * 3 // 4 > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail='Image is too large (max 5 MB)')
    try:
        data = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail='Image data is not valid base64')

    ext, looks_right = IMAGE_TYPES[mime]
    if not looks_right(data):
        raise HTTPException(status_code=400, detail='File content does not match its image type')

    os.makedirs(MEDIA_DIR, exist_ok=True)
    name = f'{secrets.token_hex(16)}.{ext}'
    with open(os.path.join(MEDIA_DIR, name), 'xb') as f:
        f.write(data)
    return MEDIA_URL_PREFIX + name


def normalize_image_value(value):
    """What to store for an image field sent by the client.

    - empty / None  -> None (no image)
    - a data URL    -> saved as a file, its /media/ URL is stored
    - a /media/ URL -> kept as is (the client re-sending an existing image)
    Anything else (e.g. an outside URL) is refused, so the app never embeds
    images from places it doesn't control.
    """
    if not value:
        return None
    value = str(value)
    if value.startswith('data:'):
        return save_data_url(value)
    if media_name(value):
        return value
    raise HTTPException(status_code=400, detail='Unsupported image value')


def media_name(url):
    """The file name if `url` points at one of our stored images, else None."""
    if not url or not str(url).startswith(MEDIA_URL_PREFIX):
        return None
    name = str(url)[len(MEDIA_URL_PREFIX):]
    return name if NAME_PATTERN.match(name) else None


def media_path(name):
    if not NAME_PATTERN.match(name or ''):
        return None
    return os.path.join(MEDIA_DIR, name)


def copy_media(url):
    """A new file holding the same image, and its URL; None if `url` isn't one of ours or is gone."""
    name = media_name(url)
    if not name or not os.path.isfile(os.path.join(MEDIA_DIR, name)):
        return None
    new_name = f'{secrets.token_hex(16)}.{name.rsplit(".", 1)[1]}'
    with open(os.path.join(MEDIA_DIR, name), 'rb') as source, open(os.path.join(MEDIA_DIR, new_name), 'xb') as target:
        target.write(source.read())
    return MEDIA_URL_PREFIX + new_name


def delete_media(*urls):
    """Remove stored image files. Ignores values that aren't ours or are already gone."""
    for url in urls:
        name = media_name(url)
        if name:
            try:
                os.remove(os.path.join(MEDIA_DIR, name))
            except FileNotFoundError:
                pass
