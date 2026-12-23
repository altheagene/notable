import type { Route } from "./+types/explore";
import { useEffect, useState } from "react";
import { Form, Link, redirect, useLoaderData, useLocation, useNavigation, useSearchParams } from "react-router";
import notable_logo from '../images/notable_logo.png'
import { API_URL } from "../config";
import { Sparkle } from "../components/quizChrome";

// Explore: public stacks from everyone, for anyone (no log-in needed).
// Search, topic and sort live in the URL, so any view can be linked to.

export type ExploreStack = {
    token: string
    title: string
    description: string
    bg_color: string
    border_color: string
    cover_image: string
    tags: string[]
    cards: number
    first_question: string
    copies: number
    saves_this_week: number
    owner: string
    username: string
    owner_color: string
    official: boolean
    published_at: string | null
}
type Topic = { name: string, stacks: number }
export type Creator = { username: string, name: string, color: string, official: boolean, stacks: number, saves: number }
type Sort = 'trending' | 'newest' | 'saved'
type LoaderData = {
    status: 'ok' | 'busy' | 'error'
    stacks: ExploreStack[]
    hasMore: boolean
    topics: Topic[]
    creators: Creator[]
    q: string
    topic: string
    sort: Sort
    loggedIn: boolean
}

const SORTS: { id: Sort, label: string, icon: string }[] = [
    { id: 'trending', label: 'Trending', icon: 'bi-fire' },
    { id: 'newest', label: 'Newest', icon: 'bi-stars' },
    { id: 'saved', label: 'Most saved', icon: 'bi-bookmark-heart' },
]

export function meta() {
    return [
        { title: "Explore flashcards · Notable" },
        { name: "description", content: "Browse flashcard stacks made by the Notable community. Save any stack to your library and start studying." },
        { property: "og:title", content: "Explore flashcards on Notable" },
    ]
}

function readQuery(url: URL) {
    const sort = url.searchParams.get('sort')
    return {
        q: (url.searchParams.get('q') ?? '').trim().slice(0, 80),
        topic: (url.searchParams.get('topic') ?? '').trim().slice(0, 24),
        sort: (sort === 'newest' || sort === 'saved' ? sort : 'trending') as Sort,
    }
}

export async function loader({ request }: Route.LoaderArgs): Promise<LoaderData> {
    const { BACKEND_URL, backendHeaders, getToken, getUserId } = await import('../sessions.server')
    const session = await getToken(request)
    const url = new URL(request.url)
    // Logged in, Explore opens inside the app (its top bar, menu and avatar).
    if (url.pathname === '/explore' && await getUserId(request)) {
        throw redirect(`/main/explore${url.search}`)
    }
    const query = readQuery(url)
    const empty = { stacks: [], hasMore: false, topics: [], creators: [], ...query, loggedIn: Boolean(session) }
    let response: Response
    try {
        response = await fetch(`${BACKEND_URL}/explore`, {
            method: 'POST',
            headers: backendHeaders(request),
            body: JSON.stringify(query),
        })
    } catch {
        return { status: 'error', ...empty }
    }
    if (response.status === 429) return { status: 'busy', ...empty }
    if (!response.ok) return { status: 'error', ...empty }
    const body = await response.json()
    return { status: 'ok', ...empty, stacks: body.stacks, hasMore: body.has_more, topics: body.topics, creators: body.creators ?? [] }
}

