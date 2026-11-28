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

    const {getToken, backendHeaders, BACKEND_URL} = await import("../sessions.server")
    const token = await getToken(request)

    let upstream: Response
    try {
        upstream = await fetch(`${BACKEND_URL}/${params["*"]}`, {
            method: "POST",
            headers: backendHeaders(request, token),
            body: await request.text()
        })
    } catch (error) {
        // Backend unreachable: answer in the same JSON shape so pages can show a message.
        console.error(`Backend unreachable for /${params["*"]}`, error)
        return Response.json(
            {detail: "Notable's server can't be reached right now."},
            {status: 502, headers: {"Cache-Control": "no-store"}}
        )
    }

    return new Response(upstream.body, {
        status: upstream.status,
        headers: {
            "Content-Type": upstream.headers.get("Content-Type") ?? "application/json",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff"
        }
    })
}
