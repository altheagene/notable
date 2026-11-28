import type { Route } from "./+types/home";
import notable_logo from '../images/notable_logo.png'
import { Link, NavLink, Outlet, Form, redirect, useLocation, useNavigate } from "react-router";
import { useState } from "react";
import {API_URL} from '../config.js'
import { Toast } from '../components/feedback'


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
        return redirect('/')
    }

    // /main has no page of its own: the library is home.
    const {pathname} = new URL(request.url)
    if (pathname === '/main' || pathname === '/main/') {
        return redirect('/main/mystack')
    }

//    const user_id = await fetch(`${API_URL}/isloggedin`)
//                     .then(res => res.json())
    
//     if(!user_id){
//         redirect('/main')
//     }
}

export async function action({request} : Route.ActionFunctionArgs){
    const {logout} = await import ('../sessions.server')
    return logout(request)
}

export default function MainApp(){

    const [showNav, setShowNav] = useState(false)
    const [searchQuery, setSearchQuery] = useState("")
    const [creating, setCreating] = useState(false)
    const [createError, setCreateError] = useState<string | null>(null)
    const navigate = useNavigate()
    // The library has its own "start a blank stack" next to the generator, so the
    // nav button only shows on the other pages.
    const pathname = useLocation().pathname
    const onLibrary = pathname.replace(/\/$/, '') === '/main/mystack'
    // Quizzes and their results are a focused screen with their own way out,
    // so the app nav steps aside.
    const focused = pathname.startsWith('/main/quiz')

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
                    bg_color: '#C2E2FA', border_color: '#31A1F5'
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
                    <NavLink to="mystack" end onClick={() => setShowNav(false)}>My stacks</NavLink>
                    <button type="button" onClick={createStack} disabled={creating}>New stack</button>
                    <Form method="POST">
                        <button type="submit">Log out</button>
                    </Form>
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
                <label className="library-search">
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
                    {!onLibrary &&
                        <button type="button" className="library-nav-link library-nav-new" onClick={createStack} disabled={creating}>
                            <i className="bi bi-plus-lg" aria-hidden="true"></i>
                            New stack
                        </button>}
                    <Form name="logout" method="POST">
                        <button type="submit" className="library-nav-link library-nav-link-ghost">Log out</button>
                    </Form>
                </div>
            </nav>}
            <div className={`library-outlet${focused ? ' library-outlet-full' : ''}`}>
                <Outlet context={{searchQuery}} />
            </div>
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