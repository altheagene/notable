import type { Route } from "./+types/shared";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Form, Link, redirect, useLoaderData, useLocation, useNavigation, useSearchParams } from "react-router";
import notable_logo from '../images/notable_logo.png'
import { Sparkle } from "../components/quizChrome";

// A stack someone shared with a link: /s/<token>. Anyone can look; people with an
// account can save their own copy. Logged in, it opens inside the app at /main/s/<token>.

type SharedCard = { question: string, answer: string, image: string | null, card_type?: string, wrong_answers?: string[] }
type SharedStack = {
    title: string
    description: string
    bg_color: string
    border_color: string
    cover_image: string
    tags: string[]
    owner: string
    username: string
    owner_color: string
    official: boolean
    public: boolean
    copies: number
    is_owner: boolean
    cards: SharedCard[]
}
type LoaderData =
    | { status: 'ok', stack: SharedStack, loggedIn: boolean, token: string }
    | { status: 'gone' | 'busy' | 'error' }

export function meta({ loaderData }: Route.MetaArgs) {
    const loaded = loaderData as LoaderData | undefined
    if (!loaded || loaded.status !== 'ok') {
        return [{ title: "Shared stack · Notable" }, { name: "robots", content: "noindex" }]
    }
    const { stack } = loaded
    const by = stack.official ? 'the Notable team' : `@${stack.owner}`
    const summary = stack.description || `${stack.cards.length} flashcards shared by ${by}.`
    return [
        { title: `${stack.title} · Notable` },
        { name: "description", content: summary },
        { property: "og:title", content: `${stack.title}: flashcards on Notable` },
        { property: "og:description", content: summary },
        // Link-only stacks stay out of search engines; stacks on Explore are public.
        ...(stack.public ? [] : [{ name: "robots", content: "noindex" }]),
    ]
}

export async function loader({ request, params }: Route.LoaderArgs): Promise<LoaderData> {
    const { BACKEND_URL, backendHeaders, getToken, getUserId } = await import('../sessions.server')
    const session = await getToken(request)
    const token = params.token ?? ''
    const url = new URL(request.url)
    if (url.pathname.startsWith('/s/') && await getUserId(request)) {
        throw redirect(`/main${url.pathname}${url.search}`)
    }
    let response: Response
    try {
        response = await fetch(`${BACKEND_URL}/shared/view`, {
            method: 'POST',
            headers: backendHeaders(request, session),
            body: JSON.stringify({ token }),
        })
    } catch {
        return { status: 'error' }
    }
    if (response.status === 404) return { status: 'gone' }
    if (response.status === 429) return { status: 'busy' }
    if (!response.ok) return { status: 'error' }
    return { status: 'ok', stack: await response.json(), loggedIn: Boolean(session), token }
}

export async function action({ request, params }: Route.ActionArgs) {
    const { BACKEND_URL, backendHeaders, getToken } = await import('../sessions.server')
    const session = await getToken(request)
    const here = `/s/${params.token}`
    if (!session) {
        return redirect(`/loginregister?type=login&next=${encodeURIComponent(here)}`)
    }
    const form = await request.formData()
    if (form.get('intent') === 'report') {
        const response = await fetch(`${BACKEND_URL}/shared/report`, {
            method: 'POST',
            headers: backendHeaders(request, session),
            body: JSON.stringify({ token: params.token, reason: form.get('reason') }),
        }).catch(() => null)
        if (response?.status === 401) {
            return redirect(`/loginregister?type=login&next=${encodeURIComponent(here)}`)
        }
        if (!response?.ok) {
            const body = await response?.json().catch(() => null)
            return { reportError: typeof body?.detail === 'string' ? body.detail : "We couldn't send the report. Try again." }
        }
        return { reported: true }
    }
    const response = await fetch(`${BACKEND_URL}/shared/copy`, {
        method: 'POST',
        headers: backendHeaders(request, session),
        body: JSON.stringify({ token: params.token }),
    }).catch(() => null)
    if (response?.status === 401) {
        return redirect(`/loginregister?type=login&next=${encodeURIComponent(here)}`)
    }
    if (!response?.ok) {
        const body = await response?.json().catch(() => null)
        return { error: typeof body?.detail === 'string' ? body.detail : "We couldn't save a copy. Try again." }
    }
    const { stack_id } = await response.json()
    return redirect(`/main/mystack/${stack_id}?copied=1`)
}

