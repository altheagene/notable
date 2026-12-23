import type { Route } from "./+types/landing";
import notable_logo from '../images/notable_logo.png'
import { Link, redirect } from "react-router";
import { DemoButton } from "./demo";
import { useEffect, useRef, useState } from "react";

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

// Flashcards that float around the hero. Decorative only.
const FLOATERS = [
  { tone: "mint", text: "Mitochondria?", cls: "a" },
  { tone: "peach", text: "1989", cls: "b" },
  { tone: "lemon", text: "A = πr²", cls: "c" },
  { tone: "sky", text: "Hola → Hello", cls: "d" },
] as const

const RIBBON = ["Biology", "Spanish verbs", "World history", "Organic chemistry", "Calculus", "French vocab", "Anatomy", "Economics", "Python basics", "Art history"]

const REPO_URL = "https://github.com/altheagene/notable"

/** Words of a line, each in its own span so they can drop in one after another. */
function Words({ text, start }: { text: string, start: number }){
  return <>{text.split(" ").map((word, i) => (
    <span key={i}><span className="landing-word" style={{ "--i": start + i } as React.CSSProperties}>{word}</span>{" "}</span>
  ))}</>
}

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
  const page = useRef<HTMLDivElement>(null)
  const cardStage = useRef<HTMLDivElement>(null)
  const touched = useRef(false)   // once the visitor uses the sample card, it stops flipping itself

  function pickTopic(id: typeof topic){
    touched.current = true
    setTopic(id)
    setFlipped(false)
  }

  useEffect(() => {
    const root = page.current
    if (!root) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce || !('IntersectionObserver' in window)) return

    // Sections pop in as they scroll into view. Without JS (or with reduced motion) they simply show.
    root.classList.add('landing-reveal-ready')
    const reveal = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in')
          reveal.unobserve(entry.target)
        }
      }
    }, { threshold: 0.15, rootMargin: '0px 0px -8% 0px' })
    root.querySelectorAll('[data-reveal]').forEach(el => reveal.observe(el))

    // The sample card flips itself once when it comes into view, to show it can.
    const timers: number[] = []
    const demo = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return
      demo.disconnect()
      timers.push(window.setTimeout(() => { if (!touched.current) setFlipped(true) }, 900))
      timers.push(window.setTimeout(() => { if (!touched.current) setFlipped(false) }, 2900))
    }, { threshold: 0.6 })
    if (cardStage.current) demo.observe(cardStage.current)

    return () => {
      reveal.disconnect()
      demo.disconnect()
      timers.forEach(window.clearTimeout)
    }
  }, [])

  return(
      <div className="landing" ref={page} onClick={scrollToSection}>
        <header className="landing-hero">
          <nav className="landing-nav">
            <Link to="/" className="landing-brand">
              <img src={notable_logo} alt="Notable" />
            </Link>
            <div className="landing-nav-links">
              <Link to="/explore" className="landing-nav-how">Explore</Link>
              <a href="#how" className="landing-nav-how">How it works</a>
              <Link to="/loginregister?type=login">Log in</Link>
              <ArrowPill to="/loginregister?type=signup">Get started</ArrowPill>
            </div>
          </nav>

          <div className="landing-floaters" aria-hidden="true">
            {FLOATERS.map(f => (
              <span key={f.cls} className={`landing-floater landing-floater-${f.cls} landing-tone-${f.tone}`}>
                <span className="landing-floater-card">
                  <span className="landing-floater-text">{f.text}</span>
                  <span className="landing-floater-line"></span>
                  <span className="landing-floater-line landing-floater-line-short"></span>
                </span>
              </span>
            ))}
          </div>

          <div className="landing-hero-copy">
            <Sparkle className="landing-sparkle-a" />
            <Sparkle className="landing-sparkle-b" />
            <Sparkle className="landing-sparkle-c" />
            <p className="landing-eyebrow">Flashcards · AI or by hand</p>
            <h1>
              <Words text="Get ready for an" start={0} />
              <span className="landing-h1-chip" aria-hidden="true">
                <span></span><span></span><span></span>
              </span>
              {" "}<Words text="easier study session." start={4} />
            </h1>
            <p className="landing-sub">Make your own flashcards, quiz yourself, and keep going until it sticks.</p>
            <div className="landing-hero-actions">
              <ArrowPill to="/loginregister?type=signup">Get started</ArrowPill>
              <DemoButton className="landing-ghost">Try the demo, no sign-up</DemoButton>
            </div>
          </div>
          <div className="landing-wave" aria-hidden="true"></div>
        </header>

        <div className="landing-ribbon" aria-hidden="true">
          <div className="landing-ribbon-track">
            {[0, 1].map(copy => (
              <span key={copy} className="landing-ribbon-set">
                {RIBBON.map(topic => <span key={topic}>{topic}<Sparkle className="landing-ribbon-spark" /></span>)}
              </span>
            ))}
          </div>
        </div>

        <main className="landing-main">
          <section id="try" className="landing-panel landing-try" aria-labelledby="try-title" data-reveal>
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

              <div className="landing-card-stage" ref={cardStage}>
                <div key={`shadow-${sample.id}`} className={`landing-card-shadow landing-tone-${sample.tone}`} aria-hidden="true"></div>
                <button
                  key={sample.id}
                  type="button"
                  className={`landing-flip landing-tone-${sample.tone}`}
                  data-flipped={flipped}
                  onClick={() => { touched.current = true; setFlipped(f => !f) }}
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

          <section id="how" className="landing-panel" aria-labelledby="how-title" data-reveal>
            <div className="landing-panel-head">
              <h2 id="how-title">How it works</h2>
              <p>From “I need to study this” to a stack you can run, in three steps.</p>
            </div>
            <ol className="landing-steps">
              {STEPS.map((s, i) => (
                <li key={s.n} className={`landing-step ${i === 1 ? "landing-step-ink" : ""}`} data-reveal style={{ "--i": i } as React.CSSProperties}>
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

          <section className="landing-panel landing-closing" aria-labelledby="closing-title" data-reveal>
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
          </section>
        </main>

        <footer className="landing-footer">
          <div className="landing-footer-scallop" aria-hidden="true"></div>
          <Sparkle className="landing-sparkle-f" />
          <div className="landing-footer-inner">
            <div className="landing-footer-brand">
              <Link to="/" className="landing-brand"><img src={notable_logo} alt="Notable home" /></Link>
              <p>Flashcards you make in a minute and keep until they stick. Built for students who want it to stick.</p>
              <ArrowPill to="/loginregister?type=signup">Get started free</ArrowPill>
            </div>
            <nav className="landing-footer-cols" aria-label="Footer">
              <div>
                <h2>Product</h2>
                <ul>
                  <li><a href="#how">How it works</a></li>
                  <li><Link to="/explore">Explore stacks</Link></li>
                  <li><a href="#try">Try a card</a></li>
                  <li><DemoButton className="landing-footer-link">Live demo</DemoButton></li>
                </ul>
              </div>
              <div>
                <h2>Account</h2>
                <ul>
                  <li><Link to="/loginregister?type=signup">Sign up</Link></li>
                  <li><Link to="/loginregister?type=login">Log in</Link></li>
                  <li><Link to="/resetpassword">Reset password</Link></li>
                </ul>
              </div>
              <div>
                <h2>Project</h2>
                <ul>
                  <li><a href={REPO_URL} target="_blank" rel="noreferrer">Source on GitHub <i className="bi bi-box-arrow-up-right" aria-hidden="true"></i></a></li>
                  <li><a href={`${REPO_URL}#readme`} target="_blank" rel="noreferrer">How it's built <i className="bi bi-box-arrow-up-right" aria-hidden="true"></i></a></li>
                  <li><a href={`${REPO_URL}/issues`} target="_blank" rel="noreferrer">Report a problem <i className="bi bi-box-arrow-up-right" aria-hidden="true"></i></a></li>
                </ul>
              </div>
            </nav>
          </div>
          <div className="landing-footer-base">
            <span>© {new Date().getFullYear()} Notable. Made with lots of flashcards.</span>
            <button type="button" className="landing-top" onClick={() => {
              const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
              window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
            }}>
              Back to top <i className="bi bi-arrow-up" aria-hidden="true"></i>
            </button>
          </div>
        </footer>
      </div>
  )
}
