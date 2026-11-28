import type { Route } from "./+types/profile";
import { Link, useLoaderData, useRevalidator, useSubmit } from "react-router";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { API_URL } from "../config.js";
import { SimulatedInbox } from "../components/simulatedInbox";
import { Sparkle } from "../components/quizChrome";
import { Avatar } from "./mainapp";

export function meta({}: Route.MetaArgs) {
    return [{ title: "Profile & settings · Notable" }];
}

type Profile = {
    first_name: string, last_name: string, username: string, email: string,
    birthday: string, avatar_color: string,
    stats: {stacks: number, cards: number, folders: number, sessions: number,
            cards_studied: number, accuracy: number | null, streak: number},
    activity: {day: string, sessions: number, cards: number}[],
    today: string,
    devices: number,
}

export async function loader({request}: Route.LoaderArgs) {
    const {backendFetch} = await import('../sessions.server')
    return await backendFetch(request, '/profile') as Profile
}

const AVATAR_COLORS = [
    {value: '#FFE9A8', name: 'Lemon'},
    {value: '#C8F0E4', name: 'Mint'},
    {value: '#C5E4F8', name: 'Sky'},
    {value: '#FFD4C8', name: 'Peach'},
    {value: '#E4DCF7', name: 'Lilac'},
]

const SECTIONS = [
    {id: 'profile', label: 'Profile', icon: 'bi-person'},
    {id: 'email', label: 'Email', icon: 'bi-envelope'},
    {id: 'password', label: 'Password', icon: 'bi-key'},
    {id: 'devices', label: 'Devices', icon: 'bi-laptop'},
    {id: 'data', label: 'Your data', icon: 'bi-download'},
    {id: 'delete', label: 'Delete account', icon: 'bi-trash3'},
] as const

type Status = {kind: 'ok' | 'error', text: string} | null

/** POST to the backend through the /api proxy. Errors come back as readable text. */
async function call<T = any>(path: string, body: unknown = {}): Promise<{ok: true, data: T} | {ok: false, error: string}> {
    try {
        const response = await fetch(`${API_URL}${path}`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body),
        })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) {
            const detail = typeof data?.detail === 'string' ? data.detail : null
            return {ok: false, error: detail ?? "Something went wrong. Try again."}
        }
        return {ok: true, data}
    } catch {
        return {ok: false, error: "We couldn't reach Notable. Check your connection and try again."}
    }
}

function personalWordIn(password: string, username: string, email: string) {
    const lowered = password.toLowerCase()
    return [username, email.split('@')[0], 'notable']
        .map(w => w.toLowerCase())
        .some(w => w.length >= 4 && lowered.includes(w))
}

export default function ProfilePage() {
    const profile = useLoaderData() as Profile
    const revalidator = useRevalidator()
    const [active, setActive] = useState<string>('profile')

    // Highlight the section in view in the side nav.
    useEffect(() => {
        const root = document.querySelector('.library-outlet')
        const observer = new IntersectionObserver(entries => {
            const visible = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
            if (visible[0]) setActive(visible[0].target.id)
        }, {root, rootMargin: '-15% 0px -60% 0px'})
        SECTIONS.forEach(s => {
            const el = document.getElementById(s.id)
            if (el) observer.observe(el)
        })
        return () => observer.disconnect()
    }, [])

    const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(' ') || profile.username

    return (
        <div className="pf">
            <header className="pf-hero">
                <Sparkle className="pf-sparkle pf-sparkle-a" />
                <Sparkle className="pf-sparkle pf-sparkle-b" />
                <div className="pf-hero-inner">
                    <div className="pf-id">
                        <div className="pf-avatar-ring">
                            <Avatar me={profile} size="xl" />
                        </div>
                        <div className="pf-id-text">
                            <p className="pf-eyebrow">Your profile</p>
                            <h1>{fullName}</h1>
                            <p className="pf-handle">@{profile.username}</p>
                        </div>
                    </div>
                    <ul className="pf-stats" aria-label="Your study stats">
                        <Stat value={profile.stats.stacks} label={profile.stats.stacks === 1 ? 'stack' : 'stacks'} />
                        <Stat value={profile.stats.cards} label={profile.stats.cards === 1 ? 'card' : 'cards'} />
                        <Stat value={profile.stats.sessions} label={profile.stats.sessions === 1 ? 'session' : 'sessions'} />
                        <Stat value={profile.stats.streak} label="day streak" highlight={profile.stats.streak > 0} />
                        {profile.stats.accuracy !== null &&
                            <Stat value={`${profile.stats.accuracy}%`} label="correct" />}
                    </ul>
                    <Activity activity={profile.activity} today={profile.today} />
                </div>
                <div className="pf-wave" aria-hidden="true"></div>
            </header>

            <div className="pf-body">
                <nav className="pf-nav" aria-label="Settings sections">
                    {SECTIONS.map(s => (
                        <a
                            key={s.id}
                            href={`#${s.id}`}
                            className={`pf-nav-link${active === s.id ? ' pf-nav-link-active' : ''}${s.id === 'delete' ? ' pf-nav-link-danger' : ''}`}
                            aria-current={active === s.id ? 'true' : undefined}
                            onClick={(e) => {
                                e.preventDefault()
                                document.getElementById(s.id)?.scrollIntoView({behavior: 'smooth', block: 'start'})
                                setActive(s.id)
                            }}
                        >
                            <i className={`bi ${s.icon}`} aria-hidden="true"></i>{s.label}
                        </a>
                    ))}
                </nav>

                <div className="pf-sections">
                    <ProfileSection profile={profile} onSaved={() => revalidator.revalidate()} />
                    <EmailSection email={profile.email} onChanged={() => revalidator.revalidate()} />
                    <PasswordSection profile={profile} onChanged={() => revalidator.revalidate()} />
                    <DevicesSection devices={profile.devices} onChanged={() => revalidator.revalidate()} />
                    <DataSection profile={profile} />
                    <DeleteSection username={profile.username} />
                </div>
            </div>
        </div>
    )
}

