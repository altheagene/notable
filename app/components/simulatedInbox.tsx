import { useEffect, useState } from "react";
import { Link } from "react-router";
import { API_URL } from "../config.js";

type Message = {
    to: string,
    subject: string,
    body: string,
    sent_at: number,
    kind?: "code" | "reset" | "account_exists" | "notice",
    code?: string,
    link?: string,
}

/**
 * While the backend simulates email (EMAIL_MODE=simulate), shows the newest email
 * sent to `address` since `since`, so codes and reset links can be used without a
 * real inbox. Renders nothing when emails are really being sent.
 */
export function SimulatedInbox({address, since, onUseCode}: {
    address: string,
    since: number,
    onUseCode?: (code: string) => void,
}){
    const [message, setMessage] = useState<Message | null>(null)
    const [waiting, setWaiting] = useState(true)

    useEffect(() => {
        if (!address) return
        let cancelled = false
        setMessage(null)
        setWaiting(true)

        // Some emails go out just after the reply, so look a few times.
        async function look(triesLeft: number){
            try {
                const response = await fetch(`${API_URL}/dev/outbox`, {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({address})
                })
                if (cancelled) return
                if (response.status === 404) { setWaiting(false); return } // real email is on
                const data = await response.json()
                const newest = (data.messages as Message[] | undefined)?.find(m => m.sent_at >= since - 2)
                if (newest) { setMessage(newest); setWaiting(false); return }
            } catch {
                if (cancelled) return
            }
            if (triesLeft > 0) window.setTimeout(() => !cancelled && look(triesLeft - 1), 500)
            else setWaiting(false)
        }
        look(6)
        return () => { cancelled = true }
    }, [address, since])

    if (!message) {
        return waiting && address ? <p className="sim-inbox-wait" aria-live="polite">Checking the simulated inbox…</p> : null
    }

    return (
        <section className="sim-inbox" aria-label="Simulated email">
            <p className="sim-inbox-tag">
                <i className="bi bi-envelope-paper" aria-hidden="true"></i>
                Simulated inbox · no real email was sent
            </p>
            <div className="sim-inbox-mail">
                <p className="sim-inbox-subject">{message.subject}</p>
                <p className="sim-inbox-to">To {message.to}</p>
                <p className="sim-inbox-body">{message.body}</p>
                {message.kind === "code" && message.code && onUseCode &&
                    <button type="button" className="sim-inbox-action" onClick={() => onUseCode(message.code!)}>
                        <i className="bi bi-magic" aria-hidden="true"></i>
                        Fill in code {message.code}
                    </button>}
                {message.kind === "reset" && message.link &&
                    <Link to={message.link} className="sim-inbox-action" reloadDocument>
                        <i className="bi bi-box-arrow-up-right" aria-hidden="true"></i>
                        Open the reset link
                    </Link>}
            </div>
        </section>
    )
}
