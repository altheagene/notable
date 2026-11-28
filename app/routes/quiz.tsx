import type {Route} from './+types/home'
import { useState, useRef, useEffect } from "react";
import { Link, useBlocker, useLoaderData, useLocation, useNavigate, useParams } from "react-router";
import {AnimatePresence, motion} from 'framer-motion'
import { ConfirmDialog } from '../components/feedback'
import { API_URL } from '../config.js'
import '../app.css';

// ?cards=12,15 studies just those cards (e.g. the ones you missed last time).
export async function loader({request, params} : Route.LoaderArgs){
    const {backendFetch} = await import('../sessions.server')
    const stack = await backendFetch(request, '/studystack', {stack_id : params.stackid})
    const only = new URL(request.url).searchParams.get('cards')
    if (only && /^\d+(,\d+)*$/.test(only)) {
        const wanted = new Set(only.split(',').map(Number))
        const subset = stack.cards.filter((card: Card) => wanted.has(card.card_id))
        if (subset.length > 0) return {...stack, cards: subset, subset: true}
    }
    return {...stack, subset: false}
}

// Remount when the URL changes (e.g. "Study missed cards") so state starts fresh.
export default function QuizRoute(){
    const location = useLocation()
    const params = useParams()
    return <QuizPage key={`${params.stackid}${location.search}`} />
}

type Card = {
    card_id: number
    question: string
    answer: string
    image?: string | null
}