export default function Explore() {
    const data = useLoaderData<typeof loader>()
    const navigation = useNavigation()
    const [searchParams] = useSearchParams()
    // The same page serves /explore (public) and /main/explore (inside the app).
    const base = useLocation().pathname.startsWith('/main/') ? '/main/explore' : '/explore'
    const inApp = base !== '/explore'
    const loading = navigation.state === 'loading' && navigation.location?.pathname === base
    // Pages loaded with "Show more" add to the first page; a new search starts over.
    const [more, setMore] = useState<ExploreStack[]>([])
    const [hasMore, setHasMore] = useState(data.hasMore)
    const [loadingMore, setLoadingMore] = useState(false)
    const [moreError, setMoreError] = useState(false)
    const key = `${data.q}|${data.topic}|${data.sort}`
    useEffect(() => { setMore([]); setHasMore(data.hasMore); setMoreError(false) }, [key, data.hasMore])

    const stacks = [...data.stacks, ...more]

    async function showMore() {
        setLoadingMore(true)
        setMoreError(false)
        try {
            const response = await fetch(`${API_URL}/explore`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ q: data.q, topic: data.topic, sort: data.sort, offset: stacks.length }),
            })
            if (!response.ok) throw new Error()
            const body = await response.json()
            const seen = new Set(stacks.map(stack => stack.token))
            setMore(current => [...current, ...(body.stacks as ExploreStack[]).filter(stack => !seen.has(stack.token))])
            setHasMore(body.has_more)
        } catch {
            setMoreError(true)
        } finally {
            setLoadingMore(false)
        }
    }

    function link(change: Partial<{ q: string, topic: string, sort: Sort }>) {
        const next = new URLSearchParams(searchParams)
        for (const [name, value] of Object.entries(change)) {
            if (value && !(name === 'sort' && value === 'trending')) next.set(name, value)
            else next.delete(name)
        }
        const text = next.toString()
        return text ? `${base}?${text}` : base
    }

    const filtered = Boolean(data.q || data.topic)

    return (
        <div className={`ex${inApp ? ' ex-in-app' : ''}`}>
            {!inApp && <PublicNav loggedIn={data.loggedIn} here="explore" />}

            <header className="ex-hero">
                <div className="ex-hero-floaters" aria-hidden="true">
                    <span className="ex-floater ex-floater-a">Mitosis?</span>
                    <span className="ex-floater ex-floater-b">¿Qué tal?</span>
                    <span className="ex-floater ex-floater-c">E = mc²</span>
                    <span className="ex-floater ex-floater-d">1945</span>
                    <Sparkle className="ex-spark ex-spark-a" />
                    <Sparkle className="ex-spark ex-spark-b" />
                </div>
                <div className="ex-hero-inner">
                    <p className="ex-eyebrow">Explore</p>
                    <h1>Find a stack, <span className="ex-h1-chip">start studying</span></h1>
                    <p className="ex-lede">Flashcards made by the Notable community. Save any stack to your library and make it yours.</p>
                    <Form method="get" action={base} className="ex-search" role="search">
                        <i className="bi bi-search" aria-hidden="true"></i>
                        <label className="sr-only" htmlFor="explore-q">Search stacks</label>
                        <input id="explore-q" type="search" name="q" defaultValue={data.q} key={data.q}
                               placeholder="Search a topic or @creator" maxLength={80} />
                        {data.topic && <input type="hidden" name="topic" value={data.topic} />}
                        {data.sort !== 'trending' && <input type="hidden" name="sort" value={data.sort} />}
                        <button type="submit">Search</button>
                    </Form>
                </div>
            </header>

            <main className={`ex-main${loading ? ' is-loading' : ''}`} aria-busy={loading || undefined}>
                {data.topics.length > 0 &&
                    <nav className="ex-topics" aria-label="Topics">
                        <Link to={link({ topic: '' })} className={`ex-topic${!data.topic ? ' is-on' : ''}`} preventScrollReset>All</Link>
                        {data.topics.map(topic =>
                            <Link key={topic.name} to={link({ topic: topic.name })} preventScrollReset
                                  className={`ex-topic${data.topic.toLowerCase() === topic.name.toLowerCase() ? ' is-on' : ''}`}>
                                {topic.name}
                            </Link>)}
                    </nav>}

                {data.creators.length > 0 &&
                    <section className="ex-creators" aria-label="Creators">
                        <h2 className="ex-creators-title">Creators</h2>
                        <ul>
                            {data.creators.map(creator =>
                                <li key={creator.username}>
                                    <Link to={`${inApp ? '/main' : ''}/u/${encodeURIComponent(creator.username)}`} className="ex-creator">
                                        <CreatorAvatar name={creator.name} color={creator.color} official={creator.official} size="lg" />
                                        <span className="ex-creator-text">
                                            <strong>{creator.official ? 'Notable team' : `@${creator.username}`}
                                                {creator.official && <i className="bi bi-patch-check-fill ex-badge" aria-label="Official"></i>}</strong>
                                            <small>{plural(creator.stacks, 'stack')} · saved {plural(creator.saves, 'time')}</small>
                                        </span>
                                    </Link>
                                </li>)}
                        </ul>
                    </section>}

                <div className="ex-bar">
                    <h2 className="ex-bar-title">
                        {data.q ? <>Results for “{data.q}”</> : data.topic ? data.topic : 'All stacks'}
                        {data.q && <Link to={link({ q: '' })} className="ex-clear" preventScrollReset>Clear search</Link>}
                    </h2>
                    <div className="ex-sorts" role="group" aria-label="Sort by">
                        {SORTS.map(sort =>
                            <Link key={sort.id} to={link({ sort: sort.id })} preventScrollReset
                                  className={`ex-sort${data.sort === sort.id ? ' is-on' : ''}`}
                                  aria-current={data.sort === sort.id ? 'true' : undefined}>
                                <i className={`bi ${sort.icon}`} aria-hidden="true"></i>{sort.label}
                            </Link>)}
                    </div>
                </div>

                {data.status !== 'ok'
                    ? <div className="ex-empty">
                        <h3>{data.status === 'busy' ? 'Slow down a little' : "We couldn't load Explore"}</h3>
                        <p>{data.status === 'busy' ? "We've had a lot of requests from you. Try again in a few minutes." : 'Something went wrong on our side. Try again in a moment.'}</p>
                        <Link to={link({})} className="ex-empty-cta" reloadDocument>Try again</Link>
                      </div>
                    : stacks.length === 0
                    ? <div className="ex-empty">
                        <div className="ex-empty-deck" aria-hidden="true"><span></span><span></span><span></span></div>
                        <h3>{filtered ? 'No stacks match that yet' : 'Nothing here yet'}</h3>
                        <p>{filtered ? 'Try a different word or topic. Or make the stack yourself and publish it for everyone.' : 'Be the first to publish a stack.'}</p>
                        <Link to={data.loggedIn ? '/main/mystack' : '/loginregister?type=signup'} className="ex-empty-cta">
                            Make a stack <i className="bi bi-arrow-right" aria-hidden="true"></i>
                        </Link>
                      </div>
                    : <ol className="ex-grid" key={key}>
                        {stacks.map((stack, index) =>
                            <StackTile key={stack.token} stack={stack} index={index % 24} inApp={inApp}
                                       hot={data.sort === 'trending' && index < 3 && stack.saves_this_week > 0} />)}
                      </ol>}

                {data.status === 'ok' && hasMore &&
                    <div className="ex-more">
                        <button type="button" onClick={showMore} disabled={loadingMore}>
                            {loadingMore ? 'Loading…' : 'Show more stacks'}
                        </button>
                        {moreError && <p role="alert">That didn't load. Try again.</p>}
                    </div>}

                <section className="ex-cta">
                    <Sparkle className="ex-cta-spark" />
                    <div>
                        <h2>Made a stack worth sharing?</h2>
                        <p>Open it, choose <strong>Share</strong>, then <strong>Public on Explore</strong>. Anyone can find it and save a copy.</p>
                    </div>
                    <Link to={data.loggedIn ? '/main/mystack' : '/loginregister?type=signup'} className="ex-nav-pill">
                        {data.loggedIn ? 'Go to my stacks' : 'Make a free account'} <i className="bi bi-arrow-right" aria-hidden="true"></i>
                    </Link>
                </section>
            </main>
        </div>
    )
}

