import type { Route } from "./+types/api";

// Same-origin proxy for browser calls to the FastAPI backend.
// The browser never sees the backend token: it lives in the httpOnly session
// cookie and is attached here as an Authorization header.

export async function loader(){
    return new Response("Method Not Allowed", {status: 405, headers: {Allow: "POST"}})
}

export async function action({request, params} : Route.ActionArgs){
    if (request.method !== "POST") {
        return new Response("Method Not Allowed", {status: 405, headers: {Allow: "POST"}})
    }
    // Only JSON bodies: plain HTML forms from other sites can't send this content type.
    if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("application/json")) {
        return new Response("Unsupported Media Type", {status: 415})
    }

    const {getToken, BACKEND_URL} = await import("../sessions.server")
    const token = await getToken(request)

    const upstream = await fetch(`${BACKEND_URL}/${params["*"]}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...(token ? {Authorization: `Bearer ${token}`} : {})
        },
        body: await request.text()
    })

    return new Response(upstream.body, {
        status: upstream.status,
        headers: {"Content-Type": upstream.headers.get("Content-Type") ?? "application/json"}
    })
}