type ActionData = { error?: string, reportError?: string, reported?: boolean } | undefined

export default function Shared({ actionData }: Route.ComponentProps) {
    const data = useLoaderData<typeof loader>()
    const [searchParams] = useSearchParams()
    const fromExplore = searchParams.get('from') === 'explore'
    // Inside the app, its top bar replaces this page's own; only the way back stays.
    const inApp = useLocation().pathname.startsWith('/main/')
    const explore = inApp ? '/main/explore' : '/explore'
    const back = (e: MouseEvent) => { if (window.history.length > 1) { e.preventDefault(); window.history.back() } }
    return (
        <div className={`sh${inApp ? ' sh-in-app' : ''}`}>
            {inApp
                ? fromExplore &&
                  <div className="sh-app-back">
                      <Link to={explore} className="sh-nav-link" onClick={back}>
                          <i className="bi bi-arrow-left" aria-hidden="true"></i> Back to Explore
                      </Link>
                  </div>
                : <nav className="sh-nav">
                <Link to="/" className="sh-brand"><img src={notable_logo} alt="Notable" /></Link>
                <div className="sh-nav-links">
                    {fromExplore
                        ? <Link to="/explore" className="sh-nav-link" onClick={back}>
                            <i className="bi bi-arrow-left" aria-hidden="true"></i> Back to Explore
                          </Link>
                        : <Link to="/explore" className="sh-nav-link">Explore</Link>}
                    <Link to="/" className="sh-nav-link sh-nav-about">What's Notable?</Link>
                </div>
            </nav>}
            {data.status === 'ok'
                ? <SharedView stack={data.stack} loggedIn={data.loggedIn} token={data.token} actionData={actionData as ActionData} />
                : <Unavailable reason={data.status} explore={explore} />}
        </div>
    )
}

// The owner's name opens their profile, which exists only while the stack is public.
function OwnerLink({ username, inApp, children }: { username: string, inApp: boolean, children: ReactNode }) {
    if (!username) return <span className="sh-owner">{children}</span>
    return <Link to={`${inApp ? '/main' : ''}/u/${encodeURIComponent(username)}`} className="sh-owner sh-owner-link">{children}</Link>
}

