import type { Route } from "./+types/mainapp";
import notable_logo from '../images/notable_logo.png'
import { Form, Link, NavLink, Outlet, redirect, useLoaderData, useLocation, useNavigate, useNavigationType, useSubmit } from "react-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {API_URL} from '../config'
import { ConfirmDialog, Toast } from '../components/feedback'


export function meta({}: Route.MetaArgs) {
  return [
    { title: "Notable" },
    { name: "description", content: "A better way to study with flashcards." },
  ];
}

export async function loader({request} : Route.LoaderArgs){

    const {getUserId} = await import('../sessions.server')
    const userId = await getUserId(request)
    if(!userId){
        // Explore is public: logged out, it lives at /explore instead.
        const url = new URL(request.url)
        if (url.pathname.startsWith('/main/explore')) return redirect(`/explore${url.search}`)
        if (url.pathname.startsWith('/main/s/') || url.pathname.startsWith('/main/u/')) {
            return redirect(`${url.pathname.slice('/main'.length)}${url.search}`)
        }
        return redirect('/')
    }

    // /main has no page of its own: the library is home.
    const {pathname} = new URL(request.url)
    if (pathname === '/main' || pathname === '/main/') {
        return redirect('/main/mystack')
    }

    // Who's logged in, for the avatar in the nav. A failed lookup shouldn't take
    // the whole app down, so fall back to a plain avatar.
    const {backendFetch} = await import('../sessions.server')
    try {
        return {me: await backendFetch(request, '/me') as Me}
    } catch (error) {
        if (error instanceof Response && error.status >= 300 && error.status < 400) throw error
        return {me: null}
    }
}

export type Me = {first_name: string, last_name: string, username: string, avatar_color: string, demo_expires_at?: string | null}

export function initials(first: string, last: string, username = '') {
    const letters = `${first.trim()[0] ?? ''}${last.trim()[0] ?? ''}`
    return (letters || username.slice(0, 2) || '?').toUpperCase()
}

// The nav's /me lookup only needs to run again when the profile may have changed.
export function shouldRevalidate({formAction, defaultShouldRevalidate, currentUrl, nextUrl}: {
    formAction?: string, defaultShouldRevalidate: boolean, currentUrl: URL, nextUrl: URL
}) {
    if (formAction) return defaultShouldRevalidate
    if (currentUrl.pathname === nextUrl.pathname && currentUrl.search === nextUrl.search) return defaultShouldRevalidate
    return nextUrl.pathname.startsWith('/main/profile') || currentUrl.pathname.startsWith('/main/profile')
}

export async function action({request} : Route.ActionArgs){
    const {logout} = await import ('../sessions.server')
    // "Create a free account" from the demo banner logs the guest out and opens sign-up.
    const form = await request.formData().catch(() => null)
    return logout(request, form?.get('next') === 'signup' ? '/loginregister?type=signup' : '/')
}

