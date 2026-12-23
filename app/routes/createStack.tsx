import type { Route } from "./+types/createStack";
import { useState, useEffect, useRef, useId, type ReactNode } from "react";
import {motion, AnimatePresence } from 'framer-motion'
import { Link, useLoaderData, useSearchParams } from "react-router";
import {API_URL, LIMITS} from '../config'
import { SPARKLE } from '../components/quizChrome'


export async function loader({params, request} : Route.LoaderArgs){
    const {getUserId, backendFetch} = await import('../sessions.server')
    const user_id = await getUserId(request)
    const stack_id = params.stackid

    // The stack, its cards and the folder list, fetched at once. Cards and folders are
    // allowed to fail: the page then fetches them itself.
    const soft = (path: string, body: object) => backendFetch(request, path, body).catch(error => {
        if (error instanceof Response && error.status >= 300 && error.status < 400) throw error
        return null
    })
    const [jsonified, cards, folderList] = await Promise.all([
        backendFetch(request, '/getstack', {stack_id: stack_id}),
        soft('/getcards', {stack_id: stack_id}),
        soft('/getfolders', {}),
    ])
    const myStackInfo = {
        stack_title : jsonified[0].stack_title,
        stack_description: jsonified[0].stack_description,
        stack_id: Number(stack_id),
        user_id: user_id,
        bg_color: jsonified[0].bg_color || '#C5E4F8',
        border_color: jsonified[0].border_color || '#5BA8DC',
        cover_image: jsonified[0].cover_image || '',
        tags: (jsonified[0].tags || []) as string[],
        folder_id: (jsonified[0].folder_id ?? null) as number | null,
        share_token: (jsonified[0].share_token ?? null) as string | null,
        share_copies: Number(jsonified[0].share_copies ?? 0),
        visibility: (jsonified[0].visibility ?? null) as Visibility
    }

    return {
        ...myStackInfo,
        cards: Array.isArray(cards) ? cards as Card[] : null,
        folders: Array.isArray(folderList?.response) ? folderList.response as Folder[] : null,
    }
}

type CardType = 'basic' | 'choice' | 'truefalse'
// null: private or link only (depending on the share link). 'hidden': taken off Explore after reports.
type Visibility = 'public' | 'hidden' | null
type Card = {
    card_id: number
    question: string
    answer: string
    image?: string | null
    card_type?: CardType
    wrong_answers?: string[]
}

const CARD_TYPES: {id: CardType, label: string}[] = [
    {id: 'basic', label: 'Flashcard'},
    {id: 'choice', label: 'Multiple choice'},
    {id: 'truefalse', label: 'True or false'},
]
const MAX_WRONG = 5

type Folder = {folder_id: number, folder_name: string}

// Notable's pastels. border_color is kept for older screens that still read it.
const COLORS = [
    {name: 'Mint', bg: '#C8F0E4', border: '#5DBF9F'},
    {name: 'Sky', bg: '#C5E4F8', border: '#5BA8DC'},
    {name: 'Peach', bg: '#FFD4C8', border: '#E68A72'},
    {name: 'Lemon', bg: '#FFE9A8', border: '#E0B84A'},
    {name: 'Lilac', bg: '#E4DCF7', border: '#9C88D6'},
]

// Text boxes grow with their text. Browsers with field-sizing do it in CSS.
const growsInCss = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content')
function grow(element: HTMLTextAreaElement | null){
    if (!element || growsInCss) return
    element.style.height = 'auto'
    element.style.height = `${element.scrollHeight}px`
}

// "question - answer" per line. The first separator found on a line wins, so
// answers can still contain dashes or colons.
const SEPARATORS = ['\t', ' - ', ' – ', ' — ', ' = ', ': ']
export function parseCardList(text: string){
    const cards: {question: string, answer: string}[] = []
    let missingAnswer = 0
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim()
        if (!line) continue
        let question = line
        let answer = ''
        for (const separator of SEPARATORS) {
            const at = line.indexOf(separator)
            if (at > 0) {
                question = line.slice(0, at).trim()
                answer = line.slice(at + separator.length).trim()
                break
            }
        }
        if (!answer) missingAnswer += 1
        cards.push({question: question.slice(0, LIMITS.cardText), answer: answer.slice(0, LIMITS.cardText)})
    }
    return {cards, missingAnswer}
}

function cardIssue(card: Card){
    const question = (card.question ?? '').trim() !== '' || !!card.image
    const answer = (card.answer ?? '').trim() !== ''
    if (!question && !answer) return 'Empty card'
    if (!question) return card.card_type === 'truefalse' ? 'No statement yet' : 'No question yet'
    if (card.card_type === 'truefalse' && !['true', 'false'].includes(card.answer.trim().toLowerCase())) return 'Pick true or false'
    if (!answer) return card.card_type === 'choice' ? 'No correct answer yet' : 'No answer yet'
    if (card.card_type === 'choice' && !(card.wrong_answers ?? []).some(w => w.trim())) return 'Add a wrong answer'
    return null
}

