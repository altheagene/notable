import type { Route } from "./+types/myStack";
import { useState, useRef, useEffect, type FormEvent, type ReactNode, type DragEvent } from "react"
import { Link, useLoaderData, useNavigate, useOutletContext, useRouteLoaderData, useSearchParams } from "react-router"
import {API_URL, LIMITS} from '../config'
import { AiGenerator, type AiSource, type DraftCard } from '../components/aiGenerator'


export async function loader({request} : Route.LoaderArgs){
    const {backendFetch} = await import('../sessions.server.js')
    // A logged-out visitor is redirected; anything else just loses that part of the page.
    const softly = async <T,>(path: string, fallback: T): Promise<T> => {
        try {
            return await backendFetch(request, path) as T
        } catch (error) {
            if (error instanceof Response && error.status >= 300 && error.status < 400) throw error
            return fallback
        }
    }
    // Everything the page shows, fetched at once. (The name comes from the layout's loader.)
    const [review, stacks, folders] = await Promise.all([
        softly<ReviewSummary | null>('/reviewsummary', null),
        softly<Stack[] | null>('/getstacks', null),
        softly<{response: Folder[]} | null>('/getfolders', null),
    ])
    return {review, stacks, folders: folders?.response ?? null}
}

export type ReviewSummary = {
    due: number
    session: number
    stacks: {stack_id: number, title: string, bg_color: string, due: number}[]
    scheduled: number
    known: number
    next: {day: string, cards: number} | null
    today: string
    goal: number
    today_cards: number
    streak: number
    week: {day: string, cards: number}[]
}

const DAILY_GOALS = [10, 20, 30, 50]

type Folder = {
    folder_id: number
    folder_name: string
    folder_description?: string
    stack_count?: number
}

type Stack = {
    stack_id: number
    stack_title: string
    folder_id: number | null
    bg_color?: string
    cover_image?: string | null
    length: number
    last_studied?: number | null
    last_correct?: number | null
    last_total?: number | null
}

// One dialog at a time; each kind carries what it acts on.
type Dialog =
    | {kind: 'newFolder'}
    | {kind: 'renameFolder', folder: Folder}
    | {kind: 'deleteFolder', folder: Folder}
    | {kind: 'moveStack', stack: Stack}
    | {kind: 'deleteStack', stack: Stack}

type Sort = 'studied' | 'newest' | 'az' | 'cards'

const SORTS: {id: Sort, label: string}[] = [
    {id: 'studied', label: 'Recently studied'},
    {id: 'newest', label: 'Newest first'},
    {id: 'az', label: 'A to Z'},
    {id: 'cards', label: 'Most cards'},
]

const FOLDER_COLORS = ["sky", "mint", "peach", "lemon", "lilac"]

// Topics a brand-new library can generate in one click.
const STARTERS = [
    {topic: 'Photosynthesis', icon: 'bi-flower1', tone: 'mint'},
    {topic: 'Spanish greetings', icon: 'bi-translate', tone: 'peach'},
    {topic: 'World capitals', icon: 'bi-globe-americas', tone: 'sky'},
]

// A ready-made stack a brand-new account can study straight away (no AI wait).
const SAMPLE_STACK = {
    title: 'How memory works',
    description: 'A quick tour of the study tricks Notable is built on.',
    cards: [
        {question: 'What is the forgetting curve?', answer: 'How fast we forget new information when we don’t review it. Most is lost in the first day or two.'},
        {question: 'Who first measured the forgetting curve?', answer: 'Hermann Ebbinghaus, in the 1880s.'},
        {question: 'What is spaced repetition?', answer: 'Reviewing material at growing intervals, just before you would forget it.'},
        {question: 'What is active recall?', answer: 'Pulling the answer out of your memory instead of rereading it.'},
        {question: 'Why test yourself instead of rereading?', answer: 'Retrieving an answer strengthens the memory more than reading it again (the testing effect).'},
        {question: 'What is interleaving?', answer: 'Mixing different topics or problem types in one study session.'},
        {question: 'Does cramming work for long-term memory?', answer: 'Not well. The same hours spread over several days are remembered much longer.'},
        {question: 'How does sleep help you learn?', answer: 'Sleep helps the brain consolidate what you learned that day into long-term memory.'},
    ],
}

const FIRST_RUN_TIPS = [
    {icon: 'bi-stars', tone: 'lemon', title: 'Make a stack', text: 'Type a topic above, use your own notes, or start blank.'},
    {icon: 'bi-hand-index-thumb', tone: 'mint', title: 'Study it', text: 'Flip each card and mark whether you knew it.'},
    {icon: 'bi-arrow-repeat', tone: 'sky', title: 'Review the misses', text: 'Cards you miss come back the next day, so they stick.'},
]

const SORT_KEY = 'notable.library.sort'
const STACK_DRAG_TYPE = 'application/x-notable-stack'

// POSTs to the backend through the /api proxy and throws its error message.
async function post(path: string, body: object) {
    const response = await fetch(`${API_URL}${path}`, {
        method: 'POST',
        headers: {'Content-Type' : 'application/json'},
        body: JSON.stringify(body)
    })
    const result = await response.json().catch(() => null)
    if (!response.ok) {
        const detail = result?.detail
        throw new Error(typeof detail === 'string' ? detail : 'Something went wrong. Please try again.')
    }
    return result
}

function stackName(stack: Stack) {
    return stack.stack_title || "Untitled stack"
}

function plural(count: number, word: string) {
    return `${count} ${count === 1 ? word : word + 's'}`
}

