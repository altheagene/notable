import type {Route} from './+types/quiz'
import { useState, useRef, useEffect } from "react";
import { Link, useBlocker, useLoaderData, useLocation, useNavigate, useParams } from "react-router";
import {AnimatePresence, MotionConfig, motion, useMotionValue, useTransform, type PanInfo} from 'framer-motion'
import { ConfirmDialog } from '../components/feedback'
import { API_URL } from '../config'
import { QuizBar, SPARKLE, formatDuration } from '../components/quizChrome'
import '../app.css';

// ?cards=12,15 studies just those cards (e.g. the ones you missed last time).
// ?start=test|review skips the start screen (used by "Retake" on the results page).
// /main/quiz/due is the daily review: today's due cards from every stack.
export async function loader({request, params} : Route.LoaderArgs){
    const {backendFetch} = await import('../sessions.server')
    const url = new URL(request.url)
    const only = url.searchParams.get('cards')
    const startParam = url.searchParams.get('start')
    const start = startParam === 'test' || startParam === 'review' ? startParam : null
    if (params.stackid === 'due') {
        const ids = only && /^\d+(,\d+)*$/.test(only) ? only.split(',').map(Number) : null
        const review = await backendFetch(request, '/reviewcards', ids ? {card_ids: ids} : {})
        // A review is always a test: marking each card is what plans the next one.
        return {...review, subset: !!ids, start: start ?? 'test', review: true}
    }
    const stack = await backendFetch(request, '/studystack', {stack_id : params.stackid})
    if (only && /^\d+(,\d+)*$/.test(only)) {
        const wanted = new Set(only.split(',').map(Number))
        const subset = stack.cards.filter((card: Card) => wanted.has(card.card_id))
        // Retrying missed cards always goes straight into a test.
        if (subset.length > 0) return {...stack, cards: subset, subset: true, start: start ?? 'test', review: false}
    }
    return {...stack, subset: false, start, review: false}
}

// Remount when the URL changes (e.g. "Study missed cards") so state starts fresh.
export default function QuizRoute(){
    const location = useLocation()
    const params = useParams()
    return (
        // Respect "reduce motion": cards fade instead of flying and flipping.
        <MotionConfig reducedMotion="user">
            <QuizPage key={`${params.stackid}${location.search}`} />
        </MotionConfig>
    )
}

type Card = {
    card_id: number
    question: string
    answer: string
    image?: string | null
    card_type?: 'basic' | 'choice' | 'truefalse'
    wrong_answers?: string[]
    // Daily review only: which stack the card is from.
    stack_id?: number
    stack_title?: string
    stack_color?: string
}

type Progress = {new: number, learning: number, known: number, due: number}

type LastSession = {correct: number, total: number, finished_at: number} | null

const FLIP_HINT_KEY = 'notable.quiz.flipped'
// Beyond this many cards, one segment per card gets too thin to read.
const MAX_SEGMENTS = 40

