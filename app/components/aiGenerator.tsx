import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";
import { API_URL, LIMITS } from "../config";

export type DraftCard = {question: string, answer: string, card_type?: 'basic' | 'choice' | 'truefalse', wrong_answers?: string[]}
export type AiSource = 'topic' | 'notes'
type Open = 'edit' | 'study'

const MAX_NOTES = 20_000
const MAX_FILE_BYTES = 1_000_000
const MAX_PDF_BYTES = 8 * 1024 * 1024
const SETUP_KEY = 'notable.ai.setup'
const SECONDS_PER_CARD = 8 // rough study time, for "about N min to study"

// Every choice is one tappable word in the setup sentence. `id: null` is the
// "no preference" option, so nothing ever reads as unanswered.
const COUNTS = [10, 20, 35] as const
const MIN_CARDS = 5  // the server accepts 5–40
const MAX_CARDS = 40
const LEVELS = [
    {id: null, label: 'any', long: 'Any level'},
    {id: 'beginner', label: 'beginner', long: 'Beginner'},
    {id: 'high_school', label: 'high school', long: 'High school'},
    {id: 'university', label: 'university', long: 'University'},
    {id: 'professional', label: 'professional', long: 'Professional'},
] as const
const PURPOSES = [
    {id: null, label: 'general study', long: 'General study'},
    {id: 'learn', label: 'learning it from scratch', long: 'Learn it from scratch'},
    {id: 'exam', label: 'exam prep', long: 'Exam prep'},
    {id: 'refresh', label: 'a quick refresher', long: 'Quick refresher'},
] as const
const STYLES = [
    {id: 'qa', label: 'question-and-answer', long: 'Question & answer'},
    {id: 'term', label: 'term-and-definition', long: 'Term & definition'},
    {id: 'cloze', label: 'fill-in-the-blank', long: 'Fill in the blank'},
    {id: 'choice', label: 'multiple-choice', long: 'Multiple choice'},
    {id: 'truefalse', label: 'true-or-false', long: 'True or false'},
] as const
const DETAILS = [
    {id: 'short', long: 'Short answers'},
    {id: 'detailed', long: 'More detail'},
] as const
const DIRECTIONS = [
    {id: null, label: 'either way round'},
    {id: 'english_front', label: 'English on the front'},
    {id: 'english_back', label: 'English on the back'},
] as const

// Topics that look like vocabulary in another language get a direction choice:
// a language name with a word-ish hint ("Spanish greetings", "French verbs"), or the
// language on its own ("Japanese"). "The French Revolution" doesn't count.
const LANGUAGE_TOPIC = /\b(spanish|french|german|italian|portuguese|japanese|korean|chinese|mandarin|cantonese|arabic|russian|hindi|tagalog|filipino|dutch|swedish|greek|latin|turkish|vietnamese|thai|indonesian)\b/i
const VOCAB_HINT = /\b(vocab\w*|words?|phrases?|greetings?|verbs?|nouns?|adjectives?|numbers|colou?rs|days|months|food|basics|beginners?|conversation\w*|expressions?|sentences?|travel|language|101|1|2)\b/i
function languageOf(topic: string) {
    const match = topic.match(LANGUAGE_TOPIC)?.[0]
    if (!match) return undefined
    const rest = topic.replace(LANGUAGE_TOPIC, '').replace(/[^\p{L}\d]+/gu, ' ').trim()
    return !rest || VOCAB_HINT.test(topic) ? match : undefined
}

// Built-in examples for the sample card (no AI call, so it updates instantly).
const SAMPLES: Record<string, {front: string, back: string, wrong?: string[]}> = {
    qa: {front: 'What molecule does the Calvin cycle produce?', back: 'G3P, which the plant turns into glucose'},
    term: {front: 'Calvin cycle', back: 'The light-independent reactions that fix CO₂ into sugar'},
    cloze: {front: 'The Calvin cycle takes place in the _____.', back: 'stroma'},
    choice: {front: 'Where does the Calvin cycle take place?', back: 'Stroma', wrong: ['Thylakoid membrane', 'Mitochondria', 'Nucleus']},
    truefalse: {front: 'The Calvin cycle needs light directly.', back: 'False'},
}
const BEGINNER_SAMPLES: Record<string, {front: string, back: string, wrong?: string[]}> = {
    qa: {front: 'Where in a leaf does a plant make its food?', back: 'In tiny parts called chloroplasts'},
    term: {front: 'Chlorophyll', back: 'The green stuff in leaves that soaks up sunlight'},
    cloze: {front: 'Plants make food using sunlight, water and _____.', back: 'carbon dioxide'},
    choice: {front: 'What gas do plants take in to make food?', back: 'Carbon dioxide', wrong: ['Oxygen', 'Nitrogen', 'Helium']},
    truefalse: {front: 'Plants make their own food.', back: 'True'},
}

// "Good morning" in a few languages, so a language topic gets a matching example.
const GOOD_MORNING: Record<string, string> = {
    spanish: 'Buenos días', french: 'Bonjour', german: 'Guten Morgen', italian: 'Buongiorno',
    portuguese: 'Bom dia', japanese: 'おはようございます', korean: '좋은 아침', tagalog: 'Magandang umaga', filipino: 'Magandang umaga',
}

type Setup = {
    count: number
    level: string | null
    purpose: string | null
    styles: string[]
    detail: string
    direction: string | null
    focus: string
    avoid: string
}
const DEFAULT_SETUP: Setup = {count: 20, level: null, purpose: null, styles: ['qa'], detail: 'short', direction: null, focus: '', avoid: ''}