/** "just now", "5 minutes ago", "yesterday", "3 days ago", "12 Mar". */
function timeAgo(unixSeconds: number) {
    const seconds = Math.max(0, Date.now() / 1000 - unixSeconds)
    if (seconds < 60) return 'just now'
    const minutes = Math.floor(seconds / 60)
    if (minutes < 60) return `${plural(minutes, 'minute')} ago`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${plural(hours, 'hour')} ago`
    const days = Math.floor(hours / 24)
    if (days === 1) return 'yesterday'
    if (days < 7) return `${days} days ago`
    return new Date(unixSeconds * 1000).toLocaleDateString(undefined, {day: 'numeric', month: 'short'})
}

function Sparkle({className}: {className: string}) {
    return (
        <svg className={`lib-sparkle ${className}`} viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 0c.6 6.4 5 11 12 12-7 1-11.4 5.6-12 12-.6-6.4-5-11-12-12C7 11 11.4 6.4 12 0Z" />
        </svg>
    )
}

export default function MyFlashcards(){
    const navigate = useNavigate()
    const loaded = useLoaderData<typeof loader>()
    const {review} = loaded
    const layout = useRouteLoaderData('routes/mainapp') as {me?: {first_name?: string} | null} | undefined
    const firstName = String(layout?.me?.first_name ?? '').trim()
    const {searchQuery = ""} = useOutletContext<{searchQuery?: string}>() ?? {}
    const [searchParams, setSearchParams] = useSearchParams()
    const defaultColors = {
        bg_color: '#C5E4F8',
        border_color: '#5BA8DC'
    }
    const [folders, setFolders] = useState<Folder[] | undefined>(loaded.folders ?? undefined)
    const [stacks, setStacks] = useState<Stack[] | undefined>(loaded.stacks ?? undefined)
    const [loadError, setLoadError] = useState(false)
    const [dialog, setDialog] = useState<Dialog | null>(null)
    // "Create with AI" dialog: open on the topic or notes tab, optionally with a topic filled in.
    const [ai, setAi] = useState<{source: AiSource, topic: string, key: number} | null>(null)
    const openAi = (source: AiSource, topic = '') => setAi({source, topic, key: Date.now()})
    const [sample, setSample] = useState<'idle' | 'working' | 'failed'>('idle')
    const aiPromptRef = useRef<HTMLInputElement>(null)
    const [generateError, setGenerateError] = useState<string | null>(null)
    // Set after the page loads so the date is in the visitor's own time zone (the server may be in another).
    const [today, setToday] = useState<string | null>(null)
    useEffect(() => {
        setToday(new Date().toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric'}))
    }, [])
    const [openMenuId, setOpenMenuId] = useState<number | null>(null)
    const [sort, setSort] = useState<Sort>('studied')
    const [dropTarget, setDropTarget] = useState<string | null>(null)
    const [moveNotice, setMoveNotice] = useState<string | null>(null)

    // Remember the chosen order on this device.
    useEffect(() => {
        try {
            const saved = localStorage.getItem(SORT_KEY) as Sort | null
            if (saved && SORTS.some(option => option.id === saved)) setSort(saved)
        } catch {}
    }, [])
    function chooseSort(next: Sort) {
        setSort(next)
        try { localStorage.setItem(SORT_KEY, next) } catch {}
    }

    useEffect(() => {
        if (openMenuId == null) return
        function closeMenu(event: MouseEvent) {
            const target = event.target as Element | null
            if (target && !target.closest(".lib-card-menu")) {
                setOpenMenuId(null)
            }
        }
        function closeOnEscape(event: KeyboardEvent) {
            if (event.key === "Escape") setOpenMenuId(null)
        }
        document.addEventListener("mousedown", closeMenu)
        document.addEventListener("keydown", closeOnEscape)
        return () => {
            document.removeEventListener("mousedown", closeMenu)
            document.removeEventListener("keydown", closeOnEscape)
        }
    }, [openMenuId])

    function loadLibrary() {
        setLoadError(false)
        post('/getstacks', {}).then(setStacks).catch(() => { setStacks([]); setLoadError(true) })
        post('/getfolders', {}).then(data => setFolders(data.response)).catch(() => { setFolders([]); setLoadError(true) })
    }
    // The loader normally brings both lists; fetch here only what it couldn't get.
    useEffect(() => {
        if (loaded.stacks && loaded.folders) return
        loadLibrary()
    }, [])

    // ==============================DERIVED STATE==================================

    // The chosen folder lives in the URL (?folder=12, or ?folder=none for loose
    // stacks), so Back and reload keep it.
    const folderParam = searchParams.get('folder')
    const showLoose = folderParam === 'none'
    const openFolderId = showLoose ? null : Number(folderParam) || null
    const openFolder = folders?.find(folder => folder.folder_id === openFolderId)

    function showFolder(next: number | 'none' | null) {
        setSearchParams(next ? {folder: String(next)} : {}, {preventScrollReset: true})
    }

    function folderCount(folder: Folder) {
        return stacks
            ? stacks.filter(stack => stack.folder_id === folder.folder_id).length
            : Number(folder.stack_count ?? 0)
    }
    const looseCount = stacks?.filter(stack => !stack.folder_id).length ?? 0

    const query = searchQuery.trim().toLowerCase()
    const visibleStacks = stacks
        ?.filter(stack =>
            (showLoose ? !stack.folder_id : !openFolder || stack.folder_id === openFolder.folder_id) &&
            (!query || String(stack.stack_title ?? "").toLowerCase().includes(query)))
        .sort((a, b) => {
            if (sort === 'az') return stackName(a).localeCompare(stackName(b))
            if (sort === 'cards') return Number(b.length) - Number(a.length)
            if (sort === 'studied') {
                const diff = (b.last_studied ?? 0) - (a.last_studied ?? 0)
                if (diff) return diff
            }
            return b.stack_id - a.stack_id
        })

    const recent = (stacks ?? [])
        .filter(stack => stack.last_studied && Number(stack.length) > 0)
        .sort((a, b) => (b.last_studied ?? 0) - (a.last_studied ?? 0))
        .slice(0, 3)

    // ==============================ACTIONS==================================

    async function createFolder(name: string) {
        const result = await post('/createfolder', {folder_name: name, folder_description: ''})
        setFolders(prev => [...(prev ?? []), result.folder])
    }

    async function renameFolder(folder: Folder, name: string) {
        await post('/renamefolder', {folder_id: folder.folder_id, folder_name: name})
        setFolders(prev => prev?.map(item =>
            item.folder_id === folder.folder_id ? {...item, folder_name: name} : item))
    }

    async function deleteFolder(folder: Folder) {
        await post('/deletefolder', {folder_id: folder.folder_id})
        setFolders(prev => prev?.filter(item => item.folder_id !== folder.folder_id))
        setStacks(prev => prev?.map(stack =>
            stack.folder_id === folder.folder_id ? {...stack, folder_id: null} : stack))
        if (openFolderId === folder.folder_id) showFolder(null)
    }

    async function moveStack(stack: Stack, folderId: number | null) {
        await post('/movestack', {stack_id: stack.stack_id, folder_id: folderId})
        setStacks(prev => prev?.map(item =>
            item.stack_id === stack.stack_id ? {...item, folder_id: folderId} : item))
    }

    async function deleteStack(stack: Stack) {
        await post('/deletestack', {stack_id: stack.stack_id})
        setStacks(prev => prev?.filter(item => item.stack_id !== stack.stack_id))
    }

    async function createNewStack(){
        try {
            const result = await post('/createstack', {
                stack_title: '',
                stack_description: '',
                bg_color: defaultColors.bg_color,
                border_color: defaultColors.border_color,
                folder_id: openFolder?.folder_id ?? null
            })
            navigate(`/main/mystack/${result.id}`)
        } catch (err) {
            setGenerateError(err instanceof Error ? err.message : "Couldn't start a new stack. Please try again.")
        }
    }

    // New stack (in the open folder, if any) holding these cards, then open it.
    async function createWithCards(title: string, description: string, cards: DraftCard[], open: 'edit' | 'study' = 'edit') {
        const created = await post('/createstack', {
            stack_title: title,
            stack_description: description,
            bg_color: defaultColors.bg_color,
            border_color: defaultColors.border_color,
            folder_id: openFolder?.folder_id ?? null
        })
        await post('/add_multiple_cards', {stack_id: created.id, cards: cards})
        navigate(open === 'study' ? `/main/quiz/${created.id}` : `/main/mystack/${created.id}`)
    }

    async function studySample() {
        setSample('working')
        try {
            await createWithCards(SAMPLE_STACK.title, SAMPLE_STACK.description, SAMPLE_STACK.cards, 'study')
        } catch {
            setSample('failed')
        }
    }

    // The hero box (and the starter topics) open the setup sheet with the topic filled in.
    function startAiStack(event?: FormEvent<HTMLFormElement>, topic?: string){
        event?.preventDefault()
        const input = aiPromptRef.current
        const value = (topic ?? input?.value ?? '').trim()
        if (!value) {
            setGenerateError("Type a topic first, like “photosynthesis”.")
            input?.focus()
            return
        }
        setGenerateError(null)
        openAi('topic', value)
    }

    // ---- drag a stack onto a folder to move it (the ⋮ menu does the same by keyboard) ----

    function startDrag(event: DragEvent, stack: Stack) {
        event.dataTransfer.setData(STACK_DRAG_TYPE, String(stack.stack_id))
        event.dataTransfer.effectAllowed = 'move'
    }

    function dropProps(target: string, folderId: number | null) {
        return {
            'data-drop': dropTarget === target || undefined,
            onDragOver: (event: DragEvent) => {
                if (!event.dataTransfer.types.includes(STACK_DRAG_TYPE)) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                if (dropTarget !== target) setDropTarget(target)
            },
            onDragLeave: () => setDropTarget(current => current === target ? null : current),
            onDrop: async (event: DragEvent) => {
                event.preventDefault()
                setDropTarget(null)
                const stack = stacks?.find(item => item.stack_id === Number(event.dataTransfer.getData(STACK_DRAG_TYPE)))
                if (!stack || (stack.folder_id ?? null) === folderId) return
                const where = folderId ? folders?.find(f => f.folder_id === folderId)?.folder_name : 'Not in a folder'
                try {
                    await moveStack(stack, folderId)
                    setMoveNotice(`Moved “${stackName(stack)}” to ${where}.`)
                } catch (err) {
                    setMoveNotice(err instanceof Error ? err.message : "Couldn't move that stack.")
                }
            },
        }
    }

    useEffect(() => {
        if (!moveNotice) return
        const timer = window.setTimeout(() => setMoveNotice(null), 4000)
        return () => window.clearTimeout(timer)
    }, [moveNotice])

    // ==============================ELEMENTS==================================

    // Each folder keeps one pastel, tied to its id so it never shifts.
    function folderTint(folderId: number | null) {
        return folderId ? FOLDER_COLORS[folderId % FOLDER_COLORS.length] : 'lilac'
    }

    function coverStyle(stack: Stack) {
        return stack.cover_image
            ? {backgroundImage: `url(${stack.cover_image})`}
            : {backgroundColor: stack.bg_color || "#c5e4f8"}
    }

    function stackCard(stack: Stack) {
        const name = stackName(stack)
        const isDraft = Number(stack.length) === 0
        const folder = stack.folder_id ? folders?.find(item => item.folder_id === stack.folder_id) : undefined
        const studyLink = isDraft ? `/main/mystack/${stack.stack_id}` : `/main/quiz/${stack.stack_id}`
        const studied = stack.last_studied
            ? `Studied ${timeAgo(stack.last_studied)}`
            : isDraft ? 'No cards yet' : 'Not studied yet'
        return (
            <article
                key={stack.stack_id}
                className="lib-card"
                data-draft={isDraft || undefined}
                draggable
                onDragStart={(event) => startDrag(event, stack)}
            >
                {/* The cover repeats the Study link for mouse users only */}
                <Link to={studyLink} className="lib-card-cover" tabIndex={-1} aria-hidden="true">
                    <span className="lib-card-face" style={coverStyle(stack)}>
                        {isDraft
                            ? <span className="lib-card-tag">Draft</span>
                            : <span className="lib-card-tag">{plural(Number(stack.length), 'card')}</span>}
                    </span>
                </Link>
                <div className="lib-card-body">
                    <h3 className="lib-card-title" title={name}>{name}</h3>
                    <p className="lib-card-meta">
                        {!openFolder && !showLoose && folder && <><span>{folder.folder_name}</span><span aria-hidden="true"> · </span></>}
                        <span>{studied}</span>
                        {stack.last_total ? <span className="lib-card-score"> · {stack.last_correct}/{stack.last_total}</span> : null}
                    </p>
                </div>
                <div className="lib-card-foot">
                    <Link to={studyLink} className="lib-study" aria-label={isDraft ? `Add cards to ${name}` : `Study ${name}`}>
                        <span>{isDraft ? 'Add cards' : 'Study'}</span>
                        <span className="lib-chip" aria-hidden="true"><i className={`bi ${isDraft ? 'bi-plus-lg' : 'bi-arrow-up-right'}`}></i></span>
                    </Link>
                    <div className="lib-card-menu">
                        <button
                            type="button"
                            className="lib-kebab"
                            aria-label={`More actions for ${name}`}
                            aria-expanded={openMenuId === stack.stack_id}
                            aria-haspopup="menu"
                            onClick={() => setOpenMenuId((current) => current === stack.stack_id ? null : stack.stack_id)}
                        >
                            <i className="bi bi-three-dots" aria-hidden="true"></i>
                        </button>
                        {openMenuId === stack.stack_id &&
                            <div className="lib-menu" role="menu">
                                <Link role="menuitem" to={`/main/mystack/${stack.stack_id}`} onClick={() => setOpenMenuId(null)}>
                                    <i className="bi bi-pencil" aria-hidden="true"></i> Edit cards
                                </Link>
                                <button type="button" role="menuitem" onClick={() => { setOpenMenuId(null); setDialog({kind: 'moveStack', stack}) }}>
                                    <i className="bi bi-folder-symlink" aria-hidden="true"></i> Move to folder…
                                </button>
                                <button type="button" role="menuitem" className="lib-menu-danger" onClick={() => { setOpenMenuId(null); setDialog({kind: 'deleteStack', stack}) }}>
                                    <i className="bi bi-trash3" aria-hidden="true"></i> Delete…
                                </button>
                            </div>}
                    </div>
                </div>
            </article>
        )
    }

    function renderDialog() {
        if (!dialog) return null
        const close = () => setDialog(null)
        switch (dialog.kind) {
            case 'newFolder':
                return <NameDialog
                    title="New folder"
                    submitLabel="Create folder"
                    onClose={close}
                    onSubmit={createFolder}
                />
            case 'renameFolder':
                return <NameDialog
                    title="Rename folder"
                    submitLabel="Save"
                    initial={dialog.folder.folder_name}
                    onClose={close}
                    onSubmit={(name) => renameFolder(dialog.folder, name)}
                />
            case 'deleteFolder': {
                const count = folderCount(dialog.folder)
                return <ConfirmDialog
                    title={`Delete “${dialog.folder.folder_name}”?`}
                    confirmLabel="Delete folder"
                    onClose={close}
                    onConfirm={() => deleteFolder(dialog.folder)}
                >
                    {count > 0
                        ? <>Its {plural(count, 'stack')} won't be deleted. {count === 1 ? "It moves" : "They move"} to “Not in a folder”.</>
                        : <>The folder is empty.</>}
                </ConfirmDialog>
            }
            case 'deleteStack': {
                const count = Number(dialog.stack.length)
                return <ConfirmDialog
                    title={`Delete “${stackName(dialog.stack)}”?`}
                    confirmLabel="Delete stack"
                    danger
                    onClose={close}
                    onConfirm={() => deleteStack(dialog.stack)}
                >
                    {count > 0 ? <>Its {plural(count, 'card')} will be deleted too. </> : null}
                    This can't be undone.
                </ConfirmDialog>
            }
            case 'moveStack':
                return <MoveDialog
                    stack={dialog.stack}
                    folders={folders ?? []}
                    onClose={close}
                    onMove={(folderId) => moveStack(dialog.stack, folderId)}
                    onNewFolder={() => setDialog({kind: 'newFolder'})}
                />
        }
    }

    const libraryTitle = openFolder ? openFolder.folder_name : showLoose ? 'Not in a folder' : 'All stacks'
    const emptyText = query
        ? "No stacks match that search."
        : openFolder
            ? "This folder is empty. Drag a stack here, or use “Move to folder…” in a stack's ⋯ menu."
            : showLoose
                ? "Every stack is in a folder."
                : "No stacks yet. Generate one above, or start a blank stack."
    const isNewLibrary = stacks !== undefined && stacks.length === 0 && !loadError

    return(
        <div className="lib">
            {ai &&
                <AiGenerator
                    key={ai.key}
                    initialSource={ai.source}
                    initialTopic={ai.topic}
                    onClose={() => setAi(null)}
                    onCreate={createWithCards}
                />}
            {renderDialog()}

            <header className="lib-desk-head">
                <div className="lib-desk-inner">
                    <div className="lib-greeting">
                        <div>
                            <p className="lib-date">{today ?? '\u00a0'}</p>
                            <h1>{firstName ? `Hi ${firstName}` : 'Welcome back'}</h1>
                        </div>
                        {review && !isNewLibrary &&
                            <ul className="lib-status" aria-label="At a glance">
                                <li className={review.streak > 0 ? 'lib-status-hot' : ''}>
                                    <i className="bi bi-fire" aria-hidden="true"></i>
                                    {review.streak > 0 ? `${review.streak}-day streak` : 'No streak yet'}
                                </li>
                                <li className={review.due > 0 ? 'lib-status-due' : 'lib-status-clear'}>
                                    <i className={`bi ${review.due > 0 ? 'bi-calendar2-check' : 'bi-check2-circle'}`} aria-hidden="true"></i>
                                    {review.due > 0 ? `${review.due} due today` : review.scheduled > 0 ? 'All caught up' : 'Nothing due'}
                                </li>
                            </ul>}
                    </div>
                    <form className="lib-generator" onSubmit={startAiStack}>
                        <label htmlFor="library-topic" className="sr-only">Topic to generate a stack about</label>
                        <i className="bi bi-stars lib-generator-icon" aria-hidden="true"></i>
                        <input
                            id="library-topic"
                            ref={aiPromptRef}
                            maxLength={LIMITS.description}
                            placeholder="Type a topic, like mitosis or Spanish verbs"
                            aria-describedby={generateError ? "library-generate-error" : "library-generate-hint"}
                            aria-invalid={generateError ? true : undefined}
                            onChange={() => generateError && setGenerateError(null)}
                        />
                        <button type="submit">
                            <span>Generate</span>
                        </button>
                    </form>
                    {generateError
                        ? <p id="library-generate-error" className="lib-generator-error" role="alert">
                            <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
                            {generateError}
                          </p>
                        : <p id="library-generate-hint" className="lib-hero-alt">
                            AI writes a stack for you, or{" "}
                            <button type="button" onClick={() => openAi('notes')}><i className="bi bi-file-earmark-text" aria-hidden="true"></i>use your notes</button>
                            <button type="button" onClick={createNewStack}><i className="bi bi-plus-lg" aria-hidden="true"></i>start a blank stack</button>
                          </p>}
                </div>
            </header>

            <main className="lib-main">
                {loadError &&
                    <p className="lib-load-error" role="alert">
                        <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
                        We couldn't load your library.
                        <button type="button" onClick={loadLibrary}>Try again</button>
                    </p>}

                {review && !query && !isNewLibrary && stacks !== undefined &&
                    <div className="lib-desk">
                        <DuePanel review={review} />
                        <TodayStrip review={review} />
                    </div>}

                {recent.length > 0 && !query &&
                    <section className="lib-panel" aria-labelledby="lib-recent-heading">
                        <div className="lib-panel-head">
                            <h2 id="lib-recent-heading">Jump back in</h2>
                            <p>Pick up where you left off.</p>
                        </div>
                        <ol className="lib-recent">
                            {recent.map((stack, index) => {
                                const percent = stack.last_total ? Math.round((stack.last_correct ?? 0) / stack.last_total * 100) : 0
                                return (
                                    <li key={stack.stack_id} className={`lib-recent-card${index === 0 ? ' lib-recent-featured' : ''}`}>
                                        <div className="lib-recent-top">
                                            <h3>{stackName(stack)}</h3>
                                            <Link to={`/main/quiz/${stack.stack_id}`} className="lib-chip lib-chip-lg" aria-label={`Study ${stackName(stack)} again`}>
                                                <i className="bi bi-arrow-up-right" aria-hidden="true"></i>
                                            </Link>
                                        </div>
                                        <p className="lib-recent-when">Studied {timeAgo(stack.last_studied!)}</p>
                                        <div className="lib-recent-score">
                                            <span><strong>{stack.last_correct}</strong>/{stack.last_total} right</span>
                                            <span>{percent}%</span>
                                        </div>
                                        <span className="lib-recent-bar" aria-hidden="true"><span style={{width: `${percent}%`}}></span></span>
                                    </li>
                                )
                            })}
                        </ol>
                    </section>}

                {isNewLibrary &&
                    <section className="lib-panel lib-start" aria-labelledby="lib-start-heading">
                        <Sparkle className="lib-sparkle-d" />
                        <p className="lib-start-eyebrow">Welcome to Notable</p>
                        <h2 id="lib-start-heading">Your first study session takes a minute</h2>

                        <ol className="lib-tips">
                            {FIRST_RUN_TIPS.map((tip, index) => (
                                <li key={tip.title} className={`lib-tip lib-tone-${tip.tone}`}>
                                    <span className="lib-tip-icon" aria-hidden="true"><i className={`bi ${tip.icon}`}></i></span>
                                    <div>
                                        <h3><span className="sr-only">Step {index + 1}: </span>{tip.title}</h3>
                                        <p>{tip.text}</p>
                                    </div>
                                </li>
                            ))}
                        </ol>

                        <div className="lib-sample">
                            <div className="lib-sample-deck" aria-hidden="true">
                                <span></span><span></span>
                                <span><i className="bi bi-lightbulb"></i></span>
                            </div>
                            <div className="lib-sample-text">
                                <p className="lib-sample-label">Try a sample stack</p>
                                <h3>{SAMPLE_STACK.title} <span>{SAMPLE_STACK.cards.length} cards</span></h3>
                                <p>{SAMPLE_STACK.description} It’s yours to keep, edit or delete.</p>
                                {sample === 'failed' &&
                                    <p className="lib-sample-error" role="alert">
                                        <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
                                        We couldn’t set up the sample. Try again.
                                    </p>}
                            </div>
                            <button type="button" className="lib-sample-go" onClick={studySample} disabled={sample === 'working'}>
                                {sample === 'working' ? 'Setting it up…' : 'Study the sample'}
                                <i className="bi bi-arrow-right" aria-hidden="true"></i>
                            </button>
                        </div>

                        <h3 className="lib-start-or">Or make one on a topic</h3>
                        <div className="lib-starters">
                            {STARTERS.map(starter => (
                                <button
                                    key={starter.topic}
                                    type="button"
                                    className={`lib-starter lib-tone-${starter.tone}`}
                                    onClick={() => startAiStack(undefined, starter.topic)}
                                >
                                    <i className={`bi ${starter.icon}`} aria-hidden="true"></i>
                                    <span>{starter.topic}</span>
                                    <span className="lib-chip" aria-hidden="true"><i className="bi bi-arrow-up-right"></i></span>
                                </button>
                            ))}
                        </div>
                        <p className="lib-start-foot">
                            Have notes already?{" "}
                            <button type="button" className="lib-start-notes" onClick={() => openAi('notes')}>Make cards from your notes</button>
                        </p>
                    </section>}

                {!isNewLibrary &&
                <section className="lib-panel lib-library" aria-labelledby="lib-library-heading">
                    <div className="lib-panel-head">
                        <div className="lib-library-title">
                            <h2 id="lib-library-heading">{query ? `Results for “${searchQuery.trim()}”` : libraryTitle}</h2>
                            {visibleStacks && <span className="lib-count">{plural(visibleStacks.length, 'stack')}</span>}
                        </div>
                        <div className="lib-toolbar">
                            {openFolder &&
                                <>
                                    <button type="button" className="lib-tool" onClick={() => setDialog({kind: 'renameFolder', folder: openFolder})}>
                                        <i className="bi bi-pencil" aria-hidden="true"></i> Rename
                                    </button>
                                    <button type="button" className="lib-tool" onClick={() => setDialog({kind: 'deleteFolder', folder: openFolder})}>
                                        <i className="bi bi-trash3" aria-hidden="true"></i> Delete folder
                                    </button>
                                </>}
                            <label className="lib-sort">
                                <span className="sr-only">Sort stacks</span>
                                <i className="bi bi-arrow-down-up" aria-hidden="true"></i>
                                <select value={sort} onChange={(event) => chooseSort(event.target.value as Sort)}>
                                    {SORTS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                                </select>
                            </label>
                        </div>
                    </div>

                    <div className="lib-library-body">
                        <nav className="lib-folders" aria-label="Folders">
                            <ul>
                                <li>
                                    <button type="button" className="lib-folder" aria-current={!openFolder && !showLoose ? 'true' : undefined} onClick={() => showFolder(null)}>
                                        <span className="lib-folder-icon lib-tone-ink" aria-hidden="true"><i className="bi bi-collection"></i></span>
                                        <span className="lib-folder-name">All stacks</span>
                                        <span className="lib-folder-count">{stacks?.length ?? ''}</span>
                                    </button>
                                </li>
                                {folders?.map(folder => (
                                    <li key={folder.folder_id}>
                                        <button
                                            type="button"
                                            className="lib-folder"
                                            aria-current={openFolderId === folder.folder_id ? 'true' : undefined}
                                            onClick={() => showFolder(folder.folder_id)}
                                            {...dropProps(`folder-${folder.folder_id}`, folder.folder_id)}
                                        >
                                            <span className={`lib-folder-icon lib-tone-${folderTint(folder.folder_id)}`} aria-hidden="true"><i className="bi bi-folder2"></i></span>
                                            <span className="lib-folder-name" title={folder.folder_name}>{folder.folder_name}</span>
                                            <span className="lib-folder-count">{folderCount(folder)}</span>
                                        </button>
                                    </li>
                                ))}
                                <li>
                                    <button
                                        type="button"
                                        className="lib-folder"
                                        aria-current={showLoose ? 'true' : undefined}
                                        onClick={() => showFolder('none')}
                                        {...dropProps('none', null)}
                                    >
                                        <span className="lib-folder-icon lib-tone-plain" aria-hidden="true"><i className="bi bi-inbox"></i></span>
                                        <span className="lib-folder-name">Not in a folder</span>
                                        <span className="lib-folder-count">{stacks ? looseCount : ''}</span>
                                    </button>
                                </li>
                                <li>
                                    <button type="button" className="lib-folder lib-folder-new" onClick={() => setDialog({kind: 'newFolder'})}>
                                        <span className="lib-folder-icon" aria-hidden="true"><i className="bi bi-plus-lg"></i></span>
                                        <span className="lib-folder-name">New folder</span>
                                    </button>
                                </li>
                            </ul>
                            <p className="lib-folders-tip">Tip: drag a stack onto a folder to move it.</p>
                        </nav>

                        <div className="lib-grid-wrap">
                            {moveNotice && <p className="lib-move-notice" role="status"><i className="bi bi-check-circle" aria-hidden="true"></i>{moveNotice}</p>}
                            <div className="lib-grid">
                                {visibleStacks
                                    ? visibleStacks.map(stackCard)
                                    : <StackPlaceholders />}
                            </div>
                            {visibleStacks?.length === 0 && <p className="lib-empty">{emptyText}</p>}
                        </div>
                    </div>
                </section>}
            </main>
        </div>
    )
}

// ==============================PLACEHOLDERS==================================

// Grey shapes in the place of stacks while they load.
function StackPlaceholders() {
    return <>
        {[0, 1, 2, 3, 4, 5].map(index => (
            <div key={index} className="lib-card lib-card-placeholder" aria-hidden="true">
                <span className="lib-card-cover"><span className="lib-card-face"></span></span>
                <span className="lib-card-body"><span></span><span></span></span>
            </div>
        ))}
        <span className="sr-only" role="status">Loading your stacks…</span>
    </>
}

// ==============================DIALOGS==================================

// Shared frame: closes on Escape or a click outside, keeps errors inside.
function DialogFrame({title, onClose, onSubmit, children, actions}: {
    title: string
    onClose: () => void
    onSubmit: (event: FormEvent<HTMLFormElement>) => void
    children?: ReactNode
    actions: ReactNode
}) {
    useEffect(() => {
        function closeOnEscape(event: KeyboardEvent) {
            if (event.key === "Escape") onClose()
        }
        document.addEventListener("keydown", closeOnEscape)
        return () => document.removeEventListener("keydown", closeOnEscape)
    }, [onClose])

    return (
        <div className="library-modal" role="dialog" aria-modal="true" aria-labelledby="library-dialog-title">
            <button type="button" className="library-modal-mask" onClick={onClose} aria-label="Close" tabIndex={-1}></button>
            <form className="library-modal-card" onSubmit={onSubmit}>
                <h2 id="library-dialog-title">{title}</h2>
                {children}
                <div className="library-modal-actions">{actions}</div>
            </form>
        </div>
    )
}

// Runs an async action, showing a busy state and any error in the dialog.
function useDialogAction(onClose: () => void) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    async function run(action: () => Promise<unknown>) {
        setBusy(true)
        setError(null)
        try {
            await action()
            onClose()
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
            setBusy(false)
        }
    }
    return {busy, error, run}
}

function NameDialog({title, submitLabel, initial = '', onClose, onSubmit}: {
    title: string
    submitLabel: string
    initial?: string
    onClose: () => void
    onSubmit: (name: string) => Promise<unknown>
}) {
    const [name, setName] = useState(initial)
    const {busy, error, run} = useDialogAction(onClose)
    const trimmed = name.trim()
    const unchanged = trimmed === initial.trim()

    return (
        <DialogFrame
            title={title}
            onClose={onClose}
            onSubmit={(event) => {
                event.preventDefault()
                if (trimmed && !unchanged) run(() => onSubmit(trimmed))
            }}
            actions={<>
                <button type="button" onClick={onClose}>Cancel</button>
                <button type="submit" disabled={!trimmed || unchanged || busy}>
                    {busy ? "Saving…" : submitLabel}
                </button>
            </>}
        >
            <label className="library-field">
                Name
                <input
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    maxLength={LIMITS.folderName}
                    placeholder="Biology notes"
                    autoFocus
                    required
                />
            </label>
            {error && <p className="library-dialog-error" role="alert">{error}</p>}
        </DialogFrame>
    )
}

function ConfirmDialog({title, confirmLabel, danger = false, onClose, onConfirm, children}: {
    title: string
    confirmLabel: string
    danger?: boolean
    onClose: () => void
    onConfirm: () => Promise<unknown>
    children: ReactNode
}) {
    const {busy, error, run} = useDialogAction(onClose)
    return (
        <DialogFrame
            title={title}
            onClose={onClose}
            onSubmit={(event) => {
                event.preventDefault()
                run(onConfirm)
            }}
            actions={<>
                <button type="button" onClick={onClose} autoFocus>Cancel</button>
                <button type="submit" className={danger ? "library-button-danger" : undefined} disabled={busy}>
                    {busy ? "Working…" : confirmLabel}
                </button>
            </>}
        >
            <p className="library-dialog-text">{children}</p>
            {error && <p className="library-dialog-error" role="alert">{error}</p>}
        </DialogFrame>
    )
}

function MoveDialog({stack, folders, onClose, onMove, onNewFolder}: {
    stack: Stack
    folders: Folder[]
    onClose: () => void
    onMove: (folderId: number | null) => Promise<unknown>
    onNewFolder: () => void
}) {
    const [choice, setChoice] = useState<number | null>(stack.folder_id ?? null)
    const {busy, error, run} = useDialogAction(onClose)
    const options: {id: number | null, label: string}[] = [
        {id: null, label: "No folder (My stacks)"},
        ...folders.map(folder => ({id: folder.folder_id, label: folder.folder_name}))
    ]

    return (
        <DialogFrame
            title={`Move “${stackName(stack)}”`}
            onClose={onClose}
            onSubmit={(event) => {
                event.preventDefault()
                run(() => onMove(choice))
            }}
            actions={<>
                <button type="button" onClick={onClose}>Cancel</button>
                <button type="submit" disabled={busy || choice === (stack.folder_id ?? null)}>
                    {busy ? "Moving…" : "Move"}
                </button>
            </>}
        >
            {folders.length === 0 ?
                <p className="library-dialog-text">
                    You don't have any folders yet.{" "}
                    <button type="button" className="library-link-button" onClick={onNewFolder}>Create one</button>
                </p> :
                <fieldset className="library-move-list">
                    <legend className="sr-only">Folder</legend>
                    {options.map(option => (
                        <label key={option.id ?? 'none'} className="library-move-option">
                            <input
                                type="radio"
                                name="folder"
                                checked={choice === option.id}
                                onChange={() => setChoice(option.id)}
                            />
                            <i className={`bi ${option.id ? "bi-folder2" : "bi-collection"}`} aria-hidden="true"></i>
                            {option.label}
                        </label>
                    ))}
                </fieldset>}
            {error && <p className="library-dialog-error" role="alert">{error}</p>}
        </DialogFrame>
    )
}

/** "in 3 days", "tomorrow", "on Thursday" for a YYYY-MM-DD day after `today`. */
function whenDue(day: string, today: string) {
    const days = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
    if (days <= 1) return 'tomorrow'
    if (days < 7) return `on ${new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {weekday: 'long', timeZone: 'UTC'})}`
    return `in ${days} days`
}

/** Cards studied today against the daily goal, plus the streak and the last 7 days. */
function TodayStrip({review}: {review: ReviewSummary}) {
    const [goal, setGoal] = useState(review.goal)
    const [picking, setPicking] = useState(false)
    const [goalError, setGoalError] = useState(false)
    const done = review.today_cards
    const left = Math.max(0, goal - done)
    const met = left === 0
    const radius = 26
    const circumference = 2 * Math.PI * radius
    const fill = Math.min(1, done / goal)

    async function chooseGoal(next: number) {
        const previous = goal
        setGoal(next)
        setPicking(false)
        setGoalError(false)
        try {
            await post('/dailygoal', {goal: next})
        } catch {
            setGoal(previous)
            setGoalError(true)
        }
    }

    const streakNote = review.streak === 0
        ? 'Study today to start one.'
        : done > 0 ? 'You studied today. See you tomorrow!' : 'Study today to keep it going.'

    return (
        <section className="lib-today" aria-label="Today">
            <div className={`lib-today-tile lib-today-goal${met ? ' lib-today-met' : ''}`}>
                <svg className="lib-ring" viewBox="0 0 64 64" role="img" aria-label={`${done} of ${goal} cards studied today`}>
                    <circle cx="32" cy="32" r={radius} className="lib-ring-track" />
                    <circle
                        cx="32" cy="32" r={radius}
                        className="lib-ring-fill"
                        strokeDasharray={circumference}
                        strokeDashoffset={circumference * (1 - fill)}
                    />
                    {met
                        ? <path d="M23 33l6 6 12-13" className="lib-ring-check" />
                        : <text x="32" y="37" textAnchor="middle" className="lib-ring-text">{done}</text>}
                </svg>
                <div className="lib-today-text">
                    <p className="lib-today-label">Today’s goal · {goal} cards</p>
                    <h2>{met ? 'Goal met. Nice work!' : done === 0 ? `Study ${goal} cards today` : `${left} more ${left === 1 ? 'card' : 'cards'} to go`}</h2>
                    <button type="button" className="lib-today-edit" aria-expanded={picking} onClick={() => setPicking(open => !open)}>
                        Change goal
                    </button>
                    {picking &&
                        <div className="lib-goal-picker" role="group" aria-label="Cards a day">
                            {DAILY_GOALS.map(option => (
                                <button key={option} type="button" aria-pressed={option === goal} onClick={() => chooseGoal(option)}>
                                    {option}
                                </button>
                            ))}
                        </div>}
                    {goalError && <p className="lib-today-error" role="alert">Couldn’t save your goal. Try again.</p>}
                </div>
            </div>

            <div className="lib-today-tile lib-today-streak">
                <span className={`lib-flame${review.streak > 0 ? ' lib-flame-on' : ''}`} aria-hidden="true"><i className="bi bi-fire"></i></span>
                <div className="lib-today-text">
                    <p className="lib-today-label">Streak</p>
                    <h2><span className="lib-today-big">{review.streak}</span> {review.streak === 1 ? 'day' : 'days'}</h2>
                    <p className="lib-today-note">{streakNote}</p>
                </div>
                <ol className="lib-week" aria-label="Last 7 days">
                    {review.week.map(day => {
                        const date = new Date(`${day.day}T00:00:00Z`)
                        const name = date.toLocaleDateString(undefined, {weekday: 'long', timeZone: 'UTC'})
                        const isToday = day.day === review.today
                        return (
                            <li
                                key={day.day}
                                className={`${day.cards > 0 ? 'lib-week-on' : ''}${isToday ? ' lib-week-today' : ''}`}
                                aria-label={`${isToday ? 'Today' : name}: ${day.cards ? `${day.cards} cards` : 'no study'}`}
                            >
                                <span aria-hidden="true">{name.charAt(0)}</span>
                            </li>
                        )
                    })}
                </ol>
            </div>
        </section>
    )
}

/** Today's spaced review: how many cards are due, from which stacks, and a way in. */
function DuePanel({review}: {review: ReviewSummary}) {
    const minutes = Math.max(1, Math.round(review.session * 8 / 60))
    const shown = review.stacks.slice(0, 4)
    const more = review.stacks.length - shown.length
    const knownPercent = review.scheduled ? Math.round(review.known / review.scheduled * 100) : 0

    if (review.scheduled === 0) {
        return (
            <section className="lib-due lib-due-intro" aria-labelledby="lib-due-heading">
                <span className="lib-due-icon" aria-hidden="true"><i className="bi bi-calendar2-check"></i></span>
                <div>
                    <h2 id="lib-due-heading">Daily review starts after your first test</h2>
                    <p>Test yourself on any stack. Notable then brings each card back just before you'd forget it: missed ones tomorrow, known ones days or weeks later.</p>
                </div>
            </section>
        )
    }

    if (review.due === 0) {
        return (
            <section className="lib-due lib-due-clear" aria-labelledby="lib-due-heading">
                <span className="lib-due-icon" aria-hidden="true"><i className="bi bi-check2-circle"></i></span>
                <div className="lib-due-text">
                    <h2 id="lib-due-heading">All caught up</h2>
                    <p>
                        {review.next
                            ? <>Next review {whenDue(review.next.day, review.today)}: <strong>{review.next.cards} {review.next.cards === 1 ? 'card' : 'cards'}</strong>.</>
                            : 'Nothing else is planned yet.'}
                    </p>
                </div>
                <Mastery known={review.known} scheduled={review.scheduled} percent={knownPercent} />
            </section>
        )
    }

    return (
        <section className="lib-due" aria-labelledby="lib-due-heading">
            <div className="lib-due-main">
                <p className="lib-due-eyebrow"><i className="bi bi-calendar2-check" aria-hidden="true"></i> Due today</p>
                <h2 id="lib-due-heading">
                    <span className="lib-due-count">{review.due}</span> {review.due === 1 ? 'card' : 'cards'} to review
                </h2>
                <p className="lib-due-meta">
                    About {minutes} min
                    {review.due > review.session && <> · doing {review.session} now, the rest stay due</>}
                </p>
                <ul className="lib-due-stacks" aria-label="Due from these stacks">
                    {shown.map(stack => (
                        <li key={stack.stack_id}>
                            <span className="lib-due-dot" style={{background: stack.bg_color}} aria-hidden="true"></span>
                            <span className="lib-due-name">{stack.title}</span>
                            <span className="lib-due-n">{stack.due}</span>
                        </li>
                    ))}
                    {more > 0 && <li className="lib-due-more">+{more} more</li>}
                </ul>
            </div>
            <div className="lib-due-side">
                <Link to="/main/quiz/due?start=test" className="lib-due-start">
                    <span>Start review</span>
                    <span className="lib-chip" aria-hidden="true"><i className="bi bi-arrow-right"></i></span>
                </Link>
                <Mastery known={review.known} scheduled={review.scheduled} percent={knownPercent} />
            </div>
        </section>
    )
}

function Mastery({known, scheduled, percent}: {known: number, scheduled: number, percent: number}) {
    return (
        <div className="lib-due-mastery">
            <span><strong>{known}</strong> of {scheduled} cards known</span>
            <span className="lib-due-bar" role="img" aria-label={`${percent}% of planned cards known`}>
                <span style={{width: `${percent}%`}}></span>
            </span>
        </div>
    )
}