function Stat({value, label, highlight = false}: {value: number | string, label: string, highlight?: boolean}) {
    return (
        <li className={`pf-stat${highlight ? ' pf-stat-hot' : ''}`}>
            <strong>{value}</strong>
            <span>{label}</span>
        </li>
    )
}

/** Twelve weeks of study days, one square per day, newest at the bottom right. */
function Activity({activity, today}: {activity: Profile['activity'], today: string}) {
    const days = useMemo(() => {
        const byDay = new Map(activity.map(a => [a.day, a]))
        const end = new Date(`${today}T00:00:00Z`)
        // Start on the Monday eleven weeks before this week's Monday, so columns are weeks.
        const weekday = (end.getUTCDay() + 6) % 7
        const start = new Date(end)
        start.setUTCDate(end.getUTCDate() - weekday - 7 * 11)
        const out: {day: string, sessions: number, cards: number, future: boolean}[] = []
        for (let d = new Date(start); out.length < 84; d.setUTCDate(d.getUTCDate() + 1)) {
            const key = d.toISOString().slice(0, 10)
            const hit = byDay.get(key)
            out.push({day: key, sessions: hit?.sessions ?? 0, cards: hit?.cards ?? 0, future: d > end})
        }
        return out
    }, [activity, today])

    const studiedDays = days.filter(d => d.sessions > 0).length
    const cards = days.reduce((sum, d) => sum + d.cards, 0)
    const level = (n: number) => n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : 3
    const label = (d: typeof days[number]) => {
        const when = new Date(`${d.day}T00:00:00Z`).toLocaleDateString(undefined, {month: 'short', day: 'numeric', timeZone: 'UTC'})
        return d.sessions ? `${when}: ${d.sessions} ${d.sessions === 1 ? 'session' : 'sessions'}, ${d.cards} cards` : `${when}: no study`
    }

    return (
        <section className="pf-activity" aria-labelledby="pf-activity-title">
            <div className="pf-activity-head">
                <h2 id="pf-activity-title">Last 12 weeks</h2>
                <p>
                    {studiedDays
                        ? <>Studied on <strong>{studiedDays}</strong> {studiedDays === 1 ? 'day' : 'days'} · {cards} cards</>
                        : 'No study sessions yet. Finish a quiz to fill this in.'}
                </p>
            </div>
            <div className="pf-grid" role="img" aria-label={`Study activity: ${studiedDays} days with study in the last 12 weeks`}>
                {days.map(d => (
                    <span
                        key={d.day}
                        className="pf-cell"
                        data-level={d.future ? 'future' : level(d.sessions)}
                        title={d.future ? undefined : label(d)}
                    ></span>
                ))}
            </div>
            <div className="pf-legend" aria-hidden="true">
                <span>Less</span>
                {[0, 1, 2, 3].map(l => <span key={l} className="pf-cell" data-level={l}></span>)}
                <span>More</span>
            </div>
        </section>
    )
}