export default function CreateStack(){
    const card_stack = useLoaderData<typeof loader>()
    type Stack = {
        stack_title : string,
        stack_description : string
        stack_id : number,
        user_id : any,
        bg_color: string,
        border_color: string,
        cover_image: string
    }

    const tagInputRef = useRef<HTMLInputElement>(null)
    const titleRef = useRef<HTMLInputElement>(null)

    const [myStack, setMyStack] = useState<Stack>(
        {
            stack_title : card_stack.stack_title,
            stack_description: card_stack.stack_description,
            stack_id: card_stack.stack_id,
            user_id: card_stack.user_id,
            bg_color: card_stack.bg_color,
            border_color: card_stack.border_color,
            cover_image: card_stack.cover_image
        }
    )

    const card = {
        card_id : 0,
        question: '',
        image: '',
        answer: ''
    }

    const [tags, setTags] = useState<string[]>(card_stack.tags);
    const [folders, setFolders] = useState<Folder[]>(card_stack.folders ?? [])
    const [folderId, setFolderId] = useState<number | null>(card_stack.folder_id)
    // The card nearest the top of the page, highlighted in the number rail.
    const mainRef = useRef<HTMLDivElement>(null)
    const [activeCard, setActiveCard] = useState(0)
    // One message at a time at the bottom of the screen: an undo offer or a problem.
    type Toast = {message: string, tone: 'info' | 'error', undo?: () => void}
    const [toast, setToast] = useState<Toast | null>(null)
    // After adding or moving a card, which control to focus once it renders.
    const [focusTarget, setFocusTarget] = useState<{card_id: number, selector: string, block: ScrollLogicalPosition} | null>(null)
    const [questions, setQuestions] = useState<Card[]>(card_stack.cards ?? [])
    const [cardsLoaded, setCardsLoaded] = useState(card_stack.cards !== null)
    const [selectedCard, setSelectedCard] = useState<number | null>(null)
    const [gleamCard, setGleamCard] = useState<number | null>(null)
    const [dragIndex, setDragIndex] = useState<number | null>(null)
    const [dropIndex, setDropIndex] = useState<number | null>(null)
    const [dialog, setDialog] = useState<'paste' | 'generate' | 'share' | null>(null)
    const [shareToken, setShareToken] = useState<string | null>(card_stack.share_token)
    const [visibility, setVisibility] = useState<Visibility>(card_stack.visibility)
    const isPublic = visibility === 'public' && Boolean(shareToken)
    const [searchParams, setSearchParams] = useSearchParams()
    const justCopied = searchParams.get('copied') === '1'
    const [openMenu, setOpenMenu] = useState<number | null>(null)

    const issues = questions
        .map((question, index) => ({index, issue: cardIssue(question)}))
        .filter((entry): entry is {index: number, issue: string} => entry.issue !== null)

    const questionCards = questions.map((question, index) => {
        const issue = cardIssue(question)
        const type: CardType = question.card_type ?? 'basic'
        const wrong = question.wrong_answers ?? []
        const isLast = index === questions.length - 1
        return(
            <motion.li
                layout
                key={question.card_id ?? index}
                initial={{opacity:0, y: 8}}
                animate={{opacity: 1, y: 0}}
                exit={{opacity: 0}}
                id={index.toString()}
                data-card-id={question.card_id}
                className={`ed-card${selectedCard === index ? " ed-card-chosen" : ""}${gleamCard === index ? " ed-card-gleam" : ""}${dragIndex === index ? " ed-card-dragging" : ""}${dropIndex === index && dragIndex !== index ? " ed-card-drop" : ""}`}
                onDragOver={(event) => {
                    if (dragIndex == null) return
                    event.preventDefault()
                    setDropIndex(index)
                }}
                onDrop={(event) => {
                    event.preventDefault()
                    moveCard(dragIndex, index)
                }}
                onDragLeave={() => {
                    setDropIndex((current) => current === index ? null : current)
                }}
            >
                <div className="ed-card-head">
                    <span className="ed-card-num">{index + 1}</span>
                    <label className="ed-card-type">
                        <span className="sr-only">Card {index + 1} type</span>
                        <i className={`bi ${type === 'choice' ? 'bi-ui-radios' : type === 'truefalse' ? 'bi-toggles' : 'bi-card-text'}`} aria-hidden="true"></i>
                        <select value={type} onChange={(e) => changeCardType(index, question, e.target.value as CardType)}>
                            {CARD_TYPES.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                        </select>
                        <i className="bi bi-chevron-down ed-card-type-chev" aria-hidden="true"></i>
                    </label>
                    {issue && <span className="ed-card-flag">{issue}</span>}
                    <div className="ed-card-tools">
                        {/* Dragging is a mouse extra; the ⋯ menu moves cards by touch and keyboard */}
                        <button
                            type="button"
                            className="ed-card-grip"
                            aria-hidden="true"
                            tabIndex={-1}
                            title="Drag to reorder"
                            draggable
                            onDragStart={(event) => {
                                setDragIndex(index)
                                event.dataTransfer.effectAllowed = "move"
                                event.dataTransfer.setData("text/plain", String(index))
                            }}
                            onDragEnd={() => {
                                setDragIndex(null)
                                setDropIndex(null)
                            }}
                        >
                            <i className="bi bi-grip-vertical"></i>
                        </button>
                        <Menu
                            open={openMenu === index}
                            onOpenChange={(open) => setOpenMenu(open ? index : null)}
                            label={`Card ${index + 1} actions`}
                            buttonClass="ed-card-menu-btn"
                        >
                            <button type="button" role="menuitem" disabled={index === 0}
                                onClick={() => { setOpenMenu(null); moveCard(index, index - 1, 'button') }}>
                                <i className="bi bi-arrow-up" aria-hidden="true"></i> Move up
                            </button>
                            <button type="button" role="menuitem" disabled={isLast}
                                onClick={() => { setOpenMenu(null); moveCard(index, index + 1, 'button') }}>
                                <i className="bi bi-arrow-down" aria-hidden="true"></i> Move down
                            </button>
                            <button type="button" role="menuitem" className="ed-menu-danger"
                                onClick={() => { setOpenMenu(null); deleteCard(index, question.card_id) }}>
                                <i className="bi bi-trash" aria-hidden="true"></i> Delete card
                            </button>
                        </Menu>
                    </div>
                </div>
                <div className="ed-sides">
                    <div className="ed-side ed-side-q">
                        <label className="ed-field">
                            <span className="ed-side-label">{type === 'truefalse' ? 'Statement' : 'Question'}</span>
                            <textarea
                                ref={grow}
                                rows={1}
                                placeholder={type === 'truefalse' ? 'Type a statement that is true or false' : 'Type the question'}
                                value={question.question ?? ''}
                                maxLength={LIMITS.cardText}
                                onChange={(e) => { grow(e.target); editCardField(index, question.card_id, 'question', e.target.value) }}
                            />
                        </label>
                        {question.image ?
                            <figure className="ed-photo">
                                <img src={question.image} alt="" />
                                <button
                                    type="button"
                                    className="ed-photo-remove"
                                    aria-label={`Remove the photo from card ${index + 1}`}
                                    onClick={() => removePhoto(index, question.card_id)}
                                >
                                    <i className="bi bi-x-lg" aria-hidden="true"></i>
                                </button>
                            </figure> :
                            <label className="ed-photo-add" title="Add a photo to the question">
                                <i className="bi bi-image" aria-hidden="true"></i>
                                <span>Photo</span>
                                <input
                                    type="file"
                                    accept="image/*"
                                    className="sr-only"
                                    aria-label={`Add a photo to card ${index + 1}`}
                                    onChange={(e) => {
                                        const file = e.target.files?.[0]
                                        if (file) addPhoto(index, question.card_id, file)
                                        e.target.value = ""
                                    }}
                                />
                            </label>}
                    </div>
                    <div className="ed-side ed-side-a">
                        {type === 'truefalse' ? <>
                            <span className="ed-side-label" id={`tf-${question.card_id}`}>This statement is</span>
                            <div className="ed-tf" role="radiogroup" aria-labelledby={`tf-${question.card_id}`}>
                                {['True', 'False'].map(value => {
                                    const on = question.answer?.trim().toLowerCase() === value.toLowerCase()
                                    return (
                                        <button key={value} type="button" role="radio" aria-checked={on}
                                            className={`ed-tf-option${on ? ' is-on' : ''}`}
                                            onClick={() => setCardAnswer(index, question.card_id, value)}>
                                            <i className={`bi ${value === 'True' ? 'bi-check-lg' : 'bi-x-lg'}`} aria-hidden="true"></i>
                                            {value}
                                        </button>
                                    )
                                })}
                            </div>
                        </> : <>
                        <label className="ed-field">
                            <span className="ed-side-label">{type === 'choice' ? 'Correct answer' : 'Answer'}</span>
                            <textarea
                                ref={grow}
                                rows={1}
                                placeholder="Type the answer"
                                value={question.answer ?? ''}
                                maxLength={LIMITS.cardText}
                                onChange={(e) => { grow(e.target); editCardField(index, question.card_id, 'answer', e.target.value) }}
                                onKeyDown={(e) => {
                                    // Tab out of the last answer starts the next card.
                                    if (e.key === 'Tab' && !e.shiftKey && isLast && type === 'basic') {
                                        e.preventDefault()
                                        addCard()
                                    }
                                }}
                            />
                        </label>
                        {type === 'choice' &&
                            <div className="ed-wrong" role="group" aria-label={`Card ${index + 1} wrong answers`}>
                                <span className="ed-side-label">Wrong answers</span>
                                {wrong.map((option, optionIndex) => (
                                    <div className="ed-wrong-row" key={optionIndex}>
                                        <input
                                            value={option}
                                            maxLength={500}
                                            placeholder={optionIndex === 0 ? 'A believable wrong answer' : 'Another wrong answer'}
                                            aria-label={`Wrong answer ${optionIndex + 1}`}
                                            onChange={(e) => editWrongAnswers(index, question.card_id, wrong.map((w, i) => i === optionIndex ? e.target.value : w))}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                    e.preventDefault()
                                                    if (wrong.length < MAX_WRONG) addWrongAnswer(index, question.card_id, wrong)
                                                }
                                            }}
                                        />
                                        <button type="button" aria-label={`Remove wrong answer ${optionIndex + 1}`}
                                            onClick={() => editWrongAnswers(index, question.card_id, wrong.filter((_, i) => i !== optionIndex), true)}>
                                            <i className="bi bi-x-lg" aria-hidden="true"></i>
                                        </button>
                                    </div>
                                ))}
                                {wrong.length < MAX_WRONG &&
                                    <button type="button" className="ed-wrong-add" onClick={() => addWrongAnswer(index, question.card_id, wrong)}>
                                        <i className="bi bi-plus-lg" aria-hidden="true"></i> Add a wrong answer
                                    </button>}
                            </div>}
                        </>}
                    </div>
                </div>
            </motion.li>
        )
    })

    const tagsElements = tags.map((tag, index) => {
        return(
            <span key={`${tag}-${index}`} className="ed-tag">
                {tag}
                <button
                    type="button"
                    aria-label={`Remove tag ${tag}`}
                    onClick={() => deleteTag(index)}
                >
                    <i className="bi bi-x-lg" aria-hidden="true"></i>
                </button>
            </span>
        )
    })


    async function editColor(bgColor:string, borderColor:string){
        setMyStack((prev) => ({...prev, bg_color: bgColor, border_color: borderColor, cover_image: ''}))
        await save('stack:look', 'edit_color', {stack_id: card_stack.stack_id, bg_color: bgColor, border_color : borderColor})
    }

    async function persistCover(cover_image:string){
        setMyStack((prev) => ({...prev, cover_image}))
        const response = await save('stack:look', 'edit_cover', {stack_id: card_stack.stack_id, cover_image})
        // Swap the local preview (a data URL) for the stored file's URL.
        const stored = response?.ok ? (await response.json()).value : null
        if (stored) setMyStack((prev) => prev.cover_image === cover_image ? {...prev, cover_image: stored} : prev)
    }

    async function addCoverPhoto(file: File){
        if (!checkPhoto(file)) return
        const previous = myStack.cover_image
        let cover_image: string
        try {
            cover_image = await compressImage(file)
        } catch {
            setToast({tone: 'error', message: "Couldn't read that photo. Try a different file."})
            return
        }
        try {
            await persistCover(cover_image)
        } finally {
            // Don't leave a preview of a cover that didn't save.
            if (failedSaves.current.has('stack:look')) {
                setMyStack(prev => prev.cover_image === cover_image ? {...prev, cover_image: previous} : prev)
                setToast({tone: 'error', message: `Cover not saved: ${failedSaves.current.get('stack:look')}`})
            }
        }
    }

    // Photos must be images the browser can read; very large files are refused
    // before we spend time shrinking them.
    const MAX_PHOTO_MB = 20
    function checkPhoto(file: File){
        if (!file.type.startsWith('image/')) {
            setToast({tone: 'error', message: `“${file.name}” isn't a photo. Choose a JPG, PNG, GIF or WebP image.`})
            return false
        }
        if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
            setToast({tone: 'error', message: `That photo is too big (over ${MAX_PHOTO_MB} MB). Choose a smaller one.`})
            return false
        }
        return true
    }

    async function addCard(){
        const response = await save('addcard', 'addcard', {stack_id : myStack.stack_id})
        if (!response?.ok) return

        const result = await response.json();
        const newCard = {...card, card_id: result.card_id}

        setQuestions(prev => [...prev , newCard])
        // Take the writer straight to the new card's question.
        setFocusTarget({card_id: result.card_id, selector: 'textarea', block: 'center'})
    }

    // Focus (and scroll to) a card's control once it has rendered.
    useEffect(() => {
        if (!focusTarget) return
        const cardElement = document.querySelector(`[data-card-id="${focusTarget.card_id}"]`)
        if (!cardElement) return
        const control = cardElement.querySelector<HTMLElement>(focusTarget.selector)
        control?.focus({preventScroll: true})
        cardElement.scrollIntoView({block: focusTarget.block, behavior: 'smooth'})
        setFocusTarget(null)
    }, [questions, focusTarget])

    // Messages without an undo fade after a while; undo offers last as long as
    // the delete is pending.
    useEffect(() => {
        if (!toast || toast.undo) return
        const timer = setTimeout(() => setToast(current => current === toast ? null : current), 7000)
        return () => clearTimeout(timer)
    }, [toast])

    // Debounced saves, one timer per key (e.g. "card:12:question"), so editing one
    // field never cancels the pending save of another. Anything still pending is
    // sent when the editor unmounts or the tab is closed.
    const pendingSaves = useRef(new Map<string, {timer: ReturnType<typeof setTimeout>, send: () => void}>())

    function postToApi(path:string, body:unknown, keepalive = false){
        return fetch(`${API_URL}/${path}`,
            {
                method: 'POST',
                headers: {
                    'Content-Type' : 'application/json'
                },
                body: JSON.stringify(body),
                // keepalive lets a save finish while the page unloads (bodies up to 64 KB).
                keepalive
            }
        )
    }

    // Save status shown in the header: "Saved", "Saving…", or what failed.
    // A failure stays visible until that same thing saves successfully.
    const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved')
    const [saveError, setSaveError] = useState('')
    const inFlight = useRef(0)
    const failedSaves = useRef(new Map<string, string>())

    function refreshSaveStatus(){
        const firstError = failedSaves.current.values().next().value
        if (firstError) {
            setSaveStatus('error')
            setSaveError(firstError)
        } else {
            setSaveStatus(inFlight.current > 0 || pendingSaves.current.size > 0 ? 'saving' : 'saved')
        }
    }

    async function errorMessage(response: Response){
        try {
            const body = await response.clone().json()
            if (typeof body?.detail === 'string') return body.detail
        } catch {}
        return `the server answered ${response.status}`
    }

    async function save(key:string, path:string, body:unknown, keepalive = false){
        inFlight.current += 1
        refreshSaveStatus()
        try {
            const response = await postToApi(path, body, keepalive)
            if (response.ok) failedSaves.current.delete(key)
            else failedSaves.current.set(key, await errorMessage(response))
            return response
        } catch {
            failedSaves.current.set(key, "couldn't reach the server")
            return null
        } finally {
            inFlight.current -= 1
            refreshSaveStatus()
        }
    }

    function scheduleSave(key:string, send: () => void, delay = 1000){
        const existing = pendingSaves.current.get(key)
        if (existing) clearTimeout(existing.timer)
        const timer = setTimeout(() => {
            pendingSaves.current.delete(key)
            send()
        }, delay)
        pendingSaves.current.set(key, {timer, send})
        refreshSaveStatus()
    }

    function cancelSaves(keyPrefix:string){
        for (const [key, pending] of pendingSaves.current) {
            if (key.startsWith(keyPrefix)) {
                clearTimeout(pending.timer)
                pendingSaves.current.delete(key)
            }
        }
        for (const key of [...failedSaves.current.keys()]) {
            if (key.startsWith(keyPrefix)) failedSaves.current.delete(key)
        }
        refreshSaveStatus()
    }

    function flushSaves(){
        commitPendingDelete()
        for (const pending of pendingSaves.current.values()) {
            clearTimeout(pending.timer)
            pending.send()
        }
        pendingSaves.current.clear()
    }

    useEffect(() => {
        window.addEventListener('pagehide', flushSaves)
        return () => {
            window.removeEventListener('pagehide', flushSaves)
            flushSaves()
        }
    }, [])

    function editCardField(index:number, card_id:number, field: 'question' | 'answer', value:string){
        setQuestions(prev => prev.map((card, cardIndex) => cardIndex === index ? {...card, [field]: value} : card))
        scheduleSave(`card:${card_id}:${field}`, () => {
            save(`card:${card_id}:${field}`, 'editcard', {card_id: card_id, type: field, value: value}, true)
        })
    }

    // Old answers kept while someone flips a card to true/false and back, so nothing is lost.
    const answersBeforeTrueFalse = useRef(new Map<number, string>())

    function changeCardType(index: number, card: Card, type: CardType){
        const patch: Partial<Card> = {card_type: type}
        if (type === 'truefalse' && !['true', 'false'].includes((card.answer ?? '').trim().toLowerCase())) {
            answersBeforeTrueFalse.current.set(card.card_id, card.answer ?? '')
            patch.answer = ''
        } else if (card.card_type === 'truefalse' && answersBeforeTrueFalse.current.has(card.card_id)) {
            patch.answer = answersBeforeTrueFalse.current.get(card.card_id) ?? ''
            answersBeforeTrueFalse.current.delete(card.card_id)
        }
        if (type === 'choice' && !(card.wrong_answers ?? []).length) {
            patch.wrong_answers = ['']
            setFocusTarget({card_id: card.card_id, selector: '.ed-wrong-row input', block: 'nearest'})
        }
        setQuestions(prev => prev.map((c, i) => i === index ? {...c, ...patch} : c))
        save(`card:${card.card_id}:card_type`, 'editcard', {card_id: card.card_id, type: 'card_type', value: type})
        if (patch.answer !== undefined) {
            save(`card:${card.card_id}:answer`, 'editcard', {card_id: card.card_id, type: 'answer', value: patch.answer})
        }
    }

    function setCardAnswer(index: number, card_id: number, value: string){
        setQuestions(prev => prev.map((c, i) => i === index ? {...c, answer: value} : c))
        save(`card:${card_id}:answer`, 'editcard', {card_id, type: 'answer', value})
    }

    function editWrongAnswers(index: number, card_id: number, list: string[], now = false){
        setQuestions(prev => prev.map((c, i) => i === index ? {...c, wrong_answers: list} : c))
        const send = () => save(`card:${card_id}:wrong`, 'editcard',
            {card_id, type: 'wrong_answers', value: list.map(w => w.trim()).filter(Boolean)}, true)
        if (now) send()
        else scheduleSave(`card:${card_id}:wrong`, send)
    }

    function addWrongAnswer(index: number, card_id: number, current: string[]){
        editWrongAnswers(index, card_id, [...current, ''])
        setFocusTarget({card_id, selector: '.ed-wrong-row:last-of-type input', block: 'nearest'})
    }

    function persistOrder(next: any[]){
        save('order', 'reordercards', {
            stack_id: myStack.stack_id,
            card_ids: next.map((card) => card.card_id)
        })
    }

    function moveCard(from:number | null, to:number, via: 'drag' | 'button' = 'drag'){
        if (from == null || from === to || to < 0 || to >= questions.length) {
            setDragIndex(null)
            setDropIndex(null)
            return
        }
        const movedId = questions[from].card_id
        setQuestions((prev) => {
            const next = [...prev]
            const [moved] = next.splice(from, 1)
            next.splice(to, 0, moved)
            persistOrder(next)
            return next
        })
        setDragIndex(null)
        setDropIndex(null)
        setSelectedCard(to)
        if (via === 'button') {
            // Keep focus on the moved card's menu so you can move it again.
            setFocusTarget({card_id: movedId, selector: '.ed-card-menu-btn', block: 'nearest'})
        }
    }

    async function persistCardField(card_id:number, type:string, value:string){
        return save(`card:${card_id}:${type}`, 'editcard', {card_id: card_id, type: type, value: value})
    }

    function compressImage(file: File){
        return new Promise<string>((resolve, reject) => {
            const image = new Image()
            const url = URL.createObjectURL(file)
            image.onload = () => {
                const max = 900
                const scale = Math.min(1, max / Math.max(image.width, image.height))
                const canvas = document.createElement("canvas")
                canvas.width = Math.max(1, Math.round(image.width * scale))
                canvas.height = Math.max(1, Math.round(image.height * scale))
                const context = canvas.getContext("2d")
                if (!context) {
                    URL.revokeObjectURL(url)
                    reject(new Error("Could not read photo"))
                    return
                }
                context.drawImage(image, 0, 0, canvas.width, canvas.height)
                URL.revokeObjectURL(url)
                resolve(canvas.toDataURL("image/jpeg", 0.72))
            }
            image.onerror = () => {
                URL.revokeObjectURL(url)
                reject(new Error("Could not read photo"))
            }
            image.src = url
        })
    }

    async function addPhoto(index:number, card_id:number, file: File){
        if (!checkPhoto(file)) return
        let image: string
        try {
            image = await compressImage(file)
        } catch {
            setToast({tone: 'error', message: "Couldn't read that photo. Try a different file."})
            return
        }
        setQuestions(prev => prev.map((card) => card.card_id === card_id ? {...card, image} : card))
        const response = await persistCardField(card_id, "image", image)
        if (!response?.ok) {
            // Don't leave a preview of a photo that didn't save.
            setQuestions(prev => prev.map((card) =>
                card.card_id === card_id && card.image === image ? {...card, image: ''} : card))
            setToast({tone: 'error', message: `Photo not saved: ${failedSaves.current.get(`card:${card_id}:image`) ?? 'please try again'}`})
            return
        }
        // Swap the local preview (a data URL) for the stored file's URL.
        const stored = (await response.json().catch(() => null))?.value
        if (stored) {
            setQuestions(prev => prev.map((card) =>
                card.card_id === card_id && card.image === image ? {...card, image: stored} : card))
        }
    }

    async function removePhoto(index:number, card_id:number){
        setQuestions(prev => prev.map((card, cardIndex) => cardIndex === index ? {...card, image: ""} : card))
        await persistCardField(card_id, "image", "")
    }

    // Deleting a card hides it at once but waits a few seconds before telling the
    // server, so "Undo" can bring it back. Leaving the page sends it right away.
    const UNDO_SECONDS = 6
    const pendingDelete = useRef<{card_id: number, timer: ReturnType<typeof setTimeout>, commit: () => void} | null>(null)

    function commitPendingDelete(){
        const pending = pendingDelete.current
        if (!pending) return
        clearTimeout(pending.timer)
        pending.commit()
    }

    function deleteCard(index:number, card_id:number){
        commitPendingDelete()
        const removed = questions[index]
        setQuestions(prev => prev.filter(question => question.card_id !== card_id))
        setSelectedCard(null)

        const commit = () => {
            pendingDelete.current = null
            setToast(current => current?.undo ? null : current)
            cancelSaves(`card:${card_id}:`)
            save(`card:${card_id}:delete`, 'deletecard', {card_id: card_id}, true)
        }
        pendingDelete.current = {card_id, commit, timer: setTimeout(commit, UNDO_SECONDS * 1000)}
        setToast({
            tone: 'info',
            message: `Card ${index + 1} deleted.`,
            undo: () => {
                const pending = pendingDelete.current
                if (!pending || pending.card_id !== card_id) return
                clearTimeout(pending.timer)
                pendingDelete.current = null
                setQuestions(prev => {
                    const next = [...prev]
                    next.splice(Math.min(index, next.length), 0, removed)
                    persistOrder(next)
                    return next
                })
                setToast(null)
                setFocusTarget({card_id, selector: 'textarea', block: 'center'})
            }
        })
    }

    // Tags save as a whole list whenever one is added or removed.
    function saveTags(next: string[]){
        setTags(next)
        save('tags', 'edittags', {stack_id: myStack.stack_id, tags: next})
    }

    function enterTag(value:string){
        const tag = value.split(/\s+/).join(' ').trim()
        if (tag === '') return
        if (tags.some(existing => existing.toLowerCase() === tag.toLowerCase())) {
            setToast({tone: 'info', message: `“${tag}” is already a tag.`})
        } else if (tags.length >= LIMITS.tags) {
            setToast({tone: 'error', message: `A stack can have up to ${LIMITS.tags} tags.`})
            return
        } else {
            saveTags([...tags, tag])
        }
        if (tagInputRef.current) tagInputRef.current.value = ''
    }

    function deleteTag(id:number){
        saveTags(tags.filter((_, index) => index != id))
        tagInputRef.current?.focus()
    }

    function scrollToCard(id:number){
        const element = document.getElementById(id.toString())
        if(!element) return;
        element.scrollIntoView({behavior: 'smooth', block: 'start'})
        setSelectedCard(id)
        setGleamCard(null)
        requestAnimationFrame(() => setGleamCard(id))
        window.setTimeout(() => {
            setGleamCard((current) => current === id ? null : current)
        }, 1900)
    }

    // Follow the scroll so the rail shows which card you're on.
    useEffect(() => {
        const main = mainRef.current
        if (!main) return
        let frame = 0
        const update = () => {
            cancelAnimationFrame(frame)
            frame = requestAnimationFrame(() => {
                const cards = main.querySelectorAll<HTMLElement>('[data-card-id]')
                // The first card that is still mostly on screen at the top.
                const top = main.getBoundingClientRect().top + 60
                const current = [...cards].findIndex(card => card.getBoundingClientRect().bottom > top)
                setActiveCard(Math.max(current, 0))
            })
        }
        update()
        main.addEventListener('scroll', update, {passive: true})
        return () => {
            main.removeEventListener('scroll', update)
            cancelAnimationFrame(frame)
        }
    }, [questions.length])

    // --------------------USE EFFECTS--------------------------------
    // ===============================================================

    // let timeout;
    // useEffect(() => {
    //     clearTimeout(timeout)

    //     setTimeout(() => {
    //         //commit state changes to database
    //     }, 5000)
    // }, [questions])

    // Save title/description only when they differ from what's stored. Colour and
    // cover changes save themselves, so they don't trigger this.
    const lastSavedStack = useRef({title: card_stack.stack_title, description: card_stack.stack_description})

    useEffect(() => {
        const title = myStack.stack_title
        const description = myStack.stack_description
        if (title === lastSavedStack.current.title && description === lastSavedStack.current.description) {
            cancelSaves('stack')
            return
        }
        scheduleSave('stack', () => {
            save('stack', 'editstack', {stack_id: myStack.stack_id, title: title, description: description}, true)
                .then((response) => {
                    if (response?.ok) lastSavedStack.current = {title, description}
                })
        }, 1500)
    }, [myStack.stack_title, myStack.stack_description])

    // Cards, if the loader couldn't get them.
    useEffect(() => {
        if (card_stack.cards !== null) return
        async function getCards(){
            try {
                const response = await fetch(`${API_URL}/getcards`,
                    {
                        method: 'POST',
                        headers: {
                            'Content-Type' : 'application/json'
                        },
                        body: JSON.stringify({stack_id : myStack.stack_id})
                    }
                )
                const cards = await response.json()
                if (Array.isArray(cards)) setQuestions(cards)
            } finally {
                setCardsLoaded(true)
            }
        }

        getCards()
    }, [])

    // Folders for the folder picker, if the loader couldn't get them.
    useEffect(() => {
        if (card_stack.folders !== null) return
        fetch(`${API_URL}/getfolders`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'})
            .then(response => response.ok ? response.json() : null)
            .then(result => { if (Array.isArray(result?.response)) setFolders(result.response) })
            .catch(() => {})
    }, [])

    // A brand-new stack starts with the cursor in its name.
    useEffect(() => {
        if (!card_stack.stack_title) titleRef.current?.focus()
    }, [])

    // Ctrl/Cmd + Enter adds a card from anywhere on the page.
    const addCardRef = useRef(addCard)
    addCardRef.current = addCard
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !document.querySelector('dialog[open]')) {
                event.preventDefault()
                addCardRef.current()
            }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
    }, [])

    async function chooseFolder(next: number | null){
        const previous = folderId
        setFolderId(next)
        const response = await save('folder', 'movestack', {stack_id: myStack.stack_id, folder_id: next})
        if (!response?.ok) {
            setFolderId(previous)
            setToast({tone: 'error', message: `Folder not changed: ${failedSaves.current.get('folder') ?? 'please try again'}`})
        }
    }

    // Adds several finished cards at once (a pasted list or AI cards).
    async function addCards(cards: {question: string, answer: string, card_type?: CardType, wrong_answers?: string[]}[]){
        const response = await save('addcards', 'add_multiple_cards', {stack_id: myStack.stack_id, cards})
        if (!response?.ok) throw new Error(failedSaves.current.get('addcards') ?? "Couldn't add those cards.")
        const result = await response.json()
        const created: Card[] = result.cards ?? []
        setQuestions(prev => [...prev, ...created])
        if (created[0]) setFocusTarget({card_id: created[0].card_id, selector: '.ed-card-num', block: 'start'})
        setToast({tone: 'info', message: `Added ${created.length} ${created.length === 1 ? 'card' : 'cards'}.`})
    }

    async function generateCards(topic: string){
        const response = await fetch(`${API_URL}/api/ai`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({prompt: topic})
        })
        const result = await response.json().catch(() => null)
        if (!response.ok) throw new Error(typeof result?.detail === 'string' ? result.detail : "Couldn't generate cards. Please try again.")
        const cards = (result.response.cards as {question: unknown, answer: unknown, card_type?: unknown, wrong_answers?: unknown}[])
            .slice(0, LIMITS.bulkCards)
            .map(card => ({
                question: String(card.question ?? '').slice(0, LIMITS.cardText),
                answer: String(card.answer ?? '').slice(0, LIMITS.cardText),
                card_type: (card.card_type === 'choice' || card.card_type === 'truefalse' ? card.card_type : 'basic') as CardType,
                wrong_answers: Array.isArray(card.wrong_answers) ? card.wrong_answers.map(String) : [],
            }))
        // An unnamed stack takes the AI's title and description.
        if (!myStack.stack_title.trim()) {
            setMyStack(prev => ({
                ...prev,
                stack_title: String(result.response.stackTitle ?? topic).slice(0, LIMITS.title),
                stack_description: prev.stack_description || String(result.response.stackDescription ?? '').slice(0, LIMITS.description)
            }))
        }
        await addCards(cards)
    }

    const folderName = folders.find(folder => folder.folder_id === folderId)?.folder_name
    const deckColor = myStack.bg_color || '#C5E4F8'
    const colorName = myStack.cover_image ? 'Photo' : COLORS.find(color => color.bg.toLowerCase() === deckColor.toLowerCase())?.name ?? 'Colour'
    const hasCards = questions.length > 0
    const savedLabel = saveStatus === 'error' ? `Not saved: ${saveError}` : saveStatus === 'saving' ? 'Saving…' : 'Saved'
    const [colorOpen, setColorOpen] = useState(false)
    const [folderOpen, setFolderOpen] = useState(false)

    return(
        <div className="ed" style={{'--deck': deckColor} as React.CSSProperties}>
            <div className="ed-scroll" ref={mainRef}>
                <header className="ed-hero">
                    <div className="ed-hero-inner">
                        <div className="ed-hero-top">
                            <Link to="/main/mystack" className="ed-back">
                                <i className="bi bi-arrow-left" aria-hidden="true"></i>
                                My stacks
                            </Link>
                            <p role="status" className="ed-saved" data-state={saveStatus}>
                                <i className={`bi ${saveStatus === 'error' ? 'bi-exclamation-circle' : saveStatus === 'saving' ? 'bi-arrow-repeat' : 'bi-check2'}`} aria-hidden="true"></i>
                                {savedLabel}
                                <span aria-hidden="true">·</span>
                                {questions.length} {questions.length === 1 ? 'card' : 'cards'}
                            </p>
                        </div>

                        {justCopied &&
                            <div className="ed-copied" role="status">
                                <i className="bi bi-check2-circle" aria-hidden="true"></i>
                                <span>Saved to your stacks. This copy is yours: change anything, the original won't be affected.</span>
                                <button type="button" aria-label="Dismiss" onClick={() => setSearchParams({}, {replace: true})}>
                                    <i className="bi bi-x-lg" aria-hidden="true"></i>
                                </button>
                            </div>}

                        <div className="ed-hero-main">
                            <div className="ed-deck" aria-hidden="true">
                                <span className="ed-deck-back ed-deck-back-2"></span>
                                <span className="ed-deck-back ed-deck-back-1"></span>
                                <span
                                    className="ed-deck-front"
                                    style={myStack.cover_image ? {backgroundImage: `url(${myStack.cover_image})`} : undefined}
                                ></span>
                                <svg className="ed-spark ed-spark-a" viewBox="0 0 24 24"><path d={SPARKLE} /></svg>
                                <svg className="ed-spark ed-spark-b" viewBox="0 0 24 24"><path d={SPARKLE} /></svg>
                            </div>
                            <div className="ed-hero-text">
                                <label className="sr-only" htmlFor="editor-title">Stack name</label>
                                <input
                                    ref={titleRef}
                                    id="editor-title"
                                    className="ed-title"
                                    value={myStack.stack_title}
                                    type="text"
                                    placeholder="Name your stack"
                                    maxLength={LIMITS.title}
                                    onChange={(e) => setMyStack( prev => ({...prev, stack_title : e.target.value }))}
                                />
                                <label className="sr-only" htmlFor="editor-description">Description</label>
                                <input
                                    id="editor-description"
                                    className="ed-desc"
                                    value={myStack.stack_description}
                                    onChange={(e) => setMyStack( prev => ({...prev, stack_description : e.target.value }))}
                                    type="text"
                                    placeholder="Add a short description"
                                    maxLength={LIMITS.description}
                                />
                            </div>
                            <div className="ed-hero-actions">
                                <button type="button" className={`ed-share${isPublic ? ' is-public' : ''}`} onClick={() => setDialog('share')}
                                    aria-label={isPublic ? 'On Explore. Change who can see it' : shareToken ? 'Sharing is on. Change who can see it' : 'Share this stack'}>
                                    <i className={`bi ${isPublic ? 'bi-globe2' : shareToken ? 'bi-link-45deg' : 'bi-share'}`} aria-hidden="true"></i>
                                    {isPublic ? 'Public' : shareToken ? 'Shared' : 'Share'}
                                </button>
                                {hasCards
                                    ? <Link className="ed-study" to={`/main/quiz/${myStack.stack_id}`}>
                                        Study
                                        <span className="ed-chip" aria-hidden="true"><i className="bi bi-arrow-right"></i></span>
                                      </Link>
                                    : <span className="ed-study" aria-disabled="true" title="Add a card first">
                                        Study
                                        <span className="ed-chip" aria-hidden="true"><i className="bi bi-arrow-right"></i></span>
                                      </span>}
                            </div>
                        </div>

                        {/* Stack settings, each tucked into a small popover */}
                        <div className="ed-settings">
                            <Menu
                                open={colorOpen}
                                onOpenChange={setColorOpen}
                                label="Cover colour"
                                buttonClass="ed-setting"
                                trigger={<>
                                    <span className="ed-setting-dot" style={myStack.cover_image
                                        ? {backgroundImage: `url(${myStack.cover_image})`}
                                        : {background: deckColor}}></span>
                                    {colorName}
                                    <i className="bi bi-chevron-down" aria-hidden="true"></i>
                                </>}
                            >
                                <div className="ed-swatches" role="group" aria-label="Colours">
                                    {COLORS.map(color => {
                                        const selected = !myStack.cover_image && deckColor.toLowerCase() === color.bg.toLowerCase()
                                        return (
                                            <button
                                                type="button"
                                                key={color.bg}
                                                className="ed-swatch"
                                                style={{background: color.bg}}
                                                aria-label={color.name}
                                                aria-pressed={selected}
                                                title={color.name}
                                                onClick={() => { editColor(color.bg, color.border); setColorOpen(false) }}
                                            >
                                                {selected && <i className="bi bi-check-lg" aria-hidden="true"></i>}
                                            </button>
                                        )
                                    })}
                                </div>
                                <label className="ed-menu-file" role="menuitem">
                                    <i className="bi bi-image" aria-hidden="true"></i>
                                    {myStack.cover_image ? 'Change cover photo' : 'Use a photo'}
                                    <input
                                        type="file"
                                        accept="image/*"
                                        className="sr-only"
                                        onChange={(e) => {
                                            const file = e.target.files?.[0]
                                            if (file) addCoverPhoto(file)
                                            e.target.value = ""
                                            setColorOpen(false)
                                        }}
                                    />
                                </label>
                                {myStack.cover_image &&
                                    <button type="button" role="menuitem" onClick={() => { editColor(deckColor, myStack.border_color); setColorOpen(false) }}>
                                        <i className="bi bi-x-circle" aria-hidden="true"></i> Remove photo
                                    </button>}
                            </Menu>

                            <Menu
                                open={folderOpen}
                                onOpenChange={setFolderOpen}
                                label="Folder"
                                buttonClass="ed-setting"
                                trigger={<>
                                    <i className={`bi ${folderId ? 'bi-folder2' : 'bi-folder2-open'}`} aria-hidden="true"></i>
                                    {folderName ?? 'No folder'}
                                    <i className="bi bi-chevron-down" aria-hidden="true"></i>
                                </>}
                            >
                                <button type="button" role="menuitemradio" aria-checked={folderId === null}
                                    onClick={() => { setFolderOpen(false); if (folderId !== null) chooseFolder(null) }}>
                                    <i className="bi bi-inbox" aria-hidden="true"></i> No folder
                                    {folderId === null && <i className="bi bi-check-lg ed-menu-check" aria-hidden="true"></i>}
                                </button>
                                {folders.map(folder => (
                                    <button key={folder.folder_id} type="button" role="menuitemradio" aria-checked={folderId === folder.folder_id}
                                        onClick={() => { setFolderOpen(false); if (folderId !== folder.folder_id) chooseFolder(folder.folder_id) }}>
                                        <i className="bi bi-folder2" aria-hidden="true"></i> {folder.folder_name}
                                        {folderId === folder.folder_id && <i className="bi bi-check-lg ed-menu-check" aria-hidden="true"></i>}
                                    </button>
                                ))}
                                {folders.length === 0 &&
                                    <p className="ed-menu-note">Make folders from My stacks.</p>}
                            </Menu>

                            <div className="ed-tags">
                                {tagsElements}
                                {tags.length < LIMITS.tags &&
                                    <label className="ed-tag-add">
                                        <i className="bi bi-tag" aria-hidden="true"></i>
                                        <span className="sr-only">Add a tag (press Enter)</span>
                                        <input
                                            ref={tagInputRef}
                                            maxLength={LIMITS.tagLength}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' || e.key === ',') {
                                                    e.preventDefault()
                                                    enterTag((e.target as HTMLInputElement).value)
                                                }
                                            }}
                                            placeholder="Add a tag"
                                        />
                                    </label>}
                            </div>
                        </div>
                    </div>
                    <div className="ed-wave" aria-hidden="true"></div>
                </header>

                <main className="ed-body">
                    {cardsLoaded && !hasCards &&
                        <section className="ed-empty" aria-labelledby="ed-empty-title">
                            <h2 id="ed-empty-title">How do you want to add cards?</h2>
                            <p>You can mix and match later.</p>
                            <div className="ed-empty-options">
                                <button type="button" className="ed-option ed-option-main" onClick={() => setDialog('generate')}>
                                    <span className="ed-option-icon" aria-hidden="true"><i className="bi bi-stars"></i></span>
                                    <b>Generate with AI</b>
                                    <span>Give a topic, get a full stack</span>
                                </button>
                                <button type="button" className="ed-option" onClick={() => setDialog('paste')}>
                                    <span className="ed-option-icon" aria-hidden="true"><i className="bi bi-clipboard"></i></span>
                                    <b>Paste a list</b>
                                    <span>One “question - answer” per line</span>
                                </button>
                                <button type="button" className="ed-option" onClick={addCard}>
                                    <span className="ed-option-icon" aria-hidden="true"><i className="bi bi-pencil"></i></span>
                                    <b>Start typing</b>
                                    <span>Write cards one by one</span>
                                </button>
                            </div>
                        </section>}

                    {hasCards && <>
                        <div className="ed-bar">
                            <h2 id="editor-cards-heading">
                                Cards <span className="ed-count">{questions.length}</span>
                            </h2>
                            {issues.length > 0 &&
                                <button
                                    type="button"
                                    className="ed-issues"
                                    title="Jump to the next card that needs work"
                                    onClick={() => {
                                        const next = issues.find(entry => entry.index > (selectedCard ?? -1)) ?? issues[0]
                                        scrollToCard(next.index)
                                    }}>
                                    <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
                                    {issues.length} {issues.length === 1 ? 'card needs' : 'cards need'} work
                                </button>}
                            <label className="ed-jump">
                                <span className="sr-only">Jump to a card</span>
                                <select
                                    value=""
                                    onChange={(e) => { if (e.target.value !== '') scrollToCard(Number(e.target.value)) }}>
                                    <option value="">Jump to…</option>
                                    {questions.map((question, index) => (
                                        <option key={question.card_id} value={index}>
                                            {index + 1}. {(question.question || 'Untitled card').slice(0, 40)}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        </div>

                        <div className="ed-cards">
                            <nav className="ed-rail" aria-label="Jump to a card">
                                <ol>
                                    {questions.map((question, index) => (
                                        <li key={question.card_id ?? index}>
                                            <button
                                                type="button"
                                                aria-label={`Card ${index + 1}`}
                                                aria-current={activeCard === index ? 'location' : undefined}
                                                data-issue={cardIssue(question) ? true : undefined}
                                                onClick={() => scrollToCard(index)}
                                            >
                                                {index + 1}
                                            </button>
                                        </li>
                                    ))}
                                </ol>
                            </nav>
                            <ol className="ed-deck-list" aria-labelledby="editor-cards-heading">
                                <AnimatePresence initial={false}>
                                    {questionCards}
                                </AnimatePresence>
                            </ol>
                        </div>

                        {/* Always within reach: add one, or add many */}
                        <div className="ed-addbar">
                            <button type="button" className="ed-add" onClick={addCard}>
                                <i className="bi bi-plus-lg" aria-hidden="true"></i>
                                Add card
                                <kbd aria-hidden="true">Ctrl ↵</kbd>
                            </button>
                            <button type="button" className="ed-add-alt" onClick={() => setDialog('paste')}>
                                <i className="bi bi-clipboard" aria-hidden="true"></i>
                                <span>Paste a list</span>
                            </button>
                            <button type="button" className="ed-add-alt" onClick={() => setDialog('generate')}>
                                <i className="bi bi-stars" aria-hidden="true"></i>
                                <span>Generate</span>
                            </button>
                        </div>
                    </>}
                </main>
            </div>

            {dialog === 'share' &&
                <ShareDialog
                    stackId={myStack.stack_id}
                    token={shareToken}
                    visibility={visibility}
                    copies={card_stack.share_copies}
                    checks={{
                        title: Boolean(myStack.stack_title.trim()),
                        cards: questions.length,
                        tags: tags.length,
                    }}
                    onChange={(token, next) => { setShareToken(token); setVisibility(next) }}
                    onClose={() => setDialog(null)}
                />}
            {dialog === 'paste' &&
                <PasteDialog onClose={() => setDialog(null)} onAdd={addCards} />}
            {dialog === 'generate' &&
                <GenerateDialog
                    initialTopic={myStack.stack_title}
                    onClose={() => setDialog(null)}
                    onGenerate={generateCards}
                />}

            <div className="editor-toast-region" aria-live={toast?.tone === 'error' ? 'assertive' : 'polite'}>
                {toast &&
                    <div className={`editor-toast${toast.tone === 'error' ? ' editor-toast-error' : ''}`} role={toast.tone === 'error' ? 'alert' : 'status'}>
                        {toast.tone === 'error' && <i className="bi bi-exclamation-circle" aria-hidden="true"></i>}
                        <span>{toast.message}</span>
                        {toast.undo &&
                            <button type="button" onClick={toast.undo}>Undo</button>}
                        <button type="button" className="editor-toast-close" aria-label="Dismiss" onClick={() => setToast(null)}>
                            <i className="bi bi-x-lg" aria-hidden="true"></i>
                        </button>
                    </div>}
            </div>
        </div>
    )
}

// A button that opens a small popover menu. Closes on Escape or a click outside.
function Menu({open, onOpenChange, label, buttonClass, trigger, children}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    label: string
    buttonClass: string
    trigger?: ReactNode
    children: ReactNode
}) {
    const buttonRef = useRef<HTMLButtonElement>(null)
    const menuRef = useRef<HTMLDivElement>(null)
    useEffect(() => {
        if (!open) return
        menuRef.current?.querySelector<HTMLElement>('button:not(:disabled), input, [role="menuitem"]')?.focus()
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.preventDefault()
                onOpenChange(false)
                buttonRef.current?.focus()
            }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
    }, [open])
    return (
        <div className="ed-menu-wrap">
            <button
                ref={buttonRef}
                type="button"
                className={buttonClass}
                aria-label={trigger ? `${label}: change` : label}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => onOpenChange(!open)}
            >
                {trigger ?? <i className="bi bi-three-dots" aria-hidden="true"></i>}
            </button>
            {open && <>
                <div className="ed-menu-mask" onClick={() => onOpenChange(false)}></div>
                <div ref={menuRef} className="ed-menu" role="menu" aria-label={label}>
                    {children}
                </div>
            </>}
        </div>
    )
}

