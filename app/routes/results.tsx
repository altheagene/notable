import { redirect, useLoaderData } from 'react-router';
import type {Route} from './+types/home'
import { Link } from 'react-router';

type ResultCard = {
    card_id: number
    question: string
    answer: string
}

type ResultData = {
    cards: ResultCard[]
    answerTrack: boolean[]
    title: string
    stackId: number
    seconds: number | null
    subset: boolean
}

export async function loader({request} : Route.LoaderArgs){
    const {backendFetch} = await import('../sessions.server')
    const url = new URL(request.url)
    const stackId = url.searchParams.get('stack')
    const answers = url.searchParams.get('answers') ?? ''
    const time = url.searchParams.get('time')
    const only = url.searchParams.get('cards')

    // ?stack=<id>&answers=<one 1/0 per card, in quiz order>&time=<seconds>
    // [&cards=<ids> when only some cards were studied]
    if (!stackId || !/^\d+$/.test(stackId) || !/^[01]+$/.test(answers)) {
        throw redirect('/main/mystack')
    }

    const stack = await backendFetch(request, '/studystack', {stack_id: stackId})
    let studied: ResultCard[] = stack.cards
    let subset = false
    if (only && /^\d+(,\d+)*$/.test(only)) {
        const wanted = new Set(only.split(',').map(Number))
        studied = studied.filter(card => wanted.has(card.card_id))
        subset = true
    }
    const cards = studied
        .slice(0, answers.length)
        .map(card => ({card_id: card.card_id, question: card.question, answer: card.answer}))

    return {
        cards,
        answerTrack: [...answers].slice(0, cards.length).map(answer => answer === '1'),
        title: stack.stack_details.stack_title,
        stackId: Number(stackId),
        seconds: time && /^\d{1,6}$/.test(time) ? Number(time) : null,
        subset
    }
}

function formatDuration(totalSeconds: number) {
    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const rest = String(totalSeconds % 60).padStart(2, '0')
    return hours > 0
        ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}`
        : `${minutes}:${rest}`
}

export default function ResultsPage(){
    const results = useLoaderData<ResultData>()
    return(
        <div className='bg-[#faf8f3] min-h-full'>
            <TrackedResult {...results} />
        </div>
    )
}

function ResultCardView({card, right}: {card: ResultCard, right: boolean}) {
    return (
        // Cards grow with their text, so long answers are never cut off.
        <li className='w-full max-w-[330px] border border-[rgba(22,18,43,0.08)] rounded-[1.1rem] overflow-hidden bg-white shadow-[0_8px_20px_rgba(22,18,43,0.08)] flex flex-col'>
            {/* Icon and word as well as colour, so it reads without colour vision */}
            <p className={`flex items-center gap-[0.4rem] px-[1rem] h-[34px] text-sm font-semibold
                ${right ? 'bg-mint text-[#1f5c3d]' : 'bg-peach text-[#8f2a1c]'}`}>
                <i className={`bi ${right ? 'bi-check-circle-fill' : 'bi-x-circle-fill'}`} aria-hidden="true"></i>
                {right ? 'Got it right' : 'Missed'}
            </p>
            <div className='p-[1rem] flex flex-1 flex-col justify-between gap-[1rem]'>
                <p className='break-words'>{card.question}</p>
                <div className='bg-[#faf8f3] border border-[rgba(22,18,43,0.08)] p-[0.8rem] rounded-[10px] text-sm break-words'>
                    <p className='mb-[0.5rem] font-semibold'>Answer</p>
                    <p>{card.answer}</p>
                </div>
            </div>
        </li>
    )
}

function TrackedResult({cards, answerTrack, title, stackId, seconds, subset} : ResultData){
    const correct = answerTrack.filter(ans => ans).length
    const percent = cards.length ? Math.round((correct / cards.length) * 100) : 0
    const missed = cards.filter((_, index) => !answerTrack[index])
    const gotRight = cards.filter((_, index) => answerTrack[index])
    const message = percent === 100 ? "Perfect score!"
        : percent >= 80 ? "Great work!"
        : percent >= 50 ? "Getting there."
        : "Keep practising — the missed cards are below."

    return(
        <div className='flex flex-col items-center p-[1rem] sm:p-[2rem] gap-[2rem]'>
            <section className='
                bg-white
                max-w-[700px] w-full
                border border-[rgba(22,18,43,0.08)]
                p-[1.5rem] sm:p-[2rem] sm:pl-[3rem] rounded-[1.35rem] shadow-[0_12px_28px_rgba(22,18,43,0.12)]
                flex flex-col gap-[1.25rem]'>
                <div>
                    <h1 className='text-2xl font-bold text-ink'>{title || "Untitled stack"}</h1>
                    {subset && <p className='text-sm text-[#5c5674]'>Missed cards only</p>}
                </div>
                <div className='flex flex-wrap gap-x-[2.5rem] gap-y-[1rem] items-end'>
                    <div>
                        <p className='text-sm'>Score</p>
                        <p className='text-4xl font-bold'>{percent}%</p>
                    </div>
                    <div>
                        <p className='text-sm'>Right</p>
                        <p className='text-xl'><span className='font-semibold text-2xl'>{correct}</span> of {cards.length}</p>
                    </div>
                    {seconds != null &&
                        <div>
                            <p className='text-sm'>Time taken</p>
                            <p className='font-semibold text-2xl'>{formatDuration(seconds)}</p>
                        </div>}
                </div>
                <p className='text-[#4a4466]'>{message}</p>
                <div className='flex flex-wrap gap-[0.75rem]'>
                    {missed.length > 0 &&
                        <Link
                            className='flex justify-center items-center gap-[0.4rem] h-[44px] px-[1rem] bg-[#16122b] text-[#f6f0dc] font-semibold rounded-[10px]'
                            to={`/main/quiz/${stackId}?cards=${missed.map(card => card.card_id).join(',')}`}>
                            <i className='bi bi-arrow-repeat' aria-hidden="true"></i>
                            Study the {missed.length} missed {missed.length === 1 ? "card" : "cards"}
                        </Link>}
                    <Link
                        className='flex justify-center items-center gap-[0.35rem] h-[44px] px-[1rem] bg-white border border-[rgba(22,18,43,0.16)] text-ink font-semibold rounded-[10px] hover:bg-cream'
                        to={`/main/quiz/${stackId}`}>
                        <i className='bi bi-arrow-clockwise' aria-hidden="true"></i>
                        {subset ? "Study all cards" : "Retake all"}
                    </Link>
                    <Link
                        className='flex justify-center items-center h-[44px] px-[0.9rem] font-semibold rounded-[10px]'
                        to='/main/mystack'>
                        Back to stacks
                    </Link>
                </div>
            </section>

            {missed.length > 0 &&
                <section className='w-full max-w-[1100px]' aria-labelledby='missed-heading'>
                    <h2 id='missed-heading' className='text-lg font-bold mb-[1rem] text-center'>Missed ({missed.length})</h2>
                    <ul className='flex flex-wrap gap-[1.7rem] justify-center'>
                        {missed.map(card => <ResultCardView key={card.card_id} card={card} right={false} />)}
                    </ul>
                </section>}
            {gotRight.length > 0 &&
                <section className='w-full max-w-[1100px]' aria-labelledby='right-heading'>
                    <h2 id='right-heading' className='text-lg font-bold mb-[1rem] text-center'>Got right ({gotRight.length})</h2>
                    <ul className='flex flex-wrap gap-[1.7rem] justify-center'>
                        {gotRight.map(card => <ResultCardView key={card.card_id} card={card} right={true} />)}
                    </ul>
                </section>}
        </div>
    )
}
