import type { Route } from "./+types/loginregister";
import { Link, redirect, Form, type ActionFunctionArgs, useActionData, useNavigation, useSearchParams } from "react-router";
import { useState, useEffect, useRef, type InputHTMLAttributes, type ReactNode } from "react";
import { AuthLockup, AuthStage } from "../components/authLayout";
import { SimulatedInbox } from "../components/simulatedInbox";
import {API_URL} from '../config'
import { DemoButton } from "./demo";


export function meta({}: Route.MetaArgs) {
  return [
    { title: "Notable" },
    { name: "description", content: "A better way to study with flashcards." },
  ];
}

export function headers(){
    return {"Cache-Control": "no-store"}
}

/** Where to go after logging in: a page of ours named in ?next=, else My stacks. */
function nextPage(request: Request){
    const next = new URL(request.url).searchParams.get('next') ?? ''
    // Only paths on this site: "/s/…" yes, "//evil.com" or "https://…" no.
    return /^\/(s|main)\/[A-Za-z0-9_\-\/]*$/.test(next) ? next : '/main/mystack'
}

export async function loader({request} : Route.LoaderArgs){
    const {getUserId} = await import ('../sessions.server');
    const userId = await getUserId(request)
    if(userId){
        return redirect(nextPage(request))
    }
}

// Shown whenever the app can't get an answer, so nothing ever fails silently.
const OFFLINE = "We couldn't reach Notable. Check your connection and try again."
const SERVER_TROUBLE = "Something went wrong on our side. Please try again in a moment."

export async function action({request} : ActionFunctionArgs){
    const {createUserSession, backendHeaders, BACKEND_URL} = await import ('../sessions.server')
    const formData = await request.formData();
    const action = formData.get('_action');
    const username = formData.get('username')
    const password = formData.get('password')
    if(action == 'login'){
        let response: Response
        try {
            response = await fetch(`${BACKEND_URL}/verifylogin`, {
                method: 'POST',
                headers: backendHeaders(request),
                body: JSON.stringify({username: username, user_password: password})
            })
        } catch {
            return {error: SERVER_TROUBLE}
        }

        if (response.status === 429) {
            return {error: 'Too many login attempts. Try again in a few minutes.'}
        }
        if (!response.ok) {
            return {error: SERVER_TROUBLE}
        }

        const result = await response.json()
        if (!result['correct_password']){
            return {error: "That username, email or password isn't right."}
        }

        return createUserSession({
            request,
            userId: result['user_id'],
            token: result['token'],
            remember : true,
            redirectUrl: nextPage(request)
        })
    }
    return null
}

type ApiResult = {ok: boolean, status: number, data: any, offline?: boolean}

async function postJSON(path: string, body: unknown): Promise<ApiResult> {
    try {
        const response = await fetch(`${API_URL}${path}`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(body)
        })
        const data = await response.json().catch(() => ({}))
        return {ok: response.ok, status: response.status, data}
    } catch {
        return {ok: false, status: 0, data: {}, offline: true}
    }
}

/** A message for a failed call: connection, server fault, or what the server said. */
function problem(result: ApiResult, fallback: string){
    if (result.offline) return OFFLINE
    if (result.status >= 500) return SERVER_TROUBLE
    const said = result.data?.error ?? result.data?.detail
    return typeof said === 'string' && said ? said : fallback
}

type DetailsField = 'email' | 'firstName' | 'lastName' | 'birthday'
type Busy = 'send' | 'resend' | 'verify' | 'create' | null

const STEPS = ['Your email', 'Confirm it’s you', 'Your account'] as const

/** Mirrors the server's rule: no username, email name or "notable" inside the password. */
function personalWordIn(password: string, username: string, email: string){
    const lowered = password.toLowerCase()
    return [username, email.split('@')[0], 'notable']
        .map(w => w.toLowerCase())
        .some(w => w.length >= 4 && lowered.includes(w))
}