export function plural(count: number, word: string) {
    return `${count} ${word}${count === 1 ? '' : 's'}`
}

/** The top bar for logged-out visitors on Explore and profiles. */
export function PublicNav({ loggedIn, here }: { loggedIn: boolean, here?: 'explore' }) {
    return (
        <nav className="ex-nav">
            <Link to="/" className="ex-brand"><img src={notable_logo} alt="Notable" /></Link>
            <div className="ex-nav-links">
                <Link to="/explore" className={`ex-nav-link${here === 'explore' ? ' is-here' : ''}`}
                      aria-current={here === 'explore' ? 'page' : undefined}>Explore</Link>
                {loggedIn
                    ? <Link to="/main/mystack" className="ex-nav-pill">My stacks <i className="bi bi-arrow-right" aria-hidden="true"></i></Link>
                    : <>
                        <Link to="/loginregister?type=login" className="ex-nav-link">Log in</Link>
                        <Link to="/loginregister?type=signup" className="ex-nav-pill">Get started <i className="bi bi-arrow-right" aria-hidden="true"></i></Link>
                      </>}
            </div>
        </nav>
    )
}

/** A creator's avatar: their colour and initial, or the Notable mark. */
export function CreatorAvatar({ name, color, official, size }: { name: string, color: string, official: boolean, size?: 'lg' }) {
    return (
        <span className={`ex-avatar${official ? ' is-official' : ''}${size === 'lg' ? ' ex-avatar-lg' : ''}`}
              style={!official && color ? { background: color } : undefined}
              aria-hidden="true">{official ? 'N' : name.charAt(0).toUpperCase()}</span>
    )
}

