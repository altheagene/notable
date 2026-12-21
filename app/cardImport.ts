// Reads flashcards out of exported files: Quizlet and Anki exports (tab-separated
// text), and CSV/TSV from spreadsheets. Runs in the browser; nothing is uploaded.

export type ImportedCard = {question: string, answer: string}

export type ImportResult = {
    cards: ImportedCard[]
    skipped: number          // rows with no question and no answer, or only one field
    format: 'tab' | 'csv' | 'semicolon'
}

const HEADER_WORDS = /^(question|questions|front|term|terms|word|prompt)$/i

/** Splits delimited text into rows of fields, following CSV quoting rules ("a, b" and "" for a quote). */
export function splitRows(text: string, delimiter: string): string[][] {
    const rows: string[][] = []
    let row: string[] = []
    let field = ''
    let quoted = false
    let atFieldStart = true
    for (let i = 0; i < text.length; i++) {
        const ch = text[i]
        if (quoted) {
            if (ch === '"' && text[i + 1] === '"') { field += '"'; i++ }
            else if (ch === '"') quoted = false
            else field += ch
            continue
        }
        if (ch === '"' && atFieldStart) { quoted = true; atFieldStart = false; continue }
        if (ch === delimiter) { row.push(field); field = ''; atFieldStart = true; continue }
        if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++
            row.push(field)
            rows.push(row)
            row = []
            field = ''
            atFieldStart = true
            continue
        }
        field += ch
        atFieldStart = false
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row) }
    return rows
}

/** Anki exports keep basic HTML in fields: turn breaks into new lines and drop other tags. */
function cleanField(value: string, limit: number) {
    return value
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(div|p|li)>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
        .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, limit)
}

export function parseCardFile(text: string, fileName: string, limit = 1000): ImportResult {
    let body = text.replace(/^\uFEFF/, '')
    // Anki puts settings lines like "#separator:tab" at the top.
    const ankiSeparator = body.match(/^#separator:(\w+)/m)?.[1]?.toLowerCase()
    body = body.split(/\r?\n/).filter(line => !/^#[a-z ]+:/i.test(line)).join('\n')

    const firstLines = body.split(/\r?\n/).filter(l => l.trim()).slice(0, 20)
    const count = (ch: string) => firstLines.filter(l => l.includes(ch)).length
    let format: ImportResult['format']
    if (ankiSeparator === 'tab' || count('\t') > 0) format = 'tab'
    else if (ankiSeparator === 'semicolon' || (count(';') > count(',') && !/\.csv$/i.test(fileName))) format = 'semicolon'
    else format = 'csv'
    const delimiter = format === 'tab' ? '\t' : format === 'semicolon' ? ';' : ','

    const rows = splitRows(body, delimiter)
    const cards: ImportedCard[] = []
    let skipped = 0
    rows.forEach((fields, index) => {
        if (fields.every(f => !f.trim())) return              // blank line
        if (index === 0 && HEADER_WORDS.test(fields[0].trim())) return   // a header row
        const question = cleanField(fields[0] ?? '', limit)
        const answer = cleanField(fields.slice(1).find(f => f.trim()) ?? '', limit)
        if (!question || !answer) { skipped++; return }
        cards.push({question, answer})
    })
    return {cards, skipped, format}
}
