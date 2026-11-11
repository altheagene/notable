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
}

export async function loader({request} : Route.LoaderArgs){
    const {backendFetch} = await import('../sessions.server')
    const url = new URL(request.url)
    const stackId = url.searchParams.get('stack')
    const answers = url.searchParams.get('answers') ?? ''
    const time = url.searchParams.get('time')

    // ?stack=<id>&answers=<one 1/0 per card, in quiz order>&time=<seconds>
    if (!stackId || !/^\d+$/.test(stackId) || !/^[01]+$/.test(answers)) {
        throw redirect('/main/mystack')
    }

    const stack = await backendFetch(request, '/studystack', {stack_id: stackId})
    const cards = stack.cards
        .slice(0, answers.length)
        .map((card: ResultCard) => ({
            card_id: card.card_id,
            question: card.question,
            answer: card.answer
        }))

    return {
        cards,
        answerTrack: [...answers].slice(0, cards.length).map(answer => answer === '1'),
        title: stack.stack_details.stack_title,
        stackId: Number(stackId),
        seconds: time && /^\d{1,6}$/.test(time) ? Number(time) : null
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
        <div className='bg-[#f4f4f4] min-h-full'>
            <TrackedResult {...results} />
        </div>
    )
}

function TrackedResult({cards, answerTrack, title, stackId, seconds} : ResultData){
    const correct = answerTrack.filter(ans => ans).length

    const cardElements = cards.map((card, index) => {
        return(
            // Cards grow with their text, so long answers are never cut off.
            <div key={card.card_id} className='w-full max-w-[330px] min-h-[220px] border border-[#822B8D] rounded-[15px] overflow-hidden bg-white flex flex-col'>
                <div
                    className='h-[20px] flex-none'
                    style={{backgroundColor: answerTrack[index] ? '#6BAB52' : '#D65555'}}></div>
                <div className='p-[1rem] flex flex-1 flex-col justify-between gap-[1rem]'>
                    <p className='mt-[0.5rem] break-words'>{card.question}</p>
                    <div className='
                        bg-[#F5F5F5]
                        border-2 border-[#D9D9D9]
                        p-[0.8rem] rounded-[10px]
                        text-sm break-words'>
                        <p className='mb-[0.5rem]'>Answer :</p>
                        <p>{card.answer}</p>
                    </div>
                </div>
            </div>
        )
    })

    return(
        <div className='flex flex-col items-center p-[1rem] sm:p-[2rem] gap-[2rem]'>
            <div className='
                bg-white
                max-w-[700px] w-full min-h-[230px]
                border-2 border-[#C594CC]
                p-[1.5rem] sm:pt-[2rem] sm:pl-[3rem] rounded-[30px] my-shadow
                relative flex flex-col gap-[1.5rem]'>
                <h1 className='text-2xl font-bold text-[#272626]'>{title || "Untitled stack"}</h1>
                <div className='flex gap-[2.5rem]'>
                    <div>
                        <p className='text-sm'>Total score</p>
                        <p className='text-xl'><span className='font-semibold text-2xl'>{correct} </span>out of {cards.length}</p>
                    </div>
                    {seconds != null &&
                        <div>
                            <p className='text-sm'>Time taken</p>
                            <p className='font-semibold text-2xl'>{formatDuration(seconds)}</p>
                        </div>}
                </div>
                <div className='flex gap-[0.75rem] sm:absolute sm:bottom-[2rem] sm:right-[2rem]'>
                    <Link
                        className='flex justify-center items-center h-[40px] px-[0.9rem] font-medium rounded-[10px]'
                        to='/main/mystack'>
                        Back to stacks
                    </Link>
                    <Link
                        className='flex justify-center items-center gap-[0.35rem] h-[40px] w-[120px] bg-[#C594CC] font-medium rounded-[10px] my-shadow'
                        to={`/main/quiz/${stackId}`}>
                        <i className='bi bi-arrow-clockwise' aria-hidden="true"></i>Retake
                    </Link>
                </div>
            </div>

            <div className='flex flex-wrap gap-[1.7rem] justify-center'>
                {cardElements}
            </div>
        </div>
    )
}