function formatDuration(ms: number) {
    const seconds = Math.max(0, Math.round(ms / 1000))
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    const rest = String(seconds % 60).padStart(2, '0')
    return hours > 0
        ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}`
        : `${minutes}:${rest}`
}

function QuizPage(){
    const params = useParams();
    const stackId = params.stackid
    const stack = useLoaderData<typeof loader>()
    const cards: Card[] = stack.cards
    const isSubset: boolean = stack.subset
    const navigate = useNavigate()

    const [currentCard, setCurrentCard] = useState<number>(0);
    const [isFlipped, setIsFlipped] = useState(false)
    // Tracked mode: one right/wrong mark per card, in order. answerTrack.length
    // is always the index of the next card to mark.
    const [track, setTrack] = useState<boolean>(true)
    const [answerTrack, setAnswerTrack] = useState<boolean[]>([])
    const [rightAns, setRightAns] = useState<number>(500)
    const [exit, setExit] = useState<string>('100vw')
    const [enter, setEnter] = useState<string>('100vw')
    const [completed, setCompleted] = useState<boolean>(false)
    const [notice, setNotice] = useState<string | null>(null)
    const startedAt = useRef<number>(Date.now())
    const [elapsed, setElapsed] = useState<number>(0)

    const correct = answerTrack.filter(Boolean).length
    const incorrect = answerTrack.length - correct
    const myCard = cards[currentCard]

    function flipIt(){
        setIsFlipped(prev => !prev)
    }

    function showCard(index: number) {
        setIsFlipped(false)
        setCurrentCard(index)
    }

    function answerClick(answer: 'correct' | 'incorrect') {
        // Mark only after seeing the answer, and once per card: ignores repeat
        // presses while the last card leaves.
        if (!isFlipped) return
        if (answerTrack.length !== currentCard || answerTrack.length >= cards.length) return
        setRightAns(answer === 'correct' ? 500 : -500)
        // Checked again against the latest marks, in case keys arrive faster
        // than the page re-renders.
        setAnswerTrack(prev =>
            prev.length !== currentCard || prev.length >= cards.length
                ? prev
                : [...prev, answer === 'correct'])
        if (currentCard < cards.length - 1) showCard(currentCard + 1)
    }

    function nextClick(){
        if (currentCard < cards.length - 1){
            setExit('-100vw')
            setEnter('100vw')
            showCard(currentCard + 1)
            return
        }
        setElapsed(Date.now() - startedAt.current)
        setCompleted(true)
    }

    function prevClick(){
        if (currentCard > 0){
            setExit('100vw')
            setEnter('-100vw')
            showCard(currentCard - 1)
        }
    }

    // Two modes: "Test yourself" (mark each card right or wrong, get a score)
    // and "Just review" (flip through freely, no score).
    function setTestMode(on: boolean){
        if (on === track) return
        if (on && currentCard !== answerTrack.length) {
            // Cards you flipped past weren't marked, so they don't count either way:
            // go back to the first card that still needs a mark.
            showCard(answerTrack.length)
            setNotice(`Back to card ${answerTrack.length + 1}, the first one you haven't marked yet.`)
        } else {
            setNotice(null)
        }
        setTrack(on)
    }

    function undo(){
        if (answerTrack.length === 0 || answerTrack.length >= cards.length) return
        setAnswerTrack(prev => prev.slice(0, -1))
        showCard(answerTrack.length - 1)
    }

    function restart() {
        setAnswerTrack([])
        setCompleted(false)
        setNotice(null)
        startedAt.current = Date.now()
        showCard(0)
    }

    useEffect(() => {
        //checks if user is done answering
        if(cards.length > 0 && answerTrack.length == cards.length){
            // Only the right/wrong pattern goes in the URL ("1101"); the results
            // page loads the cards itself. (This used to go in the session cookie,
            // which overflowed its ~4 KB limit on stacks with photos or many cards.)
            const answers = answerTrack.map(answer => answer ? '1' : '0').join('')
            const seconds = Math.round((Date.now() - startedAt.current) / 1000)
            const only = isSubset ? `&cards=${cards.map(card => card.card_id).join(',')}` : ''
            // Saved for the library ("Jump back in", last score). keepalive lets it finish
            // while the page moves on; a failure here only means it isn't listed.
            fetch(`${API_URL}/recordstudy`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    stack_id: stackId,
                    correct: answerTrack.filter(Boolean).length,
                    total: answerTrack.length,
                    seconds
                }),
                keepalive: true
            }).catch(() => {})
            navigate(`/main/quiz/results?stack=${stackId}&answers=${answers}&time=${seconds}${only}`)
        }
    }, [answerTrack])

    // Leaving mid-test throws away the marks (they're saved at the end), so any way
    // out (nav links, Back, Escape) asks first. Going to the results page is the
    // normal finish and is never blocked.
    const blocker = useBlocker(({currentLocation, nextLocation}) =>
        track && answerTrack.length > 0 &&
        !nextLocation.pathname.startsWith('/main/quiz/results') &&
        currentLocation.pathname + currentLocation.search !== nextLocation.pathname + nextLocation.search
    )

    // Keyboard: Space/Enter flips; in tracked mode ← marks wrong, → marks right,
    // Backspace undoes; otherwise ← / → move between cards.
    const keyHandler = useRef<(event: KeyboardEvent) => void>(() => {})
    keyHandler.current = (event: KeyboardEvent) => {
        if (completed || cards.length === 0 || blocker.state === 'blocked') return
        if (event.ctrlKey || event.metaKey || event.altKey) return
        const target = event.target as HTMLElement | null
        if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
        // Let buttons and links handle their own Space/Enter.
        const onControl = target?.closest('button, a') && !target?.closest('[data-card-face]')

        if ((event.key === ' ' || event.key === 'Enter') && !onControl) {
            event.preventDefault()
            flipIt()
        } else if (event.key === 'ArrowLeft') {
            event.preventDefault()
            track ? answerClick('incorrect') : prevClick()
        } else if (event.key === 'ArrowRight') {
            event.preventDefault()
            track ? answerClick('correct') : nextClick()
        } else if (event.key === 'Backspace' && track) {
            event.preventDefault()
            undo()
        } else if (event.key === 'Escape') {
            navigate('/main/mystack')
        }
    }
    useEffect(() => {
        const listener = (event: KeyboardEvent) => keyHandler.current(event)
        document.addEventListener('keydown', listener)
        return () => document.removeEventListener('keydown', listener)
    }, [])

    // Nothing to study yet: point to the editor instead of rendering an empty deck.
    if (cards.length === 0) {
        return(
            <div className="bg-ink min-h-screen p-[1rem] w-full flex items-center justify-center">
                <div className="max-w-[420px] w-full bg-white rounded-[1.15rem] p-[1.75rem] text-center text-[#16122b]">
                    <i className="bi bi-card-text text-[2rem] text-ink" aria-hidden="true"></i>
                    <h1 className="text-xl font-bold mt-[0.5rem]">
                        {stack.stack_details?.stack_title || "Untitled stack"} has no cards yet
                    </h1>
                    <p className="text-[#5c5674] mt-[0.5rem]">Add a few cards, then come back to study.</p>
                    <div className="flex gap-[0.75rem] justify-center mt-[1.25rem]">
                        <button
                            type="button"
                            onClick={() => navigate('/main/mystack')}
                            className="h-[2.75rem] px-[1rem] font-bold rounded-[8px]">
                            Back to stacks
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate(`/main/mystack/${stackId}`)}
                            className="h-[2.75rem] px-[1.1rem] font-bold rounded-[8px] bg-[#16122b] text-[#f6f0dc]">
                            Add cards
                        </button>
                    </div>
                </div>
            </div>
        )
    }

    const faces = (
        <CardFaces card={myCard} isFlipped={isFlipped} onFlip={flipIt} />
    )
    const isLast = currentCard === cards.length - 1
    const percent = (count: number) => `${(count / cards.length) * 100}%`

    return(
        <div className={`quiz-page${completed ? ' quiz-page-done' : ''}`}>

            {completed ?
            <NonTrackResults
                total={cards.length}
                elapsed={elapsed}
                onRetake={restart}
                onTest={() => { setTrack(true); restart() }}
                onExit={() => navigate('/main/mystack')}
            /> :
            <div className="quiz-session">
                <header className="quiz-head">
                    <div>
                        <nav className="quiz-crumbs" aria-label="Leave this session">
                            <Link to="/main/mystack">
                                <i className="bi bi-arrow-left" aria-hidden="true"></i>
                                My stacks
                            </Link>
                            <Link to={`/main/mystack/${stackId}`}>
                                <i className="bi bi-pencil" aria-hidden="true"></i>
                                Edit cards
                            </Link>
                        </nav>
                        <h1>{stack.stack_details.stack_title || "Untitled stack"}</h1>
                        {isSubset &&
                            <p className="quiz-subset">
                                Studying the {cards.length} {cards.length === 1 ? "card" : "cards"} you missed ·{" "}
                                <Link to={`/main/quiz/${stackId}`}>Study all cards</Link>
                            </p>}
                    </div>
                    <div className="quiz-modes" role="group" aria-label="Study mode">
                        {([
                            [true, 'Test yourself', 'Mark each card right or wrong and get a score'],
                            [false, 'Just review', 'Flip through the cards freely, no score']
                        ] as const).map(([value, label, hint]) => (
                            <button
                                key={label}
                                type="button"
                                aria-pressed={track === value}
                                title={hint}
                                onClick={() => setTestMode(value)}>
                                {label}
                            </button>
                        ))}
                    </div>
                </header>

                {/* Where you are, and in test mode how it's going so far */}
                <div className="quiz-progress">
                    <div className="quiz-progress-text">
                        <p aria-live="polite">Card {currentCard + 1} <span>of {cards.length}</span></p>
                        {track &&
                            <p className="quiz-tally">
                                <span className="quiz-tally-right">{correct} right</span>
                                <span className="quiz-tally-wrong">{incorrect} wrong</span>
                                <button
                                    type="button"
                                    className="quiz-undo"
                                    onClick={undo}
                                    disabled={answerTrack.length === 0}
                                    title="Undo (Backspace)">
                                    <i className="bi bi-arrow-counterclockwise" aria-hidden="true"></i>
                                    Undo
                                </button>
                            </p>}
                    </div>
                    <div
                        className="quiz-progress-bar"
                        role="progressbar"
                        aria-label={track ? "Cards marked" : "Cards seen"}
                        aria-valuemin={0}
                        aria-valuemax={cards.length}
                        aria-valuenow={track ? answerTrack.length : currentCard + 1}>
                        {track ? <>
                            <span className="quiz-progress-right" style={{width: percent(correct)}}></span>
                            <span className="quiz-progress-wrong" style={{width: percent(incorrect)}}></span>
                        </> :
                            <span className="quiz-progress-seen" style={{width: percent(currentCard + 1)}}></span>}
                    </div>
                </div>

                {notice &&
                    <p className="quiz-notice" role="status">{notice}</p>}

                {/* Grows to fill the screen, so the buttons stay in view on phones */}
                <div className="quiz-stage">
                    <AnimatePresence mode='sync' >
                        { track ?
                            <motion.div
                                key={myCard.card_id}
                                initial={{ opacity: 0, scale: 0.95, y: 30 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{
                                    x: rightAns,
                                    opacity: 0,
                                    rotate: rightAns > 0 ? 6 : -6,
                                    scale: 0.9
                                }}
                                transition={{ type: "spring", stiffness: 220, damping: 20 }}
                                className="absolute inset-0"
                            >
                                {faces}
                            </motion.div> :
                            <motion.div
                                key={myCard.card_id}
                                className='absolute inset-0'
                                initial={{opacity: 0, x: enter}}
                                animate={{x:0, opacity: 1}}
                                exit={{x: exit, opacity: 0}}
                                transition={{duration: 0.3}}
                            >
                                {faces}
                            </motion.div>
                        }
                    </AnimatePresence>
                </div>

                <div className="quiz-actions">
                    {track ? (isFlipped ?
                        // Test mode, answer showing: say how it went.
                        <>
                            <button type="button" className="quiz-btn quiz-btn-wrong" onClick={() => answerClick('incorrect')}>
                                <i className="bi bi-x-lg" aria-hidden="true"></i>
                                Still learning
                                <kbd aria-hidden="true">←</kbd>
                            </button>
                            <button type="button" className="quiz-btn quiz-btn-right" onClick={() => answerClick('correct')}>
                                <i className="bi bi-check-lg" aria-hidden="true"></i>
                                Got it
                                <kbd aria-hidden="true">→</kbd>
                            </button>
                        </> :
                        // Test mode: see the answer before you can mark it.
                        <button type="button" className="quiz-btn quiz-btn-primary" onClick={flipIt}>
                            Show answer
                            <kbd aria-hidden="true">Space</kbd>
                        </button>
                    ) :
                    <>
                        <button
                            type="button"
                            className="quiz-btn quiz-btn-step"
                            onClick={prevClick}
                            disabled={currentCard === 0}
                            aria-label="Previous card"
                            title="Previous (←)">
                            <i className="bi bi-arrow-left" aria-hidden="true"></i>
                        </button>
                        <button type="button" className="quiz-btn quiz-btn-primary" onClick={flipIt}>
                            {isFlipped ? "Show question" : "Show answer"}
                            <kbd aria-hidden="true">Space</kbd>
                        </button>
                        <button
                            type="button"
                            className="quiz-btn quiz-btn-step"
                            onClick={nextClick}
                            aria-label={isLast ? "Finish" : "Next card"}
                            title={isLast ? "Finish (→)" : "Next (→)"}>
                            <i className={`bi ${isLast ? 'bi-flag' : 'bi-arrow-right'}`} aria-hidden="true"></i>
                        </button>
                    </>}
                </div>
                <p className="quiz-keys" aria-hidden="true">
                    <span><kbd>Space</kbd> flip</span>
                    {track ? <>
                        <span><kbd>←</kbd> still learning</span>
                        <span><kbd>→</kbd> got it</span>
                        <span><kbd>Backspace</kbd> undo</span>
                    </> :
                        <span><kbd>←</kbd><kbd>→</kbd> move</span>}
                    <span><kbd>Esc</kbd> leave</span>
                </p>
            </div>
            }
            <ConfirmDialog
                open={blocker.state === 'blocked'}
                title="Leave this test?"
                body={`You've marked ${answerTrack.length} ${answerTrack.length === 1 ? "card" : "cards"}. Your score is only saved when you finish, so these marks will be lost.`}
                cancelLabel="Keep studying"
                confirmLabel="Leave anyway"
                icon="bi-box-arrow-left"
                onCancel={() => blocker.reset?.()}
                onConfirm={() => blocker.proceed?.()}
            />
        </div>
    )
}

