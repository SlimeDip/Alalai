import { useEffect, useRef } from 'react';
import { ArrowRight, ChevronDown, ExternalLink, X } from 'lucide-react';
import { stripPlanningEstimate } from '../utils/textClean';
import { getCatalogProgramPresentation } from '../utils/subsidyPresentation';

export function StatusTag({ program }) {
  return (
    <span className={`status-tag status-tag--${program.outcomeClass}`}>
      <span className="status-tag-dot" aria-hidden />
      {SCREENING_OUTCOME_LABELS[program.outcomeKey] || 'Status unavailable'}
    </span>
  );
}

export function agencyShort(agency = '') {
  const match = String(agency || '').match(/\(([^)]+)\)/);
  return match ? match[1] : (agency || 'Program');
}

const SCREENING_OUTCOME_LABELS = {
  potentialMatch: 'Potential match',
  needsMoreInformation: 'Needs more info',
  outcomeUnavailable: 'Not screened'
};

export default function ProgramDetailsDialog({ program, view, onClose, onChoose, chooseLabel = 'Choose This Program' }) {
  const closeRef = useRef(null);
  const info = getCatalogProgramPresentation(program);
  const description = stripPlanningEstimate(info.description || info.purpose);
  const showInfo = view !== 'match';
  const showMatch = view !== 'info';
  const sections = [
    ...(showMatch ? [
      ['Why it appeared in screening', program.reasons],
      ['Information to review or provide', program.missingInformation],
      ['Conditions and limitations', program.restrictions]
    ] : []),
    ...(showInfo ? [
      ['Requirements', info.requirements],
      ['How to apply', info.applicationSteps]
    ] : [])
  ].filter(([, items]) => Array.isArray(items) && items.length > 0);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  return (
    <div
      className="case-dialog-backdrop"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        className="program-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="program-dialog-title"
      >
        <div className="program-dialog-head">
          <div className="program-dialog-heading">
            <div className="program-dialog-tags">
              <span className="catalog-agency">{agencyShort(info.agency || program.agency)}</span>
              <StatusTag program={program} />
            </div>
            <h2 id="program-dialog-title">{program.title || 'Program title unavailable'}</h2>
            {(info.agency || program.agency) && <span className="program-dialog-agency">{info.agency || program.agency}</span>}
          </div>
          <button
            type="button"
            ref={closeRef}
            className="auth-close-btn"
            onClick={onClose}
            aria-label="Close details"
          >
            <X size={18} />
          </button>
        </div>

        <div className="program-dialog-body">
          {sections.length === 0 && !description && <p className="field-help">No details were returned for this program.</p>}
          {showInfo && description && (
            <p className="program-dialog-text program-dialog-about">{description}</p>
          )}
          {sections.map(([label, items], index) => (
            <details key={label} className="program-dialog-section" open={index === 0}>
              <summary>
                <span>{label}</span>
                <span className="program-dialog-count">{items.length}</span>
                <ChevronDown size={16} className="program-dialog-chevron" aria-hidden />
              </summary>
              <ul>{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
            </details>
          ))}
        </div>

        <div className="program-dialog-actions">
          {showInfo && info.sourceUrl && (
            <a href={info.sourceUrl} target="_blank" rel="noopener noreferrer" className="program-dialog-source">
              Program website <ExternalLink size={14} />
            </a>
          )}
          <button type="button" className="btn btn-secondary" onClick={onClose}>{"Close"}</button>
          {program.outcomeKey !== 'noCurrentMatch' && (
            <button type="button" className="btn btn-primary" onClick={onChoose}>
              {chooseLabel} <ArrowRight size={15} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
