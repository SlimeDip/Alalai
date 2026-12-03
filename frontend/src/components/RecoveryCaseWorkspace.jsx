import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatCategoryLabel } from '../utils/textClean';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ExternalLink,
  FileText,
  FolderOpen,
  Pencil,
  Check,
  X,
  MapPin,
  CalendarDays,
  HandCoins,
  Trash2,
  AlertTriangle,
  Send
} from 'lucide-react';
import {
  fetchAccountApplications,
  getApplicationProgram,
  getApplicationTitle,
  readSavedApplications,
  writeSavedApplications
} from '../utils/applicationStorage';
import {
  deleteRecoveryCase,
  fetchRecoveryCaseImage,
  fetchCaseDeletionImpact,
  fetchOwnedRecoveryCases,
  renameRecoveryCase
} from '../utils/assessmentApi';
import { getCaseTitle } from '../utils/caseNames';
import {
  describeCaseDeletion,
  findApplicationForProgram,
  getRecoveryCaseDetailModel,
  getRecoveryCaseListView,
  getRelatedCaseApplications,
  isUnavailableCaseValue,
  normalizeRecoverySeverity
} from '../utils/recoveryCaseWorkspace';
import {
  getAssessmentEligibilityModel,
  getCatalogProgramPresentation,
  getVisiblePrograms,
  toggleExpandedRecommendation
} from '../utils/subsidyPresentation';

const INITIAL_PROGRAM_LIMIT = 3;

const SCREENING_OUTCOME_LABELS = {
  potentialMatch: 'Potential match',
  needsMoreInformation: 'Needs more information',
  outcomeUnavailable: 'Information unavailable'
};

const SEVERITY_BADGE = {
  severe: 'badge-severe',
  moderate: 'badge-moderate',
  low: 'badge-low',
  unknown: 'badge-agency'
};

const HOUSEHOLD_LABELS = {
  applicant_name: 'Name',
  contact_number: 'Contact Number',
  household_size: 'Household members',
  household_members_count: 'Household members'
};