function sameChoices(a: Setup, b: Setup) {
    return a.count === b.count && a.level === b.level && a.purpose === b.purpose
        && a.detail === b.detail && a.styles.join() === b.styles.join()
}

// The last setup someone used becomes their default (per browser; only a convenience).
function loadSetup(): Setup {
    try {
        const saved = JSON.parse(window.localStorage.getItem(SETUP_KEY) || 'null')
        if (!saved || typeof saved !== 'object') return DEFAULT_SETUP
        const styles = Array.isArray(saved.styles) ? saved.styles.filter((s: string) => STYLES.some(t => t.id === s)) : []
        return {
            ...DEFAULT_SETUP,
            count: Number.isInteger(saved.count) && saved.count >= MIN_CARDS && saved.count <= MAX_CARDS ? saved.count : DEFAULT_SETUP.count,
            level: LEVELS.some(l => l.id === saved.level) ? saved.level : null,
            purpose: PURPOSES.some(p => p.id === saved.purpose) ? saved.purpose : null,
            styles: styles.length ? styles : DEFAULT_SETUP.styles,
            detail: DETAILS.some(d => d.id === saved.detail) ? saved.detail : DEFAULT_SETUP.detail,
        }
    } catch {
        return DEFAULT_SETUP
    }
}
function saveSetup(setup: Setup) {
    try {
        const {count, level, purpose, styles, detail} = setup
        window.localStorage.setItem(SETUP_KEY, JSON.stringify({count, level, purpose, styles, detail}))
    } catch { /* private mode: defaults next time */ }
}
function clearSetup() {
    try { window.localStorage.removeItem(SETUP_KEY) } catch { /* nothing saved */ }
}

function styleWord(styles: string[]) {
    if (styles.length === 1) return STYLES.find(s => s.id === styles[0])?.label ?? 'question-and-answer'
    return 'mixed-style'
}
function studyMinutes(count: number) {
    return Math.max(1, Math.round(count * SECONDS_PER_CARD / 60))
}

// Named steps while the AI works. They advance on a timer, so they describe the
// work rather than measure it; there is deliberately no percentage.
const STAGES = [
    {at: 0, label: 'Reading your request'},
    {at: 2500, label: 'Writing the questions'},
    {at: 6000, label: 'Checking the answers'},
    {at: 10000, label: 'Putting your stack together'},
]
const TIPS = [
    'Testing yourself beats rereading: pulling an answer from memory makes it stick.',
    'Missed a card? It comes back tomorrow in your daily review.',
    'Short study sessions on several days beat one long cram.',
    'Say the answer out loud before you flip the card.',
    'Mixing topics in one session helps you tell similar ideas apart.',
]
const SLOW_AFTER_MS = 15_000

type Draft = DraftCard & {id: number, keep: boolean}
type Step = 'setup' | 'working' | 'failed' | 'review'
type Choice = 'count' | 'style' | 'level' | 'purpose' | 'direction'

/**
 * "Create with AI": pick a topic or paste notes, adjust the setup sentence,
 * watch the cards being written, then check every draft before anything is
 * saved. `onCreate` makes the stack and opens it to study or edit.
 */
