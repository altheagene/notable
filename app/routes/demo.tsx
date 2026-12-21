import { Form, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/demo";

// "Try the demo": the backend makes a guest account with sample stacks and some
// study history, and this logs the browser into it. Guest accounts delete
// themselves after a day, so the session cookie lasts only as long as the tab.

export function loader(){
    return redirect('/')
}

export async function action({request} : Route.ActionArgs){
    const {createUserSession, backendHeaders, BACKEND_URL} = await import('../sessions.server')
    try {
        const response = await fetch(`${BACKEND_URL}/demo`, {
            method: 'POST',
            headers: backendHeaders(request),
            body: '{}'
        })
        if (response.ok) {
            const {user_id, token} = await response.json()
            return createUserSession({request, userId: user_id, token, remember: false, redirectUrl: '/main/mystack'})
        }
        const reason = response.status === 429 ? 'busy' : 'failed'
        return redirect(`/loginregister?type=login&demo=${reason}`)
    } catch {
        return redirect('/loginregister?type=login&demo=failed')
    }
}

/** A button that starts a demo. Posts to this route, so it works without JavaScript. */
export function DemoButton({className, children = 'Try the demo'}: {className?: string, children?: React.ReactNode}){
    const navigation = useNavigation()
    const starting = navigation.state !== 'idle' && navigation.formAction === '/demo'
    return (
        <Form method="post" action="/demo" className="demo-form">
            <button type="submit" className={className} disabled={starting} aria-busy={starting || undefined}>
                {starting ? 'Setting up your demo…' : children}
            </button>
        </Form>
    )
}
