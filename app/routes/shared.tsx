import type { Route } from "./+types/shared";
import { useState } from "react";
import { Form, Link, redirect, useLoaderData, useNavigation } from "react-router";
import notable_logo from '../images/notable_logo.png'
import { Sparkle } from "../components/quizChrome";

// A stack someone shared with a link: /s/<token>. Anyone can look; people with an
// account can save their own copy.

type SharedCard = { question: string, answer: string, image: string | null, card_type?: string, wrong_answers?: string[] }
type SharedStack = {
    title: string
    description: string
    bg_color: string
    border_color: string
    cover_image: string
    tags: string[]
    owner: string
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
    const summary = stack.description || `${stack.cards.length} flashcards shared by ${stack.owner}.`
    return [
        { title: `${stack.title} · Notable` },
        { name: "description", content: summary },
        { property: "og:title", content: `${stack.title}: flashcards on Notable` },
        { property: "og:description", content: summary },
        // Links are private by default: keep them out of search engines.
        { name: "robots", content: "noindex" },
    ]
}

export async function loader({ request, params }: Route.LoaderArgs): Promise<LoaderData> {
    const { BACKEND_URL, backendHeaders, getToken } = await import('../sessions.server')
    const session = await getToken(request)
    const token = params.token ?? ''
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

export default function Shared({ actionData }: Route.ComponentProps) {
    const data = useLoaderData<typeof loader>()
    return (
        <div className="sh">
            <nav className="sh-nav">
                <Link to="/" className="sh-brand"><img src={notable_logo} alt="Notable" /></Link>
                <Link to="/" className="sh-nav-link">What's Notable?</Link>
            </nav>
            {data.status === 'ok'
                ? <SharedView stack={data.stack} loggedIn={data.loggedIn} error={actionData?.error} />
                : <Unavailable reason={data.status} />}
        </div>
    )
}

function SharedView({ stack, loggedIn, error }: { stack: SharedStack, loggedIn: boolean, error?: string }) {
    const navigation = useNavigation()
    const saving = navigation.state !== 'idle' && navigation.formMethod?.toLowerCase() === 'post'
    const count = stack.cards.length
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
                        <p className="sh-eyebrow">Shared by {stack.owner}</p>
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
            </section>
        </main>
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

function Unavailable({ reason }: { reason: 'gone' | 'busy' | 'error' }) {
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
            <Link to="/" className="sh-save">
                Explore Notable
                <span className="sh-save-chip" aria-hidden="true"><i className="bi bi-arrow-right"></i></span>
            </Link>
        </main>
    )
}