function Section({id, title, lede, tone, children, danger = false}: {
    id: string, title: string, lede?: ReactNode, tone?: string, children: ReactNode, danger?: boolean
}) {
    return (
        <section id={id} className={`pf-section${danger ? ' pf-section-danger' : ''}`} aria-labelledby={`${id}-title`}>
            <div className="pf-section-head">
                {tone && <span className="pf-section-chip" style={{background: tone}} aria-hidden="true">
                    <i className={`bi ${SECTIONS.find(s => s.id === id)?.icon}`}></i>
                </span>}
                <div>
                    <h2 id={`${id}-title`}>{title}</h2>
                    {lede && <p className="pf-lede">{lede}</p>}
                </div>
            </div>
            {children}
        </section>
    )
}

function StatusLine({status}: {status: Status}) {
    return (
        <p className={`pf-status${status ? ` pf-status-${status.kind}` : ''}`} role={status?.kind === 'error' ? 'alert' : 'status'}>
            {status && <>
                <i className={`bi ${status.kind === 'ok' ? 'bi-check-circle-fill' : 'bi-exclamation-circle-fill'}`} aria-hidden="true"></i>
                {status.text}
            </>}
        </p>
    )
}

function Field({label, hint, children}: {label: string, hint?: ReactNode, children: (id: string, hintId?: string) => ReactNode}) {
    const id = useId()
    const hintId = hint ? `${id}-hint` : undefined
    return (
        <div className="pf-field">
            <label htmlFor={id}>{label}</label>
            {children(id, hintId)}
            {hint && <p id={hintId} className="pf-hint">{hint}</p>}
        </div>
    )
}

function PasswordInput({id, value, onChange, autoComplete, describedBy, shown, onToggle}: {
    id: string, value: string, onChange: (v: string) => void, autoComplete: string,
    describedBy?: string, shown: boolean, onToggle?: () => void
}) {
    return (
        <div className="pf-password">
            <input
                id={id}
                type={shown ? 'text' : 'password'}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                autoComplete={autoComplete}
                maxLength={128}
                aria-describedby={describedBy}
                required
            />
            {onToggle &&
            <button type="button" onClick={onToggle} aria-label={shown ? 'Hide passwords' : 'Show passwords'} aria-pressed={shown}>
                <i className={`bi ${shown ? 'bi-eye-slash' : 'bi-eye'}`} aria-hidden="true"></i>
            </button>}
        </div>
    )
}

/* ------------------------------- Profile ------------------------------- */

