import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ClipboardList,
  FolderCheck,
  HandHeart,
  Pause,
  Play,
  Printer
} from 'lucide-react';
import recoveryPhoto from '../assets/hero-recovery.jpg';
import reliefPhoto from '../assets/collage-relief.jpg';
import packingPhoto from '../assets/collage-packing.jpg';
import carryPhoto from '../assets/collage-carry.jpg';
import '../landing.css';

const FAQS = [
  {
    q: 'Is this an official government website?',
    a: 'No. Alalai is an independent platform, not an official government website. It helps you organize recovery information and prepare documents; government agencies handle applications and make assistance decisions.'
  },
  {
    q: 'Do I need an account?',
    a: 'You can start as a guest. Guest records are available from the browser session you used, but not across devices. Sign in to access your account records across devices.'
  },
  {
    q: 'How does the damage assessment work?',
    a: 'Choose the disaster, then describe the damage in your own words (with an optional photo) or use a checklist. Alalai provides a severity level, a repair cost estimate, and programs that may fit. The estimate is a guide, not an official figure.'
  },
  {
    q: 'Does the app decide if I get aid?',
    a: 'No. Alalai identifies programs that may match your situation, but each agency decides eligibility and approval. Review each program\'s requirements and confirm details with the agency.'
  },
  {
    q: 'What do I need to apply?',
    a: 'Requirements vary by program. They may include a valid ID, your printed application form, damage photos, and supporting documents. Check the program details for its specific requirements.'
  },
  {
    q: 'What do I do with the printed form?',
    a: 'Follow the submission instructions provided by the agency or office handling the program. Alalai prepares the form but does not submit it for you.'
  },
  {
    q: 'Can I use it on my phone, with a weak connection?',
    a: 'Yes. Alalai works on phones, tablets, and computers. If the AI assistant is unavailable or your connection is slow, use the manual checklist instead.'
  },
  {
    q: 'Is my information private?',
    a: 'Alalai associates records with your signed-in account or guest session. Guest records are not available across devices; account records can be accessed by signing in. Use a device you trust and sign out when using a shared computer.'
  }
];

const TILES = [
  {
    number: '01',
    icon: ClipboardList,
    tone: 'blue',
    title: 'Assess Your Damage',
    description: 'Describe your household situation and document your disaster-related losses.'
  },
  {
    number: '02',
    icon: HandHeart,
    tone: 'green',
    title: 'Discover Assistance',
    description: 'Explore potentially relevant assistance programs and review their requirements.'
  },
  {
    number: '03',
    icon: Printer,
    tone: 'orange',
    title: 'Prepare Applications',
    description: 'Generate printable documents to help organize your application.'
  },
  {
    number: '04',
    icon: FolderCheck,
    tone: 'pink',
    title: 'Track Your Records',
    description: 'Keep track of your applications, follow-ups, and assistance received.'
  }
];

const HERO_PHOTOS = [
  {
    key: 'relief',
    src: reliefPhoto,
    alt: 'Two women holding a relief goods package in front of an emergency relief assistance banner.',
    caption: 'Relief Assistance',
    position: '50% 48%'
  },
  {
    key: 'reconstruction',
    src: recoveryPhoto,
    alt: 'People working together to rebuild a damaged wooden home.',
    caption: 'Rebuilding Homes',
    position: '54% 50%'
  },
  {
    key: 'carry',
    src: carryPhoto,
    alt: 'A woman carrying belongings and supplies after a disaster.',
    caption: 'The Human Side of Recovery',
    position: '50% 50%'
  },
  {
    key: 'packing',
    src: packingPhoto,
    alt: 'Relief goods packages organized for distribution.',
    caption: 'Organized Relief Goods',
    position: '50% 48%'
  }
];

const CASE_ROWS = [
  { label: 'Damage assessment', status: 'Saved', complete: true },
  { label: 'Aid programs', status: 'Review options' },
  { label: 'Application prepared', status: 'Not started' },
  { label: 'Agency submission', status: 'Not submitted' },
  { label: 'Aid received', status: 'No records' }
];

