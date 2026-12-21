import { redirect, useLoaderData, useNavigate } from 'react-router';
import type {Route} from './+types/results'
import { Link } from 'react-router';
import { QuizBar, Sparkle, formatDuration } from '../components/quizChrome'

type ResultCard = {
    card_id: number
    question: string
    answer: string
}

type ResultData = {
    cards: ResultCard[]
    answerTrack: boolean[]
    title: string
    stackId: string
    seconds: number | null
    subset: boolean
    previous: number | null
    color: string
    review: boolean
}

export async function loader({request} : Route.LoaderArgs){
    const {backendFetch} = await import('../sessions.server')
    const url = new URL(request.url)
    const stackId = url.searchParams.get('stack')
    const answers = url.searchParams.get('answers') ?? ''
    const time = url.searchParams.get('time')
    const only = url.searchParams.get('cards')
    const prev = url.searchParams.get('prev')

    // ?stack=<id>&answers=<one 1/0 per card, in quiz order>&time=<seconds>
    // [&cards=<ids> when only some cards were studied]
    // A daily review is ?stack=due&cards=<ids, in quiz order>[&retry=1].
    const seconds = time && /^\d{1,6}$/.test(time) ? Number(time) : null
    if (stackId === 'due' && only && /^\d+(,\d+)*$/.test(only) && /^[01]+$/.test(answers)) {
        const review = await backendFetch(request, '/reviewcards', {card_ids: only.split(',').map(Number)})
        const cards = (review.cards as ResultCard[])
            .slice(0, answers.length)
            .map(card => ({card_id: card.card_id, question: card.question, answer: card.answer}))
        return {
            cards,
            answerTrack: [...answers].slice(0, cards.length).map(answer => answer === '1'),
            title: 'Daily review',
            stackId: 'due',
            seconds,
            subset: url.searchParams.get('retry') === '1',
            previous: null,
            color: '#E4DCF7',
            review: true,
        }
    }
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
        stackId: stackId,
        seconds,
        subset,
        previous: prev && /^\d{1,3}$/.test(prev) && Number(prev) <= 100 ? Number(prev) : null,
        color: stack.stack_details.bg_color || '#E4DCF7',
        review: false,
    }
}


export default function ResultsPage(){
    const results = useLoaderData<ResultData>()
    const navigate = useNavigate()
    return(
        <div className="quiz-page qr-page" style={{'--deck': results.color} as React.CSSProperties}>
            <QuizBar title={results.title || "Untitled stack"} onClose={() => navigate('/main/mystack')} />
            <TrackedResult {...results} />
        </div>
    )
}

// The score as a ring: mint for right, the rest left dim.
function ScoreRing({percent}: {percent: number}) {
    const radius = 52
    const circumference = 2 * Math.PI * radius
    return (
        <div className="qr-ring">
            <svg viewBox="0 0 120 120" aria-hidden="true">
                <circle className="qr-ring-track" cx="60" cy="60" r={radius} />
                <circle
                    className="qr-ring-fill"
                    cx="60" cy="60" r={radius}
                    strokeDasharray={circumference}
                    style={{'--ring-to': circumference * (1 - percent / 100), '--ring-from': circumference} as React.CSSProperties}
                />
            </svg>
            <p><b>{percent}</b><span>%</span></p>
            <Sparkle className="quiz-spark qr-spark-a" />
            <Sparkle className="quiz-spark qr-spark-b" />
            <Sparkle className="quiz-spark qr-spark-c" />
        </div>
    )
}

// A missed card as a small flashcard: question on top, answer underneath.
function MiniCard({card, right}: {card: ResultCard, right: boolean}) {
    return (
        <li className="qr-mini" data-right={right || undefined}>
            <span className="qr-mini-tag">
                <i className={`bi ${right ? 'bi-check-lg' : 'bi-x-lg'}`} aria-hidden="true"></i>
                {right ? 'Got it' : 'Still learning'}
            </span>
            <p className="qr-mini-q">{card.question}</p>
            <p className="qr-mini-a"><span>Answer</span>{card.answer}</p>
        </li>
    )
}