function timeAgo(seconds: number) {
    const diff = Math.max(0, Date.now() / 1000 - seconds)
    if (diff < 60) return 'just now'
    if (diff < 3600) return `${Math.floor(diff / 60)} min ago`
    if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`
    const days = Math.floor(diff / 86400)
    if (days === 1) return 'yesterday'
    if (days < 30) return `${days} days ago`
    return `${Math.floor(days / 30)} mo ago`
}

function readFlag(key: string) {
    try { return window.localStorage.getItem(key) === '1' } catch { return false }
}
function writeFlag(key: string) {
    try { window.localStorage.setItem(key, '1') } catch { /* private mode: just show the hint again */ }
}

// How the current card leaves and the next one arrives. Passed through
// AnimatePresence's `custom`, so the leaving card uses the latest direction.
// The cards sit in a deck: the top card is pushed off (it stays above the deck
// while it goes) and the card shown next rises out of the deck underneath.
// Nothing slides in from the side.
type Motion = {mode: 'test' | 'review', fling: number, enter: number, exit: number}
const cardVariants = {
    enter: {opacity: 1, scale: 0.94, y: -10, x: 0, rotate: 0, zIndex: 1},
    center: {
        opacity: 1, scale: 1, y: 0, x: 0, rotate: 0, zIndex: 1,
        transition: {type: 'spring' as const, stiffness: 260, damping: 26}
    },
    exit: (m: Motion) => {
        const x = m.mode === 'test' ? m.fling : m.exit
        return {
            x, zIndex: 3, opacity: 0, rotate: x > 0 ? 8 : -8, scale: 0.96,
            transition: {duration: 0.38, ease: [0.4, 0, 0.6, 1] as const, opacity: {duration: 0.38, ease: 'easeIn' as const}}
        }
    }
}

/** The options to tap for a multiple-choice or true/false card, or null for a flashcard
 * (and for one still missing its answer or wrong answers). Shuffled once per card. */
function optionsFor(card: Card | undefined): string[] | null {
    if (!card) return null
    const answer = (card.answer ?? '').trim()
    if (card.card_type === 'truefalse' && ['true', 'false'].includes(answer.toLowerCase())) return ['True', 'False']
    const wrong = (card.wrong_answers ?? []).map(w => w.trim()).filter(w => w && w.toLowerCase() !== answer.toLowerCase())
    if (card.card_type !== 'choice' || !answer || wrong.length === 0) return null
    const options = [answer, ...wrong]
    // Seeded by the card id, so the order holds while you look but varies between cards.
    let seed = card.card_id * 9301 + 49297
    for (let i = options.length - 1; i > 0; i--) {
        seed = (seed * 9301 + 49297) % 233280
        const j = Math.floor(seed / 233280 * (i + 1))
        ;[options[i], options[j]] = [options[j], options[i]]
    }
    return options
}

function isRightOption(card: Card, option: string) {
    return option.trim().toLowerCase() === (card.answer ?? '').trim().toLowerCase()
}

function QuizPage(){
    const params = useParams();
    const stackId = params.stackid
    const stack = useLoaderData<typeof loader>()
    const cards: Card[] = stack.cards
    const isSubset: boolean = stack.subset
    const isReview: boolean = stack.review
    const progress: Progress | null = stack.progress ?? null
    const lastSession: LastSession = stack.last_session ?? null
    const title: string = stack.stack_details?.stack_title || "Untitled stack"
    const deckColor: string = stack.stack_details?.bg_color || '#E4DCF7'
    const navigate = useNavigate()

    const [phase, setPhase] = useState<'start' | 'session' | 'done'>(stack.start ? 'session' : 'start')
    const [currentCard, setCurrentCard] = useState<number>(0);
    const [isFlipped, setIsFlipped] = useState(false)
    // Tracked mode: one right/wrong mark per card, in order. answerTrack.length
    // is always the index of the next card to mark.
    const [track, setTrack] = useState<boolean>(stack.start !== 'review')
    const [answerTrack, setAnswerTrack] = useState<boolean[]>([])
    const [motionState, setMotionState] = useState<Motion>({mode: 'test', fling: 600, enter: 400, exit: -400})
    const [notice, setNotice] = useState<string | null>(null)
    const [menuOpen, setMenuOpen] = useState(false)
    const [helpOpen, setHelpOpen] = useState(false)
    const [hintSeen, setHintSeen] = useState(false)
    const [burst, setBurst] = useState(0)
    const startedAt = useRef<number>(Date.now())
    const [elapsed, setElapsed] = useState<number>(0)

    useEffect(() => { setHintSeen(readFlag(FLIP_HINT_KEY)) }, [])

    const correct = answerTrack.filter(Boolean).length
    const incorrect = answerTrack.length - correct
    let streak = 0
    for (let i = answerTrack.length - 1; i >= 0 && answerTrack[i]; i--) streak++
    const myCard = cards[currentCard]
    const options = optionsFor(myCard)
    // The option tapped on this card (multiple choice / true or false), if any.
    const [picked, setPicked] = useState<string | null>(null)
    const pickedRight = picked !== null && myCard ? isRightOption(myCard, picked) : null

    function pick(option: string) {
        if (picked !== null || !myCard) return
        setPicked(option)
        setIsFlipped(true)
        if (track && isRightOption(myCard, option)) setBurst(n => n + 1)
    }

    function flipIt(){
        setIsFlipped(prev => !prev)
        if (!hintSeen) {
            setHintSeen(true)
            writeFlag(FLIP_HINT_KEY)
        }
    }

    function showCard(index: number) {
        setIsFlipped(false)
        setPicked(null)
        setCurrentCard(index)
    }

    function begin(test: boolean) {
        setTrack(test)
        setAnswerTrack([])
        setNotice(null)
        setMotionState(m => ({...m, mode: test ? 'test' : 'review'}))
        startedAt.current = Date.now()
        showCard(0)
        setPhase('session')
    }

    function answerClick(answer: 'correct' | 'incorrect') {
        // Mark only after seeing the answer, and once per card: ignores repeat
        // presses while the last card leaves.
        if (!isFlipped) return
        if (answerTrack.length !== currentCard || answerTrack.length >= cards.length) return
        // A tapped option decides the mark; the keys and swipe then just move on.
        const tapped = pickedRight !== null
        if (tapped) answer = pickedRight ? 'correct' : 'incorrect'
        setMotionState(m => ({...m, mode: 'test', fling: answer === 'correct' ? 600 : -600}))
        if (answer === 'correct' && !tapped) setBurst(n => n + 1)
        // Checked again against the latest marks, in case keys arrive faster
        // than the page re-renders.
        setAnswerTrack(prev =>
            prev.length !== currentCard || prev.length >= cards.length
                ? prev
                : [...prev, answer === 'correct'])
        if (currentCard < cards.length - 1) showCard(currentCard + 1)
    }

    // The card is pushed away from what moved it: the → button / key sends it
    // off to the right, ← to the left. A swipe throws it the way the finger went.
    function push(toward: 'left' | 'right') {
        const exit = toward === 'right' ? 400 : -400
        setMotionState(m => ({...m, mode: 'review', exit, enter: -exit}))
    }

    function nextClick(toward: 'left' | 'right' = 'right'){
        if (currentCard < cards.length - 1){
            push(toward)
            showCard(currentCard + 1)
            return
        }
        setElapsed(Date.now() - startedAt.current)
        setPhase('done')
    }

    function prevClick(toward: 'left' | 'right' = 'left'){
        if (currentCard > 0){
            push(toward)
            showCard(currentCard - 1)
        }
    }

    // Two modes: "Test yourself" (mark each card right or wrong, get a score)
    // and "Just review" (flip through freely, no score).
    function setTestMode(on: boolean){
        setMenuOpen(false)
        if (on === track) return
        if (on && currentCard !== answerTrack.length) {
            // Cards you flipped past weren't marked, so they don't count either way:
            // go back to the first card that still needs a mark.
            showCard(answerTrack.length)
            setNotice(`Back to card ${answerTrack.length + 1}, the first one you haven't marked yet.`)
        } else {
            setNotice(on ? null : "Just reviewing now: no marks, no score.")
        }
        setMotionState(m => ({...m, mode: on ? 'test' : 'review'}))
        setTrack(on)
    }

    function undo(){
        if (answerTrack.length === 0 || answerTrack.length >= cards.length) return
        setAnswerTrack(prev => prev.slice(0, -1))
        showCard(answerTrack.length - 1)
    }

    function onSwipe(direction: 'left' | 'right') {
        if (track) {
            answerClick(direction === 'right' ? 'correct' : 'incorrect')
        } else if (direction === 'left') {
            nextClick('left')
        } else {
            prevClick('right')
        }
    }

    useEffect(() => {
        //checks if user is done answering
        if(cards.length > 0 && answerTrack.length == cards.length){
            // Only the right/wrong pattern goes in the URL ("1101"); the results
            // page loads the cards itself. (This used to go in the session cookie,
            // which overflowed its ~4 KB limit on stacks with photos or many cards.)
            const answers = answerTrack.map(answer => answer ? '1' : '0').join('')
            const seconds = Math.round((Date.now() - startedAt.current) / 1000)
            const ids = cards.map(card => card.card_id).join(',')
            // A review's cards change every day, so its results always name them.
            const only = isSubset || isReview ? `&cards=${ids}` : ''
            const retry = isReview && isSubset ? '&retry=1' : ''
            // Last time's score, for "up from 60%". Only comparable on a full run.
            const prev = !isSubset && !isReview && lastSession && lastSession.total > 0
                ? `&prev=${Math.round(lastSession.correct / lastSession.total * 100)}` : ''
            // Each card's mark plans when it comes back for review. Also saved for the
            // library ("Jump back in", last score). keepalive lets it finish while the
            // page moves on; a failure here only means it isn't counted.
            const marks = cards.map((card, index) => ({card_id: card.card_id, correct: answerTrack[index]}))
            fetch(`${API_URL}/recordstudy`, {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify(isReview
                    ? {review: true, marks, seconds}
                    : {
                        stack_id: stackId,
                        correct: answerTrack.filter(Boolean).length,
                        total: answerTrack.length,
                        seconds,
                        marks
                    }),
                keepalive: true
            }).catch(() => {})
            navigate(`/main/quiz/results?stack=${stackId}&answers=${answers}&time=${seconds}${only}${retry}${prev}`)
        }
    }, [answerTrack])

    // Leaving mid-test throws away the marks (they're saved at the end), so any way
    // out (close, Back, Escape) asks first. Going to the results page is the
    // normal finish and is never blocked.
    const blocker = useBlocker(({currentLocation, nextLocation}) =>
        phase === 'session' && track && answerTrack.length > 0 &&
        !nextLocation.pathname.startsWith('/main/quiz/results') &&
        currentLocation.pathname + currentLocation.search !== nextLocation.pathname + nextLocation.search
    )

    // Keyboard: Space/Enter/↑/↓ flips; in tracked mode ← marks wrong, → marks right,
    // Backspace undoes; otherwise ← / → move between cards. ? lists the keys.
    const keyHandler = useRef<(event: KeyboardEvent) => void>(() => {})
    keyHandler.current = (event: KeyboardEvent) => {
        if (cards.length === 0 || blocker.state === 'blocked') return
        if (event.ctrlKey || event.metaKey || event.altKey) return
        if (menuOpen || helpOpen) {
            if (event.key === 'Escape') {
                event.preventDefault()
                setMenuOpen(false)
                setHelpOpen(false)
            }
            return
        }
        // With nothing focused the target is the document, which has no closest().
        const target = event.target instanceof Element ? event.target : null
        if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
        if (event.key === 'Escape') {
            navigate('/main/mystack')
            return
        }
        if (phase === 'start') {
            if (event.key === 't' || event.key === 'T') begin(true)
            else if (event.key === 'r' || event.key === 'R') begin(false)
            return
        }
        if (phase !== 'session') return
        // Let buttons and links handle their own Space/Enter.
        const onControl = target?.closest('button, a') && !target?.closest('[data-card-face]')

        const choiceKey = options && picked === null && !isFlipped
            ? (/^[1-9]$/.test(event.key) ? options[Number(event.key) - 1]
                : options.length === 2 && options[0] === 'True' && /^[tf]$/i.test(event.key) ? (event.key.toLowerCase() === 't' ? 'True' : 'False')
                : undefined)
            : undefined

        if (event.key === '?' || (event.key === '/' && event.shiftKey)) {
            setHelpOpen(true)
        } else if (choiceKey) {
            event.preventDefault()
            pick(choiceKey)
        } else if (event.key === 'Enter' && picked !== null && !onControl) {
            event.preventDefault()
            track ? answerClick('correct') : nextClick()
        } else if ((event.key === ' ' || event.key === 'Enter') && !onControl) {
            event.preventDefault()
            flipIt()
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            // Up/down flip from anywhere, focused button or not; no page scroll.
            event.preventDefault()
            if (!event.repeat) flipIt()
        } else if (event.key === 'ArrowLeft') {
            event.preventDefault()
            track ? answerClick('incorrect') : prevClick()
        } else if (event.key === 'ArrowRight') {
            event.preventDefault()
            track ? answerClick('correct') : nextClick()
        } else if (event.key === 'Backspace' && track) {
            event.preventDefault()
            undo()
        }
    }
    useEffect(() => {
        const listener = (event: KeyboardEvent) => keyHandler.current(event)
        document.addEventListener('keydown', listener)
        return () => document.removeEventListener('keydown', listener)
    }, [])

    // A review with nothing left to do (finished elsewhere, or cards deleted).
    if (cards.length === 0 && isReview) {
        return(
            <div className="quiz-page">
                <QuizBar title="Daily review" onClose={() => navigate('/main/mystack')} />
                <div className="quiz-empty">
                    <DeckPreview color={deckColor} title="Daily review" count={0} />
                    <h1>Nothing to review right now</h1>
                    <p>You're all caught up. New cards join your reviews when you test yourself on a stack.</p>
                    <div className="quiz-start-links">
                        <Link to="/main/mystack" className="quiz-cta">
                            Back to stacks
                            <span className="quiz-cta-chip" aria-hidden="true"><i className="bi bi-arrow-up-right"></i></span>
                        </Link>
                    </div>
                </div>
            </div>
        )
    }

    // Nothing to study yet: point to the editor instead of rendering an empty deck.
    if (cards.length === 0) {
        return(
            <div className="quiz-page">
                <QuizBar title={title} onClose={() => navigate('/main/mystack')} />
                <div className="quiz-empty">
                    <DeckPreview color={deckColor} title={title} count={0} />
                    <h1>This stack has no cards yet</h1>
                    <p>Add a few cards, then come back to study.</p>
                    <div className="quiz-start-links">
                        <Link to={`/main/mystack/${stackId}`} className="quiz-cta">
                            Add cards
                            <span className="quiz-cta-chip" aria-hidden="true"><i className="bi bi-arrow-up-right"></i></span>
                        </Link>
                        <Link to="/main/mystack" className="quiz-text-link">Back to stacks</Link>
                    </div>
                </div>
            </div>
        )
    }

    const isLast = currentCard === cards.length - 1
    // Test mode shows the cards still to go; review keeps the whole deck under the card.
    const remainingBehind = Math.min(2, track ? cards.length - currentCard - 1 : cards.length - 1)

    return(
        <div className="quiz-page" style={{'--deck': deckColor} as React.CSSProperties}>
            <QuizBar
                title={phase === 'session' ? title : ''}
                onClose={() => navigate('/main/mystack')}
                position={phase === 'session' ? `${currentCard + 1} / ${cards.length}` : undefined}
                menu={phase === 'session' ? <>
                    <button
                        type="button"
                        className="quiz-menu-btn"
                        aria-label="Session options"
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        onClick={() => setMenuOpen(open => !open)}>
                        <i className="bi bi-three-dots" aria-hidden="true"></i>
                    </button>
                    {menuOpen && <>
                        <div className="quiz-menu-mask" onClick={() => setMenuOpen(false)}></div>
                        <div className="quiz-menu" role="menu">
                            <button type="button" role="menuitem" onClick={() => setTestMode(!track)}>
                                <i className={`bi ${track ? 'bi-eye' : 'bi-patch-question'}`} aria-hidden="true"></i>
                                {track ? 'Switch to just reviewing' : 'Switch to testing yourself'}
                            </button>
                            <Link role="menuitem" to={`/main/mystack/${isReview ? myCard?.stack_id : stackId}`}>
                                <i className="bi bi-pencil" aria-hidden="true"></i>
                                {isReview ? 'Edit this card’s stack' : 'Edit cards'}
                            </Link>
                            <button type="button" role="menuitem" className="quiz-menu-keys" onClick={() => { setMenuOpen(false); setHelpOpen(true) }}>
                                <i className="bi bi-keyboard" aria-hidden="true"></i>
                                Keyboard shortcuts
                            </button>
                        </div>
                    </>}
                </> : undefined}
            />

            {phase === 'session' &&
                <Segments
                    total={cards.length}
                    current={currentCard}
                    marks={track ? answerTrack : null}
                />}

            {phase === 'start' &&
                <StartScreen
                    title={title}
                    color={deckColor}
                    count={cards.length}
                    lastSession={lastSession}
                    progress={progress}
                    stackId={stackId}
                    onStart={begin}
                />}

            {phase === 'done' &&
                <ReviewDone
                    total={cards.length}
                    elapsed={elapsed}
                    onTest={() => begin(true)}
                    onReview={() => begin(false)}
                    onExit={() => navigate('/main/mystack')}
                />}

            {phase === 'session' &&
            <div className="quiz-session">
                {isSubset && !isReview &&
                    <p className="quiz-subset">
                        Retrying the {cards.length} {cards.length === 1 ? "card" : "cards"} you missed ·{" "}
                        <Link to={`/main/quiz/${stackId}`}>Study all cards</Link>
                    </p>}
                {isReview && phase === 'session' && answerTrack.length === 0 && currentCard === 0 && !notice &&
                    <p className="quiz-subset">
                        {isSubset
                            ? <>Going over the {cards.length} {cards.length === 1 ? "card" : "cards"} again. Marks still count.</>
                            : <>Mixed from your stacks. Mark each one: <b>got it</b> spaces it out, <b>still learning</b> brings it back tomorrow.</>}
                    </p>}
                {notice &&
                    <p className="quiz-notice" role="status">{notice}</p>}

                {/* Grows to fill the screen; the deck sits behind the current card */}
                <div className="quiz-stage">
                    {remainingBehind >= 2 && <span className="quiz-deck-layer quiz-deck-layer-2" aria-hidden="true"></span>}
                    {remainingBehind >= 1 && <span className="quiz-deck-layer quiz-deck-layer-1" aria-hidden="true"></span>}
                    <AnimatePresence mode="sync" custom={motionState} initial={false}>
                        <SwipeCard
                            key={myCard.card_id}
                            custom={motionState}
                            canSwipe={!track || isFlipped}
                            test={track}
                            onSwipe={onSwipe}>
                            <CardFaces
                                fromStack={isReview}
                                picked={picked}
                                card={myCard}
                                isFlipped={isFlipped}
                                onFlip={flipIt}
                                showHint={!hintSeen}
                                swipeHint={track}
                            />
                        </SwipeCard>
                    </AnimatePresence>
                    {burst > 0 && <SparkleBurst key={burst} />}
                </div>

                {/* How it's going, under the card */}
                {track &&
                    <div className="quiz-tally" aria-live="polite">
                        <span className="quiz-tally-right"><b>{correct}</b> got it</span>
                        <span className="quiz-tally-wrong"><b>{incorrect}</b> still learning</span>
                        {streak >= 3 &&
                            <span className="quiz-streak" key={streak}>
                                <svg viewBox="0 0 24 24" aria-hidden="true"><path d={SPARKLE} /></svg>
                                {streak} in a row
                            </span>}
                        <button
                            type="button"
                            className="quiz-undo"
                            onClick={undo}
                            disabled={answerTrack.length === 0}
                            title="Undo (Backspace)">
                            <i className="bi bi-arrow-counterclockwise" aria-hidden="true"></i>
                            Undo
                        </button>
                    </div>}

                {options && picked === null && !isFlipped &&
                    <div className={`quiz-options${options.length === 2 ? ' quiz-options-tf' : ''}`} role="group"
                        aria-label={options.length === 2 && options[0] === 'True' ? 'True or false?' : 'Pick the right answer'}>
                        {options.map((option, index) => (
                            <button key={option} type="button" className="quiz-option" onClick={() => pick(option)}>
                                <kbd aria-hidden="true">{options.length === 2 && options[0] === 'True' ? option[0] : index + 1}</kbd>
                                <span>{option}</span>
                            </button>
                        ))}
                        <button type="button" className="quiz-option-skip" onClick={flipIt}>
                            Not sure? Show the answer
                        </button>
                    </div>}

                {options && picked !== null &&
                    <div className="quiz-picked" role="status">
                        {pickedRight
                            ? <><i className="bi bi-check-circle-fill" aria-hidden="true"></i><span>Right{track ? ': counted as got it.' : '!'}</span></>
                            : <><i className="bi bi-x-circle-fill" aria-hidden="true"></i><span>Not quite. The answer is <b>{myCard.answer}</b>.</span></>}
                    </div>}

                <div className="quiz-actions" hidden={!!options && picked === null && !isFlipped}>
                    {track && picked !== null ?
                        <button type="button" className="quiz-btn quiz-btn-primary" onClick={() => answerClick('correct')}>
                            {isLast ? 'Finish' : 'Next card'}
                            <kbd aria-hidden="true">Enter</kbd>
                        </button> :
                    track ? (isFlipped ?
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
                            onClick={() => prevClick()}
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
                            onClick={() => nextClick()}
                            aria-label={isLast ? "Finish" : "Next card"}
                            title={isLast ? "Finish (→)" : "Next (→)"}>
                            <i className={`bi ${isLast ? 'bi-flag' : 'bi-arrow-right'}`} aria-hidden="true"></i>
                        </button>
                    </>}
                </div>
                <button type="button" className="quiz-keys-link" onClick={() => setHelpOpen(true)}>
                    <kbd aria-hidden="true">?</kbd> Keyboard shortcuts
                </button>
            </div>}

            {helpOpen && <ShortcutsSheet test={track} onClose={() => setHelpOpen(false)} />}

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

// One segment per card: mint for got it, peach for still learning, cream for where you are.
function Segments({total, current, marks}: {total: number, current: number, marks: boolean[] | null}) {
    const done = marks ? marks.length : current + 1
    const label = marks ? "Cards marked" : "Cards seen"
    if (total > MAX_SEGMENTS) {
        const right = marks ? marks.filter(Boolean).length : 0
        return (
            <div className="quiz-segments quiz-segments-bar" role="progressbar" aria-label={label}
                aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
                {marks ? <>
                    <span data-state="right" style={{width: `${right / total * 100}%`}}></span>
                    <span data-state="wrong" style={{width: `${(marks.length - right) / total * 100}%`}}></span>
                </> : <span data-state="seen" style={{width: `${done / total * 100}%`}}></span>}
            </div>
        )
    }
    return (
        <div className="quiz-segments" role="progressbar" aria-label={label}
            aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
            {Array.from({length: total}, (_, i) => {
                const state = marks
                    ? (i < marks.length ? (marks[i] ? 'right' : 'wrong') : i === current ? 'current' : 'todo')
                    : (i < current ? 'seen' : i === current ? 'current' : 'todo')
                return <span key={i} data-state={state}></span>
            })}
        </div>
    )
}

// A small cover with two cards peeking out behind it, like the library's deck cards.
function DeckPreview({color, title, count}: {color: string, title: string, count: number}) {
    return (
        <div className="quiz-deck-preview" style={{'--deck': color} as React.CSSProperties} aria-hidden="true">
            <span className="quiz-deck-preview-back quiz-deck-preview-back-2"></span>
            <span className="quiz-deck-preview-back quiz-deck-preview-back-1"></span>
            <span className="quiz-deck-preview-front">
                <span className="quiz-deck-preview-title">{title}</span>
                <span className="quiz-deck-preview-count">{count} {count === 1 ? 'card' : 'cards'}</span>
            </span>
            <svg className="quiz-spark quiz-spark-a" viewBox="0 0 24 24"><path d={SPARKLE} /></svg>
            <svg className="quiz-spark quiz-spark-b" viewBox="0 0 24 24"><path d={SPARKLE} /></svg>
        </div>
    )
}

function StartScreen({title, color, count, lastSession, progress, stackId, onStart}: {
    title: string
    color: string
    count: number
    lastSession: LastSession
    progress: Progress | null
    stackId: string | undefined
    onStart: (test: boolean) => void
}) {
    const firstButton = useRef<HTMLButtonElement>(null)
    useEffect(() => { firstButton.current?.focus() }, [])
    const lastPercent = lastSession && lastSession.total > 0
        ? Math.round(lastSession.correct / lastSession.total * 100) : null
    return (
        <section className="quiz-start" aria-labelledby="quiz-start-title">
            <DeckPreview color={color} title={title} count={count} />
            <h1 id="quiz-start-title">{title}</h1>
            <p className="quiz-start-meta">
                {lastSession && lastPercent != null
                    ? <>Last time: <b>{lastSession.correct}/{lastSession.total}</b> ({lastPercent}%) · {timeAgo(lastSession.finished_at)}</>
                    : progress && progress.new < progress.new + progress.learning + progress.known
                        ? <>You've reviewed some of these cards. Test the whole stack to see where you are.</>
                        : <>First time studying this stack. Good luck!</>}
            </p>
            {progress && <ProgressStrip progress={progress} />}
            <div className="quiz-start-choices">
                <button ref={firstButton} type="button" className="quiz-choice quiz-choice-main" onClick={() => onStart(true)}>
                    <span className="quiz-choice-icon" aria-hidden="true"><i className="bi bi-patch-question"></i></span>
                    <span className="quiz-choice-text">
                        <b>Test yourself</b>
                        <span>Mark each card and get a score</span>
                    </span>
                    <span className="quiz-cta-chip" aria-hidden="true"><i className="bi bi-arrow-right"></i></span>
                </button>
                <button type="button" className="quiz-choice" onClick={() => onStart(false)}>
                    <span className="quiz-choice-icon" aria-hidden="true"><i className="bi bi-eye"></i></span>
                    <span className="quiz-choice-text">
                        <b>Just review</b>
                        <span>Flip through freely, no score</span>
                    </span>
                    <span className="quiz-cta-chip" aria-hidden="true"><i className="bi bi-arrow-right"></i></span>
                </button>
            </div>
            <p className="quiz-start-links">
                <Link to={`/main/mystack/${stackId}`} className="quiz-text-link">
                    <i className="bi bi-pencil" aria-hidden="true"></i> Edit cards first
                </Link>
                <span className="quiz-start-keys" aria-hidden="true"><kbd>T</kbd> test · <kbd>R</kbd> review</span>
            </p>
        </section>
    )
}

// The card on top of the deck. Drag it sideways: right = got it, left = still
// learning (or next / previous when just reviewing). Buttons and keys still work.
function SwipeCard({children, custom, canSwipe, test, onSwipe}: {
    children: React.ReactNode
    custom: Motion
    canSwipe: boolean
    test: boolean
    onSwipe: (direction: 'left' | 'right') => void
}) {
    const x = useMotionValue(0)
    const rotate = useTransform(x, [-240, 240], [-10, 10])
    const rightGlow = useTransform(x, [20, 130], [0, 1])
    const wrongGlow = useTransform(x, [-130, -20], [1, 0])

    function handleDragEnd(_: unknown, info: PanInfo) {
        const far = Math.abs(info.offset.x) > 110 || Math.abs(info.velocity.x) > 650
        if (far) onSwipe(info.offset.x > 0 ? 'right' : 'left')
    }

    return (
        <motion.div
            className="quiz-card"
            custom={custom}
            variants={cardVariants}
            initial="enter"
            animate="center"
            exit="exit"
            style={{x, rotate}}
            drag={canSwipe ? 'x' : false}
            dragConstraints={{left: 0, right: 0}}
            dragElastic={0.85}
            dragSnapToOrigin
            onDragStart={() => { swipeGuard.active = true }}
            onDragEnd={(event, info) => {
                handleDragEnd(event, info)
                setTimeout(() => { swipeGuard.active = false }, 0)
            }}>
            {children}
            {test && <>
                <motion.span className="quiz-swipe-tag quiz-swipe-right" style={{opacity: rightGlow}} aria-hidden="true">
                    <i className="bi bi-check-lg"></i> Got it
                </motion.span>
                <motion.span className="quiz-swipe-tag quiz-swipe-wrong" style={{opacity: wrongGlow}} aria-hidden="true">
                    <i className="bi bi-x-lg"></i> Still learning
                </motion.span>
            </>}
        </motion.div>
    )
}

// A drag ends with a click on the card; this stops that click from flipping it.
const swipeGuard = {active: false}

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
function CardFaces({card, isFlipped, onFlip, showHint, swipeHint, picked = null, fromStack = false}: {
    fromStack?: boolean
    picked?: string | null
    card: Card
    isFlipped: boolean
    onFlip: () => void
    showHint: boolean
    swipeHint: boolean
}) {
    const flip = () => { if (!swipeGuard.active) onFlip() }
    return (
        <motion.div
            animate={{rotateY: isFlipped ? 180 : 0}}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="relative w-full h-full transform-3d perspective-[1000px]">
            <div
                data-card-face
                role="button"
                tabIndex={isFlipped ? -1 : 0}
                aria-label="Question. Press Space or the up or down arrow to show the answer."
                aria-hidden={isFlipped}
                onClick={flip}
                className="quiz-face backface-hidden">
                {fromStack && card.stack_title
                    ? <span className="quiz-face-label quiz-face-from">
                        <span className="quiz-face-dot" style={{background: card.stack_color}} aria-hidden="true"></span>
                        <span className="sr-only">From </span>{card.stack_title}
                      </span>
                    : <span className="quiz-face-label">
                        {optionsFor(card) ? (card.card_type === 'truefalse' ? 'True or false?' : 'Multiple choice') : 'Question'}
                      </span>}
                <div className={`quiz-face-body ${textSize(card.question, !!card.image)}`}>
                    {card.image && <img src={card.image} alt="" />}
                    <p>{card.question}</p>
                </div>
                {showHint &&
                    <span className="quiz-face-hint" aria-hidden="true">
                        <i className="bi bi-hand-index"></i>
                        Tap the card to see the answer
                    </span>}
            </div>
            <div
                data-card-face
                role="button"
                tabIndex={isFlipped ? 0 : -1}
                aria-label="Answer. Press Space or the up or down arrow to show the question."
                aria-hidden={!isFlipped}
                onClick={flip}
                className="quiz-face quiz-face-answer backface-hidden rotate-y-180">
                <div className="quiz-face-top">
                    <span className="quiz-face-label">Answer</span>
                    <p className="quiz-face-question">{card.question}</p>
                </div>
                <div className={`quiz-face-body ${textSize(card.answer)}`}>
                    <p>{card.answer}</p>
                    {picked !== null && !isRightOption(card, picked) &&
                        <p className="quiz-face-picked">You picked: {picked}</p>}
                </div>
                {swipeHint &&
                    <span className="quiz-face-swipe" aria-hidden="true">
                        <i className="bi bi-arrow-left"></i> swipe <i className="bi bi-arrow-right"></i>
                    </span>}
            </div>
        </motion.div>
    )
}

// A few sparkles that pop out of the card on "Got it".
function SparkleBurst() {
    return (
        <span className="quiz-burst" aria-hidden="true">
            {Array.from({length: 6}, (_, i) => (
                <svg key={i} viewBox="0 0 24 24" style={{'--i': i} as React.CSSProperties}><path d={SPARKLE} /></svg>
            ))}
        </span>
    )
}

function ShortcutsSheet({test, onClose}: {test: boolean, onClose: () => void}) {
    const ref = useRef<HTMLDialogElement>(null)
    useEffect(() => {
        const dialog = ref.current
        if (dialog && !dialog.open) dialog.showModal()
    }, [])
    const rows: [string[], string][] = [
        [['Space', '↑', '↓'], 'Flip the card'],
        [['1', '2', '3'], 'Pick an option (multiple choice)'],
        [['T', 'F'], 'True or false'],
        ...(test
            ? [[['→'], 'Got it'], [['←'], 'Still learning'], [['Backspace'], 'Undo the last mark']] as [string[], string][]
            : [[['←', '→'], 'Previous / next card']] as [string[], string][]),
        [['?'], 'Show these shortcuts'],
        [['Esc'], 'Leave the session'],
    ]
    return (
        <dialog
            ref={ref}
            className="quiz-sheet"
            aria-labelledby="quiz-sheet-title"
            onCancel={(e) => { e.preventDefault(); onClose() }}
            onClick={(e) => { if (e.target === ref.current) onClose() }}>
            <h2 id="quiz-sheet-title">Keyboard shortcuts</h2>
            <dl>
                {rows.map(([keys, what]) => (
                    <div key={what}>
                        <dt>{keys.map(key => <kbd key={key}>{key}</kbd>)}</dt>
                        <dd>{what}</dd>
                    </div>
                ))}
            </dl>
            <button type="button" className="quiz-sheet-close" onClick={onClose} autoFocus>Got it</button>
        </dialog>
    )
}

function ReviewDone({total, elapsed, onTest, onReview, onExit}: {
    total: number
    elapsed: number
    onTest: () => void
    onReview: () => void
    onExit: () => void
}){
    return(
        <section className="qr-hero" aria-labelledby="quiz-done-heading">
            <div className="qr-hero-inner">
                <span className="qr-badge" aria-hidden="true">
                    <i className="bi bi-check2-all"></i>
                    <svg className="quiz-spark qr-spark-a" viewBox="0 0 24 24"><path d={SPARKLE} /></svg>
                    <svg className="quiz-spark qr-spark-b" viewBox="0 0 24 24"><path d={SPARKLE} /></svg>
                </span>
                <h1 id="quiz-done-heading">You've been through every card</h1>
                <p className="qr-message">Nice work. Test yourself next to see what's stuck.</p>
                <dl className="qr-stats">
                    <div><dt>Cards reviewed</dt><dd>{total}</dd></div>
                    <div><dt>Time</dt><dd>{formatDuration(elapsed)}</dd></div>
                </dl>
                <div className="qr-actions">
                    <button type="button" className="quiz-cta" onClick={onTest}>
                        Test yourself
                        <span className="quiz-cta-chip" aria-hidden="true"><i className="bi bi-arrow-right"></i></span>
                    </button>
                    <button type="button" className="qr-secondary" onClick={onReview}>
                        <i className="bi bi-arrow-clockwise" aria-hidden="true"></i>
                        Review again
                    </button>
                    <button type="button" className="quiz-text-link" onClick={onExit}>Back to stacks</button>
                </div>
            </div>
            <div className="qr-wave" aria-hidden="true"></div>
        </section>
    )
}

/** How much of the stack is known, being learned, or not tested yet. */
function ProgressStrip({progress}: {progress: Progress}) {
    const total = progress.new + progress.learning + progress.known
    if (total === 0 || progress.new === total) return null
    const parts = [
        {key: 'known', label: 'known', n: progress.known},
        {key: 'learning', label: 'learning', n: progress.learning},
        {key: 'new', label: 'not tested yet', n: progress.new},
    ].filter(part => part.n > 0)
    return (
        <div className="quiz-progress">
            <span className="quiz-progress-bar" role="img"
                  aria-label={parts.map(part => `${part.n} ${part.label}`).join(', ')}>
                {parts.map(part => (
                    <span key={part.key} data-part={part.key} style={{flexGrow: part.n}}></span>
                ))}
            </span>
            <ul className="quiz-progress-legend" aria-hidden="true">
                {parts.map(part => (
                    <li key={part.key} data-part={part.key}><b>{part.n}</b> {part.label}</li>
                ))}
            </ul>
            {progress.due > 0 &&
                <p className="quiz-progress-due">
                    <i className="bi bi-calendar2-check" aria-hidden="true"></i>
                    {progress.due} due for review today
                </p>}
        </div>
    )
}