function ProfileSection({profile, onSaved}: {profile: Profile, onSaved: () => void}) {
    const initial = useMemo(() => ({
        first_name: profile.first_name, last_name: profile.last_name, username: profile.username,
        birthday: profile.birthday, avatar_color: profile.avatar_color.toUpperCase(),
    }), [profile])
    const [form, setForm] = useState(initial)
    const [saving, setSaving] = useState(false)
    const [status, setStatus] = useState<Status>(null)
    useEffect(() => setForm(initial), [initial])

    const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some(k => form[k] !== initial[k])
    const usernameOk = /^[a-z0-9_.]{3,30}$/.test(form.username)
    const set = (key: keyof typeof form) => (value: string) => {
        setForm(prev => ({...prev, [key]: value}))
        setStatus(null)
    }

    async function save(event: FormEvent) {
        event.preventDefault()
        if (!form.first_name.trim() || !form.last_name.trim()) {
            setStatus({kind: 'error', text: 'Add your first and last name.'})
            return
        }
        if (!usernameOk) {
            setStatus({kind: 'error', text: 'Usernames are 3 to 30 characters: lowercase letters, numbers, dots and underscores.'})
            return
        }
        setSaving(true)
        const result = await call('/updateprofile', form)
        setSaving(false)
        if (!result.ok) { setStatus({kind: 'error', text: result.error}); return }
        setStatus({kind: 'ok', text: 'Profile saved.'})
        onSaved()
    }

    const preview = {...profile, ...form}
    const today = new Date().toISOString().slice(0, 10)

    return (
        <Section id="profile" title="Profile" tone="#FFE9A8" lede="How you show up in Notable.">
            <form className="pf-form" onSubmit={save} noValidate>
                <div className="pf-avatar-pick">
                    <Avatar me={preview} size="lg" />
                    <fieldset>
                        <legend>Avatar colour</legend>
                        <div className="pf-swatches">
                            {AVATAR_COLORS.map(c => (
                                <label key={c.value} className="pf-swatch" style={{background: c.value}}>
                                    <input
                                        type="radio"
                                        name="avatar_color"
                                        value={c.value}
                                        checked={form.avatar_color === c.value}
                                        onChange={() => set('avatar_color')(c.value)}
                                    />
                                    <span className="sr-only">{c.name}</span>
                                    <i className="bi bi-check-lg" aria-hidden="true"></i>
                                </label>
                            ))}
                        </div>
                    </fieldset>
                </div>
                <div className="pf-row">
                    <Field label="First name">{id =>
                        <input id={id} value={form.first_name} onChange={e => set('first_name')(e.target.value)}
                               autoComplete="given-name" maxLength={100} required />}
                    </Field>
                    <Field label="Last name">{id =>
                        <input id={id} value={form.last_name} onChange={e => set('last_name')(e.target.value)}
                               autoComplete="family-name" maxLength={100} required />}
                    </Field>
                </div>
                <div className="pf-row">
                    <Field
                        label="Username"
                        hint={form.username && !usernameOk
                            ? <span className="pf-hint-bad">3–30 characters: a–z, 0–9, dots and underscores.</span>
                            : 'You can also log in with this.'}
                    >{(id, hintId) =>
                        <div className="pf-prefixed">
                            <span aria-hidden="true">@</span>
                            <input id={id} value={form.username}
                                   onChange={e => set('username')(e.target.value.toLowerCase().replace(/\s/g, ''))}
                                   autoComplete="username" maxLength={30} spellCheck={false}
                                   aria-invalid={!!form.username && !usernameOk} aria-describedby={hintId} required />
                        </div>}
                    </Field>
                    <Field label="Birthday" hint="Only you can see this.">{(id, hintId) =>
                        <input id={id} type="date" value={form.birthday} max={today} min="1900-01-01"
                               onChange={e => set('birthday')(e.target.value)} autoComplete="bday" aria-describedby={hintId} />}
                    </Field>
                </div>
                <div className={`pf-savebar${dirty ? ' pf-savebar-dirty' : ''}`}>
                    <StatusLine status={status} />
                    {dirty && <span className="pf-unsaved">Unsaved changes</span>}
                    <div className="pf-actions">
                        <button type="button" className="pf-btn pf-btn-ghost" disabled={!dirty || saving}
                                onClick={() => { setForm(initial); setStatus(null) }}>Discard</button>
                        <button type="submit" className="pf-btn pf-btn-primary" disabled={!dirty || saving}>
                            {saving ? 'Saving…' : 'Save changes'}
                        </button>
                    </div>
                </div>
            </form>
        </Section>
    )
}

/* -------------------------------- Email -------------------------------- */

