import { Phone } from 'lucide-react';
import BrandLogo from './BrandLogo';

const LINKS = [
  { id: 'assessment', label: 'Damage Assessment' },
  { id: 'subsidies', label: 'Aid Options' },
  { id: 'dashboard', label: 'Recovery Dashboard' },
  { id: 'saved', label: 'Saved Applications' }
];

const CONTACTS = [
  { number: '911', tel: '911', label: 'National Emergency Hotline' },
  { number: '143', tel: '143', label: 'Philippine Red Cross' }
];

const LEGAL = ['Privacy Policy', 'Terms of Use', 'Data Protection'];

export default function Footer({ onNavigate }) {
  return (
    <footer className="site-footer no-print">
      <div className="site-footer-inner">
        <div className="site-footer-grid">
          <div className="site-footer-brand">
            <BrandLogo variant="wordmark" />
            <p className="site-footer-description">
              Helping individuals and households document losses, explore possible assistance,
              and organize their disaster recovery journey.
            </p>
            <p className="site-footer-tagline">Prepare. Apply. Recover.</p>
          </div>

          <nav aria-label="Footer" className="site-footer-col">
            <h2>Explore</h2>
            {LINKS.map((l) => (
              <button type="button" key={l.id} onClick={() => onNavigate(l.id)}>{l.label}</button>
            ))}
          </nav>

          <div className="site-footer-col">
            <h2>Emergency Contacts</h2>
            {CONTACTS.map((c) => (
              <a
                key={c.tel}
                className="site-footer-contact"
                href={`tel:${c.tel}`}
                aria-label={`Call ${c.label} at ${c.number}`}
              >
                <Phone size={16} aria-hidden />
                <span>
                  <strong>{c.number}</strong>
                  <small>{c.label}</small>
                </span>
              </a>
            ))}
          </div>
        </div>

        <div className="site-footer-legal">
          <span>© {new Date().getFullYear()} Alalai. All rights reserved.</span>
          <ul>
            {LEGAL.map((l) => <li key={l}>{l}</li>)}
          </ul>
        </div>
      </div>
    </footer>
  );
}
