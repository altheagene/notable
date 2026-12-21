"""Reading notes out of a PDF for "make cards from my notes"."""
import base64


def make_pdf(lines):
    """A minimal one-page PDF with the given lines of text (Helvetica)."""
    text = ' '.join(f'({line}) Tj T*' for line in lines)
    stream = f'BT /F1 12 Tf 14 TL 72 720 Td {text} ET'.encode()
    objects = [
        b'<< /Type /Catalog /Pages 2 0 R >>',
        b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        b'<< /Length %d >>\nstream\n' % len(stream) + stream + b'\nendstream',
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ]
    out, offsets = bytearray(b'%PDF-1.4\n'), []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += b'%d 0 obj\n' % number + body + b'\nendobj\n'
    xref = len(out)
    out += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objects) + 1)
    out += b''.join(b'%010d 00000 n \n' % offset for offset in offsets)
    out += b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(objects) + 1, xref)
    return bytes(out)


def as_data_url(data, mime='application/pdf'):
    return f'data:{mime};base64,' + base64.b64encode(data).decode()


NOTES = ['Photosynthesis turns light into chemical energy.', 'It happens in the chloroplasts of plant cells.']


def test_reads_text_from_a_pdf(client, user):
    reply = client.post('/notes/pdf', headers=user, json={'file': as_data_url(make_pdf(NOTES))})
    assert reply.status_code == 200, reply.text
    got = reply.json()
    assert 'Photosynthesis turns light into chemical energy.' in got['text']
    assert 'chloroplasts' in got['text']
    assert got['pages'] == 1 and got['truncated'] is False


def test_refuses_what_isnt_a_readable_pdf(client, user):
    def post(file):
        return client.post('/notes/pdf', headers=user, json={'file': file})
    assert post(as_data_url(b'hello', 'text/plain')).status_code == 400            # not a PDF data URL
    assert post(as_data_url(b'GIF89a pretending')).status_code == 400              # wrong magic bytes
    assert post(as_data_url(b'%PDF-1.4 garbage')).status_code == 400              # can't be parsed
    short = post(as_data_url(make_pdf(['Hi'])))                                     # no real text (like a scan)
    assert short.status_code == 400 and 'scanned' in short.json()['detail']
    assert post('data:application/pdf;base64,' + 'A' * (12 * 1024 * 1024)).status_code == 413
    assert client.post('/notes/pdf', json={'file': as_data_url(make_pdf(NOTES))}).status_code == 401