function EmailSection({email, onChanged}: {email: string, onChanged: () => void}) {
    const [step, setStep] = useState<'idle' | 'form' | 'code'>('idle')
    const [newEmail, setNewEmail] = useState('')
    const [password, setPassword] = useState('')
    const [code, setCode] = useState('')
    const [sentTo, setSentTo] = useState('')
    const [sentAt, setSentAt] = useState(0)
    const [busy, setBusy] = useState(false)
    const [status, setStatus] = useState<Status>(null)
    const firstField = useRef<HTMLInputElement>(null)
    const codeField = useRef<HTMLInputElement>(null)

    useEffect(() => { if (step === 'form') firstField.current?.focus() }, [step])
    useEffect(() => { if (step === 'code') codeField.current?.focus() }, [step])

    function reset() {
        setStep('idle'); setNewEmail(''); setPassword(''); setCode(''); setStatus(null)
    }

    async function sendCode(event?: FormEvent) {
        event?.preventDefault()
        setBusy(true); setStatus(null)
        const result = await call<{email: string}>('/changeemail/start', {email: newEmail, password})
        setBusy(false)
        if (!result.ok) { setStatus({kind: 'error', text: result.error}); return }
        setSentTo(result.data.email)
        setSentAt(Date.now() / 1000)
        setPassword('')
        setStep('code')
    }

    async function confirm(event: FormEvent) {
        event.preventDefault()
        setBusy(true); setStatus(null)
        const result = await call<{email: string}>('/changeemail/confirm', {code: code.trim()})
        setBusy(false)
        if (!result.ok) { setStatus({kind: 'error', text: result.error}); return }
        reset()
        setStatus({kind: 'ok', text: `Your email is now ${result.data.email}.`})
        onChanged()
    }

    return (
        <Section id="email" title="Email" tone="#C5E4F8" lede="Where we send codes and password resets. You can log in with it too.">
            <div className="pf-current">
                <i className="bi bi-envelope-paper" aria-hidden="true"></i>
                <span><span className="sr-only">Current email: </span>{email}</span>
                {step === 'idle' &&
                    <button type="button" className="pf-btn pf-btn-ghost" onClick={() => { setStatus(null); setStep('form') }}>Change</button>}
            </div>

            {step === 'form' &&
            <form className="pf-form pf-subform" onSubmit={sendCode}>
                <div className="pf-row">
                    <Field label="New email">{id =>
                        <input ref={firstField} id={id} type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)}
                               autoComplete="email" maxLength={100} required />}
                    </Field>
                    <Field label="Your password" hint="So we know it's you.">{(id, hintId) =>
                        <PasswordInput id={id} value={password} onChange={setPassword} autoComplete="current-password"
                                       describedBy={hintId} shown={false} />}
                    </Field>
                </div>
                <div className="pf-savebar">
                    <StatusLine status={status} />
                    <div className="pf-actions">
                        <button type="button" className="pf-btn pf-btn-ghost" onClick={reset}>Cancel</button>
                        <button type="submit" className="pf-btn pf-btn-primary" disabled={busy || !newEmail.trim() || !password}>
                            {busy ? 'Sending…' : 'Send code'}
                        </button>
                    </div>
                </div>
            </form>}

            {step === 'code' &&
            <form className="pf-form pf-subform" onSubmit={confirm}>
                <p className="pf-note">We sent a 6-digit code to <strong>{sentTo}</strong>. Your email changes once you enter it.</p>
                <Field label="Code">{id =>
                    <input ref={codeField} id={id} className="pf-code" value={code} inputMode="numeric" autoComplete="one-time-code"
                           maxLength={6} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} required />}
                </Field>
                <SimulatedInbox address={sentTo} since={sentAt} onUseCode={setCode} />
                <div className="pf-savebar">
                    <StatusLine status={status} />
                    <div className="pf-actions">
                        <button type="button" className="pf-btn pf-btn-ghost" onClick={reset}>Cancel</button>
                        <button type="submit" className="pf-btn pf-btn-primary" disabled={busy || code.length !== 6}>
                            {busy ? 'Checking…' : 'Confirm email'}
                        </button>
                    </div>
                </div>
            </form>}

            {step === 'idle' && status && <StatusLine status={status} />}
        </Section>
    )
}

/* ------------------------------- Password ------------------------------ */