function SharedView({ stack, loggedIn, token, actionData }: { stack: SharedStack, loggedIn: boolean, token: string, actionData: ActionData }) {
    const inApp = useLocation().pathname.startsWith('/main/')
    const navigation = useNavigation()
    const saving = navigation.state !== 'idle' && navigation.formMethod?.toLowerCase() === 'post' && navigation.formData?.get('intent') !== 'report'
    const count = stack.cards.length
    const error = actionData?.error
    const [reporting, setReporting] = useState(false)
    return (
        <main>
            <header className="sh-hero">
                <Sparkle className="sh-spark sh-spark-a" />
                <Sparkle className="sh-spark sh-spark-b" />
                <div className="sh-hero-inner">
                    <div className="sh-deck" aria-hidden="true" style={{ ['--deck' as string]: stack.bg_color }}>
                        <span className="sh-deck-back sh-deck-back-2"></span>
                        <span className="sh-deck-back sh-deck-back-1"></span>
                        <span className="sh-deck-front" style={stack.cover_image ? { backgroundImage: `url(${stack.cover_image})` } : undefined}></span>
                    </div>
                    <div className="sh-hero-text">
                        <p className="sh-eyebrow">
                            <OwnerLink username={stack.username} inApp={inApp}>
                                <span className={`sh-owner-avatar${stack.official ? ' is-official' : ''}`}
                                      style={!stack.official && stack.owner_color ? { background: stack.owner_color } : undefined}
                                      aria-hidden="true">{stack.official ? 'N' : stack.owner.charAt(0).toUpperCase()}</span>
                                {stack.official ? <>By the Notable team <i className="bi bi-patch-check-fill" aria-label="Official"></i></> : <>Shared by @{stack.owner}</>}
                            </OwnerLink>
                            {stack.public && <span className="sh-public-tag"><i className="bi bi-globe2" aria-hidden="true"></i> On Explore</span>}
                        </p>
                        <h1>{stack.title}</h1>
                        {stack.description && <p className="sh-desc">{stack.description}</p>}
                        <p className="sh-meta">
                            {count} {count === 1 ? 'card' : 'cards'}
                            {stack.copies > 0 && <> · saved {stack.copies} {stack.copies === 1 ? 'time' : 'times'}</>}
                            {stack.tags.length > 0 && <> · {stack.tags.map(tag => `#${tag}`).join(' ')}</>}
                        </p>
                    </div>
                    <div className="sh-cta">
                        {stack.is_owner
                            ? <p className="sh-owner-note"><i className="bi bi-person-check" aria-hidden="true"></i> This is your stack. Others see it just like this.</p>
                            : <Form method="post">
                                <input type="hidden" name="intent" value="copy" />
                                <button type="submit" className="sh-save" disabled={saving || count === 0}>
                                    {saving ? 'Saving…' : loggedIn ? 'Save a copy to my stacks' : 'Log in to save a copy'}
                                    <span className="sh-save-chip" aria-hidden="true"><i className="bi bi-plus-lg"></i></span>
                                </button>
                              </Form>}
                        {!loggedIn && !stack.is_owner &&
                            <p className="sh-cta-note">New to Notable? <Link to="/loginregister?type=signup">Make a free account</Link>, then come back to this link.</p>}
                        {error && <p className="sh-error" role="alert">{error}</p>}
                    </div>
                </div>
            </header>
            <div className="sh-scallop" aria-hidden="true"></div>

            <section className="sh-cards" aria-label="Cards">
                <p className="sh-hint">Tap a card to see its answer.</p>
                {count === 0
                    ? <p className="sh-empty">This stack has no cards yet.</p>
                    : <ol className="sh-grid">
                        {stack.cards.map((card, index) => <FlipCard key={index} card={card} number={index + 1} />)}
                      </ol>}
                {!stack.is_owner &&
                    <p className="sh-report-row">
                        {actionData?.reported
                            ? <span role="status"><i className="bi bi-check-circle" aria-hidden="true"></i> Thanks. We'll take a look.</span>
                            : <button type="button" className="sh-report" onClick={() => setReporting(true)}>
                                <i className="bi bi-flag" aria-hidden="true"></i> Report this stack
                              </button>}
                    </p>}
            </section>
            {reporting && !actionData?.reported &&
                <ReportDialog loggedIn={loggedIn} token={token} error={actionData?.reportError} onClose={() => setReporting(false)} />}
        </main>
    )
}

const REPORT_REASONS = [
    { id: 'spam', label: 'Spam or advertising' },
    { id: 'inappropriate', label: 'Offensive or inappropriate' },
    { id: 'wrong', label: 'Lots of wrong answers' },
    { id: 'other', label: 'Something else' },
]