export default function LoginRegister(){
    const [params] = useSearchParams();
    const location = params.get('type')
    const requiredIcon = <span className="auth-required" aria-hidden="true">*</span>

    const loginResult = useActionData<{error?: string} | null>()
    // Set by the demo route when a guest account couldn't be started.
    const demoProblem = params.get('demo')
    const navigation = useNavigation()
    const loggingIn = navigation.state !== 'idle' && navigation.formData?.get('_action') === 'login'
    const [chosen, setChosen] = useState(location === 'signup' ? 'signup' : 'login');

    useEffect(() => {
        if (location === 'login' || location === 'signup') {
            setChosen(location)
        }
    }, [location])

    const [showLoginPass, setShowLoginPass] = useState(false);
    const [showSignupPass, setShowSignupPass] = useState(false);
    const [notice, setNotice] = useState<string | null>(null)

    // Sign-up
    const [step, setStep] = useState(0)
    const [direction, setDirection] = useState<'forward' | 'back'>('forward')
    const [busy, setBusy] = useState<Busy>(null)
    const [stepError, setStepError] = useState<string | null>(null)
    const [stepNotice, setStepNotice] = useState<string | null>(null)
    const [fieldErrors, setFieldErrors] = useState<Partial<Record<DetailsField, string>>>({})
    const [details, setDetails] = useState<Record<DetailsField, string>>({email: '', firstName: '', lastName: '', birthday: ''})
    const [sentTo, setSentTo] = useState('')
    const [codeSentAt, setCodeSentAt] = useState(0)
    const [code, setCode] = useState<string[]>(Array(6).fill(''))
    const [signupToken, setSignupToken] = useState('')
    const [myUsername, setMyUsername] = useState('')
    const [validUsername, setValidUsername] = useState(false)
    const [usernameNote, setUsernameNote] = useState<string | null>(null)
    const [initialPass, setInitialPass] = useState('')
    const [finalPass, setFinalPass] = useState('')

    const fields = {
        email: useRef<HTMLInputElement>(null),
        firstName: useRef<HTMLInputElement>(null),
        lastName: useRef<HTMLInputElement>(null),
        birthday: useRef<HTMLInputElement>(null),
    }
    const codeInputRefs = useRef<HTMLInputElement[]>([]);
    const stepHeadings = useRef<(HTMLHeadingElement | null)[]>([])
    const firstRender = useRef(true)

    // ---------------------------- step navigation ---------------------------- //

    function goToStep(next: number){
        setDirection(next < step ? 'back' : 'forward')
        setStep(next)
        setStepError(null)
        setStepNotice(null)
    }

    // Move focus into the new step so keyboard and screen-reader users land in it.
    useEffect(() => {
        if (firstRender.current) { firstRender.current = false; return }
        if (chosen !== 'signup') return
        if (step === 1) codeInputRefs.current[0]?.focus({preventScroll: true})
        else stepHeadings.current[step]?.focus({preventScroll: true})
    }, [step])

    function switchTo(next: 'login' | 'signup'){
        setChosen(next)
        setStep(0)
        setDirection('forward')
        setStepError(null)
        setStepNotice(null)
        if (next === 'signup') setNotice(null)
    }

    // ------------------------------ field checks ------------------------------ //

    function editDetail(field: DetailsField, value: string){
        setDetails(prev => ({...prev, [field]: value}))
        if (fieldErrors[field]) setFieldErrors(prev => ({...prev, [field]: undefined}))
    }

    /** Checks the given fields, shows a message under each bad one and focuses the first. */
    function checkDetails(which: DetailsField[]){
        const value = (field: DetailsField) => details[field].trim()
        const errors: Partial<Record<DetailsField, string>> = {}

        if (which.includes('email')) {
            if (!value('email')) errors.email = 'Enter your email address.'
            else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value('email'))) errors.email = 'That email address doesn\'t look right. Check for typos.'
        }
        if (which.includes('firstName') && !value('firstName')) errors.firstName = 'Enter your first name.'
        if (which.includes('lastName') && !value('lastName')) errors.lastName = 'Enter your last name.'
        if (which.includes('birthday')) {
            if (!value('birthday')) errors.birthday = 'Enter your birthdate.'
            else {
                const born = new Date(value('birthday'))
                if (isNaN(born.getTime()) || born > new Date() || born.getFullYear() < 1900) errors.birthday = 'Enter a real birthdate.'
            }
        }

        setFieldErrors(prev => {
            const next = {...prev}
            which.forEach(f => { next[f] = errors[f] })
            return next
        })
        const first = which.find(f => errors[f])
        if (first) fields[first].current?.focus()
        return !first
    }

    // ------------------------------- step 1 -------------------------------- //

    async function sendCode(){
        setStepError(null)
        if (!checkDetails(['email']) || busy) return

        const address = details.email.trim()
        const startedAt = Math.floor(Date.now() / 1000)
        setBusy('send')
        // The backend answers the same way whether or not the address already has
        // an account (it emails the owner instead), so sign-up can't reveal who's registered.
        const result = await postJSON('/register', {email: address})
        setBusy(null)

        if (result.ok && result.data.success){
            setSentTo(address)
            setCodeSentAt(startedAt)
            setCode(Array(6).fill(''))
            goToStep(1)
        } else {
            setStepError(problem(result, "We couldn't send a code. Please try again."))
        }
    }

    // ------------------------------- step 2 -------------------------------- //

    function editCode(value: string, index: number){
        const digits = value.replace(/\D/g, '')
        const values = [...code]
        if (digits.length > 1) {
            // A pasted code fills the boxes from here on.
            digits.slice(0, 6 - index).split('').forEach((d, i) => { values[index + i] = d })
            setCode(values)
            codeInputRefs.current[Math.min(index + digits.length, 5)]?.focus()
            return
        }
        values[index] = digits
        setCode(values)
        if (digits && index < 5) codeInputRefs.current[index + 1]?.focus()
        if (stepError) setStepError(null)
    }

    async function resendCode(){
        if (busy) return
        setStepError(null)
        setStepNotice(null)
        setBusy('resend')
        const startedAt = Math.floor(Date.now() / 1000)
        const result = await postJSON('/register', {email: sentTo})
        setBusy(null)
        if (result.ok && result.data.success) {
            setCode(Array(6).fill(''))
            setCodeSentAt(startedAt)
            setStepNotice(`We sent a new code to ${sentTo}.`)
            codeInputRefs.current[0]?.focus()
        } else {
            setStepError(problem(result, "We couldn't send a new code. Please try again."))
        }
    }

    async function verifyCode(){
        if (busy) return
        setStepNotice(null)
        const entered = code.join('')
        if (entered.length < 6) {
            setStepError('Enter all 6 digits from the email.')
            codeInputRefs.current[code.findIndex(d => !d)]?.focus()
            return
        }
        setStepError(null)
        setBusy('verify')
        const result = await postJSON('/verifyemail', {code: entered, email: sentTo})
        setBusy(null)

        if (result.ok && result.data.success){
            setSignupToken(result.data.signup_token)
            goToStep(2)
            return
        }
        setStepError(problem(result, "That code isn't right. Check the email and try again."))
        if (!result.offline && result.status < 500) {
            // Wrong code: clear the boxes so it can be typed again straight away.
            setCode(Array(6).fill(''))
            codeInputRefs.current[0]?.focus()
        }
    }

    // ------------------------------- step 3 -------------------------------- //

    useEffect(() => {
        setValidUsername(false)
        setUsernameNote(null)
        if (!myUsername) return
        if (!/^[a-z0-9_.]{3,30}$/.test(myUsername)) {
            setUsernameNote('Use 3 to 30 characters: lowercase letters, numbers, dots and underscores.')
            return
        }
        let cancelled = false
        const timer = setTimeout(async () => {
            const result = await postJSON('/checkusername', {username: myUsername})
            if (cancelled) return
            if (!result.ok) {
                setUsernameNote(result.status === 429
                    ? 'Too many checks in a row. Wait a moment, then try again.'
                    : "We couldn't check that username right now.")
                return
            }
            setValidUsername(!result.data.exists)
            setUsernameNote(result.data.exists ? 'That username is taken. Try another.' : null)
        }, 600)
        return () => { cancelled = true; clearTimeout(timer) }
    }, [myUsername])

    const passLongEnough = initialPass.length >= 8
    const passPersonal = initialPass.length > 0 && personalWordIn(initialPass, myUsername, sentTo)
    const passMatches = finalPass.length > 0 && initialPass === finalPass

    async function createAccount(){
        if (busy) return
        setStepError(null)
        if (!checkDetails(['firstName', 'lastName', 'birthday'])) return
        if (!myUsername) {
            setStepError('Choose a username.')
            return
        }
        if (!validUsername) {
            setStepError(usernameNote ?? 'Wait a moment while we check your username.')
            return
        }
        if (!passLongEnough) {
            setStepError('Use at least 8 characters for your password.')
            return
        }
        if (passPersonal) {
            setStepError("Don't use your username, email or “notable” in your password.")
            return
        }
        if (!passMatches) {
            setStepError("The two passwords don't match.")
            return
        }

        setBusy('create')
        const result = await postJSON('/createaccount', {
            birthday: details.birthday,
            firstName: details.firstName.trim(),
            lastName: details.lastName.trim(),
            email: sentTo,
            username: myUsername,
            user_password: finalPass,
            signup_token: signupToken
        })
        setBusy(null)

        if (result.ok) {
            setNotice('Your account is ready. Log in with your username or email.')
            switchTo('login')
            return
        }
        setStepError(problem(result, "We couldn't create your account. Please try again."))
    }

    // -------------------------------- render ---------------------------------- //

    const stepMessage = (
        <>
            {stepNotice &&
                <p className="auth-notice" role="status">
                    <i className="bi bi-check-circle" aria-hidden="true"></i>
                    {stepNotice}
                </p>}
            {stepError &&
                <p className="auth-error" role="alert">
                    <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
                    {stepError}
                </p>}
        </>
    )

    const detailsInput = (field: DetailsField, props: InputHTMLAttributes<HTMLInputElement>) => (
        <>
            <input
                {...props}
                ref={fields[field]}
                value={details[field]}
                aria-required="true"
                aria-invalid={fieldErrors[field] ? true : undefined}
                aria-describedby={fieldErrors[field] ? `${field}-error` : undefined}
                onChange={(e) => editDetail(field, e.target.value)}
            />
            {fieldErrors[field] &&
                <span id={`${field}-error`} className="auth-field-error">
                    <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
                    {fieldErrors[field]}
                </span>}
        </>
    )

    const ctaLabel = (idle: string, working: string, isBusy: boolean): ReactNode => (
        <>
            <span>{isBusy ? working : idle}</span>
            <span className="auth-cta-arrow" aria-hidden="true">
                <i className={isBusy ? "bi bi-arrow-repeat auth-spin" : "bi bi-arrow-right"}></i>
            </span>
        </>
    )

    const backButton = (to: number) => (
        <button type="button" className="auth-back" onClick={() => goToStep(to)}>
            <i className="bi bi-arrow-left" aria-hidden="true"></i>
            Back
        </button>
    )

    return(
        <div className="auth-shell">
            <div className="auth-form-col">
                <header className="auth-top">
                    <AuthLockup />
                </header>
                <div className="auth-body">
                {chosen === 'login' &&
                <div className="auth-form-inner auth-login">
                    <h1 className="auth-title">Welcome back</h1>
                    <p className="auth-lede">Log in to pick up where you left off.</p>
                    {notice &&
                        <p className="auth-notice" role="status">
                            <i className="bi bi-check-circle" aria-hidden="true"></i>
                            {notice}
                        </p>}
                    <Form method="POST" className="auth-login-form">
                        <label className="auth-field" htmlFor="login-username">
                            <span className="auth-label">Username or email</span>
                            <input
                                type="text"
                                id="login-username"
                                name="username"
                                autoComplete="username"
                                autoCapitalize="none"
                                spellCheck={false}
                                maxLength={100}
                                required
                            />
                        </label>
                        <label className="auth-field" htmlFor="login-pass">
                            <span className="auth-label">Password</span>
                            <div className="auth-pass-wrap">
                                <input
                                    type={showLoginPass ? "text" : "password"}
                                    id="login-pass"
                                    name="password"
                                    autoComplete="current-password"
                                    required
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowLoginPass((prev) => !prev)}
                                    aria-label={showLoginPass ? "Hide password" : "Show password"}
                                >
                                    <i className={showLoginPass ? "bi bi-eye-slash" : "bi bi-eye"}></i>
                                </button>
                            </div>
                        </label>
                        <Link to="/resetpassword" className="auth-forgot">Forgot password?</Link>
                        {loginResult?.error && !loggingIn &&
                            <p className="auth-error" role="alert">
                                <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
                                {loginResult.error}
                            </p>}
                        {demoProblem && !loginResult?.error && !loggingIn &&
                            <p className="auth-error" role="alert">
                                <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
                                {demoProblem === 'busy'
                                    ? 'The demo is busy right now. Try again in a little while, or create a free account.'
                                    : 'We couldn’t start the demo. Try again in a moment.'}
                            </p>}
                        <button
                            value="login"
                            name="_action"
                            type="submit"
                            className="auth-cta"
                            disabled={loggingIn}
                        >
                            {ctaLabel('Log in', 'Logging in…', loggingIn)}
                        </button>
                    </Form>
                    <p className="auth-switch">
                        New to Notable?{" "}
                        <button type="button" onClick={() => switchTo("signup")}>Create an account</button>
                    </p>
                    <div className="auth-demo">
                        <span>Just looking?</span>
                        <DemoButton className="auth-demo-btn">
                            <i className="bi bi-play-circle" aria-hidden="true"></i>Try the demo
                        </DemoButton>
                    </div>
                </div>
                }

                {chosen === 'signup' && <>
                <StepProgress step={step} names={STEPS} />
                {/* Only the current step is on the page; the key replays the slide-in. */}
                <div key={step} className="auth-step-panel" data-direction={direction}>
                    {step === 0 &&
                    <form className="auth-form-inner" noValidate onSubmit={(e) => { e.preventDefault(); sendCode() }}>
                        <h1 className="auth-title" tabIndex={-1} ref={el => { stepHeadings.current[0] = el }}>Create your account</h1>
                        <p className="auth-lede">Start with your email. We'll send a code to check it's yours.</p>
                        <label className="auth-field" htmlFor="email">
                            <span className="auth-label">Email</span>
                            {detailsInput('email', {type: 'email', id: 'email', name: 'email', autoComplete: 'email', inputMode: 'email', maxLength: 100})}
                        </label>
                        {stepMessage}
                        <button type="submit" className="auth-cta" disabled={busy === 'send'}>
                            {ctaLabel('Send code', 'Sending code…', busy === 'send')}
                        </button>
                        <p className="auth-switch">
                            Already have an account?{" "}
                            <button type="button" onClick={() => switchTo("login")}>Log in</button>
                        </p>
                    </form>}

                    {step === 1 &&
                    <form className="auth-form-inner" noValidate onSubmit={(e) => { e.preventDefault(); verifyCode() }}>
                        {backButton(0)}
                        <h1 className="auth-title" tabIndex={-1} ref={el => { stepHeadings.current[1] = el }}>Check your email</h1>
                        <p className="auth-lede" id="code-help">Enter the 6-digit code we sent to <strong>{sentTo || "your email"}</strong>. It expires in 5 minutes.</p>
                        <div className="auth-otp-row" role="group" aria-label="6-digit code" aria-describedby="code-help">
                            {code.map((digit, index) => (
                                <input
                                    key={index}
                                    ref={(el) => { codeInputRefs.current[index] = el! }}
                                    value={digit}
                                    onChange={(e) => editCode(e.target.value, index)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Backspace' && !digit && index > 0) codeInputRefs.current[index - 1]?.focus()
                                    }}
                                    aria-label={`Digit ${index + 1}`}
                                    aria-invalid={stepError ? true : undefined}
                                    type="text"
                                    inputMode="numeric"
                                    autoComplete={index === 0 ? "one-time-code" : "off"}
                                    className="auth-otp"
                                />
                            ))}
                        </div>
                        <p className="auth-switch" style={{textAlign: "center"}}>
                            Didn't get it? Check spam, or{" "}
                            <button type="button" className="auth-resend" onClick={resendCode} disabled={busy === 'resend'}>
                                {busy === 'resend' ? 'sending…' : 'send a new code'}
                            </button>
                        </p>
                        {stepMessage}
                        <button type="submit" className="auth-cta" disabled={busy === 'verify'}>
                            {ctaLabel('Verify email', 'Checking…', busy === 'verify')}
                        </button>
                        <SimulatedInbox
                            address={sentTo}
                            since={codeSentAt}
                            onUseCode={(sent) => {
                                setCode(sent.slice(0, 6).split(''))
                                setStepError(null)
                                codeInputRefs.current[5]?.focus()
                            }}
                        />
                    </form>}

                    {step === 2 &&
                    <form className="auth-form-inner" noValidate onSubmit={(e) => { e.preventDefault(); createAccount() }}>
                        {backButton(1)}
                        <h1 className="auth-title" tabIndex={-1} ref={el => { stepHeadings.current[2] = el }}>Finish your account</h1>
                        <p className="auth-lede">Your name, birthdate, and how you'll log in.</p>
                        <div className="auth-name-row">
                            <label className="auth-field" htmlFor="firstName">
                                <span className="auth-label">First name {requiredIcon}</span>
                                {detailsInput('firstName', {type: 'text', id: 'firstName', name: 'first_name', autoComplete: 'given-name', maxLength: 100})}
                            </label>
                            <label className="auth-field" htmlFor="lastName">
                                <span className="auth-label">Last name {requiredIcon}</span>
                                {detailsInput('lastName', {type: 'text', id: 'lastName', name: 'last_name', autoComplete: 'family-name', maxLength: 100})}
                            </label>
                        </div>
                        <label className="auth-field" htmlFor="birthday">
                            <span className="auth-label">Birthdate {requiredIcon}</span>
                            {detailsInput('birthday', {type: 'date', id: 'birthday', autoComplete: 'bday', min: '1900-01-01', max: new Date().toISOString().slice(0, 10)})}
                        </label>
                        <label className="auth-field" htmlFor="username">
                            <span className="auth-label">Username {requiredIcon}</span>
                            <input
                                type="text"
                                id="username"
                                value={myUsername}
                                autoComplete="username"
                                autoCapitalize="none"
                                spellCheck={false}
                                maxLength={30}
                                aria-required="true"
                                aria-invalid={usernameNote ? true : undefined}
                                aria-describedby="username-note"
                                onChange={(e) => setMyUsername(e.target.value.trim().toLowerCase())}
                            />
                            <span id="username-note" aria-live="polite" className={`auth-hint ${usernameNote ? 'auth-hint-bad' : validUsername ? 'auth-hint-good' : ''}`}>
                                {usernameNote ?? (validUsername ? 'Nice, that one is free.' : 'Lowercase letters, numbers, dots and underscores.')}
                            </span>
                        </label>
                        <label className="auth-field" htmlFor="password">
                            <span className="auth-label">Password {requiredIcon}</span>
                            <div className="auth-pass-wrap">
                                <input
                                    type={showSignupPass ? "text" : "password"}
                                    id="password"
                                    value={initialPass}
                                    autoComplete="new-password"
                                    maxLength={128}
                                    aria-required="true"
                                    aria-describedby="password-rules"
                                    onChange={(e) => setInitialPass(e.target.value)}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowSignupPass((prev) => !prev)}
                                    aria-label={showSignupPass ? "Hide password" : "Show password"}
                                >
                                    <i className={showSignupPass ? "bi bi-eye-slash" : "bi bi-eye"}></i>
                                </button>
                            </div>
                        </label>
                        <label className="auth-field" htmlFor="confirm-password">
                            <span className="auth-label">Confirm password {requiredIcon}</span>
                            <input
                                type={showSignupPass ? "text" : "password"}
                                id="confirm-password"
                                value={finalPass}
                                autoComplete="new-password"
                                maxLength={128}
                                aria-required="true"
                                aria-describedby="password-rules"
                                onChange={(e) => setFinalPass(e.target.value)}
                            />
                        </label>
                        <ul id="password-rules" className="auth-rules" aria-label="Password rules">
                            <Rule state={!initialPass ? 'todo' : passLongEnough ? 'ok' : 'bad'}>At least 8 characters</Rule>
                            <Rule state={!initialPass ? 'todo' : passPersonal ? 'bad' : 'ok'}>Doesn't include your username, email or “notable”</Rule>
                            <Rule state={!finalPass ? 'todo' : passMatches ? 'ok' : 'bad'}>Both passwords match</Rule>
                        </ul>
                        {stepMessage}
                        <button type="submit" className="auth-cta" disabled={busy === 'create'}>
                            {ctaLabel('Create account', 'Creating account…', busy === 'create')}
                        </button>
                    </form>}
                </div>
                </>}
                </div>
            </div>
            <AuthStage
                mode={chosen === 'signup' ? 'signup' : 'login'}
                step={step}
                email={step === 0 ? details.email.trim() : sentTo}
                firstName={details.firstName.trim()}
                username={myUsername}
            />
        </div>
    )
}