export function AiGenerator({initialSource = 'topic', initialTopic = '', onClose, onCreate}: {
    initialSource?: AiSource
    initialTopic?: string
    onClose: () => void
    onCreate: (title: string, description: string, cards: DraftCard[], open: Open) => Promise<void>
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const topicField = useRef<HTMLInputElement>(null)
    const notesField = useRef<HTMLTextAreaElement>(null)
    const titleField = useRef<HTMLInputElement>(null)
    const cancelButton = useRef<HTMLButtonElement>(null)
    const fileInput = useRef<HTMLInputElement>(null)
    const request = useRef<AbortController | null>(null)
    const headingId = useId()
    const notesHintId = useId()
    const pickerId = useId()

    const [step, setStep] = useState<Step>('setup')
    const [source, setSource] = useState<AiSource>(initialSource)
    const [topic, setTopic] = useState(initialTopic)
    const [notes, setNotes] = useState('')
    const [fileName, setFileName] = useState<string | null>(null)
    const [readingPdf, setReadingPdf] = useState<string | null>(null)
    const [setup, setSetup] = useState<Setup>(DEFAULT_SETUP)
    const [usual, setUsual] = useState(false)
    const [picking, setPicking] = useState<Choice | null>(null)
    const [fineTune, setFineTune] = useState(false)
    const [countDraft, setCountDraft] = useState<string | null>(null) // the number field while it's being typed in
    const [title, setTitle] = useState('')
    const [description, setDescription] = useState('')
    const [drafts, setDrafts] = useState<Draft[]>([])
    const [error, setError] = useState<string | null>(null)
    const [saving, setSaving] = useState<Open | null>(null)
    const [elapsed, setElapsed] = useState(0)
    // Cards that have arrived so far while the AI is still writing.
    const [written, setWritten] = useState<DraftCard[]>([])

    useEffect(() => {
        const loaded = loadSetup()
        setSetup(loaded)
        setUsual(!sameChoices(loaded, DEFAULT_SETUP))
        dialog.current?.showModal()
        return () => request.current?.abort()
    }, [])

    useEffect(() => {
        if (step === 'setup') (source === 'topic' ? topicField : notesField).current?.focus()
        if (step === 'review') titleField.current?.focus()
        if (step === 'working') cancelButton.current?.focus()
    }, [step, source])

    // Clock for the stages, the tips and the "taking longer" note.
    useEffect(() => {
        if (step !== 'working') return
        const started = Date.now()
        setElapsed(0)
        const timer = window.setInterval(() => setElapsed(Date.now() - started), 500)
        return () => window.clearInterval(timer)
    }, [step])

    const kept = drafts.filter(d => d.keep && d.question.trim() && d.answer.trim())
    const subject = source === 'topic' ? topic.trim() : null
    const language = source === 'topic' ? languageOf(topic) : undefined
    const levelLabel = LEVELS.find(l => l.id === setup.level)?.label ?? 'any'
    const purposeLabel = PURPOSES.find(p => p.id === setup.purpose)?.label ?? 'general study'
    const directionLabel = DIRECTIONS.find(d => d.id === setup.direction)?.label ?? 'either way round'
    // With a direction picked, language cards are vocabulary pairs and the styles don't apply.
    const vocab = !!language && !!setup.direction
    const sentence = `Make ${setup.count} ${vocab ? 'vocabulary' : styleWord(setup.styles)} cards ${subject ? `on ${subject}` : 'from your notes'}, at ${levelLabel} level, for ${purposeLabel}${language ? `, ${directionLabel}` : ''}.`

    function patch(change: Partial<Setup>) {
        setSetup(prev => ({...prev, ...change}))
    }

    function close() {
        if (saving) return
        request.current?.abort()
        dialog.current?.close()
        onClose()
    }

    function resetSetup() {
        clearSetup()
        setSetup(prev => ({...DEFAULT_SETUP, focus: prev.focus, avoid: prev.avoid}))
        setUsual(false)
        setPicking(null)
    }

    async function loadFile(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        setError(null)
        const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf'
        if (!isPdf && !/\.(txt|md|markdown)$/i.test(file.name) && !file.type.startsWith('text/')) {
            setError('That file type isn’t supported yet. Use a PDF, .txt or .md file, or paste the text.')
            return
        }
        if (isPdf) {
            await loadPdf(file)
            return
        }
        if (file.size > MAX_FILE_BYTES) {
            setError('That file is too big. Paste the part you want to study instead.')
            return
        }
        const text = (await file.text()).trim()
        if (!text) {
            setError('That file looks empty.')
            return
        }
        setNotes(text.slice(0, MAX_NOTES))
        setFileName(file.name)
        if (text.length > MAX_NOTES) {
            setError(`Only the first ${MAX_NOTES.toLocaleString()} characters were loaded. Make another stack for the rest.`)
        }
    }

    /** PDFs are read on the server (text only; the file isn't kept). */
    async function loadPdf(file: File) {
        if (file.size > MAX_PDF_BYTES) {
            setError('That PDF is over 8 MB. Try a smaller one, or paste the part you need.')
            return
        }
        setReadingPdf(file.name)
        try {
            const dataUrl = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader()
                reader.onload = () => resolve(String(reader.result).replace(/^data:[^;]*;/, 'data:application/pdf;'))
                reader.onerror = () => reject(reader.error)
                reader.readAsDataURL(file)
            })
            const response = await fetch(`${API_URL}/notes/pdf`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({file: dataUrl}),
            })
            const result = await response.json().catch(() => null)
            if (!response.ok) throw new Error(typeof result?.detail === 'string' ? result.detail : 'We couldn’t read that PDF.')
            setNotes(String(result.text))
            setFileName(file.name)
            if (result.truncated) {
                setError(`That PDF is long, so only the first part was loaded (${MAX_NOTES.toLocaleString()} characters). Make another stack for the rest.`)
            }
        } catch (err) {
            setError(err instanceof Error && err.message !== 'Failed to fetch' ? err.message : 'We couldn’t reach Notable. Check your connection and try again.')
        } finally {
            setReadingPdf(null)
        }
    }

    async function generate(event?: FormEvent) {
        event?.preventDefault()
        setPicking(null)
        if (source === 'topic' && !topic.trim()) {
            setError('Type a topic first, like “photosynthesis”.')
            setStep('setup')
            topicField.current?.focus()
            return
        }
        if (source === 'notes' && notes.trim().length < 40) {
            setError('Paste a bit more of your notes: a paragraph or two at least.')
            setStep('setup')
            notesField.current?.focus()
            return
        }
        saveSetup(setup)
        setError(null)
        setStep('working')

        const controller = new AbortController()
        request.current = controller
        const body = {
            count: setup.count,
            level: setup.level,
            purpose: setup.purpose,
            styles: setup.styles,
            detail: setup.detail,
            direction: language ? setup.direction : null,
            focus: setup.focus.trim(),
            avoid: setup.avoid.trim(),
            ...(source === 'topic' ? {prompt: topic.trim()} : {notes}),
        }
        setWritten([])
        const cards: DraftCard[] = []
        let stackTitle = ''
        let stackDescription = ''
        let stoppedEarly: string | null = null
        try {
            // Cards stream in one JSON line at a time, so they can appear as they're written.
            const response = await fetch(`${API_URL}/ai/stream`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(body),
                signal: controller.signal,
            })
            if (!response.ok || !response.body) {
                const result = await response.json().catch(() => null)
                throw new Error(typeof result?.detail === 'string' ? result.detail : 'We couldn’t write those cards. Try again.')
            }
            const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
            let buffer = ''
            reading: while (true) {
                const {value, done} = await reader.read()
                if (done) break
                buffer += value
                const lines = buffer.split('\n')
                buffer = lines.pop() ?? ''
                for (const line of lines) {
                    if (!line.trim()) continue
                    const event = JSON.parse(line)
                    if (event.type === 'meta') {
                        stackTitle = String(event.stackTitle ?? '')
                    } else if (event.type === 'card') {
                        cards.push(event.card)
                        setWritten([...cards])
                    } else if (event.type === 'done') {
                        stackTitle = String(event.stackTitle || stackTitle)
                        stackDescription = String(event.stackDescription ?? '')
                        break reading
                    } else if (event.type === 'error') {
                        if (!cards.length) throw new Error(String(event.detail ?? 'We couldn’t write those cards. Try again.'))
                        stoppedEarly = String(event.detail ?? '')
                        break reading
                    }
                }
            }
            if (!cards.length) throw new Error('The AI didn’t return any cards. Try again, or change the setup.')
            setTitle(stackTitle.slice(0, LIMITS.title))
            setDescription(stackDescription.slice(0, LIMITS.description))
            if (stoppedEarly) setError(`${stoppedEarly} It wrote ${cards.length} ${cards.length === 1 ? 'card' : 'cards'}.`)
            setDrafts(cards.map((card, index) => ({
                question: String(card.question ?? ''),
                answer: String(card.answer ?? ''),
                card_type: card.card_type === 'choice' || card.card_type === 'truefalse' ? card.card_type : 'basic',
                wrong_answers: Array.isArray(card.wrong_answers) ? card.wrong_answers.map(String) : [],
                id: index,
                keep: true,
            })))
            setStep('review')
        } catch (err) {
            if (controller.signal.aborted) return
            setError(err instanceof Error && err.message !== 'Failed to fetch'
                ? err.message
                : 'We couldn’t reach Notable. Check your connection and try again.')
            setStep('failed')
        } finally {
            if (request.current === controller) request.current = null
        }
    }

    function cancelGenerating() {
        request.current?.abort()
        request.current = null
        setStep('setup')
    }

    function update(id: number, change: Partial<Draft>) {
        setDrafts(prev => prev.map(d => d.id === id ? {...d, ...change} : d))
    }

    async function create(open: Open) {
        if (!kept.length) {
            setError('Keep at least one card.')
            return
        }
        setSaving(open)
        setError(null)
        try {
            await onCreate(
                title.trim() || (subject ? subject.slice(0, LIMITS.title) : 'From my notes'),
                description.trim(),
                kept.map(d => ({
                    question: d.question.trim().slice(0, LIMITS.cardText),
                    answer: d.answer.trim().slice(0, LIMITS.cardText),
                    card_type: d.card_type ?? 'basic',
                    wrong_answers: d.card_type === 'choice' ? d.wrong_answers : [],
                })),
                open,
            )
        } catch (err) {
            setError(err instanceof Error ? err.message : 'We couldn’t create the stack. Try again.')
            setSaving(null)
        }
    }

    // One tappable word in the sentence; it opens the options row below.
    // Called as a function (not <Token/>) so the button isn't remounted each render and keeps focus.
    function token(choice: Choice, children: React.ReactNode) {
        const open = picking === choice
        return (
            <button
                type="button"
                className="ng-token"
                data-choice={choice}
                aria-expanded={open}
                aria-controls={open ? pickerId : undefined}
                aria-haspopup="true"
                onClick={() => {
                    setPicking(open ? null : choice)
                    // Move into the options, starting on the current pick.
                    if (!open) window.setTimeout(() => {
                        const row = document.getElementById(pickerId)
                        ;(row?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? row?.querySelector('button'))?.focus({preventScroll: true})
                        // Keep the whole row clear of the pinned button bar (scroll-margin in CSS).
                        row?.scrollIntoView({block: 'nearest', behavior: 'smooth'})
                    })
                }}
            >
                {children}<i className="bi bi-chevron-down" aria-hidden="true"></i>
            </button>
        )
    }

    function focusToken(choice: Choice | null) {
        window.setTimeout(() => document.querySelector<HTMLButtonElement>(`.ng-token[data-choice="${choice}"]`)?.focus())
    }

    // Any whole number in range; anything else snaps to the nearest allowed count.
    function setCount(value: number) {
        const n = Number.isFinite(value) ? Math.round(value) : setup.count
        patch({count: Math.min(MAX_CARDS, Math.max(MIN_CARDS, n))})
        setCountDraft(null)
    }

    function pickerKeys(event: KeyboardEvent<HTMLDivElement>) {
        // Arrow keys belong to the number field while typing in it.
        if (event.key !== 'Escape' && (event.target as HTMLElement).tagName === 'INPUT') return
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
        if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            const choice = picking
            setPicking(null)
            focusToken(choice)
        } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
            event.preventDefault()
            buttons[(index + 1) % buttons.length]?.focus()
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
            event.preventDefault()
            buttons[(index - 1 + buttons.length) % buttons.length]?.focus()
        }
    }

    function choose(change: Partial<Setup>) {
        patch(change)
        const choice = picking
        setPicking(null)
        focusToken(choice)
    }

    function picker() {
        if (!picking) return null
        const label = {count: 'How many cards', style: 'Card styles (pick one or more)', level: 'Level', purpose: 'What it’s for', direction: 'Which side is English'}[picking]
        return (
            <div id={pickerId} className="ng-picker" role="group" aria-label={label} onKeyDown={pickerKeys}>
                <p className="ng-picker-label">{label}</p>
                <div className="ng-picker-options">
                    {picking === 'count' && COUNTS.map(count => (
                        <button key={count} type="button" className="ng-chip" aria-pressed={setup.count === count} onClick={() => choose({count})}>
                            {count} cards <small>~{studyMinutes(count)} min</small>
                        </button>
                    ))}
                </div>
                {picking === 'count' &&
                    <div className="ng-count">
                        <label htmlFor={`${pickerId}-count`}>Or pick your own</label>
                        <div className="ng-stepper">
                            <button type="button" aria-label="One fewer card" disabled={setup.count <= MIN_CARDS} onClick={() => setCount(setup.count - 1)}>
                                <i className="bi bi-dash-lg" aria-hidden="true"></i>
                            </button>
                            <input
                                id={`${pickerId}-count`}
                                type="number"
                                inputMode="numeric"
                                min={MIN_CARDS}
                                max={MAX_CARDS}
                                value={countDraft ?? setup.count}
                                aria-describedby={`${pickerId}-range`}
                                onChange={(e) => {
                                    setCountDraft(e.target.value)
                                    const n = Number(e.target.value)
                                    if (Number.isInteger(n) && n >= MIN_CARDS && n <= MAX_CARDS) patch({count: n})
                                }}
                                onBlur={() => setCount(Number(countDraft ?? setup.count))}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        // Enter confirms the number instead of submitting the form.
                                        e.preventDefault()
                                        setCount(Number(countDraft ?? setup.count))
                                        choose({})
                                    }
                                }}
                            />
                            <button type="button" aria-label="One more card" disabled={setup.count >= MAX_CARDS} onClick={() => setCount(setup.count + 1)}>
                                <i className="bi bi-plus-lg" aria-hidden="true"></i>
                            </button>
                        </div>
                        <span id={`${pickerId}-range`} className="ng-count-range">{MIN_CARDS}–{MAX_CARDS} cards · ~{studyMinutes(setup.count)} min</span>
                        <button type="button" className="ng-chip ng-chip-done" onClick={() => { setCount(Number(countDraft ?? setup.count)); choose({}) }}>Done</button>
                    </div>}
                <div className="ng-picker-options">

                    {picking === 'level' && LEVELS.map(level => (
                        <button key={level.label} type="button" className="ng-chip" aria-pressed={setup.level === level.id} onClick={() => choose({level: level.id})}>
                            {level.long}
                        </button>
                    ))}
                    {picking === 'purpose' && PURPOSES.map(purpose => (
                        <button key={purpose.label} type="button" className="ng-chip" aria-pressed={setup.purpose === purpose.id} onClick={() => choose({purpose: purpose.id})}>
                            {purpose.long}
                        </button>
                    ))}
                    {picking === 'direction' && DIRECTIONS.map(direction => (
                        <button key={direction.label} type="button" className="ng-chip" aria-pressed={setup.direction === direction.id} onClick={() => choose({direction: direction.id})}>
                            {direction.label.charAt(0).toUpperCase() + direction.label.slice(1)}
                        </button>
                    ))}
                    {picking === 'style' && <>
                        {STYLES.map(style => {
                            const on = setup.styles.includes(style.id)
                            return (
                                <button
                                    key={style.id}
                                    type="button"
                                    className="ng-chip"
                                    aria-pressed={on}
                                    onClick={() => {
                                        // Keep at least one style picked.
                                        if (on && setup.styles.length === 1) return
                                        patch({styles: on ? setup.styles.filter(s => s !== style.id) : [...setup.styles, style.id]})
                                    }}
                                >
                                    <i className={`bi ${on ? 'bi-check-square-fill' : 'bi-square'}`} aria-hidden="true"></i>{style.long}
                                </button>
                            )
                        })}
                        <button type="button" className="ng-chip ng-chip-done" onClick={() => choose({})}>Done</button>
                    </>}
                </div>
                {picking === 'style' && <p className="ng-soon"><i className="bi bi-hourglass-split" aria-hidden="true"></i> Multiple choice and true/false are coming next.</p>}
            </div>
        )
    }

    const summary = [
        setup.level && LEVELS.find(l => l.id === setup.level)?.long,
        setup.purpose && PURPOSES.find(p => p.id === setup.purpose)?.long,
        ...(language && setup.direction
            ? [DIRECTIONS.find(d => d.id === setup.direction)?.label]
            : setup.styles.map(id => STYLES.find(s => s.id === id)?.long)),
    ].filter(Boolean) as string[]

    const dialogClass = step === 'working' ? 'ng ng-working' : step === 'review' ? 'ng ng-wide' : step === 'setup' ? 'ng ng-setup' : 'ng'

    return (
        <dialog
            ref={dialog}
            className={dialogClass}
            aria-labelledby={headingId}
            onCancel={(e) => {
                e.preventDefault()
                if (picking) setPicking(null)
                else if (step === 'working') cancelGenerating()
                else close()
            }}
        >
            {step === 'working' &&
                <Working
                    headingId={headingId}
                    written={written}
                    count={setup.count}
                    subject={subject}
                    summary={summary}
                    elapsed={elapsed}
                    cancelRef={cancelButton}
                    onCancel={cancelGenerating}
                />}

            {step !== 'working' &&
            <header className="ng-head">
                <span className="ng-icon" aria-hidden="true">
                    <i className={`bi ${step === 'review' ? 'bi-card-checklist' : step === 'failed' ? 'bi-cloud-slash' : 'bi-stars'}`}></i>
                </span>
                <div>
                    <h2 id={headingId}>
                        {step === 'review' ? 'Check your cards' : step === 'failed' ? 'The cards didn’t come through' : 'Create with AI'}
                    </h2>
                    <p>{step === 'review'
                        ? 'Edit anything that’s off and untick cards you don’t want. Nothing is saved until you choose below.'
                        : step === 'failed'
                            ? 'Your topic and setup are kept, so trying again is one click.'
                            : 'Tap an underlined word to change it. Only the topic is required.'}</p>
                </div>
                <button type="button" className="ng-close" onClick={close} disabled={!!saving} aria-label="Close">
                    <i className="bi bi-x-lg" aria-hidden="true"></i>
                </button>
            </header>}

            {step === 'failed' &&
            <div className="ng-body">
                <p className="ng-error" role="alert"><i className="bi bi-exclamation-circle" aria-hidden="true"></i>{error}</p>
                <div className="ng-actions">
                    <button type="button" className="ng-btn ng-btn-ghost" onClick={() => { setError(null); setStep('setup') }}>
                        <i className="bi bi-sliders" aria-hidden="true"></i>Change the setup
                    </button>
                    <button type="button" className="ng-btn ng-btn-primary" onClick={() => generate()}>
                        <i className="bi bi-arrow-clockwise" aria-hidden="true"></i>Try again
                    </button>
                </div>
            </div>}

            {step === 'setup' &&
            <form className="ng-body" onSubmit={generate}>
                <div className="ng-tabs" role="group" aria-label="Make cards from">
                    <button type="button" aria-pressed={source === 'topic'} onClick={() => { setSource('topic'); setError(null); setPicking(null) }}>
                        <i className="bi bi-lightbulb" aria-hidden="true"></i>A topic
                    </button>
                    <button type="button" aria-pressed={source === 'notes'} onClick={() => { setSource('notes'); setError(null); setPicking(null) }}>
                        <i className="bi bi-journal-text" aria-hidden="true"></i>My notes
                    </button>
                </div>

                {source === 'notes' &&
                    <div className="ng-field">
                        <div className="ng-label-row">
                            <label htmlFor={`${headingId}-notes`}>Your notes</label>
                            <button type="button" className="ng-file" onClick={() => fileInput.current?.click()} disabled={!!readingPdf}>
                                {readingPdf
                                    ? <><span className="ng-file-spin" aria-hidden="true"></span>Reading {readingPdf}…</>
                                    : <><i className="bi bi-file-earmark-text" aria-hidden="true"></i>{fileName ? 'Load another file' : 'Load a PDF, .txt or .md file'}</>}
                            </button>
                            <input ref={fileInput} type="file" accept=".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown" hidden onChange={loadFile} />
                        </div>
                        <textarea
                            ref={notesField}
                            id={`${headingId}-notes`}
                            value={notes}
                            onChange={(e) => { setNotes(e.target.value); setError(null) }}
                            maxLength={MAX_NOTES}
                            rows={6}
                            placeholder="Paste class notes, a textbook section or a summary. The cards use only what’s here."
                            aria-describedby={notesHintId}
                        />
                        <p id={notesHintId} className="ng-hint">
                            {fileName && <span className="ng-filechip"><i className="bi bi-paperclip" aria-hidden="true"></i>{fileName}</span>}
                            <span>{notes.length.toLocaleString()} / {MAX_NOTES.toLocaleString()} characters</span>
                            <span aria-hidden="true">·</span>
                            <span>Your notes go to the AI to write the cards; they aren’t stored.</span>
                        </p>
                    </div>}

                <div className="ng-compose">
                    <div className="ng-compose-main">
                        <p className="ng-sentence">
                            Make {token('count', setup.count)}{' '}
                            {vocab ? 'vocabulary' : token('style', styleWord(setup.styles))} cards{' '}
                            {source === 'topic'
                                ? <>on{' '}
                                    <label className="ng-topic">
                                        <span className="sr-only">Topic</span>
                                        <input
                                            ref={topicField}
                                            value={topic}
                                            maxLength={LIMITS.description}
                                            size={Math.max(10, Math.min(28, topic.length + 1))}
                                            onChange={(e) => { setTopic(e.target.value); setError(null) }}
                                            onFocus={() => setPicking(null)}
                                            placeholder="your topic"
                                            aria-invalid={error && !topic.trim() ? true : undefined}
                                        />
                                    </label></>
                                : 'from your notes'},
                            at {token('level', levelLabel)} level,
                            for {token('purpose', purposeLabel)}
                            {language && <>, {token('direction', directionLabel)}</>}.
                        </p>
                        {picker()}
                        <p className="sr-only" aria-live="polite">{sentence}</p>

                        <div className="ng-tune">
                            <button type="button" className="ng-more-toggle" aria-expanded={fineTune} onClick={() => setFineTune(open => !open)}>
                                <i className="bi bi-sliders2" aria-hidden="true"></i>Fine-tune
                                <span className="ng-tune-hint">focus, leave out, answer length</span>
                                <i className={`bi bi-chevron-${fineTune ? 'up' : 'down'}`} aria-hidden="true"></i>
                            </button>
                            {fineTune &&
                                <div className="ng-more-body">
                                    <label className="ng-field">
                                        <span>Focus on</span>
                                        <input
                                            value={setup.focus}
                                            maxLength={200}
                                            onChange={(e) => patch({focus: e.target.value})}
                                            placeholder={source === 'topic' ? 'The Calvin cycle only, or chapters 3–4' : 'Just the dates and people'}
                                        />
                                    </label>
                                    <label className="ng-field">
                                        <span>Leave out</span>
                                        <input
                                            value={setup.avoid}
                                            maxLength={200}
                                            onChange={(e) => patch({avoid: e.target.value})}
                                            placeholder="Dates, or anything about the Calvin cycle"
                                        />
                                    </label>
                                    <fieldset className="ng-chips">
                                        <legend>Answer length</legend>
                                        {DETAILS.map(detail => (
                                            <button key={detail.id} type="button" className="ng-chip" aria-pressed={setup.detail === detail.id} onClick={() => patch({detail: detail.id})}>
                                                {detail.long}
                                            </button>
                                        ))}
                                    </fieldset>
                                </div>}
                        </div>

                        {usual &&
                            <p className="ng-usual">
                                <i className="bi bi-bookmark-check" aria-hidden="true"></i>Using your usual setup ·{' '}
                                <button type="button" className="ng-link" onClick={resetSetup}>Reset</button>
                            </p>}
                    </div>

                    <SampleCard styles={setup.styles} level={setup.level} detailed={setup.detail === 'detailed'} language={language} direction={setup.direction} />
                </div>

                {error && <p className="ng-error" role="alert"><i className="bi bi-exclamation-circle" aria-hidden="true"></i>{error}</p>}

                <div className="ng-actions ng-actions-sticky">
                    <span className="ng-estimate">About {studyMinutes(setup.count)} min to study</span>
                    <button type="button" className="ng-btn ng-btn-ghost" onClick={close}>Cancel</button>
                    <button type="submit" className="ng-btn ng-btn-primary">
                        <i className="bi bi-stars" aria-hidden="true"></i>
                        Write {setup.count} cards
                    </button>
                </div>
            </form>}

            {step === 'review' &&
            <div className="ng-body">
                <div className="ng-row">
                    <label className="ng-field">
                        <span>Stack title</span>
                        <input ref={titleField} value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.target.value)} placeholder={subject || 'From my notes'} />
                    </label>
                    <label className="ng-field">
                        <span>Description <small>(optional)</small></span>
                        <input value={description} maxLength={LIMITS.description} onChange={(e) => setDescription(e.target.value)} />
                    </label>
                </div>

                <div className="ng-review-bar">
                    <p><b>{kept.length}</b> of {drafts.length} cards kept</p>
                    <button type="button" className="ng-link" onClick={() => setDrafts(prev => prev.map(d => ({...d, keep: kept.length !== prev.length})))}>
                        {kept.length === drafts.length ? 'Untick all' : 'Keep all'}
                    </button>
                </div>

                <ol className="ng-drafts">
                    {drafts.map((draft, index) => (
                        <li key={draft.id} className="ng-draft" data-off={!draft.keep || undefined}>
                            <label className="ng-keep">
                                <input type="checkbox" checked={draft.keep} onChange={(e) => update(draft.id, {keep: e.target.checked})} />
                                <span className="ng-num">{index + 1}</span>
                                <span className="sr-only">Keep card {index + 1}</span>
                            </label>
                            <div className="ng-sides">
                                <textarea
                                    aria-label={`Card ${index + 1} front`}
                                    value={draft.question}
                                    rows={2}
                                    maxLength={LIMITS.cardText}
                                    onChange={(e) => update(draft.id, {question: e.target.value})}
                                    disabled={!draft.keep}
                                />
                                <textarea
                                    className="ng-answer"
                                    aria-label={`Card ${index + 1} back`}
                                    value={draft.answer}
                                    rows={2}
                                    maxLength={LIMITS.cardText}
                                    onChange={(e) => update(draft.id, {answer: e.target.value})}
                                    disabled={!draft.keep}
                                />
                                {draft.card_type === 'choice' && !!draft.wrong_answers?.length &&
                                    <p className="ng-draft-extra">
                                        <span>Multiple choice. Wrong answers:</span> {draft.wrong_answers.join(' · ')}
                                    </p>}
                                {draft.card_type === 'truefalse' &&
                                    <p className="ng-draft-extra"><span>True or false</span></p>}
                            </div>
                        </li>
                    ))}
                </ol>

                {error && <p className="ng-error" role="alert"><i className="bi bi-exclamation-circle" aria-hidden="true"></i>{error}</p>}

                <div className="ng-actions ng-actions-sticky ng-actions-split">
                    <button type="button" className="ng-btn ng-btn-ghost ng-back" onClick={() => { setError(null); setStep('setup') }} disabled={!!saving}>
                        <i className="bi bi-arrow-left" aria-hidden="true"></i>Back to setup
                    </button>
                    <button type="button" className="ng-btn ng-btn-ghost" onClick={() => create('edit')} disabled={!!saving || kept.length === 0}>
                        <i className="bi bi-pencil" aria-hidden="true"></i>{saving === 'edit' ? 'Saving…' : 'Open in editor'}
                    </button>
                    <button type="button" className="ng-btn ng-btn-primary" onClick={() => create('study')} disabled={!!saving || kept.length === 0}>
                        {saving === 'study' ? 'Saving…' : <>Study {kept.length} {kept.length === 1 ? 'card' : 'cards'} now<i className="bi bi-arrow-right" aria-hidden="true"></i></>}
                    </button>
                </div>
            </div>}
        </dialog>
    )
}

