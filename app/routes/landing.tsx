import type { Route } from "./+types/landing";
import notable_logo from '../images/notable_logo.png'
import { Link, redirect } from "react-router";
import { DemoButton } from "./demo";
import { useState } from "react";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "Notable" },
    { name: "description", content: "Make flashcard stacks by hand or generate them from a topic, then quiz yourself until it sticks." },
  ];
}

export async function loader({request} : Route.LoaderArgs){
  const {getUserId} = await import('../sessions.server')
  const userId = await getUserId(request)

  if(userId){
    return redirect('/main/mystack')
  }
}

const SAMPLES = [
  { id: "biology", label: "Biology", icon: "bi-flower1", tone: "mint",
    q: "Which organelle makes most of a cell's ATP?", a: "The mitochondrion." },
  { id: "history", label: "History", icon: "bi-hourglass-split", tone: "sky",
    q: "In what year did the Berlin Wall fall?", a: "1989." },
  { id: "vocabulary", label: "Vocabulary", icon: "bi-chat-quote", tone: "peach",
    q: "What does “ephemeral” mean?", a: "Lasting a very short time." },
  { id: "formulas", label: "Formulas", icon: "bi-calculator", tone: "lemon",
    q: "What is the area of a circle?", a: "A = πr²" },
] as const

const STEPS = [
  { n: "01", title: "Make a stack", body: "Type a topic and let AI draft the cards, or write them yourself. Either way, you can edit every card.", art: "make" },
  { n: "02", title: "Study it", body: "Flip each card, answer, and mark whether you got it. Pick the study mode that suits the session.", art: "study" },
  { n: "03", title: "Loop the misses", body: "See what you missed, then run just those cards again until they stick.", art: "loop" },
] as const