function dateLabel(value) {
  if (!value) return '';
  const text = String(value);
  const date = new Date(text.includes(' ') ? `${text.replace(' ', 'T')}Z` : `${text}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? text
    : date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function peso(value) {
  return `₱${Number(value).toLocaleString('en-PH', { maximumFractionDigits: 2 })}`;
}

function displayCaseValue(value, fallback) {
  return isUnavailableCaseValue(value) ? fallback : value;
}

function ProgramRow({
  program,
  expanded,
  onToggle,
  existingApplication,
  onApply,
  onOpenApplication
}) {
  const catalog = getCatalogProgramPresentation(program);
  const detailsId = `case-program-${program.id || program.program_id || program.title}`.replace(/\s+/g, '-');
  const sections = [
    ['Why it appeared in screening', program.reasons],
    ['Information to review or provide', program.missingInformation],
    ['Conditions and limitations', program.restrictions]
  ];
  const maxAmount = Number(program.max_amount_php);
  const canApply = typeof program.title === 'string' && program.title.trim().length > 0;

  return (
    <div className={`recovery-case-recommendation case-program${expanded ? ' is-expanded' : ''}`}>
      <div className="case-program-main">
        <button
          type="button"
          className="recovery-case-program-toggle"
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={onToggle}
        >
          <span className="recovery-case-program-summary">
            <span className="recovery-case-program-name-group">
              <span className="recovery-case-program-name">{program.title || 'Program title unavailable'}</span>
              {(program.agency || catalog.agency) && (
                <span className="recovery-case-program-agency">{program.agency || catalog.agency}</span>
              )}
            </span>
          </span>
          <ChevronDown size={18} aria-hidden className={expanded ? 'is-expanded' : ''} />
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
        {existingApplication && (
          <p className="case-program-existing">
            Application saved: {getApplicationTitle(existingApplication)}
          </p>
        )}
      </div>

      <div id={detailsId} className="recovery-case-program-details" hidden={!expanded}>
        <div className="recovery-case-screening-details">
          {sections.map(([label, items]) => (
            <div key={label}>
              <h4>{label}</h4>
              {items.length
                ? <ul>{items.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
                : <p>No details were returned for this section.</p>}
            </div>
          ))}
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
    </div>
  );
}

function Recommendations({ programs, applications, caseId, onApply, onOpenApplication }) {
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const [showAll, setShowAll] = useState(false);
  const list = getVisiblePrograms(programs, showAll, INITIAL_PROGRAM_LIMIT);

  return (
    <>
      <div className="recovery-case-recommendations" id="case-program-list">
        {list.visiblePrograms.map((program, index) => {
          const key = program.id || program.program_id || `${program.title || 'program'}-${index}`;
          return (
            <ProgramRow
              key={key}
              program={program}
              expanded={expandedIds.has(key)}
              onToggle={() => setExpandedIds((current) => toggleExpandedRecommendation(current, key))}
              existingApplication={findApplicationForProgram(applications, caseId, program)}
              onApply={onApply}
              onOpenApplication={onOpenApplication}
            />
          );
        })}
      </div>
      {list.hasToggle && (
        <button
          type="button"
          className="btn btn-secondary btn-sm recovery-case-recommendation-list-toggle"
          aria-expanded={showAll}
          aria-controls="case-program-list"
          onClick={() => setShowAll((current) => !current)}
        >
          {showAll ? 'Show fewer programs' : `Show all ${list.total} programs`}
        </button>
      )}
    </>
  );
}

function DeleteCaseDialog({ recoveryCase, caseTitle, onCancel, onDeleted }) {
  const [impact, setImpact] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const cancelRef = useRef(null);

  useEffect(() => {
    let active = true;
    fetchCaseDeletionImpact(recoveryCase.case_id)
      .then((result) => { if (active) setImpact(result); })
      .catch((error) => { if (active) setLoadError(error.message); });
    return () => { active = false; };
  }, [recoveryCase.case_id]);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !deleting) onCancel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [deleting, onCancel]);

  const { removes, keeps } = describeCaseDeletion(impact);

  const confirmDelete = async () => {
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteRecoveryCase(recoveryCase.case_id);
      onDeleted(recoveryCase.case_id);
    } catch (error) {
      setDeleteError(error.message);
      setDeleting(false);
    }
  };

  return (
    <div className="case-dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !deleting) onCancel();
    }}>
      <div
        className="case-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-case-title"
        aria-describedby="delete-case-description"
      >
        <div className="case-dialog-icon" aria-hidden><AlertTriangle size={22} /></div>
        <h2 id="delete-case-title">Delete this recovery case?</h2>
        <p id="delete-case-description" className="case-dialog-lead">
          <strong>{caseTitle}</strong> will be permanently deleted. This cannot be undone.
        </p>

        {!impact && !loadError && <p role="status" className="card-subheading">Checking what will be deleted…</p>}
        {loadError && <p role="alert" className="alert alert-error">{loadError}</p>}

        {impact && (
          <div className="case-dialog-impact">
            <h3>What happens</h3>
            <ul>
              <li>The case, its assessment and screening results are deleted.</li>
              {removes.map((item) => <li key={item}>{item} will be deleted.</li>)}
              {keeps.map((item) => <li key={item} className="is-kept">{item}.</li>)}
            </ul>
          </div>
        )}
        {deleteError && <p role="alert" className="alert alert-error">{deleteError}</p>}

        <div className="case-dialog-actions">
          <button
            type="button"
            ref={cancelRef}
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={deleting}
          >
            Keep case
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={confirmDelete}
            disabled={!impact || deleting}
          >
            <Trash2 size={15} /> {deleting ? 'Deleting…' : 'Delete case permanently'}
          </button>
        </div>
      </div>
    </div>
  );
}

function CaseDetail({
  recoveryCase,
  customName,
  onRename,
  applications,
  applicationsLoading,
  applicationsError,
  onBack,
  onPrepareApplication,
  onApplyToProgram,
  onOpenApplication,
  onNavigateToWorkflow,
  onDeleted
}) {
  const detail = getRecoveryCaseDetailModel(recoveryCase);
  const eligibility = getAssessmentEligibilityModel({
    eligibility_results: recoveryCase.eligibility_results,
    matched_subsidies: recoveryCase.recommended_subsidies
  });
  const losses = detail.losses;
  const relatedApplications = getRelatedCaseApplications(applications, recoveryCase.case_id);
  const location = displayCaseValue(detail.location, 'Location unavailable');
  const severity = normalizeRecoverySeverity(recoveryCase.severity_level);
  const hasHouseholdDetails = Object.keys(detail.household).length > 0;
  const hasAssessmentDetails = Boolean(
    recoveryCase.damage_summary
    || recoveryCase.raw_description
    || recoveryCase.severity_level
    || recoveryCase.estimated_cost_min != null
    || recoveryCase.estimated_cost_max != null
  );
  const hasNotes = Boolean(
    recoveryCase.urgency
    || recoveryCase.safety_precautions?.length
    || recoveryCase.suggested_actions?.length
  );
  const canPrepare = Boolean(recoveryCase.case_id);

  const [tab, setTab] = useState('overview');
  const [caseImageUrl, setCaseImageUrl] = useState('');
  const [caseImageError, setCaseImageError] = useState('');
  useEffect(() => {
    if (!recoveryCase.image_available) return undefined;
    let active = true;
    let objectUrl = '';
    fetchRecoveryCaseImage(recoveryCase.case_id)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setCaseImageUrl(objectUrl);
      })
      .catch((requestError) => {
        if (active) setCaseImageError(requestError.message);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setCaseImageUrl('');
      setCaseImageError('');
    };
  }, [recoveryCase.case_id, recoveryCase.image_available]);
  const tabsRef = useRef(null);
  const [tabEdges, setTabEdges] = useState({ left: false, right: false });
  const updateTabEdges = useCallback(() => {
    const el = tabsRef.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setTabEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);
  useEffect(() => {
    updateTabEdges();
    window.addEventListener('resize', updateTabEdges);
    return () => window.removeEventListener('resize', updateTabEdges);
  }, [updateTabEdges, tab]);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draftName, setDraftName] = useState('');
  const title = customName || recoveryCase.disaster_type || 'Disaster type not recorded';
  const startRename = () => { setDraftName(customName || recoveryCase.disaster_type || ''); setRenaming(true); };
  const commitRename = (event) => {
    event?.preventDefault();
    onRename(recoveryCase.case_id, draftName.trim() === recoveryCase.disaster_type ? '' : draftName);
    setRenaming(false);
  };
  const hasCost = recoveryCase.estimated_cost_min != null || recoveryCase.estimated_cost_max != null;
  const programCount = eligibility.state === 'results' ? eligibility.programs.length : 0;
  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'losses', label: 'Losses', count: losses.length },
    ...(programCount > 0 ? [{ id: 'programs', label: 'Programs', count: programCount }] : []),
    { id: 'applications', label: 'Applications', count: applicationsLoading ? null : relatedApplications.length }
  ];

  return (
    <article className="modern-card recovery-case-detail">
      {onBack && (
        <button type="button" className="btn btn-secondary btn-sm recovery-case-back" onClick={onBack}>
          <ArrowLeft size={14} /> Back to cases
        </button>
      )}

      <header className="recovery-case-head">
        <div>
          {renaming ? (
            <form className="recovery-case-rename" onSubmit={commitRename}>
              <input
                autoFocus
                className="form-input"
                aria-label="Case name"
                maxLength={80}
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(false); }}
                placeholder="Name this case"
              />
              <button type="submit" className="btn btn-primary btn-sm" aria-label="Save name"><Check size={14} /></button>
              <button type="button" className="btn btn-secondary btn-sm" aria-label="Cancel" onClick={() => setRenaming(false)}><X size={14} /></button>
            </form>
          ) : (
            <h2 className="card-heading-lg recovery-case-title">
              <span>{title}</span>
              <button type="button" className="recovery-case-rename-btn" onClick={startRename} aria-label="Rename case" title="Rename case">
                <Pencil size={15} />
              </button>
            </h2>
          )}
          {customName && <p className="recovery-case-detail-meta">{recoveryCase.disaster_type}</p>}
          <p className="recovery-case-detail-meta"><MapPin size={14} aria-hidden /> {location}</p>
          <p className="recovery-case-detail-meta"><CalendarDays size={14} aria-hidden /> {[
            recoveryCase.incident_date ? `Incident: ${dateLabel(recoveryCase.incident_date)}` : '',
            recoveryCase.created_at ? `Created: ${dateLabel(recoveryCase.created_at)}` : ''
          ].filter(Boolean).join(' · ')}</p>
        </div>
        <span className={`badge ${SEVERITY_BADGE[severity]}`}>
          {recoveryCase.severity_level || 'Severity not recorded'}
        </span>
      </header>

      <div className="recovery-case-stats">
        <div>
          <span>Estimated cost</span>
          <strong>
            {hasCost
              ? `${recoveryCase.estimated_cost_min != null ? peso(recoveryCase.estimated_cost_min) : '—'} – ${recoveryCase.estimated_cost_max != null ? peso(recoveryCase.estimated_cost_max) : '—'}`
              : 'Not available'}
          </strong>
        </div>
        <div><span>Loss records</span><strong>{losses.length}</strong></div>
        <div><span>Applications</span><strong>{applicationsLoading ? '…' : relatedApplications.length}</strong></div>
      </div>

      <div className="recovery-case-action-layout">
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canPrepare}
          onClick={() => onPrepareApplication(recoveryCase, relatedApplications)}
        >
          Prepare application <ArrowRight size={15} />
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!canPrepare}
          onClick={() => onNavigateToWorkflow('aid', recoveryCase.case_id)}
        >
          <HandCoins size={15} /> Aid ledger
        </button>
      </div>
      {confirmingDelete && (
        <DeleteCaseDialog
          recoveryCase={recoveryCase}
          caseTitle={title}
          onCancel={() => setConfirmingDelete(false)}
          onDeleted={onDeleted}
        />
      )}

      <div className={`recovery-case-tabs-wrap${tabEdges.left ? ' fade-left' : ''}${tabEdges.right ? ' fade-right' : ''}`}>
        <div className="recovery-case-tabs" role="tablist" aria-label="Case sections" ref={tabsRef} onScroll={updateTabEdges}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`recovery-case-tab${tab === t.id ? ' is-active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}{t.count != null && <span>{t.count}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="recovery-case-tabpanel" role="tabpanel">
        {tab === 'overview' && (
          <>
            <div className="recovery-case-block">
              <h3>Assessment</h3>
              {hasAssessmentDetails ? (
                <>
                  {recoveryCase.damage_summary && <p>{recoveryCase.damage_summary}</p>}
                  {recoveryCase.raw_description && (
                    <p className="card-subheading" style={{ whiteSpace: 'pre-wrap' }}>
                      <strong>Reported: </strong>{recoveryCase.raw_description}
                    </p>
                  )}
                </>
              ) : <p className="card-subheading">No assessment summary is available.</p>}
              {recoveryCase.image_available && (
                <figure className="recovery-case-image">
                  {caseImageUrl
                    ? <img src={caseImageUrl} alt={recoveryCase.image_name || 'Uploaded damage photo'} />
                    : caseImageError
                      ? <p role="alert">{caseImageError}</p>
                      : <p role="status">Loading uploaded damage photo…</p>}
                </figure>
              )}
              {detail.damageCategories.length > 0 && (
                <div className="chip-row">
                  {detail.damageCategories.map((category, index) => (
                    <span className="badge badge-agency" key={`${category}-${index}`}>{formatCategoryLabel(category)}</span>
                  ))}
                </div>
              )}
            </div>

            <div className="recovery-case-block">
              <h3>Household</h3>
              {hasHouseholdDetails ? (
                <dl className="recovery-case-facts">
                  {Object.entries(detail.household).map(([field, value]) => (
                    <div key={field}><dt>{HOUSEHOLD_LABELS[field] || field}</dt><dd>{value}</dd></div>
                  ))}
                </dl>
              ) : <p className="card-subheading">No household details were saved.</p>}
            </div>

            {hasNotes && (
              <div className="recovery-case-block">
                <h3>Notes{recoveryCase.urgency ? ` · ${recoveryCase.urgency} urgency` : ''}</h3>
                {recoveryCase.safety_precautions?.length > 0 && (
                  <>
                    <h4>Safety precautions</h4>
                    <ul>{recoveryCase.safety_precautions.map((item, index) => <li key={index}>{item}</li>)}</ul>
                  </>
                )}
                {recoveryCase.suggested_actions?.length > 0 && (
                  <>
                    <h4>Suggested next steps</h4>
                    <ul>{recoveryCase.suggested_actions.map((item, index) => <li key={index}>{item}</li>)}</ul>
                  </>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'losses' && (
          losses.length ? (
            <ul className="recovery-case-loss-list">
              {losses.map((loss, index) => (
                <li className="recovery-case-loss" key={loss.loss_record_id || index}>
                  <div>
                    <strong>{formatCategoryLabel(loss.item_category || loss.item_name || loss.loss_type) || 'Loss category not recorded'}</strong>
                    {loss.condition && <span>{loss.condition}</span>}
                    {loss.description && <p>{loss.description}</p>}
                  </div>
                  {loss.estimated_loss_php != null && <b>{peso(loss.estimated_loss_php)}</b>}
                </li>
              ))}
            </ul>
          ) : <p className="card-subheading">No loss records for this case.</p>
        )}

        {tab === 'programs' && programCount > 0 && (
          <Recommendations
            programs={eligibility.programs}
            applications={applications}
            caseId={recoveryCase.case_id}
            onApply={(program) => onApplyToProgram(recoveryCase, program, relatedApplications)}
            onOpenApplication={onOpenApplication}
          />
        )}

        {tab === 'applications' && (
          <>
            {applicationsLoading && <p role="status" className="card-subheading">Loading…</p>}
            {applicationsError && <p role="alert" className="alert alert-error">{applicationsError}</p>}
            {!applicationsLoading && !applicationsError && relatedApplications.length === 0 && (
              <p className="card-subheading">No applications linked to this case yet.</p>
            )}
            {relatedApplications.map((application) => (
              <div className="recovery-case-related-application" key={application.id}>
                <div>
                  <strong>{getApplicationTitle(application)}</strong>
                  <p className="card-subheading">{[
                    getApplicationProgram(application) && `For ${getApplicationProgram(application)}`,
                    application.applicant_name,
                  ].filter(Boolean).join(' · ')}</p>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenApplication(application)}>
                  <FileText size={14} /> Open
                </button>
              </div>
            ))}
          </>
        )}
      </div>

      <details className="case-more">
        <summary>More options</summary>
        <button type="button" className="case-delete-link" onClick={() => setConfirmingDelete(true)}>
          <Trash2 size={12} aria-hidden /> Delete this case…
        </button>
      </details>
    </article>
  );
}

export default function RecoveryCaseWorkspace({
  user,
  initialCaseId = '',
  onOpenLogin,
  onStartAssessment,
  onPrepareApplication,
  onApplyToProgram,
  onOpenApplication,
  onNavigateToWorkflow
}) {
  const [cases, setCases] = useState([]);
  const [applications, setApplications] = useState([]);
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [loading, setLoading] = useState(false);
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [error, setError] = useState('');
  const [applicationsError, setApplicationsError] = useState('');
  const isAccountUser = Boolean(user && !user.isGuest);
  const canViewCases = Boolean(user?.id);

  const refresh = useCallback(async () => {
    if (!canViewCases) return;
    setLoading(true);
    setApplicationsLoading(true);
    setError('');
    setApplicationsError('');

    const caseRequest = fetchOwnedRecoveryCases()
      .then((ownedCases) => {
        setCases(ownedCases);
        setSelectedCaseId((current) => (
          ownedCases.some((item) => item.case_id === current)
            ? current
            : ownedCases.some((item) => item.case_id === initialCaseId)
              ? initialCaseId
              : ''
        ));
      })
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
    const applicationRequest = (isAccountUser
      ? fetchAccountApplications()
      : Promise.resolve(readSavedApplications()))
      .then(setApplications)
      .catch((requestError) => setApplicationsError(requestError.message))
      .finally(() => setApplicationsLoading(false));

    await Promise.all([caseRequest, applicationRequest]);
  }, [canViewCases, initialCaseId, isAccountUser]);

  useEffect(() => {
    if (!canViewCases) {
      setCases([]);
      setApplications([]);
      setSelectedCaseId('');
      setError('');
      setApplicationsError('');
      return;
    }
    refresh();
  }, [canViewCases, refresh]);

  // Only show the full-page loader on first load; keep the list on screen while refreshing.
  const listView = useMemo(
    () => getRecoveryCaseListView({ cases, loading: loading && cases.length === 0, error }),
    [cases, loading, error]
  );
  // Most people have one case, so it opens directly with no list to pick from.
  const isSingleCase = cases.length === 1;
  const selectedCase = cases.find((item) => item.case_id === selectedCaseId)
    || (isSingleCase ? cases[0] : undefined);

  const renameCase = async (caseId, name) => {
    try {
      const updated = await renameRecoveryCase(caseId, name);
      setCases((current) => current.map((item) => (
        item.case_id === caseId ? { ...item, custom_name: updated.custom_name } : item
      )));
    } catch (requestError) {
      setError(requestError.message);
    }
  };

  const handleCaseDeleted = (caseId) => {
    setCases((current) => current.filter((item) => item.case_id !== caseId));
    setSelectedCaseId('');
    // Saved applications stay, but are no longer linked to the deleted case.
    setApplications((current) => {
      const updated = current.map((application) => (
        application.case_id === caseId
          ? { ...application, case_id: null, assessment_id: null }
          : application
      ));
      if (!isAccountUser) writeSavedApplications(updated);
      return updated;
    });
  };

  const selectCase = (caseId) => {
    setSelectedCaseId(caseId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="recovery-case-workspace">
      <div className="modern-card-header recovery-case-workspace-header">
        <div>
          <h1 className="card-heading-lg" style={{ marginBottom: 0 }}>{isSingleCase ? 'My Recovery Case' : 'Recovery Cases'}</h1>
        </div>
        <div className="recovery-case-actions">
          <button type="button" className={`btn ${isSingleCase ? 'btn-secondary' : 'btn-primary'} btn-sm`} onClick={onStartAssessment}>
            {isSingleCase ? 'Report another incident' : 'Start New Case'} <ArrowRight size={14} />
          </button>
        </div>
      </div>
      {!isAccountUser && canViewCases && (
        <div className="modern-card recovery-case-guest-note">
          <p className="card-subheading">Guest cases are tied to this session. Sign in to keep them with your account.</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenLogin}>Sign in</button>
        </div>
      )}

      {error && (
        <div role="alert" className="recovery-case-error">
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={refresh}>Try again</button>
        </div>
      )}
      {!canViewCases && (
        <div className="modern-card recovery-case-empty">
          <p className="card-subheading">Starting your guest session…</p>
          <button type="button" className="btn btn-secondary" onClick={onStartAssessment}>Start New Case</button>
        </div>
      )}

      {canViewCases && listView.state === 'loading' && <p role="status" className="modern-card">Loading your recovery cases…</p>}
      {canViewCases && listView.state === 'error' && (
        <div className="modern-card recovery-case-empty">
          <p>Your recovery cases could not be loaded.</p>
          <button type="button" className="btn btn-primary" onClick={refresh}>Try again</button>
        </div>
      )}
      {canViewCases && listView.state === 'empty' && (
        <div className="modern-card recovery-case-empty">
          <h2 className="card-heading">No saved recovery cases yet</h2>
          <button type="button" className="btn btn-primary" onClick={onStartAssessment}>Start New Case</button>
        </div>
      )}

      {canViewCases && listView.state === 'list' && (
        <div className={`recovery-case-workspace-grid${selectedCase ? ' has-selection' : ''}`}>
          <section className="modern-card recovery-case-list-panel" aria-label="Your Recovery Cases">
            <div className="recovery-case-list-heading">
              <h2>Saved cases</h2>
              <span>{cases.length}</span>
            </div>
            <div className="recovery-case-list">
              {listView.cases.map((recoveryCase) => {
                const selected = selectedCaseId === recoveryCase.case_id;
                return (
                  <button
                    type="button"
                    key={recoveryCase.case_id}
                    className={`recovery-case-list-item sev-${normalizeRecoverySeverity(recoveryCase.severity_level)}${selected ? ' is-selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => selectCase(recoveryCase.case_id)}
                  >
                    <span className="recovery-case-list-top">
                      <strong>{getCaseTitle(recoveryCase)}</strong>
                      {recoveryCase.severity_level && <span className="sr-only">{`Severity: ${recoveryCase.severity_level}`}</span>}
                    </span>
                    <span className="recovery-case-list-meta"><MapPin size={13} aria-hidden /> {getRecoveryCaseDetailModel(recoveryCase).location || 'Location not recorded'}</span>
                    {(recoveryCase.incident_date || recoveryCase.created_at) && (
                      <span className="recovery-case-list-meta"><CalendarDays size={13} aria-hidden /> {dateLabel(recoveryCase.incident_date || recoveryCase.created_at)}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {selectedCase ? (
            <CaseDetail
              key={selectedCase.case_id}
              recoveryCase={selectedCase}
              customName={selectedCase.custom_name || ''}
              onRename={renameCase}
              applications={applications}
              applicationsLoading={applicationsLoading}
              applicationsError={applicationsError}
              onBack={isSingleCase ? undefined : () => setSelectedCaseId('')}
              onPrepareApplication={onPrepareApplication}
              onApplyToProgram={onApplyToProgram}
              onOpenApplication={onOpenApplication}
              onNavigateToWorkflow={onNavigateToWorkflow}
              onDeleted={handleCaseDeleted}
            />
          ) : (
            <div className="modern-card recovery-case-empty recovery-case-placeholder">
              <FolderOpen size={32} color="var(--slate-500)" aria-hidden />
              <h2 className="card-heading" style={{ marginBottom: 0 }}>Select a case to view details</h2>

            </div>
          )}
        </div>
      )}
    </div>
  );
}