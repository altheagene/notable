import type { Route } from "./+types/stats";
import { Link, useLoaderData } from "react-router";
import { Sparkle } from "../components/quizChrome";

export function meta({}: Route.MetaArgs) {
    return [{ title: "Your stats · Notable" }];
}

type Stats = {
    today: string
    calendar: {day: string, cards: number}[]
    totals: {cards: number, accuracy: number | null, minutes: number, days: number}
    streak: number
    forecast: {day: string, cards: number}[]
    stages: {new: number, learning: number, settling: number, known: number}
    weakest: {card_id: number, question: string, stack_id: number, stack_title: string, misses: number, reviews: number}[]
}

export async function loader({request}: Route.LoaderArgs) {
    const {backendFetch} = await import('../sessions.server')
    return await backendFetch(request, '/stats') as Stats
}

const DAY = 86_400_000
const parseDay = (iso: string) => new Date(`${iso}T00:00:00Z`)
const longDate = (iso: string) => parseDay(iso).toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC'})
const shortDay = (iso: string) => parseDay(iso).toLocaleDateString(undefined, {weekday: 'short', timeZone: 'UTC'})
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/** 0 = nothing, then four steps relative to your own busiest day. */
function level(cards: number, max: number) {
    if (!cards) return 0
    return Math.min(4, Math.max(1, Math.ceil(cards / Math.max(max, 1) * 4)))
}

export default function StatsPage() {
    const stats = useLoaderData<typeof loader>()
    const {totals, stages} = stats
    const tracked = stages.new + stages.learning + stages.settling + stages.known
    const nothingYet = totals.cards === 0

    return (
        <div className="st">
            <header className="st-hero">
                <Sparkle className="st-sparkle st-sparkle-a" />
                <Sparkle className="st-sparkle st-sparkle-b" />
                <div className="st-hero-inner">
                    <p className="st-eyebrow">Your stats</p>
                    <h1>{nothingYet ? 'Your study story starts here' : `${plural(totals.cards, 'card')} studied`}</h1>
                    <ul className="st-totals" aria-label="Totals">
                        <li><b>{stats.streak}</b><span>day streak</span></li>
                        <li><b>{totals.days}</b><span>{totals.days === 1 ? 'day studied' : 'days studied'}</span></li>
                        <li><b>{totals.accuracy === null ? '–' : `${totals.accuracy}%`}</b><span>got right</span></li>
                        <li><b>{totals.minutes < 60 ? totals.minutes : (totals.minutes / 60).toFixed(1)}</b><span>{totals.minutes < 60 ? 'minutes' : 'hours'}</span></li>
                    </ul>
                </div>
            </header>

            <main className="st-body">
                {nothingYet &&
                    <p className="st-empty">
                        Study a stack and this page fills in: a calendar of your study days, what’s coming up for review, and the cards that trip you up.{' '}
                        <Link to="/main/mystack">Go to my stacks</Link>
                    </p>}

                <section className="st-panel st-calendar-panel" aria-labelledby="st-cal-h">
                    <h2 id="st-cal-h">Study calendar</h2>
                    <p className="st-sub">The last six months. Darker days mean more cards.</p>
                    <Calendar calendar={stats.calendar} />
                </section>

                <div className="st-grid">
                    <section className="st-panel" aria-labelledby="st-due-h">
                        <h2 id="st-due-h">Coming up</h2>
                        <p className="st-sub">Cards due for review over the next two weeks.</p>
                        <Forecast forecast={stats.forecast} />
                    </section>

                    <section className="st-panel" aria-labelledby="st-stage-h">
                        <h2 id="st-stage-h">How well you know your cards</h2>
                        <p className="st-sub">Cards move right as you remember them over longer gaps.</p>
                        {tracked === 0 ? <p className="st-none">No cards yet.</p> : <Stages stages={stages} total={tracked} />}
                    </section>
                </div>

                <section className="st-panel" aria-labelledby="st-weak-h">
                    <h2 id="st-weak-h">Cards that trip you up</h2>
                    <p className="st-sub">The ones you’ve missed most. They come back more often until they stick.</p>
                    {stats.weakest.length === 0
                        ? <p className="st-none">{nothingYet ? 'Nothing here yet.' : 'None so far. Nice work.'}</p>
                        : <ol className="st-weak">
                            {stats.weakest.map(card => (
                                <li key={card.card_id}>
                                    <span className="st-weak-q">{card.question || 'Untitled card'}</span>
                                    <Link className="st-weak-stack" to={`/main/mystack/${card.stack_id}`}>{card.stack_title}</Link>
                                    <span className="st-weak-misses">missed {plural(card.misses, 'time')} in {plural(card.reviews, 'review')}</span>
                                </li>
                            ))}
                        </ol>}
                </section>
            </main>
        </div>
    )
}