export default function MainApp(){
    const {me} = (useLoaderData() as {me: Me | null} | undefined) ?? {me: null}

    const [showNav, setShowNav] = useState(false)
    const [searchQuery, setSearchQuery] = useState("")
    const [creating, setCreating] = useState(false)
    const [createError, setCreateError] = useState<string | null>(null)
    const [confirmLogout, setConfirmLogout] = useState(false)
    const submit = useSubmit()
    const navigate = useNavigate()
    const location = useLocation()
    const pathname = location.pathname
    const outletRef = useOutletScroll(location.key, pathname, useNavigationType())
    // Quizzes and their results are a focused screen with their own way out,
    // so the app nav steps aside.
    const focused = pathname.startsWith('/main/quiz')
    // Explore has its own big search, so the library search steps aside there.
    const onExplore = pathname.startsWith('/main/explore')

    // "New stack" works from any page: make a blank stack and open the editor.
    async function createStack() {
        if (creating) return
        setCreating(true)
        setCreateError(null)
        setShowNav(false)
        try {
            const response = await fetch(`${API_URL}/createstack`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    stack_title: '', stack_description: '',
                    bg_color: '#C5E4F8', border_color: '#5BA8DC'
                })
            })
            if (!response.ok) throw new Error()
            const {id} = await response.json()
            navigate(`/main/mystack/${id}`)
        } catch {
            setCreateError("We couldn't create a new stack. Check your connection and try again.")
        } finally {
            setCreating(false)
        }
    }

    const navClass = ({isActive}: {isActive: boolean}) =>
        `library-nav-link${isActive ? ' library-nav-link-active' : ''}`

    return(
        <div className="library-shell">
            {showNav && !focused &&
            <>
                <div className="library-drawer">
                    <button type="button" className="library-drawer-close" onClick={() => setShowNav(false)} aria-label="Close menu">
                        <i className="bi bi-x-lg"></i>
                    </button>
                    {me &&
                    <div className="library-drawer-me">
                        <Avatar me={me} />
                        <span>
                            <strong>{me.first_name || me.username}</strong>
                            <small>@{me.username}</small>
                        </span>
                    </div>}
                    <NavLink to="mystack" end onClick={() => setShowNav(false)}>My stacks</NavLink>
                    <button type="button" onClick={createStack} disabled={creating}>New stack</button>
                    <NavLink to="stats" onClick={() => setShowNav(false)}>Stats</NavLink>
                    <NavLink to="explore" onClick={() => setShowNav(false)}>Explore</NavLink>
                    <NavLink to="profile" onClick={() => setShowNav(false)}>Profile &amp; settings</NavLink>
                    <button type="button" className="library-drawer-logout"
                            onClick={() => { setShowNav(false); setConfirmLogout(true) }}>
                        <i className="bi bi-box-arrow-right" aria-hidden="true"></i>Log out
                    </button>
                </div>
                <div className="library-drawer-mask" onClick={() => setShowNav(false)}></div>
            </>}
            {!focused &&
            <nav className="library-nav">
                <div className="library-nav-brand">
                    <button
                        type="button"
                        className="library-nav-menu"
                        onClick={() => setShowNav(prev => !prev)}
                        aria-label="Open menu"
                    >
                        <i className="bi bi-list"></i>
                    </button>
                    <Link to="mystack" className="library-nav-logo">
                        <img src={notable_logo} alt="Notable" />
                    </Link>
                </div>
                <label className={`library-search${onExplore ? ' library-search-hidden' : ''}`} aria-hidden={onExplore || undefined}>
                    <i className="bi bi-search" aria-hidden="true"></i>
                    <span className="sr-only">Search stacks</span>
                    <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search stacks"
                    />
                </label>
                <div className="library-nav-links">
                    <NavLink to="mystack" end className={navClass}>My stacks</NavLink>
                    <NavLink to="stats" className={navClass}>Stats</NavLink>
                    <NavLink to="explore" className={navClass}>Explore</NavLink>
                    <button type="button" className="library-nav-link library-nav-new" onClick={createStack} disabled={creating}>
                        <i className="bi bi-plus-lg" aria-hidden="true"></i>
                        New stack
                    </button>
                    <ProfileMenu me={me} onLogout={() => setConfirmLogout(true)} />
                </div>
            </nav>}
            {me?.demo_expires_at && !focused && <DemoBanner expires={me.demo_expires_at} />}
            <div ref={outletRef} className={`library-outlet${focused ? ' library-outlet-full' : ''}`}>
                <Outlet context={{searchQuery}} />
            </div>
            <ConfirmDialog
                open={confirmLogout}
                danger
                icon="bi-box-arrow-right"
                title="Log out of Notable?"
                body="You'll need your username or email and password to log back in."
                confirmLabel="Log out"
                cancelLabel="Stay logged in"
                onCancel={() => setConfirmLogout(false)}
                onConfirm={() => {
                    setConfirmLogout(false)
                    submit(null, {method: 'post', action: '/main'})
                }}
            />
            {createError &&
                <Toast
                    message={createError}
                    actionLabel="Try again"
                    onAction={createStack}
                    onClose={() => setCreateError(null)}
                />}
        </div>
    )
}
// The pages scroll inside .library-outlet, not the window, so the browser's own scroll
// handling doesn't apply: a new page starts at the top, and Back returns to where you were.
// (Changing only the search part, like an Explore topic, keeps the position.)
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