function Sparkle({ className }: { className?: string }){
  return (
    <svg className={`landing-sparkle ${className ?? ""}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 0c.6 6.4 5 11 12 12-7 1-11.4 5.6-12 12-.6-6.4-5-11-12-12C7 11 11.4 6.4 12 0Z" />
    </svg>
  )
}

function ArrowPill({ to, children, variant = "cream" }: { to: string, children: React.ReactNode, variant?: "cream" | "ink" }){
  return (
    <Link to={to} className={`landing-pill landing-pill-${variant}`}>
      <span>{children}</span>
      <span className="landing-pill-arrow" aria-hidden="true"><i className="bi bi-arrow-up-right"></i></span>
    </Link>
  )
}

/**
 * In-page links (#how, #try) glide to their section instead of jumping.
 * Done here rather than with `html { scroll-behavior: smooth }`, which would
 * also animate every page change in the app. Respects reduced motion.
 */
function scrollToSection(event: React.MouseEvent<HTMLElement>){
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const link = (event.target as Element).closest?.('a[href^="#"]')
  const id = link?.getAttribute('href')?.slice(1)
  const section = id ? document.getElementById(id) : null
  if (!section) return
  event.preventDefault()
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // Sections rise 24px into place as they scroll in (landing-rise), so measure
  // the layout position, which ignores that transform; scrollIntoView would
  // aim at the still-lowered section and stop 24px short.
  let top = 0
  for (let el: HTMLElement | null = section; el; el = el.offsetParent as HTMLElement | null) top += el.offsetTop
  const margin = parseFloat(getComputedStyle(section).scrollMarginTop) || 0
  window.scrollTo({ top: Math.max(0, top - margin), behavior: reduce ? 'auto' : 'smooth' })
  history.pushState(null, '', `#${id}`)
  // Move keyboard focus with the view, without a second jump.
  if (!section.hasAttribute('tabindex')) section.setAttribute('tabindex', '-1')
  section.focus({ preventScroll: true })
}

export default function Landing(){
  const [topic, setTopic] = useState<(typeof SAMPLES)[number]["id"]>("biology")
  const [flipped, setFlipped] = useState(false)
  const sample = SAMPLES.find(s => s.id === topic)!

  function pickTopic(id: typeof topic){
    setTopic(id)
    setFlipped(false)
  }

  return(
      <div className="landing" onClick={scrollToSection}>
        <header className="landing-hero">
          <nav className="landing-nav">
            <Link to="/" className="landing-brand">
              <img src={notable_logo} alt="Notable" />
            </Link>
            <div className="landing-nav-links">
              <a href="#how" className="landing-nav-how">How it works</a>
              <Link to="/loginregister?type=login">Log in</Link>
              <ArrowPill to="/loginregister?type=signup">Get started</ArrowPill>
            </div>
          </nav>

          <div className="landing-hero-copy">
            <Sparkle className="landing-sparkle-a" />
            <Sparkle className="landing-sparkle-b" />
            <Sparkle className="landing-sparkle-c" />
            <p className="landing-eyebrow">Flashcards · AI or by hand</p>
            <h1>
              Get ready for an
              <span className="landing-h1-chip" aria-hidden="true">
                <span></span><span></span><span></span>
              </span>
              easier study session.
            </h1>
            <p className="landing-sub">Make your own flashcards, quiz yourself, and keep going until it sticks.</p>
            <div className="landing-hero-actions">
              <ArrowPill to="/loginregister?type=signup">Get started</ArrowPill>
              <DemoButton className="landing-ghost">Try the demo, no sign-up</DemoButton>
            </div>
          </div>
          <div className="landing-wave" aria-hidden="true"></div>
        </header>

        <main className="landing-main">
          <section id="try" className="landing-panel landing-try" aria-labelledby="try-title">
            <div className="landing-panel-head">
              <h2 id="try-title">Try a card</h2>
              <p>Pick a topic, then tap the card to see the answer.</p>
            </div>

            <div className="landing-try-body">
              <div className="landing-topics" role="group" aria-label="Sample topics">
                {SAMPLES.map(s => (
                  <button
                    key={s.id}
                    type="button"
                    className={`landing-topic landing-tone-${s.tone}`}
                    aria-pressed={topic === s.id}
                    onClick={() => pickTopic(s.id)}
                  >
                    <i className={`bi ${s.icon}`} aria-hidden="true"></i>
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>

              <div className="landing-card-stage">
                <div key={`shadow-${sample.id}`} className={`landing-card-shadow landing-tone-${sample.tone}`} aria-hidden="true"></div>
                <button
                  key={sample.id}
                  type="button"
                  className={`landing-flip landing-tone-${sample.tone}`}
                  data-flipped={flipped}
                  onClick={() => setFlipped(f => !f)}
                  aria-label={flipped ? `Answer: ${sample.a}. Tap to see the question.` : `Question: ${sample.q} Tap to see the answer.`}
                >
                  <span className="landing-flip-inner">
                    <span className="landing-flip-face landing-flip-front" aria-hidden="true">
                      <span className="landing-flip-tag">{sample.label} · Question</span>
                      <span className="landing-flip-text">{sample.q}</span>
                      <span className="landing-flip-hint"><i className="bi bi-arrow-repeat"></i> Tap to flip</span>
                    </span>
                    <span className="landing-flip-face landing-flip-back" aria-hidden="true">
                      <span className="landing-flip-tag">{sample.label} · Answer</span>
                      <span className="landing-flip-text">{sample.a}</span>
                      <span className="landing-flip-hint"><i className="bi bi-arrow-repeat"></i> Back to question</span>
                    </span>
                  </span>
                </button>
              </div>
            </div>
          </section>

          <section id="how" className="landing-panel" aria-labelledby="how-title">
            <div className="landing-panel-head">
              <h2 id="how-title">How it works</h2>
              <p>From “I need to study this” to a stack you can run, in three steps.</p>
            </div>
            <ol className="landing-steps">
              {STEPS.map((s, i) => (
                <li key={s.n} className={`landing-step ${i === 1 ? "landing-step-ink" : ""}`}>
                  <div className="landing-step-top">
                    <h3>{s.title}</h3>
                    <span className="landing-step-n" aria-hidden="true">{s.n}</span>
                  </div>
                  <p>{s.body}</p>
                  <div className={`landing-art landing-art-${s.art}`} aria-hidden="true">
                    <span></span><span></span><span></span>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className="landing-panel landing-closing" aria-labelledby="closing-title">
            <Sparkle className="landing-sparkle-d" />
            <Sparkle className="landing-sparkle-e" />
            <p className="landing-eyebrow landing-eyebrow-ink">— Notable —</p>
            <h2 id="closing-title">
              Turn any topic into a stack <mark>you can actually study</mark>.
            </h2>
            <p>Generate it from a topic or build it card by card. It's the same stack either way.</p>
            <div className="landing-closing-actions">
              <ArrowPill to="/loginregister?type=signup" variant="ink">Make your first stack</ArrowPill>
              <DemoButton className="landing-ghost landing-ghost-ink">or look around the demo</DemoButton>
            </div>

            <footer className="landing-footer">
              <img src={notable_logo} alt="Notable" />
              <div>
                <Link to="/loginregister?type=login">Log in</Link>
                <Link to="/loginregister?type=signup">Sign up</Link>
              </div>
              <span>© {new Date().getFullYear()} Notable</span>
            </footer>
          </section>
        </main>
      </div>
  )
}