/** A built-in example of what the chosen style and level produce. On phones it folds to one line. */
function SampleCard({styles, level, detailed, language, direction}: {
    styles: string[], level: string | null, detailed: boolean, language?: string, direction: string | null
}) {
    const style = styles[0] ?? 'qa'
    const word = language ? GOOD_MORNING[language.toLowerCase()] : undefined
    const sample: {front: string, back: string, wrong?: string[]} = word
        ? (direction === 'english_front' ? {front: 'Good morning', back: word} : {front: word, back: 'Good morning'})
        : (level === 'beginner' ? BEGINNER_SAMPLES : SAMPLES)[style]
    const back = detailed && !['cloze', 'choice', 'truefalse'].includes(style) && !word
        ? `${sample.back}. ${level === 'beginner' ? 'The plant then uses that food to grow.' : 'It needs ATP and NADPH from the light reactions.'}`
        : sample.back
    // Open beside the sentence on wide screens; folded to one line on phones.
    const details = useRef<HTMLDetailsElement>(null)
    useEffect(() => {
        if (window.matchMedia('(max-width: 760px)').matches) details.current?.removeAttribute('open')
    }, [])
    const mixed = styles.length > 1
        ? `Plus ${styles.slice(1).map(id => STYLES.find(s => s.id === id)?.long.toLowerCase()).join(' and ')} cards`
        : null
    return (
        <details ref={details} className="ng-sample" open>
            <summary>
                <span className="ng-sample-label">Example card</span>
                <span className="ng-sample-peek">{sample.front}</span>
            </summary>
            <div className="ng-sample-card" aria-label="Example card for your choices">
                <div className="ng-sample-front">
                    <span className="ng-sample-side">Front</span>
                    {sample.front}
                    {sample.wrong && <span className="ng-sample-options">{[sample.back, ...sample.wrong].sort().join(' · ')}</span>}
                    {style === 'truefalse' && !word && <span className="ng-sample-options">True · False</span>}
                </div>
                <div className="ng-sample-back">
                    <span className="ng-sample-side">Back</span>
                    {back}
                </div>
            </div>
            <p className="ng-sample-note">{mixed ?? (word ? 'An example of which side shows which language.' : 'An example of the style and level you picked, not your topic.')}</p>
        </details>
    )
}

