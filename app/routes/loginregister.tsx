import type { Route } from "./+types/home";
import { Link, redirect, Form, type ActionFunctionArgs, useActionData, useNavigation, useSearchParams } from "react-router";
import { useState, useEffect, useRef, type InputHTMLAttributes, type ReactNode } from "react";
import { AuthLockup, AuthStage } from "../components/authLayout";
import {API_URL} from '../config.js'


export function meta({}: Route.MetaArgs) {
  return [
    { title: "Notable" },
    { name: "description", content: "A better way to study with flashcards." },
  ];
}

export function headers(){
    return {"Cache-Control": "no-store"}
}

export async function loader({request} : Route.LoaderArgs){
    const {getUserId} = await import ('../sessions.server');
    const userId = await getUserId(request)
    if(userId){
        return redirect('/main/mystack')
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
            return {error: 'Incorrect username or password.'}
        }

        return createUserSession({
            request,
            userId: result['user_id'],
            token: result['token'],
            remember : true,
            redirectUrl: '/main/mystack'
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

const STEPS = ['details', 'code', 'account'] as const

export default function LoginRegister(){
    const [params] = useSearchParams();
    const location = params.get('type')
    const requiredIcon = <span className="auth-required" aria-hidden="true">*</span>

    const loginResult = useActionData<{error?: string} | null>()
    const navigation = useNavigation()
    const loggingIn = navigation.state !== 'idle' && navigation.formData?.get('_action') === 'login'
    const [chosen, setChosen] = useState(location || 'login');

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
    const [busy, setBusy] = useState<Busy>(null)
    const [stepError, setStepError] = useState<string | null>(null)
    const [stepNotice, setStepNotice] = useState<string | null>(null)
    const [fieldErrors, setFieldErrors] = useState<Partial<Record<DetailsField, string>>>({})
    const [sentTo, setSentTo] = useState('')
    const [gender, setGender] = useState('')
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
    const registerPanel = useRef<HTMLDivElement>(null);
    const stepHeadings = useRef<(HTMLHeadingElement | null)[]>([])

    // ---------------------------- step navigation ---------------------------- //

    function goToStep(next: number){
        setStep(next)
        setStepError(null)
        setStepNotice(null)
        const panel = registerPanel.current
        panel?.scrollTo({left: next * panel.offsetWidth, behavior: 'smooth'})
    }

    // Move focus to the new step so keyboard and screen-reader users land in it.
    useEffect(() => {
        if (chosen !== 'signup') return
        if (step === 1) codeInputRefs.current[0]?.focus({preventScroll: true})
        else if (step > 0) stepHeadings.current[step]?.focus({preventScroll: true})
    }, [step])

    useEffect(() => {
        setStep(0)
        setStepError(null)
        setStepNotice(null)
        registerPanel.current?.scrollTo({left: 0})
    }, [chosen])

    // ------------------------------- step 1 -------------------------------- //

    function clearFieldError(field: DetailsField){
        if (fieldErrors[field]) setFieldErrors(prev => ({...prev, [field]: undefined}))
    }

    function checkDetails(){
        const value = (field: DetailsField) => fields[field].current?.value.trim() ?? ''
        const errors: Partial<Record<DetailsField, string>> = {}

        if (!value('email')) errors.email = 'Enter your email address.'
        else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value('email'))) errors.email = 'That email address doesn\'t look right. Check for typos.'
        if (!value('firstName')) errors.firstName = 'Enter your first name.'
        if (!value('lastName')) errors.lastName = 'Enter your last name.'
        if (!value('birthday')) errors.birthday = 'Enter your birthdate.'
        else {
            const born = new Date(value('birthday'))
            if (isNaN(born.getTime()) || born > new Date() || born.getFullYear() < 1900) errors.birthday = 'Enter a real birthdate.'
        }

        setFieldErrors(errors)
        const first = (['email', 'firstName', 'lastName', 'birthday'] as DetailsField[]).find(f => errors[f])
        if (first) fields[first].current?.focus()
        return !first
    }

    async function sendCode(){
        setStepError(null)
        if (!checkDetails() || busy) return

        const address = fields.email.current!.value.trim()
        setBusy('send')
        // The backend answers the same way whether or not the address already has
        // an account (it emails the owner instead), so sign-up can't reveal who's registered.
        const result = await postJSON('/register', {email: address})
        setBusy(null)

        if (result.ok && result.data.success){
            setSentTo(address)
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
        const result = await postJSON('/register', {email: sentTo})
        setBusy(null)
        if (result.ok && result.data.success) {
            setCode(Array(6).fill(''))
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

    async function createAccount(){
        if (busy) return
        setStepError(null)
        if (!myUsername) {
            setStepError('Choose a username.')
            return
        }
        if (!validUsername) {
            setStepError(usernameNote ?? 'Wait a moment while we check your username.')
            return
        }
        if (initialPass.length < 8) {
            setStepError('Use at least 8 characters for your password.')
            return
        }
        if (initialPass !== finalPass) {
            setStepError("The two passwords don't match.")
            return
        }

        setBusy('create')
        const result = await postJSON('/createaccount', {
            birthday: fields.birthday.current?.value,
            firstName: fields.firstName.current?.value.trim(),
            lastName: fields.lastName.current?.value.trim(),
            gender,
            email: sentTo,
            username: myUsername,
            user_password: finalPass,
            signup_token: signupToken
        })
        setBusy(null)

        if (result.ok) {
            setNotice('Your account is ready. Log in with your new username.')
            setChosen('login')
            return
        }
        setStepError(problem(result, "We couldn't create your account. Please try again."))
    }

    // -------------------------------- render ---------------------------------- //

    const stepMessage = (index: number) => step === index && (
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
                aria-required="true"
                aria-invalid={fieldErrors[field] ? true : undefined}
                aria-describedby={fieldErrors[field] ? `${field}-error` : undefined}
                onChange={() => clearFieldError(field)}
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

    return(
        <div className="auth-shell">
            <div className="auth-form-col">
                <header className="auth-top">
                    <AuthLockup />
                    <Link to="/" className="auth-home">
                        <i className="bi bi-arrow-left" aria-hidden="true"></i>
                        Home
                    </Link>
                </header>
                <div className="auth-body">
                <AuthTabs chosen={chosen} onChoose={setChosen} />
                {chosen == 'login' &&
                <div className="auth-form-inner auth-login">
                    <h1 className="auth-title">Welcome back</h1>
                    <p className="auth-lede">Pick up your stacks and keep studying.</p>
                    {notice &&
                        <p className="auth-notice" role="status">
                            <i className="bi bi-check-circle" aria-hidden="true"></i>
                            {notice}
                        </p>}
                    <Form method="POST" className="auth-login-form">
                        <label className="auth-field" htmlFor="login-username">
                            <span className="auth-label">Username</span>
                            <input
                                type="text"
                                id="login-username"
                                name="username"
                                autoComplete="username"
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
                        New here?{" "}
                        <button type="button" onClick={() => setChosen("signup")}>Create an account</button>
                    </p>
                </div>
                }

                {chosen == 'signup' &&
                <div className="auth-signup flex snap-x snap-mandatory no-scrollbar" ref={registerPanel}>
                    {/* Only the current step can be reached by keyboard or screen reader. */}
                    <div className="register-panel min-w-full snap-center" inert={step !== 0} aria-hidden={step !== 0}>
                        <form className="auth-form-inner" noValidate onSubmit={(e) => { e.preventDefault(); sendCode() }}>
                            <p className="auth-step" aria-hidden="true">Step 1 of {STEPS.length}</p>
                            <h1 className="auth-title">Create your space</h1>
                            <p className="auth-lede">A few details, then your first stack.</p>
                            <label className="auth-field" htmlFor="email">
                                <span className="auth-label">Email {requiredIcon}</span>
                                {detailsInput('email', {type: 'email', id: 'email', name: 'email', autoComplete: 'email', inputMode: 'email', maxLength: 100})}
                            </label>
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
                            <div className="auth-field" role="group" aria-labelledby="gender-label">
                                <span id="gender-label" className="auth-label">Gender <span className="auth-optional">(optional)</span></span>
                                <div className="auth-choice">
                                    <button type="button" aria-pressed={gender === "female"} onClick={() => setGender(g => g === "female" ? "" : "female")}>Female</button>
                                    <button type="button" aria-pressed={gender === "male"} onClick={() => setGender(g => g === "male" ? "" : "male")}>Male</button>
                                </div>
                            </div>
                            {stepMessage(0)}
                            <button type="submit" className="auth-cta" disabled={busy === 'send'}>
                                {ctaLabel('Continue', 'Sending code…', busy === 'send')}
                            </button>
                            <p className="auth-switch">
                                Already studying?{" "}
                                <button type="button" onClick={() => setChosen("login")}>Log in</button>
                            </p>
                        </form>
                    </div>

                    <div className="register-panel min-w-full snap-center" inert={step !== 1} aria-hidden={step !== 1}>
                        <form className="auth-form-inner" noValidate onSubmit={(e) => { e.preventDefault(); verifyCode() }}>
                            <button type="button" className="auth-back" onClick={() => goToStep(0)}>
                                <i className="bi bi-arrow-left" aria-hidden="true"></i>
                                Back
                            </button>
                            <p className="auth-step" aria-hidden="true">Step 2 of {STEPS.length}</p>
                            <h1 className="auth-title" tabIndex={-1} ref={el => { stepHeadings.current[1] = el }}>Check your inbox</h1>
                            <p className="auth-lede" id="code-help">Enter the 6-digit code we sent to {sentTo || "your email"}. It expires in 5 minutes.</p>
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
                                        aria-invalid={step === 1 && stepError ? true : undefined}
                                        type="text"
                                        inputMode="numeric"
                                        autoComplete={index === 0 ? "one-time-code" : "off"}
                                        className="auth-otp"
                                    />
                                ))}
                            </div>
                            <p className="auth-switch" style={{textAlign: "center"}}>
                                Didn't get it?{" "}
                                <button type="button" className="auth-resend" onClick={resendCode} disabled={busy === 'resend'}>
                                    {busy === 'resend' ? 'Sending…' : 'Resend code'}
                                </button>
                            </p>
                            {stepMessage(1)}
                            <button type="submit" className="auth-cta" disabled={busy === 'verify'}>
                                {ctaLabel('Verify email', 'Checking…', busy === 'verify')}
                            </button>
                        </form>
                    </div>

                    <div className="register-panel min-w-full snap-center" inert={step !== 2} aria-hidden={step !== 2}>
                        <form className="auth-form-inner" noValidate onSubmit={(e) => { e.preventDefault(); createAccount() }}>
                            <button type="button" className="auth-back" onClick={() => goToStep(1)}>
                                <i className="bi bi-arrow-left" aria-hidden="true"></i>
                                Back
                            </button>
                            <p className="auth-step" aria-hidden="true">Step 3 of {STEPS.length}</p>
                            <h1 className="auth-title" tabIndex={-1} ref={el => { stepHeadings.current[2] = el }}>Name your desk</h1>
                            <p className="auth-lede">This is how you will sign back in.</p>
                            <label className="auth-field" htmlFor="username">
                                <span className="auth-label">Username {requiredIcon}</span>
                                <input
                                    type="text"
                                    id="username"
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
                                        autoComplete="new-password"
                                        maxLength={128}
                                        aria-required="true"
                                        aria-describedby="password-note"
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
                                <span id="password-note" className="auth-hint">At least 8 characters. A few random words make a strong, easy-to-remember password.</span>
                            </label>
                            <label className="auth-field" htmlFor="confirm-password">
                                <span className="auth-label">Confirm password {requiredIcon}</span>
                                <input
                                    type={showSignupPass ? "text" : "password"}
                                    id="confirm-password"
                                    autoComplete="new-password"
                                    maxLength={128}
                                    aria-required="true"
                                    onChange={(e) => setFinalPass(e.target.value)}
                                />
                                {finalPass && initialPass !== finalPass &&
                                    <span className="auth-hint auth-hint-bad" aria-live="polite">The passwords don't match yet.</span>}
                            </label>
                            {stepMessage(2)}
                            <button type="submit" className="auth-cta" disabled={busy === 'create'}>
                                {ctaLabel('Create account', 'Creating account…', busy === 'create')}
                            </button>
                        </form>
                    </div>
                </div>
                }
                </div>
            </div>
            <AuthStage />
        </div>
    )
}

function AuthTabs({chosen, onChoose}: {chosen: string | null, onChoose: (next: string) => void}){
    return(
        <div className="auth-tabs" role="tablist" aria-label="Account">
            <button type="button" role="tab" aria-current={chosen === "login" ? "page" : undefined} onClick={() => onChoose("login")}>Log in</button>
            <button type="button" role="tab" aria-current={chosen === "signup" ? "page" : undefined} onClick={() => onChoose("signup")}>Sign up</button>
        </div>
    )
}