function TrackedResult({cards, answerTrack, stackId, seconds, subset, previous, review} : ResultData){
    const correct = answerTrack.filter(ans => ans).length
    const percent = cards.length ? Math.round((correct / cards.length) * 100) : 0
    const missed = cards.filter((_, index) => !answerTrack[index])
    const gotRight = cards.filter((_, index) => answerTrack[index])
    const heading = percent === 100 ? "Perfect score!"
        : percent >= 80 ? "Great work!"
        : percent >= 50 ? "Getting there"
        : "Good start"
    const message = review
        ? missed.length === 0
            ? "Every card, right. Each one now waits longer before it comes back."
            : `${missed.length} ${missed.length === 1 ? "card comes" : "cards come"} back tomorrow. The rest are spaced further out.`
        : missed.length === 0
            ? "Every card, right. They'll come back in your daily review to keep them fresh."
            : `${missed.length} ${missed.length === 1 ? "card needs" : "cards need"} another look. They're below.`
    const change = previous == null ? null : percent - previous
    const missedLink = `/main/quiz/${stackId}?cards=${missed.map(card => card.card_id).join(',')}`
    // A review's "again" means these same cards, not whatever is due next.
    const againLink = review
        ? `/main/quiz/due?cards=${cards.map(card => card.card_id).join(',')}&start=test`
        : `/main/quiz/${stackId}?start=test`

    return(
        <>
            <section className="qr-hero" aria-labelledby="results-heading">
                <div className="qr-hero-inner">
                    <ScoreRing percent={percent} />
                    <h1 id="results-heading">{heading}</h1>
                    <p className="qr-message">{subset ? "Missed cards only. " : ""}{message}</p>
                    <dl className="qr-stats">
                        <div><dt>Right</dt><dd>{correct}<span>/{cards.length}</span></dd></div>
                        {seconds != null && <div><dt>Time</dt><dd>{formatDuration(seconds * 1000)}</dd></div>}
                        {change != null &&
                            <div>
                                <dt>Last time</dt>
                                <dd className="qr-change" data-trend={change > 0 ? 'up' : change < 0 ? 'down' : 'same'}>
                                    {change > 0 ? <><i className="bi bi-arrow-up-short" aria-hidden="true"></i>Up from {previous}%</>
                                        : change < 0 ? <>Was {previous}%</>
                                        : <>Same as last time</>}
                                </dd>
                            </div>}
                    </dl>
                    <div className="qr-actions">
                        {missed.length > 0
                            ? <Link className="quiz-cta" to={missedLink}>
                                Study the {missed.length} missed {missed.length === 1 ? "card" : "cards"}
                                <span className="quiz-cta-chip" aria-hidden="true"><i className="bi bi-arrow-right"></i></span>
                              </Link>
                            : <Link className="quiz-cta" to={review ? '/main/mystack' : againLink}>
                                {review ? 'Done for today' : 'Test again'}
                                <span className="quiz-cta-chip" aria-hidden="true"><i className="bi bi-arrow-right"></i></span>
                              </Link>}
                        {missed.length > 0 &&
                            <Link className="qr-secondary" to={againLink}>
                                <i className="bi bi-arrow-clockwise" aria-hidden="true"></i>
                                {review ? "Go over all of them again" : subset ? "Study all cards" : "Retake all"}
                            </Link>}
                        {!(review && missed.length === 0) &&
                            <Link className="quiz-text-link" to="/main/mystack">Back to stacks</Link>}
                    </div>
                </div>
                <div className="qr-wave" aria-hidden="true"></div>
            </section>

            <div className="qr-body">
                {missed.length > 0 &&
                    <section aria-labelledby="missed-heading">
                        <h2 id="missed-heading">Still learning <span>{missed.length}</span></h2>
                        <ul className="qr-minis">
                            {missed.map(card => <MiniCard key={card.card_id} card={card} right={false} />)}
                        </ul>
                    </section>}
                {gotRight.length > 0 &&
                    <details className="qr-right" open={missed.length === 0}>
                        <summary>
                            <span>Got it <span>{gotRight.length}</span></span>
                            <i className="bi bi-chevron-down" aria-hidden="true"></i>
                        </summary>
                        <ul className="qr-minis">
                            {gotRight.map(card => <MiniCard key={card.card_id} card={card} right={true} />)}
                        </ul>
                    </details>}
            </div>
        </>
    )
}