/** One line of the password checklist. */
function Rule({state, children}: {state: 'todo' | 'ok' | 'bad', children: ReactNode}){
    const icon = state === 'ok' ? 'bi-check-circle-fill' : state === 'bad' ? 'bi-x-circle-fill' : 'bi-circle'
    const said = state === 'ok' ? 'Done: ' : state === 'bad' ? 'Not yet: ' : ''
    return (
        <li className="auth-rule" data-state={state}>
            <i className={`bi ${icon}`} aria-hidden="true"></i>
            <span><span className="sr-only">{said}</span>{children}</span>
        </li>
    )
}

/** "Step 1 of 3 · Your email" over three equal segments; the current one fills in. */
function StepProgress({step, names}: {step: number, names: readonly string[]}){
    return (
        <div className="auth-progress">
            <p className="auth-progress-label" id="signup-progress-label">
                <strong>Step {step + 1} of {names.length}</strong>
                <span aria-hidden="true"> · </span>
                <span>{names[step]}</span>
            </p>
            <div
                className="auth-progress-track"
                role="progressbar"
                aria-labelledby="signup-progress-label"
                aria-valuemin={1}
                aria-valuemax={names.length}
                aria-valuenow={step + 1}
            >
                {names.map((name, i) => (
                    <span key={name} data-state={i < step ? 'done' : i === step ? 'current' : 'todo'}></span>
                ))}
            </div>
        </div>
    )
}
