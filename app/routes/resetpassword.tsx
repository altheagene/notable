import type { Route } from "./+types/resetpassword";
import { Form, Link, useActionData, useNavigate, useNavigation, useSearchParams } from "react-router";
import { useEffect, useState } from "react";
import { AuthLockup, AuthStage } from "../components/authLayout";
import { SimulatedInbox } from "../components/simulatedInbox";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Reset your password · Notable" },
    // The reset link carries a secret token: never leak it to other sites.
    { name: "referrer", content: "no-referrer" },
  ];
}

export function headers(){
  return {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}
}

type ActionResult = { sent?: boolean, done?: boolean, error?: string, identifier?: string, since?: number }

const SERVER_TROUBLE = "Something went wrong on our side. Please try again in a moment."

async function callBackend(url: string, init: RequestInit): Promise<Response | null> {
  try {
    return await fetch(url, init)
  } catch {
    return null
  }
}

export async function action({request} : Route.ActionArgs): Promise<ActionResult>{
  const {backendHeaders, BACKEND_URL} = await import('../sessions.server')
  const form = await request.formData()
  const intent = form.get('intent')

  if (intent === 'request') {
    const identifier = String(form.get('identifier') ?? '').trim()
    if (!identifier) return {error: 'Enter your username or email.'}
    const since = Math.floor(Date.now() / 1000)
    const response = await callBackend(`${BACKEND_URL}/forgot_password`, {
      method: 'POST',
      headers: backendHeaders(request),
      body: JSON.stringify({identifier})
    })
    if (response?.ok) return {sent: true, identifier, since}
    // 400: a problem with what was typed. 503: reset is off because this site doesn't send real email yet.
    if (response?.status === 400 || response?.status === 503) {
      const result = await response.json().catch(() => ({}))
      if (typeof result.detail === 'string') return {error: result.detail}
    }
    return {error: SERVER_TROUBLE}
  }

  if (intent === 'reset') {
    const password = String(form.get('password') ?? '')
    if (password !== String(form.get('confirm') ?? '')) return {error: "The two passwords don't match."}
    const response = await callBackend(`${BACKEND_URL}/reset_password`, {
      method: 'POST',
      headers: backendHeaders(request),
      body: JSON.stringify({token: String(form.get('token') ?? ''), password})
    })
    if (!response || response.status >= 500) return {error: SERVER_TROUBLE}
    if (response.ok) return {done: true}
    const result = await response.json().catch(() => ({}))
    return {error: typeof result.detail === 'string' ? result.detail : "Couldn't reset your password. Please try again."}
  }

  return {error: 'Something went wrong. Please try again.'}
}

export default function ResetPassword(){
  const [params] = useSearchParams()
  // Keep the token in memory and take it out of the address bar, so it doesn't
  // linger in history or get shared in a screenshot.
  const [token] = useState(params.get('token') ?? '')
  const result = useActionData<ActionResult>()
  const navigation = useNavigation()
  const busy = navigation.state !== 'idle'
  const [showPass, setShowPass] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    if (params.get('token')) navigate('/resetpassword?step=new', {replace: true, preventScrollReset: true})
  }, [])

  return (
    <div className="auth-shell">
      <div className="auth-form-col">
        <header className="auth-top">
          <AuthLockup />
          <Link to="/loginregister?type=login" className="auth-home">
            <i className="bi bi-arrow-left" aria-hidden="true"></i>
            Log in
          </Link>
        </header>

        <div className="auth-body">
          {token ? (
            result?.done ? (
              <div className="auth-form-inner">
                <h1 className="auth-title">Password changed</h1>
                <p className="auth-lede">You've been logged out everywhere else. Log in with your new password.</p>
                <Link to="/loginregister?type=login" className="auth-cta">
                  <span>Log in</span>
                  <span className="auth-cta-arrow" aria-hidden="true"><i className="bi bi-arrow-right"></i></span>
                </Link>
              </div>
            ) : (
              <div className="auth-form-inner">
                <h1 className="auth-title">Choose a new password</h1>
                <p className="auth-lede">This will log you out on every other device.</p>
                <Form method="POST">
                  <input type="hidden" name="intent" value="reset" />
                  <input type="hidden" name="token" value={token} />
                  <label className="auth-field" htmlFor="new-password">
                    <span className="auth-label">New password</span>
                    <div className="auth-pass-wrap">
                      <input
                        type={showPass ? "text" : "password"}
                        id="new-password"
                        name="password"
                        autoComplete="new-password"
                        minLength={8}
                        maxLength={128}
                        required
                        aria-describedby="new-password-note"
                      />
                      <button type="button" onClick={() => setShowPass(p => !p)} aria-label={showPass ? "Hide password" : "Show password"}>
                        <i className={showPass ? "bi bi-eye-slash" : "bi bi-eye"}></i>
                      </button>
                    </div>
                    <span id="new-password-note" className="auth-hint">At least 8 characters. A few random words make a strong, easy-to-remember password.</span>
                  </label>
                  <label className="auth-field" htmlFor="confirm-new-password">
                    <span className="auth-label">Confirm new password</span>
                    <input
                      type={showPass ? "text" : "password"}
                      id="confirm-new-password"
                      name="confirm"
                      autoComplete="new-password"
                      maxLength={128}
                      required
                    />
                  </label>
                  {result?.error && !busy &&
                    <p className="auth-error" role="alert">
                      <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
                      {result.error}
                    </p>}
                  <button type="submit" className="auth-cta" disabled={busy}>
                    <span>{busy ? 'Saving…' : 'Save new password'}</span>
                    <span className="auth-cta-arrow" aria-hidden="true"><i className="bi bi-arrow-right"></i></span>
                  </button>
                </Form>
                <p className="auth-switch">
                  Link expired? <Link to="/resetpassword" reloadDocument>Ask for a new one</Link>
                </p>
              </div>
            )
          ) : result?.sent ? (
            <div className="auth-form-inner">
              <h1 className="auth-title">Check your inbox</h1>
              <p className="auth-lede">
                If an account matches what you entered, we've emailed it a reset link.
                The link works once and expires in 30 minutes.
              </p>
              <SimulatedInbox address={result.identifier ?? ''} since={result.since ?? 0} />
              <p className="auth-switch">
                Remembered it? <Link to="/loginregister?type=login">Log in</Link>
              </p>
            </div>
          ) : (
            <div className="auth-form-inner">
              <h1 className="auth-title">Forgot your password?</h1>
              <p className="auth-lede">Enter your username or email and we'll send you a link to choose a new one.</p>
              <Form method="POST">
                <input type="hidden" name="intent" value="request" />
                <label className="auth-field" htmlFor="identifier">
                  <span className="auth-label">Username or email</span>
                  <input type="text" id="identifier" name="identifier" autoComplete="username" maxLength={100} required />
                </label>
                {result?.error && !busy &&
                  <p className="auth-error" role="alert">
                    <i className="bi bi-exclamation-circle" aria-hidden="true"></i>
                    {result.error}
                  </p>}
                <button type="submit" className="auth-cta" disabled={busy}>
                  <span>{busy ? 'Sending…' : 'Send reset link'}</span>
                  <span className="auth-cta-arrow" aria-hidden="true"><i className="bi bi-arrow-right"></i></span>
                </button>
              </Form>
              <p className="auth-switch">
                Remembered it? <Link to="/loginregister?type=login">Log in</Link>
              </p>
            </div>
          )}
        </div>
      </div>
      <AuthStage mode="reset" />
    </div>
  )
}