// Shorter text gets bigger type, so a one-line question fills the card and a
// long answer still fits.
function textSize(text: string, hasImage = false) {
    const length = (text || '').length + (hasImage ? 80 : 0)
    if (length <= 40) return 'quiz-text-xl'
    if (length <= 110) return 'quiz-text-lg'
    if (length <= 260) return 'quiz-text-md'
    return 'quiz-text-sm'
}

// Both sides of a card. Long text scrolls inside the card instead of spilling out.
function CardFaces({card, isFlipped, onFlip}: {card: Card, isFlipped: boolean, onFlip: () => void}) {
    return (
        <motion.div
            animate={{rotateY: isFlipped ? 180 : 0}}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="relative w-full h-full transform-3d perspective-[1000px]">
            <div
                data-card-face
                role="button"
                tabIndex={isFlipped ? -1 : 0}
                aria-label="Question. Press Space to show the answer."
                aria-hidden={isFlipped}
                onClick={onFlip}
                className="quiz-face backface-hidden">
                <span className="quiz-face-label">Question</span>
                <div className={`quiz-face-body ${textSize(card.question, !!card.image)}`}>
                    {card.image && <img src={card.image} alt="" />}
                    <p>{card.question}</p>
                </div>
                <span className="quiz-face-hint" aria-hidden="true">
                    <i className="bi bi-arrow-repeat"></i>
                    Tap the card to flip
                </span>
            </div>
            <div
                data-card-face
                role="button"
                tabIndex={isFlipped ? 0 : -1}
                aria-label="Answer. Press Space to show the question."
                aria-hidden={!isFlipped}
                onClick={onFlip}
                className="quiz-face quiz-face-answer backface-hidden rotate-y-180">
                <span className="quiz-face-label">Answer</span>
                <div className={`quiz-face-body ${textSize(card.answer)}`}>
                    <p>{card.answer}</p>
                </div>
            </div>
        </motion.div>
    )
}