function PasswordSection({profile, onChanged}: {profile: Profile, onChanged: () => void}) {
    const [current, setCurrent] = useState('')
    const [next, setNext] = useState('')
    const [again, setAgain] = useState('')
    const [shown, setShown] = useState(false)
    const [busy, setBusy] = useState(false)
    const [status, setStatus] = useState<Status>(null)
    const rulesId = useId()

    const longEnough = next.length >= 8
    const personal = personalWordIn(next, profile.username, profile.email)
    const matches = !!again && next === again
    const ready = !!current && longEnough && !personal && matches

    async function save(event: FormEvent) {
        event.preventDefault()
        if (!ready) {
            setStatus({kind: 'error', text: !current ? 'Enter your current password.' : 'Check the rules under the new password.'})
            return
        }
        setBusy(true); setStatus(null)
        const result = await call('/changepassword', {current_password: current, new_password: next})
        setBusy(false)
        if (!result.ok) { setStatus({kind: 'error', text: result.error}); return }
        setCurrent(''); setNext(''); setAgain('')
        setStatus({kind: 'ok', text: 'Password changed. Other devices have been logged out.'})
        onChanged()
    }

    return (
        <Section id="password" title="Password" tone="#C8F0E4" lede="Changing it logs you out everywhere else.">
            <form className="pf-form" onSubmit={save} noValidate>
                <input type="text" name="username" value={profile.username} autoComplete="username" readOnly hidden />
                <Field label="Current password">{id =>
                    <PasswordInput id={id} value={current} onChange={v => { setCurrent(v); setStatus(null) }}
                                   autoComplete="current-password" shown={shown} />}
                </Field>
                <div className="pf-row">
                    <Field label="New password">{id =>
                        <PasswordInput id={id} value={next} onChange={v => { setNext(v); setStatus(null) }}
                                       autoComplete="new-password" describedBy={rulesId} shown={shown}
                                       onToggle={() => setShown(s => !s)} />}
                    </Field>
                    <Field label="Confirm new password">{id =>
                        <PasswordInput id={id} value={again} onChange={v => { setAgain(v); setStatus(null) }}
                                       autoComplete="new-password" describedBy={rulesId} shown={shown} />}
                    </Field>
                </div>
                <ul id={rulesId} className="pf-rules" aria-label="Password rules">
                    <Rule state={!next ? 'todo' : longEnough ? 'ok' : 'bad'}>At least 8 characters</Rule>
                    <Rule state={!next ? 'todo' : personal ? 'bad' : 'ok'}>Doesn't include your username, email or “notable”</Rule>
                    <Rule state={!again ? 'todo' : matches ? 'ok' : 'bad'}>Both new passwords match</Rule>
                </ul>
                <div className="pf-savebar">
                    <StatusLine status={status} />
                    <div className="pf-actions">
                        <Link to="/resetpassword" className="pf-link">Forgot it?</Link>
                        <button type="submit" className="pf-btn pf-btn-primary" disabled={busy}>
                            {busy ? 'Changing…' : 'Change password'}
                        </button>
                    </div>
                </div>
            </form>
        </Section>
    )
}

function Rule({state, children}: {state: 'todo' | 'ok' | 'bad', children: ReactNode}) {
    const icon = state === 'ok' ? 'bi-check-circle-fill' : state === 'bad' ? 'bi-x-circle-fill' : 'bi-circle'
    const said = state === 'ok' ? 'Done: ' : state === 'bad' ? 'Not yet: ' : ''
    return (
        <li className="pf-rule" data-state={state}>
            <i className={`bi ${icon}`} aria-hidden="true"></i>
            <span><span className="sr-only">{said}</span>{children}</span>
        </li>
    )
}

/* ------------------------------- Devices ------------------------------- */

function DevicesSection({devices, onChanged}: {devices: number, onChanged: () => void}) {
    const [busy, setBusy] = useState(false)
    const [status, setStatus] = useState<Status>(null)
    const others = Math.max(0, devices - 1)

    async function logOutOthers() {
        setBusy(true); setStatus(null)
        const result = await call('/logout_others')
        setBusy(false)
        if (!result.ok) { setStatus({kind: 'error', text: result.error}); return }
        setStatus({kind: 'ok', text: 'Logged out of your other devices.'})
        onChanged()
    }

    return (
        <Section id="devices" title="Devices" tone="#E4DCF7" lede="Browsers where you're logged in.">
            <div className="pf-devices">
                <div className="pf-device">
                    <i className="bi bi-laptop" aria-hidden="true"></i>
                    <span><strong>This device</strong><small>Logged in now</small></span>
                    <span className="pf-pill">Current</span>
                </div>
                <div className="pf-device">
                    <i className="bi bi-phone" aria-hidden="true"></i>
                    <span>
                        <strong>{others === 0 ? 'No other devices' : `${others} other ${others === 1 ? 'device' : 'devices'}`}</strong>
                        <small>{others === 0 ? "You're only logged in here." : 'Still logged in somewhere else.'}</small>
                    </span>
                    <button type="button" className="pf-btn pf-btn-ghost" onClick={logOutOthers} disabled={busy || others === 0}>
                        {busy ? 'Logging out…' : 'Log them out'}
                    </button>
                </div>
            </div>
            <StatusLine status={status} />
        </Section>
    )
}

/* ------------------------------ Your data ------------------------------ */

