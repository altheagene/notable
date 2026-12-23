import { useEffect, useRef, useState } from "react";
import { useNavigation } from "react-router";

// Shows that a page is on its way, so a slow load never looks like a frozen screen.
// A bar runs across the top on every page change or form send (after a short delay,
// so fast loads don't flash). If it takes a while, a note appears too; after longer,
// it explains the server may be waking up (free hosting sleeps when idle).

const SHOW_AFTER_MS = 150
const NOTE_AFTER_MS = 1800
const WAKING_AFTER_MS = 7000

type Phase = 'idle' | 'loading' | 'done'

export function LoadingBar() {
    const navigation = useNavigation()
    const busy = navigation.state !== 'idle'
    const [phase, setPhase] = useState<Phase>('idle')
    const [note, setNote] = useState<'none' | 'slow' | 'waking'>('none')
    const timers = useRef<number[]>([])

    useEffect(() => {
        const clear = () => { timers.current.forEach(window.clearTimeout); timers.current = [] }
        clear()
        if (busy) {
            timers.current.push(
                window.setTimeout(() => setPhase('loading'), SHOW_AFTER_MS),
                window.setTimeout(() => setNote('slow'), NOTE_AFTER_MS),
                window.setTimeout(() => setNote('waking'), WAKING_AFTER_MS),
            )
        } else {
            setNote('none')
            setPhase(current => {
                if (current !== 'loading') return 'idle'
                timers.current.push(window.setTimeout(() => setPhase('idle'), 450))
                return 'done'
            })
        }
        return clear
    }, [busy])

    useEffect(() => {
        document.documentElement.classList.toggle('is-navigating', phase === 'loading')
    }, [phase])

    const saving = navigation.state === 'submitting'
    return (
        <>
            <div className={`nav-progress nav-progress-${phase}`} aria-hidden="true">
                <span className="nav-progress-bar"></span>
            </div>
            <div className="sr-only" role="status" aria-live="polite">
                {phase === 'loading' ? (saving ? 'Saving…' : 'Loading…') : ''}
            </div>
            {phase === 'loading' && note !== 'none' &&
                <div className="nav-note" aria-hidden="true">
                    <span className="nav-note-cards"><span></span><span></span><span></span></span>
                    {note === 'waking'
                        ? <span><strong>Waking up Notable…</strong> The server naps when it's quiet. This takes up to a minute, once.</span>
                        : <span>{saving ? 'Saving…' : 'Loading…'}</span>}
                </div>}
        </>
    )
}
