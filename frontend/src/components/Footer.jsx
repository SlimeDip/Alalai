import BrandLogo from './BrandLogo';

const LINKS = [
  { id: 'assessment', label: 'Damage Assessment' },
  { id: 'subsidies', label: 'Aid Options' },
  { id: 'dashboard', label: 'Recovery Dashboard' },
  { id: 'saved', label: 'Saved Applications' }
];

export default function Footer({ onNavigate }) {
  return (
    <footer className="site-footer no-print">
      <div className="site-footer-grid">
        <div className="site-footer-brand">
          <div className="site-footer-brand-lockup">
            <BrandLogo variant="wordmark" />
          </div>
          <p className="site-footer-tagline">Prepare. Apply. Recover.</p>
          <p className="site-footer-description">
            Helping individuals and households organize their disaster recovery journey.
          </p>
        </div>
        <nav aria-label="Footer" className="site-footer-col">
          <h2>Explore</h2>
          {LINKS.map((l) => (
            <button type="button" key={l.id} onClick={() => onNavigate(l.id)}>{l.label}</button>
          ))}
        </nav>
        <div className="site-footer-col site-footer-about">
          <h2>About</h2>
          <p>
            Alalai helps people document disaster-related losses, explore possible assistance, and
            prepare application materials. Agencies make all assistance decisions.
          </p>
        </div>
        <div className="site-footer-col site-footer-privacy">
          <h2>Privacy &amp; Legal</h2>
          <span className="site-footer-placeholder">Privacy Policy</span>
          <span className="site-footer-placeholder">Terms of Use</span>
          <span className="site-footer-placeholder">Data Protection</span>
        </div>
      </div>
      <div className="site-footer-legal">
        <span>© {new Date().getFullYear()} Alalai. All rights reserved.</span>
        <p>Agencies make all assistance decisions. Alalai is not affiliated with any government agency.</p>
      </div>
    </footer>
  );
}
