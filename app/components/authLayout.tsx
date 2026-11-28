import notable_logo from "../images/notable_logo.png"
import { Link } from "react-router";
import { motion } from "framer-motion";

// Shared by the log-in / sign-up page and the password-reset page.

export function AuthLockup({className = ""}: {className?: string}){
    return(
        <Link to="/" className={`auth-brand ${className}`.trim()}>
            <img src={notable_logo} alt="Notable" className="auth-logo" />
        </Link>
    )
}

export function AuthStage(){
    return(
        <aside className="auth-stage">
            <div className="auth-stage-wave" aria-hidden="true"></div>
            <svg className="auth-sparkle auth-sparkle-a" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0c.6 6.4 5 11 12 12-7 1-11.4 5.6-12 12-.6-6.4-5-11-12-12C7 11 11.4 6.4 12 0Z" /></svg>
            <svg className="auth-sparkle auth-sparkle-b" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0c.6 6.4 5 11 12 12-7 1-11.4 5.6-12 12-.6-6.4-5-11-12-12C7 11 11.4 6.4 12 0Z" /></svg>
            <svg className="auth-sparkle auth-sparkle-c" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 0c.6 6.4 5 11 12 12-7 1-11.4 5.6-12 12-.6-6.4-5-11-12-12C7 11 11.4 6.4 12 0Z" /></svg>
            <div className="auth-stage-copy">
                <p className="auth-stage-eyebrow">Flashcards · AI or by hand</p>
                <h2>Get ready for an easier study session.</h2>
                <p>Make your own flashcards, quiz yourself, and keep going until it sticks.</p>
            </div>
            <div className="auth-cluster" aria-hidden="true">
                <motion.article
                    className="auth-float"
                    initial={{opacity: 0, y: 22}}
                    animate={{opacity: 1, y: 0}}
                    transition={{duration: 0.55, ease: [0.16, 1, 0.3, 1]}}
                >
                    <div className="auth-float-top auth-float-mint"></div>
                    <div className="auth-float-pad">
                        <p style={{margin: 0, fontWeight: 700}}>Biology</p>
                        <p style={{margin: "0.3rem 0 0", fontSize: "0.82rem", color: "#5c5674"}}>12 cards</p>
                    </div>
                </motion.article>
                <motion.article
                    className="auth-float"
                    initial={{opacity: 0, y: 18}}
                    animate={{opacity: 1, y: 0}}
                    transition={{duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1]}}
                >
                    <div className="auth-float-top auth-float-sky"></div>
                    <div className="auth-float-pad">
                        <p style={{margin: 0, fontWeight: 700}}>History</p>
                        <p style={{margin: "0.3rem 0 0", fontSize: "0.82rem", color: "#5c5674"}}>8 cards</p>
                    </div>
                </motion.article>
                <motion.article
                    className="auth-float"
                    initial={{opacity: 0, y: 18}}
                    animate={{opacity: 1, y: 0}}
                    transition={{duration: 0.55, delay: 0.14, ease: [0.16, 1, 0.3, 1]}}
                >
                    <div className="auth-float-top auth-float-peach"></div>
                    <div className="auth-float-pad">
                        <p style={{margin: 0, fontWeight: 700}}>Vocabulary</p>
                        <p style={{margin: "0.3rem 0 0", fontSize: "0.82rem", color: "#5c5674"}}>20 cards</p>
                    </div>
                </motion.article>
                <motion.article
                    className="auth-float"
                    initial={{opacity: 0, y: 18}}
                    animate={{opacity: 1, y: 0}}
                    transition={{duration: 0.55, delay: 0.2, ease: [0.16, 1, 0.3, 1]}}
                >
                    <div className="auth-float-top auth-float-lemon"></div>
                    <div className="auth-float-pad">
                        <p style={{margin: 0, fontWeight: 700}}>Formulas</p>
                        <p style={{margin: "0.3rem 0 0", fontSize: "0.82rem", color: "#5c5674"}}>15 cards</p>
                    </div>
                </motion.article>
            </div>
        </aside>
    )
}