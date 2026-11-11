import type {Route} from './+types/home'
import { useState, useRef, useEffect } from "react";
import { Link, useLoaderData, useLocation, useNavigate, useParams } from "react-router";
import {AnimatePresence, motion} from 'framer-motion'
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
            navigate(`/main/quiz/results?stack=${stackId}&answers=${answers}&time=${seconds}${only}`)
        }
    }, [answerTrack])

    // Keyboard: Space/Enter flips; in tracked mode ← marks wrong, → marks right,
    // Backspace undoes; otherwise ← / → move between cards.
    const keyHandler = useRef<(event: KeyboardEvent) => void>(() => {})
    keyHandler.current = (event: KeyboardEvent) => {
        if (completed || cards.length === 0) return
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
            <div className="bg-[#522258] min-h-screen p-[1rem] w-full flex items-center justify-center">
                <div className="max-w-[420px] w-full bg-white rounded-[1.15rem] p-[1.75rem] text-center text-[#16122b]">
                    <i className="bi bi-card-text text-[2rem] text-[#522258]" aria-hidden="true"></i>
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

    return(
        <div className="bg-[#522258] min-h-full p-[1rem] w-full overflow-x-hidden">

            {completed ?
            <NonTrackResults
                total={cards.length}
                elapsed={elapsed}
                onRetake={restart}
                onExit={() => navigate('/main/mystack')}
            /> :
            <div className="mt-[0.25rem] sm:mt-[2rem] w-full flex flex-col justify-center items-center relative gap-[0.75rem] sm:gap-[1rem]">
                <div className="flex flex-wrap items-center justify-between gap-[0.75rem] max-w-[800px] w-full sm:mb-[1rem]">
                    <div>
                        <h1 className="text-xl sm:text-2xl font-semibold text-[#f4f4f4]">
                            {stack.stack_details.stack_title || "Untitled stack"}
                        </h1>
                        {isSubset &&
                            <p className="text-sm text-[#d9c8e0]">
                                Studying the {cards.length} {cards.length === 1 ? "card" : "cards"} you missed ·{" "}
                                <Link className="underline underline-offset-2 text-white" to={`/main/quiz/${stackId}`}>Study all cards</Link>
                            </p>}
                    </div>
                    <div className="flex p-[3px] rounded-[10px] bg-[#3d1942] text-sm font-semibold" role="group" aria-label="Study mode">
                        {([
                            [true, 'Test yourself', 'Mark each card right or wrong and get a score'],
                            [false, 'Just review', 'Flip through the cards freely, no score']
                        ] as const).map(([value, label, hint]) => (
                            <button
                                key={label}
                                type="button"
                                aria-pressed={track === value}
                                title={hint}
                                onClick={() => setTestMode(value)}
                                className={`h-[36px] px-[0.85rem] rounded-[8px] transition-colors focus-visible:outline-2 focus-visible:outline-white
                                    ${track === value ? 'bg-white text-[#3d1942]' : 'text-[#e9dcef] hover:text-white'}`}>
                                {label}
                            </button>
                        ))}
                    </div>
                </div>
                {track &&
                    <div className='flex justify-between max-w-[800px] w-full font-semibold text-white' aria-live="polite">
                        <div className='flex gap-[0.5rem] items-center'>
                            <div className='flex items-center justify-center bg-[#D65555] w-[36px] h-[36px] sm:w-[40px] sm:h-[40px] rounded-[20px]'>{incorrect}</div>
                            <p>Wrong</p>
                        </div>
                       <div className='flex gap-[0.5rem] items-center'>
                            <p>Right</p>
                            <div className='flex items-center justify-center bg-[#6BAB52] w-[36px] h-[36px] sm:w-[40px] sm:h-[40px] rounded-[20px]'>{correct}</div>
                        </div>
                    </div>
                }
                {notice &&
                    <p className="max-w-[800px] w-full text-sm text-[#f6f0dc]" role="status">{notice}</p>}

                {/* Sized to the screen so the buttons below stay in view on phones */}
                <div className='max-w-[800px] w-full h-[clamp(240px,calc(100dvh-20rem),400px)] relative'>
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

                <div className="flex flex-wrap sm:flex-nowrap text-white justify-center items-center gap-x-[1.5rem] gap-y-[0.5rem] w-full max-w-[700px] relative">
                    <div className='flex gap-[1rem] items-center'>
                    {track && !isFlipped ?
                    // Test mode: see the answer before you can mark it.
                    <>
                        <p aria-live="polite"><span className="sr-only">Card </span>{currentCard + 1} / {cards.length}</p>
                        <button
                            type="button"
                            onClick={flipIt}
                            className="h-[50px] px-[1.5rem] rounded-[25px] bg-white text-[#3d1942] font-bold border-4 border-[#e9dcef] hover:bg-[#f6f0dc] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                            Show answer
                        </button>
                    </> :
                    <>
                    {track ?
                    <button
                        type='button'
                        onClick={() => answerClick('incorrect')}
                        aria-label="I got it wrong (← key)"
                        title="Wrong (←)"
                        className="
                            border-[#D65555] border-4
                            quiz-nav-btn bg-white text-[#D65555]
                            hover:bg-[#D65555] hover:text-white"><i className='bi bi-x' aria-hidden="true"></i></button> :
                    <button
                        type='button'
                        onClick={prevClick}
                        disabled={currentCard === 0}
                        aria-label="Previous card (← key)"
                        title="Previous (←)"
                        className="
                            border-[gray] border-4
                            quiz-nav-btn bg-white text-[gray]
                            hover:bg-[gray] hover:text-white disabled:opacity-50"><i className='bi bi-arrow-left' aria-hidden="true"></i></button>
                    }

                    <p aria-live="polite"><span className="sr-only">Card </span>{currentCard + 1} / {cards.length}</p>
                    {track ?
                    <button
                        type='button'
                        onClick={() => answerClick('correct')}
                        aria-label="I got it right (→ key)"
                        title="Right (→)"
                        className="
                            border-[#6BAB52] border-4
                            quiz-nav-btn bg-white text-[#6BAB52]
                            hover:bg-[#6BAB52] hover:text-white"><i className='bi bi-check-lg' aria-hidden="true"></i></button> :
                    <button
                        type='button'
                        onClick={nextClick}
                        aria-label={currentCard === cards.length - 1 ? "Finish (→ key)" : "Next card (→ key)"}
                        title={currentCard === cards.length - 1 ? "Finish (→)" : "Next (→)"}
                        className="
                            border-[gray] border-4
                            quiz-nav-btn bg-white text-[gray]
                            hover:bg-[gray]"><i className='bi bi-arrow-right' aria-hidden="true"></i></button>
                    }
                    </>}
                    </div>
                    {track &&
                        <button
                            type="button"
                            className='order-3 sm:order-none sm:absolute sm:right-3 text-xl w-[44px] h-[44px] disabled:opacity-40'
                            onClick={undo}
                            disabled={answerTrack.length === 0}
                            aria-label="Undo last mark (Backspace)"
                            title="Undo (Backspace)">
                            <i className='bi bi-arrow-90deg-left' aria-hidden="true"></i>
                        </button>
                    }
                </div>
                <p className="hidden sm:block text-sm text-[#d9c8e0]">
                    {!track
                        ? "Space to flip · ← → to move between cards"
                        : isFlipped
                            ? "Did you get it? ← wrong · → right · Backspace undo"
                            : "Think of the answer, then press Space to check"}
                </p>
            </div>
            }
        </div>
    )
}

// Both sides of a card. Long text scrolls inside the card instead of spilling out.
function CardFaces({card, isFlipped, onFlip}: {card: Card, isFlipped: boolean, onFlip: () => void}) {
    const face = `
        absolute inset-0 flex overflow-y-auto backface-hidden cursor-pointer
        p-[1.25rem] sm:p-[2rem] text-center bg-[#f4f4f4]
        border-[0.75rem] sm:border-[1rem] border-[#822b8d80] rounded-[10px]
        focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-white`
    return (
        <motion.div
            animate={{rotateY: isFlipped ? 180 : 0}}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="relative w-full h-full transform-3d perspective-[1000px] font-medium text-lg text-[#272626]">
            <div
                data-card-face
                role="button"
                tabIndex={isFlipped ? -1 : 0}
                aria-label="Question. Press Space to show the answer."
                aria-hidden={isFlipped}
                onClick={onFlip}
                className={face}>
                <div className="m-auto flex flex-col items-center gap-[1rem]">
                    {card.image && <img src={card.image} alt="" className="max-h-[180px] w-auto rounded-[8px] object-contain" />}
                    <span>{card.question}</span>
                </div>
            </div>
            <div
                data-card-face
                role="button"
                tabIndex={isFlipped ? 0 : -1}
                aria-label="Answer. Press Space to show the question."
                aria-hidden={!isFlipped}
                onClick={onFlip}
                className={`${face} rotate-y-180`}>
                <span className="m-auto">{card.answer}</span>
            </div>
        </motion.div>
    )
}

function NonTrackResults({total, elapsed, onRetake, onExit}: {
    total: number
    elapsed: number
    onRetake: () => void
    onExit: () => void
}){
    return(
        <div className='w-full max-w-[700px] mx-auto mt-[2rem] p-[1.5rem] bg-white flex flex-col gap-[2rem] rounded-[10px]'>
            <h1 className='text-2xl font-semibold'>Nice work! You've reviewed every card.</h1>
            <div className='flex gap-[2rem]'>
                <div>
                    <p>Cards reviewed</p>
                    <p className='text-4xl font-semibold'>{total}</p>
                </div>
                <div>
                    <p>Time taken</p>
                    <p className='text-4xl font-semibold'>{formatDuration(elapsed)}</p>
                </div>
            </div>
            <div className='flex gap-[1rem]'>
                <button
                    type="button"
                    className='w-[150px] h-[44px] border rounded-[10px] font-semibold'
                    onClick={onRetake}>Study again</button>
                <button
                    type="button"
                    className='w-[150px] h-[44px] rounded-[10px] font-semibold bg-[#16122b] text-[#f6f0dc]'
                    onClick={onExit}>Back to stacks</button>
            </div>
        </div>
    )
}