function Calendar({calendar}: {calendar: Stats['calendar']}) {
    const max = Math.max(0, ...calendar.map(d => d.cards))
    const weeks: Stats['calendar'][] = []
    calendar.forEach((day, index) => {
        if (index % 7 === 0) weeks.push([])
        weeks[weeks.length - 1].push(day)
    })
    const studied = calendar.filter(d => d.cards > 0).length

    return (
        <div className="st-cal-wrap">
            <table className="st-cal">
                <caption className="sr-only">{`Studied on ${plural(studied, 'day')} in the last ${weeks.length} weeks.`}</caption>
                <thead>
                    <tr>
                        <th scope="col"><span className="sr-only">Day</span></th>
                        {weeks.map((week, i) => {
                            const first = parseDay(week[0].day)
                            const month = (w: number) => parseDay(weeks[w][0].day).getUTCMonth()
                            // Label a week that starts a new month; the first column only if its month lasts long enough to fit the label.
                            const newMonth = i === 0 ? weeks.length > 2 && month(2) === first.getUTCMonth() : month(i - 1) !== first.getUTCMonth()
                            return <th key={week[0].day} scope="col" className="st-cal-month">
                                {newMonth ? first.toLocaleDateString(undefined, {month: 'short', timeZone: 'UTC'}) : ''}
                            </th>
                        })}
                    </tr>
                </thead>
                <tbody>
                    {[0, 1, 2, 3, 4, 5, 6].map(weekday => (
                        <tr key={weekday}>
                            <th scope="row" className="st-cal-wd">{weekday % 2 === 0 ? shortDay(new Date(Date.UTC(2024, 0, 1 + weekday)).toISOString().slice(0, 10)) : ''}</th>
                            {weeks.map(week => {
                                const day = week[weekday]
                                if (!day) return <td key={`${week[0].day}-${weekday}`} />
                                const label = `${longDate(day.day)}: ${day.cards ? plural(day.cards, 'card') : 'no study'}`
                                return <td key={day.day}>
                                    <span className="st-cal-day" data-level={level(day.cards, max)} title={label}>
                                        <span className="sr-only">{label}</span>
                                    </span>
                                </td>
                            })}
                        </tr>
                    ))}
                </tbody>
            </table>
            <p className="st-cal-key" aria-hidden="true">
                Less {[0, 1, 2, 3, 4].map(l => <span key={l} className="st-cal-day" data-level={l}></span>)} More
            </p>
        </div>
    )
}

function Forecast({forecast}: {forecast: Stats['forecast']}) {
    const max = Math.max(1, ...forecast.map(d => d.cards))
    const total = forecast.reduce((sum, d) => sum + d.cards, 0)
    if (total === 0) return <p className="st-none">Nothing due. Study a stack to start its review plan.</p>
    return (
        <>
            <p className="st-forecast-total"><b>{total}</b> {total === 1 ? 'review' : 'reviews'} in the next 14 days</p>
            <ol className="st-forecast">
                {forecast.map((day, i) => {
                    const name = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : longDate(day.day)
                    return (
                        <li key={day.day} title={`${name}: ${plural(day.cards, 'card')}`}>
                            <span className="sr-only">{`${name}: ${plural(day.cards, 'card')}`}</span>
                            <span className="st-bar-n" aria-hidden="true">{day.cards || ''}</span>
                            <span className="st-bar" data-today={i === 0 || undefined} aria-hidden="true"
                                  style={{height: `${day.cards ? Math.max(6, day.cards / max * 100) : 2}%`}}></span>
                            <span className="st-bar-label" aria-hidden="true">
                                {i === 0 ? 'Today' : i % 2 === 0 ? parseDay(day.day).getUTCDate() : ''}
                            </span>
                        </li>
                    )
                })}
            </ol>
        </>
    )
}

const STAGES = [
    {id: 'new', label: 'New', hint: 'never studied'},
    {id: 'learning', label: 'Learning', hint: 'back within a week'},
    {id: 'settling', label: 'Settling in', hint: 'one to two weeks'},
    {id: 'known', label: 'Known', hint: 'two weeks or more'},
] as const

function Stages({stages, total}: {stages: Stats['stages'], total: number}) {
    return (
        <>
            <div className="st-stage-bar" aria-hidden="true">
                {STAGES.map(s => stages[s.id] > 0 &&
                    <span key={s.id} data-stage={s.id} style={{flexGrow: stages[s.id]}}></span>)}
            </div>
            <ul className="st-stage-list">
                {STAGES.map(s => (
                    <li key={s.id}>
                        <span className="st-stage-dot" data-stage={s.id} aria-hidden="true"></span>
                        <b>{s.label}</b>
                        <span className="st-stage-hint">{s.hint}</span>
                        <span className="st-stage-n">{stages[s.id].toLocaleString()} <small>({Math.round(stages[s.id] / total * 100)}%)</small></span>
                    </li>
                ))}
            </ul>
        </>
    )
}