function useOutletScroll(key: string, pathname: string, navigationType: string) {
    const ref = useRef<HTMLDivElement>(null)
    const saved = useRef(new Map<string, number>())
    const last = useRef({key, pathname})
    // Remember the position as you scroll (by the time the page changes, it's too late).
    useEffect(() => {
        const element = ref.current
        if (!element) return
        const remember = () => saved.current.set(last.current.key, element.scrollTop)
        element.addEventListener('scroll', remember, {passive: true})
        return () => element.removeEventListener('scroll', remember)
    }, [])
    useIsoLayoutEffect(() => {
        const element = ref.current
        const previous = last.current
        if (!element || previous.key === key) return
        if (navigationType === 'POP' && saved.current.has(key)) element.scrollTop = saved.current.get(key) ?? 0
        else if (previous.pathname !== pathname) element.scrollTop = 0
        last.current = {key, pathname}
    }, [key, pathname, navigationType])
    return ref
}

export function Avatar({me, size = 'sm'}: {me: Me | null, size?: 'sm' | 'lg' | 'xl'}) {
    return (
        <span
            className={`nav-avatar nav-avatar-${size}`}
            style={{background: me?.avatar_color || '#FFE9A8'}}
            aria-hidden="true"
        >
            {me ? initials(me.first_name, me.last_name, me.username) : <i className="bi bi-person-fill"></i>}
        </span>
    )
}

/** The avatar button in the nav and its small menu: who you are, profile, log out. */
function ProfileMenu({me, onLogout}: {me: Me | null, onLogout: () => void}) {
    const [open, setOpen] = useState(false)
    const buttonRef = useRef<HTMLButtonElement>(null)
    const menuRef = useRef<HTMLDivElement>(null)
    const pathname = useLocation().pathname
    const onProfile = pathname.startsWith('/main/profile')

    useEffect(() => { setOpen(false) }, [pathname])
    useEffect(() => {
        if (!open) return
        menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setOpen(false)
                buttonRef.current?.focus()
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
                if (!items.length) return
                event.preventDefault()
                const at = items.indexOf(document.activeElement as HTMLElement)
                const next = event.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length
                items[next].focus()
            }
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
    }, [open])

    return (
        <div className="nav-profile">
            <button
                ref={buttonRef}
                type="button"
                className={`nav-profile-button${onProfile ? ' nav-profile-button-active' : ''}`}
                aria-label="Your profile and settings"
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen(prev => !prev)}
            >
                <Avatar me={me} />
                <i className="bi bi-chevron-down nav-profile-caret" aria-hidden="true"></i>
            </button>
            {open && <>
                <div className="nav-profile-mask" onClick={() => setOpen(false)}></div>
                <div ref={menuRef} className="nav-profile-menu" role="menu" aria-label="Account">
                    {me &&
                    <div className="nav-profile-who">
                        <Avatar me={me} size="lg" />
                        <span>
                            <strong>{[me.first_name, me.last_name].filter(Boolean).join(' ') || me.username}</strong>
                            <small>@{me.username}</small>
                        </span>
                    </div>}
                    <Link to="profile" role="menuitem" className="nav-profile-item">
                        <i className="bi bi-person" aria-hidden="true"></i>Profile &amp; settings
                    </Link>
                    <Link to="mystack" role="menuitem" className="nav-profile-item">
                        <i className="bi bi-collection" aria-hidden="true"></i>My stacks
                    </Link>
                    <Link to="stats" role="menuitem" className="nav-profile-item">
                        <i className="bi bi-bar-chart" aria-hidden="true"></i>Your stats
                    </Link>
                    <div className="nav-profile-logout">
                        <button type="button" role="menuitem" className="nav-profile-item nav-profile-item-danger"
                                onClick={() => { setOpen(false); onLogout() }}>
                            <i className="bi bi-box-arrow-right" aria-hidden="true"></i>Log out
                        </button>
                    </div>
                </div>
            </>}
        </div>
    )
}


/** Shown to guests from "Try the demo": what this is, when it goes, and how to keep going. */
function DemoBanner({expires}: {expires: string}) {
    const hours = Math.max(1, Math.round((Date.parse(expires) - Date.now()) / 3_600_000))
    return (
        <aside className="demo-banner" aria-label="Demo account">
            <i className="bi bi-stars" aria-hidden="true"></i>
            <p>
                <strong>You’re in a demo account.</strong>{' '}
                Try anything: it’s yours alone and resets in {Number.isFinite(hours) ? `about ${hours} hour${hours === 1 ? '' : 's'}` : 'a day'}.
            </p>
            <Form method="post" action="/main">
                <input type="hidden" name="next" value="signup" />
                <button type="submit" className="demo-banner-cta">Create a free account</button>
            </Form>
        </aside>
    )
}
