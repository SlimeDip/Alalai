import { ChevronDown, ChevronRight, ExternalLink, FileText, Send } from 'lucide-react';
import { getCatalogProgramPresentation } from '../utils/subsidyPresentation';

const SCREENING_OUTCOME_LABELS = {
  potentialMatch: 'Potential match',
  needsMoreInformation: 'Needs more information',
  outcomeUnavailable: 'Information unavailable'
};

function peso(value) {
  return `₱${Number(value).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;
}

const SMALL_WORDS = new Set(['of', 'and', 'the', 'for', 'on', 'in', 'to']);

// "Department of Social Welfare and Development (DSWD)" -> "DSWD"
function agencyAcronym(name) {
  const text = String(name || '').trim();
  const bracketed = text.match(/\(([A-Za-z][A-Za-z&.\-]{1,14})\)\s*$/);
  if (bracketed) return bracketed[1];
  const words = text.split(/\s+/).filter((w) => !SMALL_WORDS.has(w.toLowerCase()));
  if (words.length < 3 || words.some((w) => !/^[A-Z]/.test(w))) return text;
  return words.map((w) => w[0]).join('');
}

export default function ProgramRow({
  program,
  expanded,
  onToggle,
  existingApplication,
  onApply,
  onOpenApplication,
  onOpenDetails
}) {
  const catalog = getCatalogProgramPresentation(program);
  const detailsId = `case-program-${program.id || program.program_id || program.title}`.replace(/\s+/g, '-');
  const sections = [
    ['Why it appeared in screening', program.reasons],
    ['Information to review or provide', program.missingInformation],
    ['Conditions and limitations', program.restrictions]
  ];
  const maxAmount = Number(program.max_amount_php);
  // When onOpenDetails is given, the row opens a popup instead of expanding in place.
  const usesPopup = typeof onOpenDetails === 'function';
  const canApply = typeof program.title === 'string' && program.title.trim().length > 0;

  return (
    <div className={`recovery-case-recommendation case-program${expanded ? ' is-expanded' : ''}`}>
      <div className="case-program-main">
        <button
          type="button"
          className="recovery-case-program-toggle"
          {...(usesPopup
            ? { 'aria-haspopup': 'dialog' }
            : { 'aria-expanded': expanded, 'aria-controls': detailsId })}
          onClick={usesPopup ? () => onOpenDetails(program) : onToggle}
        >
          <span className="recovery-case-program-summary">
            <span className="recovery-case-program-name-group">
              <span className="recovery-case-program-name">{program.title || 'Program title unavailable'}</span>
              {(program.agency || catalog.agency) && (
                <span className="recovery-case-program-agency">{agencyAcronym(program.agency || catalog.agency)}</span>
              )}
            </span>
          </span>
          {usesPopup
            ? <ChevronRight size={18} aria-hidden />
            : <ChevronDown size={18} aria-hidden className={expanded ? 'is-expanded' : ''} />}
        </button>

        <div className="case-program-actions">
          <div className="case-program-meta">
            <span className={`subsidy-outcome subsidy-outcome--${program.outcomeClass}`}>
              {SCREENING_OUTCOME_LABELS[program.outcomeKey] || 'Status unavailable'}
            </span>
            {maxAmount > 0 && (
              <span className="case-program-amount">
                Up to <strong>{peso(maxAmount)}</strong>
              </span>
            )}
          </div>
          {existingApplication ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenApplication(existingApplication)}
              title="You already saved an application for this program"
            >
              <FileText size={14} /> Open application
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!canApply}
              onClick={() => onApply(program)}
            >
              Apply for this program <Send size={14} aria-hidden />
            </button>
          )}
        </div>
      </div>

      {!usesPopup && (
      <div id={detailsId} className="recovery-case-program-details" hidden={!expanded}>
        <div className="recovery-case-screening-details">
          {sections.filter(([, items]) => items.length > 0).map(([label, items]) => (
            <div key={label} className="program-detail-block">
              <h4>{label}</h4>
              <ul>{items.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
            </div>
          ))}
          {sections.some(([, items]) => items.length === 0) && (
            <p className="program-detail-empty">
              No details returned for: {sections.filter(([, items]) => items.length === 0).map(([label]) => label.toLowerCase()).join(', ')}.
            </p>
          )}
        </div>
        {(catalog.requirements.length > 0 || catalog.applicationSteps.length > 0) && (
          <div className="recovery-case-program-catalog">
            {catalog.requirements.length > 0 && (
              <div>
                <h4>Requirements listed</h4>
                <ul>{catalog.requirements.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
              </div>
            )}
            {catalog.applicationSteps.length > 0 && (
              <div>
                <h4>Application steps listed</h4>
                <ol>{catalog.applicationSteps.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ol>
              </div>
            )}
          </div>
        )}
        {catalog.sourceUrl && (
          <a className="subsidy-source-link" style={{ marginTop: 0 }} href={catalog.sourceUrl} target="_blank" rel="noreferrer">
            Open program source or agency website <ExternalLink size={14} />
          </a>
        )}
      </div>
      )}
    </div>
  );
}