function NonTrackResults({total, elapsed, onRetake, onTest, onExit}: {
    total: number
    elapsed: number
    onRetake: () => void
    onTest: () => void
    onExit: () => void
}){
    return(
        <div className="quiz-done">
            <section className="quiz-done-card" aria-labelledby="quiz-done-heading">
                <span className="quiz-done-icon" aria-hidden="true">
                    <i className="bi bi-check2-all"></i>
                </span>
                <h1 id="quiz-done-heading">You've been through every card</h1>
                <p className="quiz-done-sub">Nice work. Test yourself next to see what's stuck.</p>
                <dl className="quiz-done-stats">
                    <div>
                        <dt>Cards reviewed</dt>
                        <dd>{total}</dd>
                    </div>
                    <div>
                        <dt>Time taken</dt>
                        <dd>{formatDuration(elapsed)}</dd>
                    </div>
                </dl>
                <div className="quiz-done-actions">
                    <button type="button" className="quiz-done-primary" onClick={onTest}>
                        <i className="bi bi-patch-question" aria-hidden="true"></i>
                        Test yourself
                    </button>
                    <button type="button" className="quiz-done-secondary" onClick={onRetake}>
                        <i className="bi bi-arrow-clockwise" aria-hidden="true"></i>
                        Review again
                    </button>
                    <button type="button" className="quiz-done-link" onClick={onExit}>
                        Back to stacks
                    </button>
                </div>
            </section>
        </div>
    )
}
