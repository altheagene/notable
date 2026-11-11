import type { Route } from "./+types/home";
import { useState, useEffect, useRef } from "react";
import {motion, AnimatePresence } from 'framer-motion'
import { Link, useLoaderData } from "react-router";
import {API_URL, LIMITS} from '../config.js'


export async function loader({params, request} : Route.LoaderArgs){
    const {getUserId, backendFetch} = await import('../sessions.server')
    const user_id = await getUserId(request)
    const stack_id = params.stackid

    const jsonified = await backendFetch(request, '/getstack', {stack_id: stack_id})
    const myStackInfo = {
        stack_title : jsonified[0].stack_title,
        stack_description: jsonified[0].stack_description,
        stack_id: stack_id,
        user_id: user_id,
        bg_color: jsonified[0].bg_color || '#C2E2FA',
        border_color: jsonified[0].border_color || '#31A1F5',
        cover_image: jsonified[0].cover_image || '',
        tags: (jsonified[0].tags || []) as string[]
    }

    return myStackInfo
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

    const colors = [
        {
            bg: '#FFACAC',
            border: '#D65555'
        },
        {
            bg: '#CBF3BB',
            border: '#6BAB52'
        },
        {
            bg: '#E1ABE8',
            border: '#AC4DB8'
        },
        {
            bg: '#fffbff',
            border: '#eaeaea'
        },
        {
            bg: '#C2E2FA',
            border: '#31A1F5'
        }
    ]

    const tagInputRef = useRef<HTMLInputElement>(null)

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

    const colorElements = colors.map((color) => {
        const selected = !myStack.cover_image && myStack.bg_color === color.bg
        return(
            <button
                type="button"
                key={color.bg}
                onClick={() => editColor(color.bg, color.border)}
                style={{backgroundColor: color.bg}}
                className={`editor-swatch${selected ? " editor-swatch-on" : ""}`}
                aria-label={`Use stack color ${color.bg}`}
                aria-pressed={selected}
            />
        )
    })
    const card = {
        card_id : 0,
        question: '',
        image: '',
        answer: ''
    }

    const [title, setTitle] = useState('Untitled Stack');
    const [description, setDescription] = useState('')
    const [tags, setTags] = useState<string[]>(card_stack.tags);
    // The card nearest the top of the page, highlighted in the number rail.
    const mainRef = useRef<HTMLDivElement>(null)
    const [activeCard, setActiveCard] = useState(0)
    // Cards show as a grid of small cards, or as a list of wide ones with the
    // question and answer side by side. The choice is kept per browser.
    const [cardLayout, setCardLayout] = useState<'grid' | 'list'>('list')
    useEffect(() => {
        try {
            if (localStorage.getItem('notable.cardLayout') === 'grid') setCardLayout('grid')
        } catch {}
    }, [])
    function chooseLayout(layout: 'grid' | 'list'){
        setCardLayout(layout)
        try { localStorage.setItem('notable.cardLayout', layout) } catch {}
    }
    // One message at a time at the bottom of the screen: an undo offer or a problem.
    type Toast = {message: string, tone: 'info' | 'error', undo?: () => void}
    const [toast, setToast] = useState<Toast | null>(null)
    // After adding or moving a card, which control to focus once it renders.
    const [focusTarget, setFocusTarget] = useState<{card_id: number, selector: string, block: ScrollLogicalPosition} | null>(null)
    const [questions, setQuestions] = useState<any[]>([])
    const [selectedCard, setSelectedCard] = useState<number | null>(null)
    const [gleamCard, setGleamCard] = useState<number | null>(null)
    const [dragIndex, setDragIndex] = useState<number | null>(null)
    const [dropIndex, setDropIndex] = useState<number | null>(null)
    const questionCards = questions.map((question, index) => {
        return(
            <motion.article
                layout
                key={question.card_id ?? index}
                initial={{opacity:0}}
                animate={{opacity: 1}}
                exit={{opacity: 0}}
                id={index.toString()}
                data-card-id={question.card_id}
                className={`editor-card${selectedCard === index ? " editor-card-chosen" : ""}${gleamCard === index ? " editor-card-gleam" : ""}${dragIndex === index ? " editor-card-dragging" : ""}${dropIndex === index && dragIndex !== index ? " editor-card-drop" : ""}`}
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
                <div className="editor-card-head">
                    <p>{index + 1}</p>
                    <div className="editor-card-tools">
                        {/* Buttons work with touch and keyboard; dragging is a mouse extra */}
                        <button
                            type="button"
                            className="editor-card-move editor-card-move-up"
                            aria-label={`Move card ${index + 1} up`}
                            title="Move up"
                            disabled={index === 0}
                            onClick={() => moveCard(index, index - 1, 'button')}
                        >
                            <i className="bi bi-arrow-up" aria-hidden="true"></i>
                        </button>
                        <button
                            type="button"
                            className="editor-card-move editor-card-move-down"
                            aria-label={`Move card ${index + 1} down`}
                            title="Move down"
                            disabled={index === questions.length - 1}
                            onClick={() => moveCard(index, index + 1, 'button')}
                        >
                            <i className="bi bi-arrow-down" aria-hidden="true"></i>
                        </button>
                        <button
                            type="button"
                            className="editor-card-grip"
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
                            <span className="editor-card-grip-bars" aria-hidden="true"></span>
                        </button>
                        <button
                            type="button"
                            className="editor-card-remove"
                            aria-label={`Delete card ${index + 1}`}
                            title="Delete card"
                            onClick={() => deleteCard(index, question.card_id)}
                        >
                            <i className="bi bi-trash" aria-hidden="true"></i>
                        </button>
                    </div>
                </div>
                <label className="editor-field editor-field-question">
                    <span className="editor-field-label">Question</span>
                    <textarea
                        placeholder="Type the question"
                        value={question.question}
                        maxLength={LIMITS.cardText}
                        onChange={(e) => editCardField(index, question.card_id, 'question', e.target.value)}
                    />
                </label>
                <div className="editor-photo">
                    {question.image ?
                        <>
                            <img src={question.image} alt="" />
                            <button
                                type="button"
                                className="editor-photo-remove"
                                onClick={() => removePhoto(index, question.card_id)}
                            >
                                <i className="bi bi-x-lg" aria-hidden="true"></i>
                                <span>Remove photo</span>
                            </button>
                        </> :
                        <label className="editor-photo-add">
                            <i className="bi bi-image" aria-hidden="true"></i>
                            <span>Add photo</span>
                            <input
                                type="file"
                                accept="image/*"
                                className="sr-only"
                                onChange={(e) => {
                                    const file = e.target.files?.[0]
                                    if (file) addPhoto(index, question.card_id, file)
                                    e.target.value = ""
                                }}
                            />
                        </label>}
                </div>
                <label className="editor-field editor-field-answer">
                    <span className="editor-field-label">Answer</span>
                    <textarea
                        placeholder="Type the answer"
                        value={question.answer}
                        maxLength={LIMITS.cardText}
                        onChange={(e) => editCardField(index, question.card_id, 'answer', e.target.value)}
                    />
                </label>
            </motion.article>
        )
    })

    const tagsElements = tags.map((tag, index) => {
        return(
            <span key={`${tag}-${index}`} className="editor-tag">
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
        let control = cardElement.querySelector<HTMLElement>(focusTarget.selector)
        // A move button is disabled at either end of the list: use its partner.
        if (control instanceof HTMLButtonElement && control.disabled) {
            control = cardElement.querySelector<HTMLElement>('.editor-card-move:not(:disabled)')
        }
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
            // Keep focus on the same arrow so you can press it again.
            const selector = to < from ? '.editor-card-move-up' : '.editor-card-move-down'
            setFocusTarget({card_id: movedId, selector, block: 'nearest'})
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

    //Get cards 
    useEffect(() => {
        async function getCards(){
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

            setQuestions(cards)
        }

        getCards()
    }, [])


    return(
        <div className="editor">
            <div className="editor-main" ref={mainRef}>
                <section className="editor-card editor-stack" aria-label="Stack details">
                    <header className="editor-head">
                        <div
                            className="editor-cover"
                            style={myStack.cover_image
                                ? {backgroundImage: `url(${myStack.cover_image})`}
                                : {backgroundColor: myStack.bg_color}}
                            aria-hidden="true"
                        ></div>
                        <div>
                            <h1>{myStack.stack_title === '' ? 'Create a stack' : 'Edit stack'}</h1>
                            <p role="status" className={saveStatus === 'error' ? 'editor-save-error' : undefined}>
                                {saveStatus === 'error' ? `Not saved: ${saveError}` : saveStatus === 'saving' ? 'Saving…' : 'Saved'}
                                {' · '}{questions.length} {questions.length === 1 ? 'card' : 'cards'}
                            </p>
                        </div>
                        <Link className="editor-study" to={`/main/quiz/${myStack.stack_id}`}>Study</Link>
                    </header>

                    <label className="sr-only" htmlFor="editor-title">Stack title</label>
                    <input
                        id="editor-title"
                        className="editor-title"
                        value={myStack.stack_title}
                        type="text"
                        placeholder="Title"
                        maxLength={LIMITS.title}
                        onChange={(e) => setMyStack( prev => ({...prev, stack_title : e.target.value }))}
                    />
                    <label className="sr-only" htmlFor="editor-description">Stack description</label>
                    <input
                        id="editor-description"
                        className="editor-desc"
                        value={myStack.stack_description}
                        onChange={(e) => setMyStack( prev => ({...prev, stack_description : e.target.value }))}
                        type="text"
                        placeholder="Add a description"
                        maxLength={LIMITS.description}
                    />

                    <div className="editor-toolbar">
                        <div className="editor-tags">
                            <input
                                ref={tagInputRef}
                                aria-label="Add a tag (press Enter)"
                                maxLength={LIMITS.tagLength}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ',') {
                                        e.preventDefault()
                                        enterTag((e.target as HTMLInputElement).value)
                                    }
                                }}
                                placeholder="Add a tag"
                            />
                            {tagsElements}
                        </div>
                        <div className="editor-swatches" aria-label="Cover">
                            {colorElements}
                            <label className={`editor-cover-upload${myStack.cover_image ? " editor-swatch-on" : ""}`}>
                                {myStack.cover_image
                                    ? <img src={myStack.cover_image} alt="" />
                                    : <i className="bi bi-image" aria-hidden="true"></i>}
                                <span className="sr-only">Upload cover photo</span>
                                <input
                                    type="file"
                                    accept="image/*"
                                    className="sr-only"
                                    onChange={(e) => {
                                        const file = e.target.files?.[0]
                                        if (file) addCoverPhoto(file)
                                        e.target.value = ""
                                    }}
                                />
                            </label>
                        </div>
                    </div>
                </section>

                <div className="editor-cards">
                <nav className="editor-rail" aria-label="Jump to a card">
                    <ol>
                        {questions.map((question, index) => (
                            <li key={question.card_id ?? index}>
                                <button
                                    type="button"
                                    aria-label={`Card ${index + 1}`}
                                    aria-current={activeCard === index ? 'location' : undefined}
                                    onClick={() => scrollToCard(index)}
                                >
                                    {index + 1}
                                </button>
                            </li>
                        ))}
                    </ol>
                </nav>
                <div className="editor-deck-bar">
                    <h2 id="editor-cards-heading">
                        Cards <span className="library-shelf-count">{questions.length}</span>
                    </h2>
                    <div className="editor-layout" role="group" aria-label="Card layout">
                        <button
                            type="button"
                            aria-pressed={cardLayout === 'grid'}
                            onClick={() => chooseLayout('grid')}
                        >
                            <i className="bi bi-grid-3x2-gap" aria-hidden="true"></i>
                            Grid
                        </button>
                        <button
                            type="button"
                            aria-pressed={cardLayout === 'list'}
                            onClick={() => chooseLayout('list')}
                        >
                            <i className="bi bi-view-stacked" aria-hidden="true"></i>
                            List
                        </button>
                    </div>
                </div>
                <section
                    className={`editor-deck${cardLayout === 'list' ? ' editor-deck-list' : ''}`}
                    aria-labelledby="editor-cards-heading"
                >
                    <AnimatePresence>
                        {questionCards}
                    </AnimatePresence>
                    <button type="button" className="editor-card-create" onClick={addCard}>
                        <span className="library-cover-plus" aria-hidden="true">
                            <i className="bi bi-plus-lg"></i>
                        </span>
                        Add a card
                    </button>
                </section>
                </div>
            </div>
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