/** One public stack as a card. The whole card opens the stack; the creator's name opens their profile. */
export function StackTile({ stack, index, hot, inApp }: { stack: ExploreStack, index: number, hot: boolean, inApp: boolean }) {
    const prefix = inApp ? '/main' : ''
    return (
        <li className="ex-tile" style={{ ['--i' as string]: index, ['--deck' as string]: stack.bg_color, ['--deck-edge' as string]: stack.border_color }}>
            <div className="ex-tile-link">
                <Link to={`${prefix}/s/${stack.token}?from=explore`} className="ex-tile-cover" aria-label={stack.title}></Link>
                <div className="ex-tile-deck" aria-hidden="true">
                    <span className="ex-tile-back ex-tile-back-2"></span>
                    <span className="ex-tile-back ex-tile-back-1"></span>
                    <span className="ex-tile-front" style={stack.cover_image ? { backgroundImage: `url(${stack.cover_image})` } : undefined}>
                        {!stack.cover_image && stack.first_question &&
                            <>
                                <span className="ex-tile-q">Q</span>
                                <span className="ex-tile-front-text">{stack.first_question}</span>
                            </>}
                    </span>
                    {hot && <span className="ex-tile-hot"><i className="bi bi-fire"></i> Trending</span>}
                </div>
                <div className="ex-tile-body">
                    <h3>{stack.title}</h3>
                    {stack.description && <p className="ex-tile-desc">{stack.description}</p>}
                    {stack.tags.length > 0 &&
                        <p className="ex-tile-tags">{stack.tags.slice(0, 3).map(tag => <span key={tag}>{tag}</span>)}</p>}
                </div>
                <div className="ex-tile-foot">
                    <Link to={`${prefix}/u/${encodeURIComponent(stack.username)}`} className="ex-tile-owner">
                        <CreatorAvatar name={stack.owner} color={stack.owner_color} official={stack.official} />
                        <span className="ex-tile-owner-name">{stack.official ? 'Notable team' : `@${stack.owner}`}</span>
                        {stack.official && <i className="bi bi-patch-check-fill ex-badge" aria-label="Official"></i>}
                    </Link>
                    <span className="ex-tile-stats">
                        <span><i className="bi bi-card-text" aria-hidden="true"></i>{stack.cards}<span className="sr-only"> cards</span></span>
                        {stack.copies > 0 &&
                            <span><i className="bi bi-bookmark-fill" aria-hidden="true"></i>{stack.copies}<span className="sr-only"> saves</span></span>}
                    </span>
                </div>
            </div>
        </li>
    )
}
