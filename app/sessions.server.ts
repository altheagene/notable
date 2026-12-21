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

// How many reverse proxies (load balancer, CDN...) sit in front of this server and
// append to X-Forwarded-For. 0 means none: the header is then ignored, because
// anyone could fake it, and the backend falls back to per-account limits only.
const TRUST_PROXY_HOPS = Math.max(0, Number(process.env.TRUST_PROXY_HOPS ?? 0) || 0);

/** The visitor's IP, read from the hop our own trusted proxy added. */
export function clientIp(request: Request): string | undefined {
    if (TRUST_PROXY_HOPS === 0) return undefined;
    const hops = (request.headers.get("X-Forwarded-For") ?? "")
        .split(",").map(part => part.trim()).filter(Boolean);
    return hops[hops.length - TRUST_PROXY_HOPS];
}

/** Headers for a call to the backend: JSON, the visitor's IP, and their token if any. */
export function backendHeaders(request: Request, token?: string): Record<string, string> {
    const ip = clientIp(request);
    return {
        "Content-Type": "application/json",
        ...(ip ? {"X-Client-IP": ip} : {}),
        ...(token ? {Authorization: `Bearer ${token}`} : {})
    };
}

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

export async function logout(request:Request, redirectTo = '/'){
    const session = await getSession(request.headers.get('Cookie'))
    const token = session.get(TOKEN_SESSION_KEY)
    if (token) {
        // End the session on the backend too, so a copied token stops working.
        try {
            await fetch(`${BACKEND_URL}/logout`, {
                method: 'POST',
                headers: backendHeaders(request, token),
                body: '{}'
            })
        } catch (error) {
            console.error('Could not revoke the backend session', error)
        }
    }
    return redirect(redirectTo, {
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
        headers: backendHeaders(request, token),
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
