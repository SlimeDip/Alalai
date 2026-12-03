import { useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ClipboardList,
  FolderOpen,
  HandCoins,
  ShieldCheck,
  Printer
} from 'lucide-react';
import heroPhoto from '../assets/hero-rebuilding.jpg';
import shelterPhoto from '../assets/hero-shelter.jpg';
import recoveryPhoto from '../assets/hero-recovery.jpg';
import '../landing.css';

const FAQS = [
  { q: 'Is this an official government website?', a: 'No. Alalai is an independent, free tool. It is not run by any government agency, and it does not approve or send applications for you. It helps you assess your damage and prepare your application faster.' },
  { q: 'Do I need an account?', a: 'Not to try it. But if you sign in, your cases, applications and received aid are saved to your account and you can open them from any device. Without an account, your records stay in that browser only.' },
  { q: 'How does the damage assessment work?', a: 'Choose the disaster, then either describe the damage in your own words (with an optional photo) or tick a checklist. You get a severity level, a repair cost estimate and a list of programs that may fit. The estimate is a guide, not an official figure.' },
  { q: 'Does the app decide if I get aid?', a: 'No. It only shows programs that may match your situation. Each agency decides who qualifies, so check the requirements on each program and confirm with the agency.' },
  { q: 'What do I need to apply?', a: 'Usually a valid ID, your printed application form, photos of the damage and supporting documents. Each program lists its own requirements, so open the program to see exactly what is needed.' },
  { q: 'What do I do with the printed form?', a: 'Submit it to the agency or office handling the program you chose. Each program page lists how to apply, so you do not have to fill the same details in again.' },
  { q: 'Can I use it on my phone, with a weak connection?', a: 'Yes. It works on phones, tablets and computers. If the AI assistant is unavailable or your connection is slow, use the manual checklist instead.' },
  { q: 'Is my information private?', a: 'Your records are tied to your account and only you can open them. Do not share your password, and sign out when using a shared computer.' }
];

const TILES = [
  { icon: ClipboardList, tone: 'violet', label: 'Describe the damage' },
  { icon: HandCoins, tone: 'green', label: 'See possible aid' },
  { icon: Printer, tone: 'indigo', label: 'Print your form' },
  { icon: FolderOpen, tone: 'rose', label: 'Save your records' }
];

const CASE_ROWS = [
  { label: 'Damage assessment', status: 'Saved' },
  { label: 'Application form', status: 'Saved' },
  { label: 'Aid received', status: 'Logged' }
];

export default function LandingPage({ onStartAssessment, onOpenLogin }) {
  const [openFaq, setOpenFaq] = useState(null);

  return (
    <div className="lp">
      {/* Hero */}
      <section className="lp-hero" aria-labelledby="lp-hero-title">
        <div className="lp-hero-copy">
          <h1 id="lp-hero-title">
            Subsidy <br />
            Applications <br />
            <span className="lp-accent">Made Easy</span>
          </h1>
          <span className="lp-hero-pill">
            <ShieldCheck size={18} aria-hidden /> Find · Apply · Track
          </span>
          <p>
            Find the subsidy programs that fit your situation, prepare your applications, and keep
            every case and record in one place. No account needed to try it.
          </p>
          <div className="lp-hero-actions">
            <button type="button" className="lp-btn lp-btn-primary" onClick={onStartAssessment}>
              Start New Case <ArrowRight size={16} aria-hidden />
            </button>
            <button type="button" className="lp-btn lp-btn-outline" onClick={onOpenLogin}>
              Sign In
            </button>
          </div>
          <dl className="lp-hero-stats">
            <div><dt>3</dt><dd>Simple Steps</dd></div>
            <div><dt>Free</dt><dd>No Sign-up Needed</dd></div>
          </dl>
        </div>

        <div className="lp-hero-visual" aria-hidden="true">
          <figure className="lp-collage-card lp-collage-main">
            <img src={heroPhoto} width="1100" height="661" alt="" />
          </figure>
          <figure className="lp-collage-card lp-collage-top">
            <img src={shelterPhoto} width="800" height="554" alt="" />
          </figure>
          <figure className="lp-collage-card lp-collage-side">
            <img src={recoveryPhoto} width="600" height="338" alt="" />
          </figure>
        </div>
      </section>

      {/* Better way */}
      <section className="lp-better" aria-labelledby="lp-better-title">
        <div className="lp-better-copy">
          <h2 id="lp-better-title">A faster way to get your application ready</h2>
          <p>
            Skip the guesswork about forms and requirements. Alalai walks you from damage to a
            one-page printout that is ready to submit.
          </p>
          <button type="button" className="lp-btn lp-btn-outline" onClick={onStartAssessment}>
            Try it now <ArrowRight size={16} aria-hidden />
          </button>
        </div>
        <ul className="lp-tiles">
          {TILES.map(({ icon: Icon, tone, label }) => (
            <li className="lp-tile" key={label}>
              <span className={`lp-tile-icon lp-tone-${tone}`}><Icon size={22} aria-hidden /></span>
              <span>{label}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Records */}
      <section className="lp-records" aria-labelledby="lp-records-title">
        <div className="lp-records-panel" aria-hidden>
          <div className="lp-mock">
          <div className="lp-mock-head">
            <strong>Recovery case</strong>
          </div>
          {CASE_ROWS.map(({ label, status }) => (
            <div className="lp-mock-row" key={label}>
              <span className="lp-mock-check"><Check size={12} /></span>
              <span className="lp-mock-label">{label}</span>
              <span className="lp-mock-status">{status}</span>
            </div>
          ))}
          </div>
        </div>
        <div className="lp-records-copy">
          <span className="lp-eyebrow">Your records</span>
          <h2 id="lp-records-title">Keep your case, forms and received aid in one place</h2>
          <p>
            Sign in to save every assessment, application and aid you receive, and open them again
            from any device. Without an account, your records stay in this browser only.
          </p>
          <button type="button" className="lp-btn lp-btn-primary" onClick={onOpenLogin}>
            Sign in to save your records
          </button>
        </div>
      </section>

      {/* FAQ */}
      <section className="lp-faq" aria-labelledby="lp-faq-title">
        <h2 id="lp-faq-title">Frequently asked questions</h2>
        <div className="lp-faq-list">
          {FAQS.map((item, idx) => {
            const isOpen = openFaq === idx;
            const panelId = `lp-faq-panel-${idx}`;
            return (
              <article key={item.q} className={`lp-faq-item${isOpen ? ' is-open' : ''}`}>
                <button
                  type="button"
                  className="lp-faq-q"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                >
                  <span>{item.q}</span>
                  <ChevronDown size={18} aria-hidden />
                </button>
                <div id={panelId} className="lp-faq-a" hidden={!isOpen}>
                  <p>{item.a}</p>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}