// A modal for the bigger "add many cards" jobs.
function EditorDialog({title, onClose, children, footer, busy}: {
    title: string
    onClose: () => void
    children: ReactNode
    footer: ReactNode
    busy?: boolean
}) {
    const ref = useRef<HTMLDialogElement>(null)
    const titleId = useId()
    useEffect(() => {
        const dialog = ref.current
        if (dialog && !dialog.open) dialog.showModal()
        // Opening moves focus to the first button (Close); start in the text field instead.
        dialog?.querySelector<HTMLElement>('textarea, input:not([type="file"])')?.focus()
    }, [])
    return (
        <dialog
            ref={ref}
            className="ed-dialog"
            aria-labelledby={titleId}
            aria-busy={busy || undefined}
            onCancel={(e) => { e.preventDefault(); if (!busy) onClose() }}
            onClick={(e) => { if (e.target === ref.current && !busy) onClose() }}
        >
            <div className="ed-dialog-head">
                <h2 id={titleId}>{title}</h2>
                <button type="button" className="ed-dialog-close" aria-label="Close" onClick={onClose} disabled={busy}>
                    <i className="bi bi-x-lg" aria-hidden="true"></i>
                </button>
            </div>
            {children}
            <div className="ed-dialog-foot">{footer}</div>
        </dialog>
    )
}