function HeroPhotoCarousel() {
  const [activeIndex, setActiveIndex] = useState(0);
  const touchStartX = useRef(null);
  const [announcement, setAnnouncement] = useState('');
  const [rotationReset, setRotationReset] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isPageVisible, setIsPageVisible] = useState(
    () => typeof document === 'undefined' || document.visibilityState === 'visible'
  );
  useEffect(() => {
    const updateVisibility = () => setIsPageVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', updateVisibility);
    return () => document.removeEventListener('visibilitychange', updateVisibility);
  }, []);

  useEffect(() => {
    if (isPaused || isHovered || isFocused || !isPageVisible) return undefined;

    const timer = window.setTimeout(() => {
      setActiveIndex((current) => (current + 1) % HERO_PHOTOS.length);
    }, 4500);

    return () => window.clearTimeout(timer);
  }, [activeIndex, isFocused, isHovered, isPageVisible, isPaused, rotationReset]);

  const showSlide = (index) => {
    setActiveIndex(index);
    setAnnouncement(
      `Slide ${String(index + 1).padStart(2, '0')} of 04: ${HERO_PHOTOS[index].caption}`
    );
    setRotationReset((current) => current + 1);
  };

  const handleBlur = (event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setIsFocused(false);
  };

  return (
    <div
      className="lp-hero-visual"
      role="region"
      aria-roledescription="carousel"
      aria-label="Disaster recovery photos"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocusCapture={(e) => { if (e.target.matches(':focus-visible')) setIsFocused(true); }}
      onBlurCapture={handleBlur}
    >
      <div
        className="lp-carousel-stage"
        aria-live="off"
        onTouchStart={(e) => { touchStartX.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null) return;
          const delta = e.changedTouches[0].clientX - touchStartX.current;
          touchStartX.current = null;
          if (Math.abs(delta) < 40) return;
          showSlide(delta < 0
            ? (activeIndex + 1) % HERO_PHOTOS.length
            : (activeIndex + HERO_PHOTOS.length - 1) % HERO_PHOTOS.length);
        }}
      >
        {HERO_PHOTOS.map((photo, index) => {
          const count = HERO_PHOTOS.length;
          const diff = (index - activeIndex + count) % count;
          const position = diff === 0 ? 'active' : diff === 1 ? 'next' : diff === count - 1 ? 'prev' : 'hidden';
          const isActive = position === 'active';
          return (
            <figure
              className={`lp-carousel-slide is-${position}`}
              key={photo.key}
              role="group"
              aria-roledescription="slide"
              aria-label={`Slide ${String(index + 1).padStart(2, '0')} of 04: ${photo.caption}`}
              aria-hidden={!isActive}
              onClick={isActive || position === 'hidden' ? undefined : () => showSlide(index)}
            >
              <img
                src={photo.src}
                alt={photo.alt}
                loading={index === 0 ? 'eager' : 'lazy'}
                decoding="async"
                draggable={false}
                style={{ objectPosition: photo.position }}
              />
            </figure>
          );
        })}
      </div>

      <div className="lp-carousel-dots" role="group" aria-label="Choose photo">
        {HERO_PHOTOS.map((photo, index) => (
          <button
            type="button"
            key={photo.key}
            className={`lp-carousel-dot${index === activeIndex ? ' is-active' : ''}`}
            onClick={() => showSlide(index)}
            aria-label={`Show photo ${index + 1}: ${photo.caption}`}
            aria-current={index === activeIndex}
          />
        ))}
        <button
          type="button"
          className="lp-carousel-toggle"
          onClick={() => setIsPaused((paused) => !paused)}
          aria-label={isPaused ? 'Resume automatic slide rotation' : 'Pause automatic slide rotation'}
          aria-pressed={isPaused}
        >
          {isPaused ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}
        </button>
      </div>

      <span className="lp-sr-only" aria-live="polite" aria-atomic="true">{announcement}</span>
    </div>
  );
}

