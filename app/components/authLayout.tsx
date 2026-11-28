import notable_logo from "../images/notable_logo.png"
import { Link } from "react-router";
import type { ReactNode } from "react";

// Shared by the log-in / sign-up page and the password-reset page.

export function AuthLockup({className = ""}: {className?: string}){
    // The logo art has pale yellow lettering made for dark backgrounds, so on the
    // white form column we show just its card mark and set the name in ink.
    return(
        <Link to="/" className={`auth-brand ${className}`.trim()} aria-label="Notable home">
            <span className="auth-brand-mark" aria-hidden="true">
                <img src={notable_logo} alt="" />
            </span>
            <span className="auth-brand-name" aria-hidden="true">notable</span>
        </Link>
    )
}

const SPARKLE = "M12 0c.6 6.4 5 11 12 12-7 1-11.4 5.6-12 12-.6-6.4-5-11-12-12C7 11 11.4 6.4 12 0Z"

type Tone = "mint" | "sky" | "peach" | "lemon" | "lilac"

/** A stack cover like the ones in the app, used as the preview on the right. */
function Cover({tone, title, meta, icon, empty}: {tone: Tone, title: string, meta: string, icon?: string, empty?: boolean}){
    return (
        <div className={`auth-cover auth-tone-${tone}`}>
            <div className="auth-cover-top">
                {icon && <i className={`bi ${icon}`}></i>}
            </div>
            <div className="auth-cover-body">
                <p className="auth-cover-title" data-empty={empty || undefined}>{title}</p>
                <p className="auth-cover-meta">{meta}</p>
            </div>
        </div>
    )
}

/**
 * The right-hand panel. Rather than decoration, it shows what the person is
 * setting up and fills in as they type, so each step feels like progress.
 * Hidden from assistive tech: everything it says is already in the form.
 */
export function AuthStage({mode = "login", step = 0, email = "", firstName = "", username = ""}: {
    mode?: "login" | "signup" | "reset",
    step?: number,
    email?: string,
    firstName?: string,
    username?: string,
}){
    let scene: {key: string, title: string, note: string, preview: ReactNode}

    if (mode === "reset") {
        scene = {
            key: "reset",
            title: "Locked out? It happens.",
            note: "We'll email you a link to choose a new password. Your stacks stay just as they are.",
            preview: <Cover tone="sky" icon="bi-key" title="New password" meta="Link expires in 30 minutes" />,
        }
    } else if (mode === "login") {
        scene = {
            key: "login",
            title: "Your stacks are waiting.",
            note: "Log in and pick up right where you left off.",
            preview: (
                <div className="auth-fan">
                    <Cover tone="peach" icon="bi-translate" title="Vocabulary" meta="20 cards" />
                    <Cover tone="sky" icon="bi-bank" title="History" meta="8 cards" />
                    <Cover tone="mint" icon="bi-flower1" title="Biology" meta="12 cards" />
                </div>
            ),
        }
    } else if (step === 0) {
        scene = {
            key: "signup-0",
            title: "Every account starts with one stack.",
            note: "First we'll check your email. It only takes a minute.",
            preview: <Cover tone="lemon" icon="bi-stars" title="Your first stack" meta={email || "you@example.com"} empty={!email} />,
        }
    } else if (step === 1) {
        scene = {
            key: "signup-1",
            title: "A code is on its way.",
            note: "It can take a minute to arrive. If you don't see it, check your spam folder.",
            preview: (
                <div className="auth-cover auth-tone-sky auth-mail">
                    <div className="auth-cover-top"><i className="bi bi-envelope-paper"></i></div>
                    <div className="auth-cover-body">
                        <p className="auth-cover-meta">Code sent to</p>
                        <p className="auth-cover-title auth-mail-to">{email}</p>
                        <span className="auth-mail-code">
                            {Array.from({length: 6}, (_, i) => <span key={i} style={{animationDelay: `${i * 0.12}s`}}></span>)}
                        </span>
                    </div>
                </div>
            ),
        }
    } else {
        scene = {
            key: "signup-2",
            title: "Your desk is almost ready.",
            note: "Fill in your details and watch your first stack come together.",
            preview: (
                <Cover
                    tone="mint"
                    icon="bi-stars"
                    title={firstName ? `${firstName}'s first stack` : "Your first stack"}
                    meta={`@${username || "username"} · 0 cards`}
                    empty={!firstName}
                />
            ),
        }
    }

    return(
        <aside className="auth-stage" aria-hidden="true">
            <div className="auth-stage-wave"></div>
            <span className="auth-ghost auth-ghost-a"></span>
            <span className="auth-ghost auth-ghost-b"></span>
            <svg className="auth-sparkle auth-sparkle-a" viewBox="0 0 24 24"><path d={SPARKLE} /></svg>
            <svg className="auth-sparkle auth-sparkle-b" viewBox="0 0 24 24"><path d={SPARKLE} /></svg>
            <svg className="auth-sparkle auth-sparkle-c" viewBox="0 0 24 24"><path d={SPARKLE} /></svg>
            <div className="auth-stage-inner">
                <div key={scene.key} className="auth-stage-scene">
                    <div className="auth-stage-preview">{scene.preview}</div>
                    <p className="auth-stage-title">{scene.title}</p>
                    <p className="auth-stage-note">{scene.note}</p>
                </div>
            </div>
        </aside>
    )
}
