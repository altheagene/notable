import { createCookieSessionStorage, redirect } from "react-router";

// Load the project-root .env into process.env (Vite only exposes VITE_* vars to import.meta.env).
try {
    process.loadEnvFile();
} catch {
    // No .env file: rely on the real environment.
}

const isProduction = process.env.NODE_ENV === "production";

function sessionSecret(): string {
    const secret = process.env.SESSION_SECRET;
    if (secret) return secret;
    if (isProduction) {
        throw new Error("SESSION_SECRET must be set in production (see .env.example)");
    }
    console.warn("SESSION_SECRET is not set; using an insecure development-only secret.");
    return "dev-only-insecure-session-secret";
}

export const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

const SESSION_MAX_AGE = 60 * 60 * 24; // matches the backend token lifetime

export const {getSession, commitSession, destroySession} = createCookieSessionStorage({
    cookie: {
        name: '__session',
        secrets: [sessionSecret()],
        sameSite : "lax",
        path : '/',
        httpOnly : true,
        secure: isProduction
    }

})

export async function logout(request:Request){
    const session = await getSession(request.headers.get('Cookie'))
    return redirect('/', {
        headers: {
            'Set-Cookie' : await destroySession(session)
        }
    })
}

const USER_SESSION_KEY = 'userId'
const TOKEN_SESSION_KEY = 'token'

export async function getUserId(request:Request) : Promise<number | undefined>{
    const session = await getSession(request.headers.get('Cookie'));
    // A session from before backend tokens existed can't call the API, so treat it as logged out.
    if (!session.get(TOKEN_SESSION_KEY)) return undefined;
    return session.get(USER_SESSION_KEY);
}

export async function getToken(request:Request) : Promise<string | undefined>{
    const session = await getSession(request.headers.get('Cookie'));
    return session.get(TOKEN_SESSION_KEY);
}

/** Server-side call to the FastAPI backend as the logged-in user. */
export async function backendFetch(request: Request, path: string, body?: unknown){
    const token = await getToken(request)
    const response = await fetch(`${BACKEND_URL}${path}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...(token ? {Authorization: `Bearer ${token}`} : {})
        },
        body: JSON.stringify(body ?? {})
    })
    if (response.status === 401) {
        throw await logout(request)
    }
    if (!response.ok) {
        throw new Response(response.statusText, {status: response.status})
    }
    return response.json()
}

export async function createUserSession({
    request,
    userId,
    token,
    remember,
    redirectUrl = '/'
}: {
    request: Request,
    userId: number,
    token: string,
    remember: boolean,
    redirectUrl? : string
}){
    const session = await getSession(request.headers.get('Cookie'));
    session.set(USER_SESSION_KEY, userId)
    session.set(TOKEN_SESSION_KEY, token)
    return redirect(redirectUrl, {
        headers: {
            'Set-Cookie' : await commitSession(session, {
                maxAge: remember ? SESSION_MAX_AGE : undefined
            })
        }
    })

}
