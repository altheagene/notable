// Pieces shared by the quiz session and its results page.

export const SPARKLE = "M12 0c.6 6.4 5 11 12 12-7 1-11.4 5.6-12 12-.6-6.4-5-11-12-12C7 11 11.4 6.4 12 0Z"

export function formatDuration(ms: number) {
    const seconds = Math.max(0, Math.round(ms / 1000))
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    const rest = String(seconds % 60).padStart(2, '0')
    return hours > 0
        ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}`
        : `${minutes}:${rest}`
}

export function Sparkle({className}: {className?: string}) {
    return <svg className={className} viewBox="0 0 24 24" aria-hidden="true"><path d={SPARKLE} /></svg>
}

// The slim bar across the top of a session: a way out, the stack, and where you are.
export function QuizBar({title, onClose, position, menu}: {
    title: string
    onClose: () => void
    position?: string
    menu?: React.ReactNode
}) {
    return (
        <header className="quiz-bar">
            <button type="button" className="quiz-close" onClick={onClose} aria-label="Leave and go back to My stacks" title="Leave (Esc)">
                <i className="bi bi-x-lg" aria-hidden="true"></i>
            </button>
            <p className="quiz-bar-title">{title}</p>
            <div className="quiz-bar-end">
                {position && <span className="quiz-position" aria-live="polite">
                    <span className="sr-only">Card </span>{position}
                </span>}
                {menu && <div className="quiz-menu-wrap">{menu}</div>}
            </div>
        </header>
    )
}
