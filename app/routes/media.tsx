import type { Route } from "./+types/media";

// Serves uploaded images (card photos, stack covers) from the backend.
// The database stores URLs like "/media/<random>.jpg", which resolve here.

export async function loader({params} : Route.LoaderArgs){
    if (!/^[0-9a-f]{32}\.(jpg|png|gif|webp)$/.test(params.name ?? "")) {
        throw new Response("Not Found", {status: 404})
    }

    const {BACKEND_URL} = await import("../sessions.server")
    const upstream = await fetch(`${BACKEND_URL}/media/${params.name}`)
    if (!upstream.ok) {
        throw new Response("Not Found", {status: 404})
    }

    const headers = new Headers()
    for (const name of ["Content-Type", "Content-Length", "Cache-Control", "ETag", "Last-Modified", "X-Content-Type-Options"]) {
        const value = upstream.headers.get(name)
        if (value) headers.set(name, value)
    }
    return new Response(upstream.body, {status: 200, headers})
}