function ReportDialog({ loggedIn, token, error, onClose }: { loggedIn: boolean, token: string, error?: string, onClose: () => void }) {
    const ref = useRef<HTMLDialogElement>(null)
    const navigation = useNavigation()
    const sending = navigation.state !== 'idle' && navigation.formData?.get('intent') === 'report'
    useEffect(() => { if (ref.current && !ref.current.open) ref.current.showModal() }, [])
    return (
        <dialog ref={ref} className="sh-dialog" aria-labelledby="report-title"
                onCancel={(e) => { e.preventDefault(); onClose() }}
                onClick={(e) => { if (e.target === ref.current) onClose() }}>
            <div className="sh-dialog-head">
                <h2 id="report-title">Report this stack</h2>
                <button type="button" className="sh-dialog-close" aria-label="Close" onClick={onClose}><i className="bi bi-x-lg" aria-hidden="true"></i></button>
            </div>
            {loggedIn
                ? <Form method="post" className="sh-report-form">
                    <input type="hidden" name="intent" value="report" />
                    <fieldset>
                        <legend>What's wrong with it?</legend>
                        {REPORT_REASONS.map((reason, index) =>
                            <label key={reason.id} className="sh-report-reason">
                                <input type="radio" name="reason" value={reason.id} required defaultChecked={index === 0} />
                                {reason.label}
                            </label>)}
                    </fieldset>
                    <p className="sh-dialog-note">Reports are anonymous. Stacks reported by several people come off Explore.</p>
                    {error && <p className="sh-error" role="alert">{error}</p>}
                    <div className="sh-dialog-foot">
                        <button type="button" className="sh-dialog-cancel" onClick={onClose}>Cancel</button>
                        <button type="submit" className="sh-dialog-send" disabled={sending}>{sending ? 'Sending…' : 'Send report'}</button>
                    </div>
                  </Form>
                : <>
                    <p className="sh-dialog-note">Log in to report a stack. It keeps reports honest.</p>
                    <div className="sh-dialog-foot">
                        <button type="button" className="sh-dialog-cancel" onClick={onClose}>Cancel</button>
                        <Link to={`/loginregister?type=login&next=${encodeURIComponent(`/s/${token}`)}`} className="sh-dialog-send">Log in</Link>
                    </div>
                  </>}
        </dialog>
    )
}

function FlipCard({ card, number }: { card: SharedCard, number: number }) {
    const [flipped, setFlipped] = useState(false)
    return (
        <li>
            <button
                type="button"
                className={`sh-card${flipped ? ' is-flipped' : ''}`}
                aria-pressed={flipped}
                aria-label={flipped ? `Card ${number}, answer: ${card.answer}` : `Card ${number}, question: ${card.question} (show the answer)`}
                onClick={() => setFlipped(f => !f)}
            >
                <span className="sh-card-inner">
                    <span className="sh-card-face sh-card-front">
                        <span className="sh-card-num">{number}</span>
                        {card.image && <img src={card.image} alt="" loading="lazy" />}
                        <span className="sh-card-text">{card.question}</span>
                        {card.card_type === 'choice' && !!card.wrong_answers?.length &&
                            <span className="sh-card-options">{[card.answer, ...card.wrong_answers].sort().join(' · ')}</span>}
                        {card.card_type === 'truefalse' && <span className="sh-card-options">True or false?</span>}
                    </span>
                    <span className="sh-card-face sh-card-back">
                        <span className="sh-card-label">Answer</span>
                        <span className="sh-card-text">{card.answer}</span>
                    </span>
                </span>
            </button>
        </li>
    )
}

function Unavailable({ reason, explore }: { reason: 'gone' | 'busy' | 'error', explore: string }) {
    const copy = {
        gone: { title: "This link isn't shared anymore", body: "Whoever shared it may have turned sharing off or made a new link. Ask them for the new one." },
        busy: { title: "Slow down a little", body: "We've had a lot of requests from you. Try this link again in a few minutes." },
        error: { title: "We couldn't load this stack", body: "Something went wrong on our side. Try again in a moment." },
    }[reason]
    return (
        <main className="sh-gone">
            <Sparkle className="sh-spark sh-spark-a" />
            <h1>{copy.title}</h1>
            <p>{copy.body}</p>
            <Link to={explore} className="sh-save">
                Explore stacks
                <span className="sh-save-chip" aria-hidden="true"><i className="bi bi-arrow-right"></i></span>
            </Link>
        </main>
    )
}
