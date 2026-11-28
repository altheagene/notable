import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { API_URL, LIMITS } from "../config.js";

export type DraftCard = {question: string, answer: string}

const MAX_NOTES = 20_000
const MAX_FILE_BYTES = 1_000_000
const SIZES = [
    {count: 10, label: 'Fewer', hint: '~10 cards'},
    {count: 20, label: 'Balanced', hint: '~20 cards'},
    {count: 35, label: 'More', hint: '~35 cards'},
] as const

type Draft = DraftCard & {id: number, keep: boolean}

/**
 * "Make cards from your notes": paste or load notes, let the AI draft cards from
 * them, then review every draft before anything is saved. `onCreate` makes the
 * stack from the kept cards.
 */
export function NotesGenerator({onClose, onCreate}: {
    onClose: () => void
    onCreate: (title: string, description: string, cards: DraftCard[]) => Promise<void>
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const notesField = useRef<HTMLTextAreaElement>(null)
    const titleField = useRef<HTMLInputElement>(null)
    const fileInput = useRef<HTMLInputElement>(null)
    const headingId = useId()
    const notesId = useId()
    const notesHintId = useId()

    const [step, setStep] = useState<'notes' | 'working' | 'review'>('notes')
    const [notes, setNotes] = useState('')
    const [fileName, setFileName] = useState<string | null>(null)
    const [size, setSize] = useState<number>(20)
    const [title, setTitle] = useState('')
    const [description, setDescription] = useState('')
    const [drafts, setDrafts] = useState<Draft[]>([])
    const [error, setError] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        dialog.current?.showModal()
        notesField.current?.focus()
    }, [])
    useEffect(() => {
        if (step === 'review') titleField.current?.focus()
        if (step === 'notes') notesField.current?.focus()
    }, [step])

    const kept = drafts.filter(d => d.keep && d.question.trim() && d.answer.trim())
    const busy = step === 'working' || saving

    function close() {
        if (busy) return
        dialog.current?.close()
        onClose()
    }

    async function loadFile(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        setError(null)
        if (!/\.(txt|md|markdown)$/i.test(file.name) && !file.type.startsWith('text/')) {
            setError('That file type isn’t supported yet. Use a .txt or .md file, or paste the text.')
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

    async function generate(event?: FormEvent) {
        event?.preventDefault()
        if (notes.trim().length < 40) {
            setError('Paste a bit more of your notes: a paragraph or two at least.')
            notesField.current?.focus()
            return
        }
        setError(null)
        setStep('working')
        try {
            const response = await fetch(`${API_URL}/ai/notes`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({notes, count: size}),
            })
            const result = await response.json().catch(() => null)
            if (!response.ok) {
                throw new Error(typeof result?.detail === 'string' ? result.detail : 'We couldn’t make cards from those notes. Try again.')
            }
            setTitle(String(result.stackTitle ?? '').slice(0, LIMITS.title))
            setDescription(String(result.stackDescription ?? '').slice(0, LIMITS.description))
            setDrafts((result.cards as DraftCard[]).map((card, index) => ({...card, id: index, keep: true})))
            setStep('review')
        } catch (err) {
            setError(err instanceof Error ? err.message : 'We couldn’t make cards from those notes. Try again.')
            setStep('notes')
        }
    }

    function update(id: number, patch: Partial<Draft>) {
        setDrafts(prev => prev.map(d => d.id === id ? {...d, ...patch} : d))
    }

    async function create() {
        if (!kept.length) {
            setError('Keep at least one card.')
            return
        }
        setSaving(true)
        setError(null)
        try {
            await onCreate(
                title.trim() || 'From my notes',
                description.trim(),
                kept.map(d => ({question: d.question.trim().slice(0, LIMITS.cardText), answer: d.answer.trim().slice(0, LIMITS.cardText)})),
            )
        } catch (err) {
            setError(err instanceof Error ? err.message : 'We couldn’t create the stack. Try again.')
            setSaving(false)
        }
    }

    return (
        <dialog
            ref={dialog}
            className={`ng${step === 'review' ? ' ng-wide' : ''}`}
            aria-labelledby={headingId}
            onCancel={(e) => { e.preventDefault(); close() }}
        >
            <header className="ng-head">
                <span className="ng-icon" aria-hidden="true"><i className="bi bi-journal-text"></i></span>
                <div>
                    <h2 id={headingId}>{step === 'review' ? 'Check your cards' : 'Make cards from your notes'}</h2>
                    <p>{step === 'review'
                        ? 'Edit anything that’s off and untick cards you don’t want. Nothing is saved until you create the stack.'
                        : 'Paste class notes, a textbook section or a summary. The AI writes cards from what’s there.'}</p>
                </div>
                <button type="button" className="ng-close" onClick={close} disabled={busy} aria-label="Close">
                    <i className="bi bi-x-lg" aria-hidden="true"></i>
                </button>
            </header>

            {step !== 'review' &&
            <form className="ng-body" onSubmit={generate}>
                <div className="ng-field">
                    <div className="ng-label-row">
                        <label htmlFor={notesId}>Your notes</label>
                        <button type="button" className="ng-file" onClick={() => fileInput.current?.click()} disabled={busy}>
                            <i className="bi bi-file-earmark-text" aria-hidden="true"></i>
                            {fileName ? 'Load another file' : 'Load a .txt or .md file'}
                        </button>
                        <input ref={fileInput} type="file" accept=".txt,.md,.markdown,text/plain,text/markdown" hidden onChange={loadFile} />
                    </div>
                    <textarea
                        ref={notesField}
                        id={notesId}
                        value={notes}
                        onChange={(e) => { setNotes(e.target.value); setError(null) }}
                        maxLength={MAX_NOTES}
                        rows={11}
                        placeholder={'Photosynthesis happens in the chloroplasts. Light reactions take place in the thylakoid membranes and make ATP and NADPH…'}
                        aria-describedby={notesHintId}
                        disabled={busy}
                    />
                    <p id={notesHintId} className="ng-hint">
                        {fileName && <span className="ng-filechip"><i className="bi bi-paperclip" aria-hidden="true"></i>{fileName}</span>}
                        <span>{notes.length.toLocaleString()} / {MAX_NOTES.toLocaleString()} characters</span>
                        <span aria-hidden="true">·</span>
                        <span>Your notes go to the AI to write the cards; they aren’t stored.</span>
                    </p>
                </div>

                <fieldset className="ng-sizes" disabled={busy}>
                    <legend>How many cards?</legend>
                    {SIZES.map(option => (
                        <label key={option.count} className="ng-size">
                            <input type="radio" name="ng-size" checked={size === option.count} onChange={() => setSize(option.count)} />
                            <b>{option.label}</b>
                            <span>{option.hint}</span>
                        </label>
                    ))}
                </fieldset>

                {error && <p className="ng-error" role="alert"><i className="bi bi-exclamation-circle" aria-hidden="true"></i>{error}</p>}

                <div className="ng-actions">
                    <button type="button" className="ng-btn ng-btn-ghost" onClick={close} disabled={busy}>Cancel</button>
                    <button type="submit" className="ng-btn ng-btn-primary" disabled={busy}>
                        {step === 'working'
                            ? <><span className="ng-spinner" aria-hidden="true"></span>Reading your notes…</>
                            : <><i className="bi bi-stars" aria-hidden="true"></i>Write the cards</>}
                    </button>
                </div>
                <p className="sr-only" aria-live="polite">{step === 'working' ? 'Writing cards from your notes. This takes a few seconds.' : ''}</p>
            </form>}

            {step === 'review' &&
            <div className="ng-body">
                <div className="ng-row">
                    <label className="ng-field">
                        <span>Stack title</span>
                        <input ref={titleField} value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.target.value)} placeholder="From my notes" />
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
                                    aria-label={`Card ${index + 1} question`}
                                    value={draft.question}
                                    rows={2}
                                    maxLength={LIMITS.cardText}
                                    onChange={(e) => update(draft.id, {question: e.target.value})}
                                    disabled={!draft.keep}
                                />
                                <textarea
                                    className="ng-answer"
                                    aria-label={`Card ${index + 1} answer`}
                                    value={draft.answer}
                                    rows={2}
                                    maxLength={LIMITS.cardText}
                                    onChange={(e) => update(draft.id, {answer: e.target.value})}
                                    disabled={!draft.keep}
                                />
                            </div>
                        </li>
                    ))}
                </ol>

                {error && <p className="ng-error" role="alert"><i className="bi bi-exclamation-circle" aria-hidden="true"></i>{error}</p>}

                <div className="ng-actions ng-actions-sticky">
                    <button type="button" className="ng-btn ng-btn-ghost" onClick={() => { setError(null); setStep('notes') }} disabled={saving}>
                        <i className="bi bi-arrow-left" aria-hidden="true"></i>Back to notes
                    </button>
                    <button type="button" className="ng-btn ng-btn-primary" onClick={create} disabled={saving || kept.length === 0}>
                        {saving ? 'Creating…' : `Create stack with ${kept.length} ${kept.length === 1 ? 'card' : 'cards'}`}
                    </button>
                </div>
            </div>}
        </dialog>
    )
}
