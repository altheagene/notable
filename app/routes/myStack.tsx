import type { Route } from "./+types/home";
import { useState, useRef, useEffect, type FormEvent, type ReactNode } from "react"
import { Link, useLoaderData, useNavigate, useOutletContext, useSearchParams } from "react-router"
import {API_URL, LIMITS} from '../config.js'
import Generate from '../components/generating'


export async function loader({request} : Route.LoaderArgs){
    const {getUserId} = await import('../sessions.server.js')
    return getUserId(request)
}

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
}

// One dialog at a time; each kind carries what it acts on.
type Dialog =
    | {kind: 'newFolder'}
    | {kind: 'renameFolder', folder: Folder}
    | {kind: 'deleteFolder', folder: Folder}
    | {kind: 'moveStack', stack: Stack}
    | {kind: 'deleteStack', stack: Stack}

const FOLDER_COLORS = ["sky", "mint", "peach", "lemon", "lilac"]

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

export default function MyFlashcards(){
    const navigate = useNavigate()
    useLoaderData<typeof loader>()
    const {searchQuery = ""} = useOutletContext<{searchQuery?: string}>() ?? {}
    const [searchParams, setSearchParams] = useSearchParams()
    const defaultColors = {
        bg_color: '#C2E2FA',
        border_color: '#31A1F5'
    }
    const [folders, setFolders] = useState<Folder[]>()
    const [stacks, setStacks] = useState<Stack[]>()
    const [dialog, setDialog] = useState<Dialog | null>(null)
    const aiPromptRef = useRef<HTMLInputElement>(null)
    const [isGenerating, setIsGenerating] = useState<boolean>(false)
    const [generateError, setGenerateError] = useState<string | null>(null)
    const [openMenuId, setOpenMenuId] = useState<number | null>(null)

    useEffect(() => {
        if (openMenuId == null) return
        function closeMenu(event: MouseEvent) {
            const target = event.target as Element | null
            if (target && !target.closest(".library-cover-menu")) {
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

    useEffect(() => {
        post('/getstacks', {}).then(setStacks).catch(() => setStacks([]))
        post('/getfolders', {}).then(data => setFolders(data.response)).catch(() => setFolders([]))
    }, [])

    // ==============================DERIVED STATE==================================

    // An open folder lives in the URL (?folder=12), so Back and reload keep it.
    const openFolderId = Number(searchParams.get('folder')) || null
    const openFolder = folders?.find(folder => folder.folder_id === openFolderId)

    // Opening or leaving a folder keeps your place and moves focus to the
    // stacks heading, instead of jumping back to the generator at the top.
    const focusStacksHeading = useRef(false)
    function openFolderView(folderId: number | null) {
        focusStacksHeading.current = true
        setSearchParams(folderId ? {folder: String(folderId)} : {}, {preventScrollReset: true})
    }
    useEffect(() => {
        if (!focusStacksHeading.current) return
        focusStacksHeading.current = false
        const heading = document.getElementById('library-stacks-heading')
        heading?.focus({preventScroll: true})
        heading?.scrollIntoView({block: 'center', behavior: 'smooth'})
    }, [openFolderId])

    // Counted from the loaded stacks so moves and deletes show up at once.
    function folderCount(folder: Folder) {
        return stacks
            ? stacks.filter(stack => stack.folder_id === folder.folder_id).length
            : Number(folder.stack_count ?? 0)
    }

    const query = searchQuery.trim().toLowerCase()
    const visibleFolders = folders?.filter((folder) =>
        !query || String(folder.folder_name ?? "").toLowerCase().includes(query)
    )
    const visibleStacks = stacks?.filter((stack) =>
        (!openFolder || stack.folder_id === openFolder.folder_id) &&
        (!query || String(stack.stack_title ?? "").toLowerCase().includes(query))
    )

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
        if (openFolderId === folder.folder_id) openFolderView(null)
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
        const result = await post('/createstack', {
            stack_title: '',
            stack_description: '',
            bg_color: defaultColors.bg_color,
            border_color: defaultColors.border_color,
            folder_id: openFolder?.folder_id ?? null
        })
        navigate(`/main/mystack/${result.id}`)
    }

    async function generateAIStack(event?: FormEvent<HTMLFormElement>){
        event?.preventDefault()
        if(aiPromptRef.current) {
            const prompt = aiPromptRef.current.value

            //check if there is input in prompt
            if(prompt.trim().length <= 0){
                setGenerateError("Type a topic first, like “photosynthesis”.")
                aiPromptRef.current.focus()
                return;
            }
            setGenerateError(null)
            setIsGenerating(true)
            try {
                const result = await post('/api/ai', {prompt: prompt})
                // AI text can run long; trim it to what the database stores.
                const cards = result.response.cards.map((card: {question: string, answer: string}) => ({
                    question: String(card.question ?? '').slice(0, LIMITS.cardText),
                    answer: String(card.answer ?? '').slice(0, LIMITS.cardText)
                }));
                const stack_title = String(result.response.stackTitle ?? '').slice(0, LIMITS.title);
                const stack_description = String(result.response.stackDescription ?? '').slice(0, LIMITS.description);

                const created = await post('/createstack', {
                    stack_title: stack_title,
                    stack_description: stack_description,
                    bg_color: defaultColors.bg_color,
                    border_color: defaultColors.border_color,
                    folder_id: openFolder?.folder_id ?? null
                })
                await post('/add_multiple_cards', {stack_id: created.id, cards: cards})
                navigate(`/main/mystack/${created.id}`)
            } catch (err) {
                setGenerateError(err instanceof Error
                    ? err.message
                    : "Couldn't generate that stack. Please try again.")
                setIsGenerating(false)
            }
        }
    }

    // ==============================ELEMENTS==================================

    // Each folder keeps one pastel, used on its tile and on its stacks' chips.
    function folderTint(folderId: number | null) {
        const index = folders?.findIndex(folder => folder.folder_id === folderId) ?? -1
        return index < 0 ? null : FOLDER_COLORS[index % FOLDER_COLORS.length]
    }

    function coverStyle(stack: Stack) {
        return stack.cover_image
            ? {backgroundImage: `url(${stack.cover_image})`}
            : {backgroundColor: stack.bg_color || "#c5e4f8"}
    }

    const folderElements = visibleFolders?.map((folder) => {
        const count = folderCount(folder)
        const inside = stacks?.filter(stack => stack.folder_id === folder.folder_id).slice(0, 3) ?? []
        return(
            <button
                type="button"
                key={folder.folder_id}
                className={`library-tile library-tile-folder library-tint-${folderTint(folder.folder_id)}`}
                onClick={() => openFolderView(folder.folder_id)}
                aria-label={`Open ${folder.folder_name}, ${plural(count, 'stack')}`}
            >
                <span className="library-tile-icon" aria-hidden="true">
                    <i className="bi bi-folder2"></i>
                </span>
                <span className="library-tile-text">
                    <span className="library-tile-title" title={folder.folder_name}>{folder.folder_name}</span>
                    <span className="library-tile-meta">{plural(count, 'stack')}</span>
                </span>
                {/* A peek at what's inside: up to three stack covers */}
                {inside.length > 0 &&
                    <span className="library-tile-peek" aria-hidden="true">
                        {inside.map(stack => <span key={stack.stack_id} style={coverStyle(stack)}></span>)}
                    </span>}
            </button>
        )
    })

    const stackElements = visibleStacks?.map((stack) => {
        const name = stackName(stack)
        const isEmpty = Number(stack.length) === 0
        const folder = !openFolder && stack.folder_id
            ? folders?.find(item => item.folder_id === stack.folder_id)
            : undefined
        return(
            <article key={stack.stack_id} className="library-tile library-tile-stack">
                {/* An empty stack has nothing to study, so it opens the editor */}
                <Link
                    className="library-tile-hit"
                    to={isEmpty ? `/main/mystack/${stack.stack_id}` : `/main/quiz/${stack.stack_id}`}
                    aria-label={isEmpty ? `Add cards to ${name}` : `Study ${name}`}
                >
                    <span className="library-tile-thumb" style={coverStyle(stack)} aria-hidden="true"></span>
                    <span className="library-tile-text">
                        <span className="library-tile-title" title={name}>{name}</span>
                        <span className="library-tile-meta">
                            <span>{isEmpty ? "No cards yet" : plural(Number(stack.length), 'card')}</span>
                            {folder &&
                                <span className={`library-chip library-tint-${folderTint(folder.folder_id)}`}>
                                    <i className="bi bi-folder2" aria-hidden="true"></i>{" "}
                                    {folder.folder_name}
                                </span>}
                        </span>
                    </span>
                </Link>
                <div className="library-cover-menu library-tile-actions">
                    <Link
                        className="library-cover-kebab library-cover-edit"
                        to={`/main/mystack/${stack.stack_id}`}
                        aria-label={`Edit ${name}`}
                        title="Edit"
                    >
                        <i className="bi bi-pencil" aria-hidden="true"></i>
                    </Link>
                    <button
                        type="button"
                        className="library-cover-kebab"
                        aria-label={`More actions for ${name}`}
                        aria-expanded={openMenuId === stack.stack_id}
                        aria-haspopup="menu"
                        onClick={() => setOpenMenuId((current) => current === stack.stack_id ? null : stack.stack_id)}
                    >
                        <i className="bi bi-three-dots-vertical" aria-hidden="true"></i>
                    </button>
                    {openMenuId === stack.stack_id &&
                        <div className="library-cover-menu-list" role="menu">
                            <Link
                                role="menuitem"
                                to={`/main/mystack/${stack.stack_id}`}
                                onClick={() => setOpenMenuId(null)}
                            >
                                Edit
                            </Link>
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                    setOpenMenuId(null)
                                    setDialog({kind: 'moveStack', stack})
                                }}
                            >
                                Move to folder…
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                className="library-menu-danger"
                                onClick={() => {
                                    setOpenMenuId(null)
                                    setDialog({kind: 'deleteStack', stack})
                                }}
                            >
                                Delete…
                            </button>
                        </div>}
                </div>
            </article>
        )
    })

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
                        ? <>Its {plural(count, 'stack')} won't be deleted. {count === 1 ? "It moves" : "They move"} back to My stacks.</>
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

    const stacksEmptyText = query
        ? "No stacks match that search."
        : openFolder
            ? "This folder is empty. Move a stack here from its ⋮ menu, or start a new one."
            : "Your first cover goes here — generate a topic or start empty."

    return(
        <div className="library">
            {isGenerating && <Generate />}
            {renderDialog()}
            {/* A compact bar, so your own stacks are visible on the first screen */}
            <header className="library-hero">
                <form className="library-generator" onSubmit={generateAIStack}>
                    <label className="library-generator-title" htmlFor="library-topic">
                        <i className="bi bi-stars" aria-hidden="true"></i>
                        Generate a stack with AI
                    </label>
                    <div className="library-generator-row">
                        <input
                            id="library-topic"
                            ref={aiPromptRef}
                            maxLength={LIMITS.description}
                            placeholder="Try mitosis, Spanish verbs, or algebra"
                            aria-describedby={generateError ? "library-generate-error" : undefined}
                            aria-invalid={generateError ? true : undefined}
                            onChange={() => generateError && setGenerateError(null)}
                        />
                        <button type="submit">
                            <i className="bi bi-stars" aria-hidden="true"></i>
                            Generate
                        </button>
                    </div>
                    {generateError &&
                        <p id="library-generate-error" className="library-generator-error" role="alert">
                            <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
                            {generateError}
                        </p>}
                </form>
                <div className="library-wave" aria-hidden="true"></div>
            </header>
            <h1 className="sr-only">My stacks</h1>

            {!openFolder &&
                <section className="library-shelf" aria-labelledby="library-folders-heading">
                    <h2 id="library-folders-heading">
                        My folders
                        {folders && <span className="library-shelf-count">{folders.length}</span>}
                    </h2>
                    <div className="library-grid library-grid-folders">
                        <button type="button" className="library-tile library-tile-create" onClick={() => setDialog({kind: 'newFolder'})}>
                            <span className="library-tile-icon" aria-hidden="true">
                                <i className="bi bi-folder-plus"></i>
                            </span>
                            <span className="library-tile-text">
                                <span className="library-tile-title">New folder</span>
                            </span>
                        </button>
                        {folderElements ?? <FolderPlaceholders />}
                        {visibleFolders?.length === 0 && query &&
                            <p className="library-empty">No folders match that search.</p>}
                    </div>
                </section>}

            <section className="library-shelf" aria-labelledby="library-stacks-heading">
                {openFolder ?
                    <div className="library-folder-header">
                        <button type="button" className="library-back" onClick={() => openFolderView(null)}>
                            <i className="bi bi-arrow-left" aria-hidden="true"></i>
                            All stacks
                        </button>
                        <div className="library-folder-title">
                            <h2 id="library-stacks-heading" tabIndex={-1}>
                                <i className="bi bi-folder2-open" aria-hidden="true"></i>
                                {openFolder.folder_name}
                            </h2>
                            <span>{plural(folderCount(openFolder), 'stack')}</span>
                            <div className="library-folder-actions">
                                <button type="button" onClick={() => setDialog({kind: 'renameFolder', folder: openFolder})}>
                                    <i className="bi bi-pencil" aria-hidden="true"></i>
                                    Rename
                                </button>
                                <button type="button" onClick={() => setDialog({kind: 'deleteFolder', folder: openFolder})}>
                                    <i className="bi bi-trash3" aria-hidden="true"></i>
                                    Delete folder
                                </button>
                            </div>
                        </div>
                    </div> :
                    <h2 id="library-stacks-heading" tabIndex={-1}>
                        My stacks
                        {stacks && <span className="library-shelf-count">{stacks.length}</span>}
                    </h2>}
                <div className="library-grid">
                    <button type="button" className="library-tile library-tile-create" onClick={createNewStack}>
                        <span className="library-tile-icon" aria-hidden="true">
                            <i className="bi bi-plus-lg"></i>
                        </span>
                        <span className="library-tile-text">
                            <span className="library-tile-title">New stack</span>
                            <span className="library-tile-meta">
                                {openFolder ? `Blank deck in ${openFolder.folder_name}` : "Start a blank deck"}
                            </span>
                        </span>
                    </button>
                    {stackElements ?? <StackPlaceholders />}
                    {visibleStacks?.length === 0 &&
                        <p className="library-empty">{stacksEmptyText}</p>}
                </div>
            </section>
        </div>
    )
}

// ==============================PLACEHOLDERS==================================

// Grey shapes in the place of folders and stacks while they load.
function FolderPlaceholders() {
    return <>
        {[0, 1, 2].map(index => (
            <div key={index} className="library-tile library-tile-placeholder" aria-hidden="true">
                <span className="library-tile-icon"></span>
                <span className="library-tile-text"><span></span><span></span></span>
            </div>
        ))}
        <span className="sr-only" role="status">Loading folders…</span>
    </>
}

function StackPlaceholders() {
    return <>
        {[0, 1, 2, 3, 4].map(index => (
            <div key={index} className="library-tile library-tile-placeholder" aria-hidden="true">
                <span className="library-tile-thumb"></span>
                <span className="library-tile-text"><span></span><span></span></span>
            </div>
        ))}
        <span className="sr-only" role="status">Loading stacks…</span>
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