export default function LandingPage({ onStartAssessment, onOpenLogin }) {
  const [openFaq, setOpenFaq] = useState(null);

  return (
    <div className="lp">
      {/* Hero */}
      <section className="lp-hero" aria-labelledby="lp-hero-title">
        <div className="lp-hero-copy">
          <h1 id="lp-hero-title">Rebuilding After Disaster Starts Here.</h1>
          <h2 className="lp-hero-subtitle">Find Assistance. Prepare Applications. Move Forward.</h2>
          <p>
            Assess your losses, explore possible assistance programs, and prepare the documents you
            need for your recovery journey.
          </p>
          <div className="lp-hero-actions">
            <button type="button" className="lp-btn lp-btn-primary" onClick={onStartAssessment}>
              Start Your Assessment <ArrowRight size={16} aria-hidden />
            </button>
            <a className="lp-btn lp-btn-outline" href="#how-alalai-works">
              Learn How It Works <ArrowRight size={16} aria-hidden />
            </a>
          </div>
        </div>

        <HeroPhotoCarousel />
      </section>

      {/* How Alalai works */}
      <section className="lp-better" id="how-alalai-works" aria-labelledby="lp-better-title">
        <div className="lp-better-copy">
          <h2 id="lp-better-title">From Damage Assessment to Recovery, Made Simpler.</h2>
          <p>
            Alalai helps simplify the process of documenting losses, exploring assistance programs,
            and organizing your recovery journey.
          </p>
        </div>
        <ul className="lp-tiles">
          {TILES.map(({ number, icon: Icon, tone, title, description }) => (
            <li className="lp-tile" key={number}>
              <span className="lp-tile-number">{number}</span>
              <span className={`lp-tile-icon lp-tone-${tone}`}><Icon size={21} aria-hidden /></span>
              <div className="lp-tile-copy">
                <h3>{title}</h3>
                <p>{description}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* Records */}
      <section className="lp-records" aria-labelledby="lp-records-title">
        <div className="lp-records-panel">
          <div className="lp-mock" role="group" aria-labelledby="lp-mock-title">
            <div className="lp-mock-head">
              <div>
                <span className="lp-mock-kicker">Illustrative sample</span>
                <strong id="lp-mock-title">Flood recovery case</strong>
              </div>
              <span className="lp-mock-sample">Example only</span>
            </div>
            <div className="lp-mock-progress">
              <div className="lp-mock-progress-label">
                <span>Recovery progress</span>
                <strong>1 of 5 steps</strong>
              </div>
              <div
                className="lp-mock-progress-track"
                role="progressbar"
                aria-label="Illustrative recovery progress"
                aria-valuemin={0}
                aria-valuemax={5}
                aria-valuenow={1}
              >
                <span />
              </div>
            </div>
            <div className="lp-mock-rows">
              {CASE_ROWS.map(({ label, status, complete }) => (
                <div className="lp-mock-row" key={label}>
                  <span className={`lp-mock-check${complete ? ' is-complete' : ''}`}>
                    {complete && <Check size={12} aria-hidden />}
                  </span>
                  <span className="lp-mock-label">{label}</span>
                  <span className={`lp-mock-status${complete ? ' is-complete' : ''}`}>{status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="lp-records-copy">
          <span className="lp-eyebrow">Your recovery records</span>
          <h2 id="lp-records-title">Your Recovery Journey, Organized in One Place.</h2>
          <p>
            Sign in to save your assessments, applications, and received assistance. Access your
            recovery records across devices and keep everything organized in one place.
          </p>
          <button type="button" className="lp-btn lp-btn-primary" onClick={onOpenLogin}>
            Sign in to save your records
          </button>
        </div>
      </section>

      {/* FAQ */}
      <section className="lp-faq" aria-labelledby="lp-faq-title">
        <h2 id="lp-faq-title">Frequently Asked Questions</h2>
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
                <div id={panelId} className="lp-faq-a" aria-hidden={!isOpen}>
                  <div className="lp-faq-a-inner">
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