/** The full-screen "writing your cards" view: what's being made, the steps, a tip, and Cancel. */
function Working({headingId, written, count, subject, summary, elapsed, cancelRef, onCancel}: {
    headingId: string
    written: DraftCard[]
    count: number
    subject: string | null
    summary: string[]
    elapsed: number
    cancelRef: React.RefObject<HTMLButtonElement | null>
    onCancel: () => void
}) {
    const stage = STAGES.reduce((current, s, index) => elapsed >= s.at ? index : current, 0)
    const tip = TIPS[Math.floor(elapsed / 6000) % TIPS.length]
    const slow = elapsed >= SLOW_AFTER_MS && written.length === 0
    const latest = written.slice(-4).map((card, index, list) => ({card, number: written.length - list.length + index + 1})).reverse()

    return (
        <div className="ng-work">
            <svg className="ng-work-spark ng-work-spark-a" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0c.6 6.2 5.8 11.4 12 12-6.2.6-11.4 5.8-12 12-.6-6.2-5.8-11.4-12-12C6.2 11.4 11.4 6.2 12 0z" /></svg>
            <svg className="ng-work-spark ng-work-spark-b" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0c.6 6.2 5.8 11.4 12 12-6.2.6-11.4 5.8-12 12-.6-6.2-5.8-11.4-12-12C6.2 11.4 11.4 6.2 12 0z" /></svg>

            <div className="ng-deal" aria-hidden="true">
                <span className="ng-deal-pile"></span>
                <span className="ng-deal-card ng-deal-1"></span>
                <span className="ng-deal-card ng-deal-2"></span>
                <span className="ng-deal-card ng-deal-3"><i className="bi bi-stars"></i></span>
            </div>

            <h2 id={headingId} className="ng-work-title" aria-live="polite">
                Writing <b>{count}</b> cards {subject ? <>on <b>“{subject}”</b></> : 'from your notes'}
            </h2>
            {summary.length > 0 &&
                <ul className="ng-work-chips" aria-label="Your setup">
                    {summary.map(item => <li key={item}>{item}</li>)}
                </ul>}

            {written.length > 0 ? <>
                <div className="ng-feed-progress" role="progressbar" aria-label="Cards written"
                    aria-valuemin={0} aria-valuemax={count} aria-valuenow={Math.min(written.length, count)}>
                    <span style={{width: `${Math.min(100, written.length / count * 100)}%`}}></span>
                </div>
                <p className="ng-feed-count" aria-live="polite">
                    <b>{written.length}</b> of about {count} written
                </p>
                <ol className="ng-feed" aria-label="Latest cards">
                    {latest.map(({card, number}) => (
                        <li key={number}>
                            <span className="ng-feed-num">{number}</span>
                            <span className="ng-feed-front">{card.question}</span>
                            {card.card_type && card.card_type !== 'basic' &&
                                <span className="ng-feed-type">{card.card_type === 'choice' ? 'Multiple choice' : 'True or false'}</span>}
                        </li>
                    ))}
                </ol>
            </> :
            <ol className="ng-stages" aria-label="Progress">
                {STAGES.map((s, index) => (
                    <li key={s.label} data-state={index < stage ? 'done' : index === stage ? 'now' : 'next'}>
                        <span aria-hidden="true">
                            {index < stage ? <i className="bi bi-check-lg"></i> : index === stage ? <span className="ng-stage-dot"></span> : null}
                        </span>
                        {s.label}
                        {index === stage && <span className="sr-only"> (in progress)</span>}
                    </li>
                ))}
            </ol>}

            {written.length === 0 && <p className="ng-work-tip" key={tip}><i className="bi bi-lightbulb" aria-hidden="true"></i>{tip}</p>}
            {slow && <p className="ng-work-slow" role="status">Taking longer than usual. You can keep waiting or cancel.</p>}

            <button ref={cancelRef} type="button" className="ng-work-cancel" onClick={onCancel}>
                Cancel <kbd aria-hidden="true">Esc</kbd>
            </button>
        </div>
    )
}