const PUBLISH_MIN_CARDS = 5

function ShareDialog({stackId, token, visibility, copies, checks, onChange, onClose}: {
    stackId: number
    token: string | null
    visibility: Visibility
    copies: number
    checks: {title: boolean, cards: number, tags: number}
    onChange: (token: string | null, visibility: Visibility) => void
    onClose: () => void
}) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [copied, setCopied] = useState(false)
    const [confirmNew, setConfirmNew] = useState(false)
    const link = token ? `${window.location.origin}/s/${token}` : ''
    const hidden = visibility === 'hidden'
    const level: 'private' | 'link' | 'public' = !token ? 'private' : visibility === 'public' ? 'public' : 'link'
    const requirements = [
        {ok: checks.title, label: 'A title'},
        {ok: checks.cards >= PUBLISH_MIN_CARDS, label: `At least ${PUBLISH_MIN_CARDS} cards (${checks.cards} so far)`},
        {ok: checks.tags > 0, label: 'A topic tag, like Biology or Spanish'},
    ]
    const canPublish = !hidden && requirements.every(item => item.ok)

    async function call(path: string, body: object): Promise<{share_token: string | null, visibility?: Visibility} | null> {
        setBusy(true)
        setError(null)
        setCopied(false)
        setConfirmNew(false)
        try {
            const response = await fetch(`${API_URL}${path}`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(body),
            })
            const reply = await response.json().catch(() => null)
            if (!response.ok) {
                setError(typeof reply?.detail === 'string' ? reply.detail : "That didn't work. Try again.")
                return null
            }
            return reply
        } catch {
            setError("We couldn't reach Notable. Check your connection and try again.")
            return null
        } finally {
            setBusy(false)
        }
    }

    async function choose(next: 'private' | 'link' | 'public') {
        if (next === level || busy) return
        if (next === 'public') {
            const reply = await call('/publishstack', {stack_id: stackId, public: true})
            if (reply) onChange(reply.share_token, 'public')
        } else if (next === 'link') {
            if (level === 'public') {
                const reply = await call('/publishstack', {stack_id: stackId, public: false})
                if (reply) onChange(reply.share_token, null)
            } else {
                const reply = await call('/sharestack', {stack_id: stackId, mode: 'on'})
                if (reply) onChange(reply.share_token, visibility)
            }
        } else {
            const reply = await call('/sharestack', {stack_id: stackId, mode: 'off'})
            if (reply) onChange(null, hidden ? 'hidden' : null)
        }
    }

    async function renew() {
        const reply = await call('/sharestack', {stack_id: stackId, mode: 'new'})
        if (reply) onChange(reply.share_token, visibility)
    }

    async function copyLink() {
        try {
            await navigator.clipboard.writeText(link)
            setCopied(true)
        } catch {
            document.querySelector<HTMLInputElement>('.ed-share-link input')?.select()
        }
    }

    const levels = [
        {id: 'private' as const, icon: 'bi-lock', title: 'Private', body: 'Only you can see it.'},
        {id: 'link' as const, icon: 'bi-link-45deg', title: 'Anyone with the link', body: 'People you send the link to can view it and save a copy.'},
        {id: 'public' as const, icon: 'bi-globe2', title: 'Public on Explore', body: hidden
            ? 'Taken off Explore after people reported it. You can still share it by link.'
            : 'Anyone can find it on Explore, search it, and save a copy.'},
    ]

    return (
        <EditorDialog
            title="Who can see this stack?"
            onClose={onClose}
            busy={busy}
            footer={<>
                <span className="ed-share-saved">{copies === 0 ? '' : `Saved to ${copies} ${copies === 1 ? 'library' : 'libraries'}`}</span>
                <button type="button" className="ed-dialog-primary" onClick={onClose} disabled={busy}>Done</button>
            </>}
        >
            <div className="ed-share-levels" role="radiogroup" aria-label="Who can see this stack">
                {levels.map(option => {
                    const locked = option.id === 'public' && level !== 'public' && !canPublish
                    return (
                        <button
                            key={option.id}
                            type="button"
                            role="radio"
                            aria-checked={level === option.id}
                            className={`ed-share-level ed-share-level-${option.id}${level === option.id ? ' is-on' : ''}${locked ? ' is-locked' : ''}`}
                            onClick={() => !locked && choose(option.id)}
                            aria-disabled={locked || undefined}
                            disabled={busy}
                        >
                            <span className="ed-share-level-icon" aria-hidden="true"><i className={`bi ${option.icon}`}></i></span>
                            <span className="ed-share-level-text">
                                <strong>{option.title}</strong>
                                <span>{option.body}</span>
                            </span>
                            <span className="ed-share-level-dot" aria-hidden="true"></span>
                        </button>
                    )
                })}
            </div>

            {level !== 'public' && !hidden && !canPublish &&
                <div className="ed-share-needs">
                    <p>To go on Explore, your stack needs:</p>
                    <ul>
                        {requirements.map(item =>
                            <li key={item.label} className={item.ok ? 'is-ok' : ''}>
                                <i className={`bi ${item.ok ? 'bi-check-circle-fill' : 'bi-circle'}`} aria-hidden="true"></i>
                                {item.label}
                            </li>)}
                    </ul>
                </div>}

            {token && <>
                <div className="ed-share-link">
                    <label className="sr-only" htmlFor="share-link">Share link</label>
                    <input id="share-link" readOnly value={link} onFocus={(e) => e.target.select()} />
                    <button type="button" className="ed-share-copy" onClick={copyLink} disabled={busy}>
                        <i className={`bi ${copied ? 'bi-check-lg' : 'bi-clipboard'}`} aria-hidden="true"></i>
                        {copied ? 'Copied' : 'Copy'}
                    </button>
                </div>
                <p className="ed-share-meta" aria-live="polite">
                    {copied ? 'Link copied. Paste it anywhere to share.' :
                        level === 'public' ? <>It's live on <Link to="/explore" target="_blank">Explore</Link>. Edits you make show up straight away.</> :
                        'Edits you make show up on the link straight away.'}
                </p>
                {confirmNew
                    ? <div className="ed-share-confirm" role="group" aria-label="Make a new link">
                        <span>The old link will stop working. People who already saved a copy keep it.</span>
                        <button type="button" onClick={renew} disabled={busy}>Make new link</button>
                        <button type="button" onClick={() => setConfirmNew(false)} disabled={busy}>Cancel</button>
                      </div>
                    : <button type="button" className="ed-share-renew" onClick={() => setConfirmNew(true)} disabled={busy}>
                        <i className="bi bi-arrow-repeat" aria-hidden="true"></i> Make a new link
                      </button>}
            </>}
            {error && <p className="ed-dialog-error" role="alert">{error}</p>}
        </EditorDialog>
    )
}