function DataSection({profile}: {profile: Profile}) {
    const [busy, setBusy] = useState(false)
    const [status, setStatus] = useState<Status>(null)

    async function download() {
        setBusy(true); setStatus(null)
        const result = await call('/exportdata')
        setBusy(false)
        if (!result.ok) { setStatus({kind: 'error', text: result.error}); return }
        const blob = new Blob([JSON.stringify(result.data, null, 2)], {type: 'application/json'})
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `notable-${profile.username}-${new Date().toISOString().slice(0, 10)}.json`
        document.body.appendChild(a)
        a.click()
        a.remove()
        URL.revokeObjectURL(url)
        setStatus({kind: 'ok', text: 'Download started.'})
    }

    return (
        <Section id="data" title="Your data" tone="#FFD4C8" lede="Everything you've made is yours to keep.">
            <div className="pf-export">
                <div className="pf-export-deck" aria-hidden="true">
                    <span></span><span></span><span></span>
                </div>
                <div>
                    <p><strong>{profile.stats.stacks} {profile.stats.stacks === 1 ? 'stack' : 'stacks'}</strong>, {profile.stats.cards} cards and {profile.stats.folders} {profile.stats.folders === 1 ? 'folder' : 'folders'}</p>
                    <small>One JSON file with every question and answer. Images aren't included.</small>
                </div>
                <button type="button" className="pf-btn pf-btn-primary" onClick={download} disabled={busy}>
                    <i className="bi bi-download" aria-hidden="true"></i>{busy ? 'Preparing…' : 'Download'}
                </button>
            </div>
            <StatusLine status={status} />
        </Section>
    )
}

/* ---------------------------- Delete account --------------------------- */

function DeleteSection({username}: {username: string}) {
    const [open, setOpen] = useState(false)
    const [password, setPassword] = useState('')
    const [typed, setTyped] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const dialog = useRef<HTMLDialogElement>(null)
    const firstField = useRef<HTMLInputElement>(null)
    const submit = useSubmit()
    const titleId = useId()

    useEffect(() => {
        const el = dialog.current
        if (!el) return
        if (open && !el.open) { el.showModal(); firstField.current?.focus() }
        if (!open && el.open) el.close()
    }, [open])

    function close() {
        if (busy) return
        setOpen(false); setPassword(''); setTyped(''); setError(null)
    }

    async function remove(event: FormEvent) {
        event.preventDefault()
        setBusy(true); setError(null)
        const result = await call('/deleteaccount', {password, confirm: typed})
        if (!result.ok) { setBusy(false); setError(result.error); return }
        // The account is gone; clear this browser's session and go to the landing page.
        submit(null, {method: 'post', action: '/main'})
    }

    const matches = typed.trim().toLowerCase() === username.toLowerCase()

    return (
        <Section id="delete" title="Delete account" danger lede="This removes your account, every stack and card, your folders and your study history. It can't be undone.">
            <div className="pf-danger-row">
                <p>Want a copy first? <a href="#data" onClick={(e) => { e.preventDefault(); document.getElementById('data')?.scrollIntoView({behavior: 'smooth'}) }}>Download your data</a>.</p>
                <button type="button" className="pf-btn pf-btn-danger" onClick={() => setOpen(true)}>Delete my account</button>
            </div>
            <dialog
                ref={dialog}
                className="pf-dialog"
                aria-labelledby={titleId}
                onCancel={(e) => { e.preventDefault(); close() }}
                onClick={(e) => { if (e.target === dialog.current) close() }}
            >
                {open &&
                <form onSubmit={remove} noValidate>
                    <div className="pf-dialog-icon" aria-hidden="true"><i className="bi bi-exclamation-lg"></i></div>
                    <h2 id={titleId}>Delete your account?</h2>
                    <p>Everything goes for good: your stacks, cards, folders and study history.</p>
                    <Field label="Your password">{id =>
                        <input ref={firstField} id={id} type="password" value={password} autoComplete="current-password"
                               onChange={e => { setPassword(e.target.value); setError(null) }} required />}
                    </Field>
                    <Field label={`Type ${username} to confirm`}>{id =>
                        <input id={id} value={typed} onChange={e => { setTyped(e.target.value); setError(null) }}
                               autoComplete="off" spellCheck={false} required />}
                    </Field>
                    {error && <p className="pf-status pf-status-error" role="alert">
                        <i className="bi bi-exclamation-circle-fill" aria-hidden="true"></i>{error}
                    </p>}
                    <div className="pf-dialog-actions">
                        <button type="button" className="pf-btn pf-btn-ghost" onClick={close} disabled={busy}>Keep my account</button>
                        <button type="submit" className="pf-btn pf-btn-danger" disabled={busy || !password || !matches}>
                            {busy ? 'Deleting…' : 'Delete forever'}
                        </button>
                    </div>
                </form>}
            </dialog>
        </Section>
    )
}
