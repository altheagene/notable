import type { Route } from "./+types/creator";
import { Link, redirect, useLoaderData, useLocation } from "react-router";
import { Sparkle } from "../components/quizChrome";
import { CreatorAvatar, PublicNav, StackTile, plural, type ExploreStack } from "./explore";

// A creator's public profile: /u/<username>. Only people with at least one public
// stack have one. Logged in, it opens inside the app at /main/u/<username>.

type Profile = {
    username: string
    name: string
    color: string
    official: boolean
    stacks: number
    saves: number
    stack_list: ExploreStack[]
}
type LoaderData =
    | { status: 'ok', profile: Profile, loggedIn: boolean }
    | { status: 'gone' | 'busy' | 'error', loggedIn: boolean }

export function meta({ loaderData }: Route.MetaArgs) {
    const loaded = loaderData as LoaderData | undefined
    if (!loaded || loaded.status !== 'ok') return [{ title: "Creator · Notable" }, { name: "robots", content: "noindex" }]
    const { profile } = loaded
    const who = profile.official ? 'The Notable team' : `@${profile.username}`
    const summary = `${who} on Notable: ${plural(profile.stacks, 'public flashcard stack')}, saved ${plural(profile.saves, 'time')}.`
    return [
        { title: `${who} · Notable` },
        { name: "description", content: summary },
        { property: "og:title", content: `${who} on Notable` },
        { property: "og:description", content: summary },
    ]
}

export async function loader({ request, params }: Route.LoaderArgs): Promise<LoaderData> {
    const { BACKEND_URL, backendHeaders, getToken, getUserId } = await import('../sessions.server')
    const url = new URL(request.url)
    if (url.pathname.startsWith('/u/') && await getUserId(request)) {
        throw redirect(`/main${url.pathname}${url.search}`)
    }
    const loggedIn = Boolean(await getToken(request))
    let response: Response
    try {
        response = await fetch(`${BACKEND_URL}/creator`, {
            method: 'POST',
            headers: backendHeaders(request),
            body: JSON.stringify({ username: params.username ?? '' }),
        })
    } catch {
        return { status: 'error', loggedIn }
    }
    if (response.status === 404) return { status: 'gone', loggedIn }
    if (response.status === 429) return { status: 'busy', loggedIn }
    if (!response.ok) return { status: 'error', loggedIn }
    return { status: 'ok', profile: await response.json(), loggedIn }
}

export default function Creator() {
    const data = useLoaderData<typeof loader>()
    const inApp = useLocation().pathname.startsWith('/main/')
    const explore = inApp ? '/main/explore' : '/explore'
    return (
        <div className={`ex${inApp ? ' ex-in-app' : ''}`}>
            {!inApp && <PublicNav loggedIn={data.loggedIn} />}
            {data.status === 'ok'
                ? <ProfileView profile={data.profile} inApp={inApp} explore={explore} />
                : <Missing reason={data.status} explore={explore} />}
        </div>
    )
}

function ProfileView({ profile, inApp, explore }: { profile: Profile, inApp: boolean, explore: string }) {
    const who = profile.official ? 'Notable team' : `@${profile.username}`
    return (
        <>
            <header className="cr-hero">
                <Sparkle className="ex-spark cr-spark" />
                <div className="cr-hero-inner">
                    <Link to={explore} className="cr-back"><i className="bi bi-arrow-left" aria-hidden="true"></i> Explore</Link>
                    <CreatorAvatar name={profile.name} color={profile.color} official={profile.official} size="lg" />
                    <h1>{who}{profile.official && <i className="bi bi-patch-check-fill ex-badge" aria-label="Official"></i>}</h1>
                    {profile.official && <p className="cr-note">Starter stacks from the people who make Notable.</p>}
                    <p className="cr-stats">
                        <span><strong>{profile.stacks}</strong> public {profile.stacks === 1 ? 'stack' : 'stacks'}</span>
                        <span><strong>{profile.saves}</strong> {profile.saves === 1 ? 'save' : 'saves'}</span>
                    </p>
                </div>
            </header>
            <main className="ex-main">
                <div className="ex-bar">
                    <h2 className="ex-bar-title">Stacks by {who}</h2>
                </div>
                <ol className="ex-grid">
                    {profile.stack_list.map((stack, index) =>
                        <StackTile key={stack.token} stack={stack} index={index % 24} hot={false} inApp={inApp} />)}
                </ol>
            </main>
        </>
    )
}

function Missing({ reason, explore }: { reason: 'gone' | 'busy' | 'error', explore: string }) {
    const copy = {
        gone: { title: "No public stacks here", body: "This person hasn't shared a stack on Explore, or the name is spelled differently." },
        busy: { title: "Slow down a little", body: "We've had a lot of requests from you. Try again in a few minutes." },
        error: { title: "We couldn't load this profile", body: "Something went wrong on our side. Try again in a moment." },
    }[reason]
    return (
        <main className="ex-main">
            <div className="ex-empty">
                <div className="ex-empty-deck" aria-hidden="true"><span></span><span></span><span></span></div>
                <h3>{copy.title}</h3>
                <p>{copy.body}</p>
                <Link to={explore} className="ex-empty-cta">Explore stacks <i className="bi bi-arrow-right" aria-hidden="true"></i></Link>
            </div>
        </main>
    )
}