function PasteDialog({onClose, onAdd}: {
    onClose: () => void
    onAdd: (cards: {question: string, answer: string}[]) => Promise<void>
}) {
    const [text, setText] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    // Cards read from an imported file (Quizlet, Anki, CSV). While set, they replace the typed list.
    const [imported, setImported] = useState<{name: string, cards: {question: string, answer: string}[], skipped: number} | null>(null)
    const fileInput = useRef<HTMLInputElement>(null)
    const typed = parseCardList(text)
    const cards = imported ? imported.cards : typed.cards
    const missingAnswer = imported ? 0 : typed.missingAnswer
    const tooMany = cards.length > LIMITS.bulkCards

    async function importFile(event: React.ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        setError(null)
        if (file.size > 5 * 1024 * 1024) {
            setError('That file is over 5 MB. Split it into smaller files.')
            return
        }
        if (!/\.(csv|tsv|txt)$/i.test(file.name)) {
            setError('Use a .csv, .tsv or .txt file. In Quizlet choose Export; in Anki choose Notes in Plain Text.')
            return
        }
        const {parseCardFile} = await import('../cardImport')
        const result = parseCardFile(await file.text(), file.name, LIMITS.cardText)
        if (result.cards.length === 0) {
            setError('We couldn’t find any cards in that file. Each row needs a question and an answer, separated by a tab or comma.')
            return
        }
        setImported({name: file.name, cards: result.cards, skipped: result.skipped})
    }

    async function submit() {
        if (cards.length === 0 || tooMany) return
        setBusy(true)
        setError(null)
        try {
            await onAdd(cards)
            onClose()
        } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't add those cards.")
            setBusy(false)
        }
    }

    return (
        <EditorDialog
            title="Paste a list"
            onClose={onClose}
            busy={busy}
            footer={<>
                <p className="ed-dialog-count" aria-live="polite">
                    {tooMany ? `Up to ${LIMITS.bulkCards} cards at a time. Split the file, or remove some rows.`
                        : cards.length === 0 ? 'Nothing to add yet.'
                        : <>{cards.length} {cards.length === 1 ? 'card' : 'cards'}{missingAnswer > 0 && <> · {missingAnswer} without an answer</>}</>}
                </p>
                <button type="button" className="ed-dialog-primary" onClick={submit} disabled={busy || cards.length === 0 || tooMany}>
                    {busy ? 'Adding…' : `Add ${cards.length || ''} ${cards.length === 1 ? 'card' : 'cards'}`.replace('  ', ' ')}
                </button>
            </>}
        >
            {imported ? <>
                <div className="ed-import-file">
                    <i className="bi bi-file-earmark-text" aria-hidden="true"></i>
                    <span>
                        <b>{imported.name}</b>
                        <small>
                            {imported.cards.length} {imported.cards.length === 1 ? 'card' : 'cards'} found
                            {imported.skipped > 0 && ` · ${imported.skipped} ${imported.skipped === 1 ? 'row' : 'rows'} skipped (no question or answer)`}
                        </small>
                    </span>
                    <button type="button" onClick={() => setImported(null)} disabled={busy}>Use typed list</button>
                </div>
            </> : <>
                <p className="ed-dialog-hint">
                    One card per line: the question, then a dash, colon or tab, then the answer.
                </p>
                <label className="sr-only" htmlFor="ed-paste">Cards to add</label>
                <textarea
                    id="ed-paste"
                    className="ed-paste"
                    autoFocus
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    placeholder={"Mitochondria - Powerhouse of the cell\nOsmosis: Water moving across a membrane\nRibosome\tMakes proteins"}
                />
            </>}
            <p className="ed-import-row">
                <button type="button" className="ed-import-btn" onClick={() => fileInput.current?.click()} disabled={busy}>
                    <i className="bi bi-upload" aria-hidden="true"></i> {imported ? 'Choose another file' : 'Import a file'}
                </button>
                <span>From Quizlet, Anki or a spreadsheet (.csv, .tsv, .txt)</span>
                <input ref={fileInput} type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" hidden onChange={importFile} />
            </p>
            {cards.length > 0 &&
                <ul className="ed-paste-preview" aria-label="Preview">
                    {cards.slice(0, 3).map((card, index) => (
                        <li key={index}>
                            <b>{card.question}</b>
                            <span>{card.answer || <em>No answer</em>}</span>
                        </li>
                    ))}
                    {cards.length > 3 && <li className="ed-paste-more">and {cards.length - 3} more</li>}
                </ul>}
            {error && <p className="ed-dialog-error" role="alert">{error}</p>}
        </EditorDialog>
    )
}

