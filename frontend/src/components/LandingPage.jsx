import React, { useState } from 'react';
import { ChevronDown, HelpCircle, ClipboardList, HandCoins, Printer } from 'lucide-react';

export default function LandingPage({ onStartAssessment, onOpenLogin }) {
  const [openFaqIndex, setOpenFaqIndex] = useState(null);

  const faqs = [
    { q: "Is this an official government website?", a: "No. Alalai is an independent, free tool. It is not run by any government agency, and it does not approve or send applications for you. It helps you assess your damage and prepare an application you can bring to your barangay." },
    { q: "Do I need an account?", a: "Not to try it. But if you sign in, your cases, applications and received aid are saved to your account and you can open them from any device. Without an account, your records stay in that browser only." },
    { q: "How does the damage assessment work?", a: "Choose the disaster, then either describe the damage in your own words (with an optional photo) or tick a checklist. You get a severity level, a repair cost estimate and a list of programs that may fit. The estimate is a guide, not an official figure." },
    { q: "Does the app decide if I get aid?", a: "No. It only shows programs that may match your situation. Each agency decides who qualifies, so check the requirements on each program and confirm with the agency or your barangay." },
    { q: "What do I need to bring to apply?", a: "Usually a valid ID, your printed application form, photos of the damage and a barangay certificate. Each program lists its own requirements, so open the program to see exactly what is needed." },
    { q: "Where do I bring the printed form?", a: "Take it to your barangay hall or city/municipal social welfare office. They can tell you which programs are open in your area and how to submit." },
    { q: "Can I use it on my phone, with a weak connection?", a: "Yes. It works on phones, tablets and computers. If the AI assistant is unavailable or your connection is slow, use the manual checklist instead." },
    { q: "Is my information private?", a: "Your records are tied to your account and only you can open them. Do not share your password, and sign out when using a shared computer." }
  ];

  const steps = [
    { icon: ClipboardList, title: "Describe the damage", text: "Type what happened in your own words, or tick a simple checklist." },
    { icon: HandCoins, title: "See possible aid", text: "Get a preliminary list of relief programs that may fit your situation." },
    { icon: Printer, title: "Print your form", text: "Download a one-page A4 intake slip ready for your Barangay desk." }
  ];

  const toggleFaq = (index) => {
    setOpenFaqIndex(openFaqIndex === index ? null : index);
  };

  return (
    <div className="landing-simple">
      <section className="landing-hero-simple">
        <h1 className="landing-title">
          {"DISASTER RELIEF"}
          <br />
          {"ASSISTANCE & AID"}
          <br />
          <span className="landing-title-accent">{"FOR EVERY FAMILY"}</span>
        </h1>
        <p className="landing-lead">{"Assess your disaster damage, find available emergency aid, and prepare a printable application form in minutes. Fast, simple, and free."}</p>
        <div className="landing-cta-row">
          <button type="button" className="btn btn-primary btn-lg" onClick={onStartAssessment}>
            {"Start New Case"}
          </button>
          <button type="button" className="btn btn-secondary btn-lg" onClick={onOpenLogin}>
            {"Sign In"}
          </button>
        </div>
      </section>

      <section className="landing-section" aria-labelledby="how-it-works">
        <h2 id="how-it-works" className="landing-section-title">{"How it works"}</h2>
        <div className="landing-steps">
          {steps.map(({ icon: Icon, title, text }, i) => (
            <article className="landing-step" key={title}>
              <span className="landing-step-num">{i + 1}</span>
              <Icon size={22} color="var(--primary)" aria-hidden />
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="landing-faq">
        <div className="landing-faq-header">
          <HelpCircle size={22} color="var(--primary)" aria-hidden />
          <h2>{"Frequently Asked Questions"}</h2>
        </div>
        
        <div className="landing-faq-list">
          {faqs.map((item, idx) => {
            const isOpen = openFaqIndex === idx;
            const panelId = `faq-panel-${idx}`;

            return (
              <article key={idx} className={`faq-item ${isOpen ? 'open' : ''}`}>
                <button
                  type="button"
                  className="faq-question"
                  onClick={() => toggleFaq(idx)}
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                >
                  <span className="faq-question-text">{item.q}</span>
                  <ChevronDown className="faq-chevron" size={18} aria-hidden />
                </button>

                <div id={panelId} className="faq-answer" aria-hidden={!isOpen} style={{ display: isOpen ? 'block' : 'none' }}>
                  <div className="faq-answer-inner">
                    <p>{item.a}</p>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}