function GenerateDialog({initialTopic, onClose, onGenerate}: {
    initialTopic: string
    onClose: () => void
    onGenerate: (topic: string) => Promise<void>
}) {
    const [topic, setTopic] = useState(initialTopic)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    async function submit(event?: React.FormEvent) {
        event?.preventDefault()
        if (!topic.trim()) {
            setError('Type a topic first, like “photosynthesis”.')
            return
        }
        setBusy(true)
        setError(null)
        try {
            await onGenerate(topic.trim())
            onClose()
        } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't generate cards. Please try again.")
            setBusy(false)
        }
    }

    return (
        <EditorDialog
            title="Generate cards with AI"
            onClose={onClose}
            busy={busy}
            footer={<>
                <p className="ed-dialog-count">New cards go after your current ones.</p>
                <button type="submit" form="ed-generate-form" className="ed-dialog-primary" disabled={busy}>
                    {busy ? <><span className="ed-spinner" aria-hidden="true"></span> Writing cards…</> : <><i className="bi bi-stars" aria-hidden="true"></i> Generate</>}
                </button>
            </>}
        >
            <form id="ed-generate-form" onSubmit={submit}>
                <label className="ed-dialog-label" htmlFor="ed-topic">Topic</label>
                <input
                    id="ed-topic"
                    className="ed-topic"
                    autoFocus
                    value={topic}
                    maxLength={LIMITS.description}
                    onChange={(e) => { setTopic(e.target.value); setError(null) }}
                    placeholder="e.g. The causes of World War 1"
                    aria-invalid={error ? true : undefined}
                    disabled={busy}
                />
            </form>
            <p className="ed-dialog-hint">Be specific for better cards: “Spanish food words” beats “Spanish”.</p>
            {error && <p className="ed-dialog-error" role="alert">{error}</p>}
        </EditorDialog>
    )
}
