import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronRight,
  FileText,
  HandCoins,
  Info,
  Package,
  PlusCircle,
  RefreshCw,
  Search,
  Wallet
} from 'lucide-react';
import {
  fetchAccountApplications,
  getApplicationProgram,
  getApplicationTitle,
  readSavedApplications
} from '../utils/applicationStorage';
import { fetchAidLedger } from '../utils/aidApi';
import { fetchOwnedRecoveryCases } from '../utils/assessmentApi';
import {
  getCaseAidRecords,
  getRecoveryJourney,
  getRecoveryDashboardView,
  summarizeCaseAid,
  summarizeRecoveryDashboard
} from '../utils/recoveryDashboard';
import { getCaseTitle } from '../utils/caseNames';
import { getApplicationCompletionTag } from '../utils/applicationForm';
import { normalizeRecoverySeverity } from '../utils/recoveryCaseWorkspace';
import { getAssessmentEligibilityModel } from '../utils/subsidyPresentation';
import { findApplicationForProgram } from '../utils/recoveryCaseWorkspace';
import ProgramRow from './ProgramRow';
import ProgramDetailsDialog from './ProgramDetailsDialog';

const SEVERITY_LABEL = { severe: 'Severe', moderate: 'Moderate', low: 'Low', unknown: 'Not rated' };
function dateLabel(value) {
  if (!value) return '';
  const dateValue = String(value);
  const date = new Date(dateValue.includes(' ') ? `${dateValue.replace(' ', 'T')}Z` : `${dateValue}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? dateValue
    : date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

function peso(value, { compact = false } = {}) {
  const number = Number(value);
  if (compact && Math.abs(number) >= 100000) {
    return `₱${new Intl.NumberFormat('en-PH', { notation: 'compact', maximumFractionDigits: 1 }).format(number)}`;
  }
  return `₱${number.toLocaleString('en-PH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function costRange(recoveryCase) {
  const min = Number(recoveryCase.estimated_cost_min);
  const max = Number(recoveryCase.estimated_cost_max);
  const hasMin = recoveryCase.estimated_cost_min != null && Number.isFinite(min);
  const hasMax = recoveryCase.estimated_cost_max != null && Number.isFinite(max);
  if (hasMin && hasMax && min !== max) return `${peso(min, { compact: true })} – ${peso(max, { compact: true })}`;
  if (hasMin || hasMax) return peso(hasMax ? max : min, { compact: true });
  return '';
}

// A short, readable line instead of the raw generated summary.
function describeCase(recoveryCase) {
  const categories = (Array.isArray(recoveryCase.damage_categories) ? recoveryCase.damage_categories : [])
    .filter((item) => typeof item === 'string' && item.trim())
    .map((item) => {
      const text = item.replace(/[_-]+/g, ' ').trim().toLowerCase();
      return text.charAt(0).toUpperCase() + text.slice(1);
    });
  if (categories.length) {
    const shown = categories.slice(0, 3).join(' · ');
    return categories.length > 3 ? `${shown} +${categories.length - 3} more` : shown;
  }
  const first = String(recoveryCase.damage_summary || '')
    .replace(/^the resident reported\s+/i, '')
    .split(/(?<=[.!?])\s/)[0]
    .trim();
  return first.length > 120 ? `${first.slice(0, 117).trim()}…` : first;
}

// A broken program card should never blank the whole dashboard.
class ProgramListBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { console.error('Matched programs failed to render', error); }
  render() {
    return this.state.failed
      ? <p className="dash-empty-line">We couldn't show your matched programs here. Use Browse catalog to see them.</p>
      : this.props.children;
  }
}

function Panel({ title, icon: Icon, action, children, className = '', panelRef }) {
  return (
    <section ref={panelRef} tabIndex={panelRef ? -1 : undefined} className={`modern-card dash-panel ${className}`}>
      <header className="dash-panel-head">
        <h2><Icon size={18} aria-hidden /> {title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

export default function RecoveryDashboard({
  user,
  onStartCase,
  onOpenLogin,
  onOpenCases,
  onPrepareApplication,
  onApplyToProgram,
  onOpenApplication,
  onOpenAidOptions,
  onOpenSaved,
  onOpenAidLedger,
  refreshSignal = 0
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [focusId, setFocusId] = useState('');
  const [detailsProgram, setDetailsProgram] = useState(null);
  const closeDetails = useCallback(() => setDetailsProgram(null), []);
  const programsRef = useRef(null);
  const isAccountUser = Boolean(user && !user.isGuest);
  const canViewCases = Boolean(user?.id);

  useEffect(() => {
    if (!canViewCases) {
      setData(null);
      setError('');
      setLoading(false);
      return undefined;
    }

    let active = true;
    setLoading(true);
    setError('');

    const loadDashboard = async () => {
      try {
        const [cases, applications, aidResult] = await Promise.all([
          fetchOwnedRecoveryCases(),
          isAccountUser ? fetchAccountApplications() : Promise.resolve(readSavedApplications()),
          // The ledger is secondary: if it can't load, the rest of the dashboard should still show.
          fetchAidLedger().catch(() => ({ summary: {}, data: [] }))
        ]);
        const summary = summarizeRecoveryDashboard({
          cases,
          applications,
          aidSummary: aidResult.summary,
          aidRecords: aidResult.data
        });
        if (active) setData(summary);
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadDashboard();
    return () => { active = false; };
  }, [canViewCases, isAccountUser, refreshVersion, refreshSignal]);

  const view = getRecoveryDashboardView({ loading, error, data });

  // Pin the followed case (newest by default) so a refresh never jumps to a different one.
  useEffect(() => {
    if (!data?.cases.length) return;
    if (!data.cases.some((item) => item.case_id === focusId)) setFocusId(data.cases[0].case_id);
  }, [data, focusId]);

  // The dashboard follows one case: the newest, unless the person picks another.
  const focus = useMemo(() => {
    if (!data?.cases.length) return null;
    const recoveryCase = data.cases.find((item) => item.case_id === focusId) || data.cases[0];
    const aidRecords = getCaseAidRecords(data.aidRecords, recoveryCase.case_id);
    const programs = getAssessmentEligibilityModel({
      eligibility_results: recoveryCase.eligibility_results,
      matched_subsidies: recoveryCase.recommended_subsidies
    }).programs;
    return {
      recoveryCase,
      aidRecords,
      aid: summarizeCaseAid(aidRecords),
      programs,
      journey: getRecoveryJourney({
        recoveryCase,
        applications: data.applications,
        aidRecords,
        matchedCount: programs.length
      })
    };
  }, [data, focusId]);

  const showPrograms = () => {
    programsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    programsRef.current?.focus({ preventScroll: true });
  };

  const refresh = () => setRefreshVersion((version) => version + 1);

  const stepCopy = (key) => {
    const { journey, recoveryCase, programs } = focus;
    const caseId = recoveryCase.case_id;
    const copy = {
      assessed: {
        title: 'Damage assessed',
        detail: costRange(recoveryCase) ? `Est. ${costRange(recoveryCase)}` : 'Assessment saved',
        onClick: () => onOpenCases(caseId)
      },
      matched: {
        title: 'Aid programs matched',
        next: 'find aid programs',
        detail: programs.length ? `${programs.length} program${programs.length === 1 ? '' : 's'} found` : 'Browse programs',
        cta: 'Browse aid programs',
        why: 'See which relief programs fit your situation.',
        onClick: onOpenAidOptions
      },
      application: {
        title: 'Application prepared',
        next: 'prepare your application',
        detail: journey.linkedApplications.length
          ? `${journey.linkedApplications.length} saved`
          : 'Not started',
        cta: 'Choose a program',
        onClick: showPrograms
      },
      submitted: {
        title: 'Application submitted',
        next: 'submit your application',
        detail: journey.steps.find((step) => step.key === 'submitted').done
          ? 'PDF saved or shared'
          : journey.draftApplication ? 'Saved, ready to review' : 'Not yet',
        cta: journey.draftApplication ? 'Review application' : 'Review applications',
        why: journey.draftApplication
          ? 'Download or share your application as a PDF, then hand it to the agency.'
          : 'Open your applications to review and send them.',
        onClick: () => (journey.draftApplication ? onOpenApplication(journey.draftApplication) : onOpenSaved())
      },
      aid: {
        title: 'Aid received',
        next: 'record the aid you receive',
        detail: focus.aidRecords.length ? `${focus.aidRecords.length} recorded` : 'Nothing recorded',
        cta: 'Record received aid',
        why: 'Keep a running log of cash and goods you receive.',
        onClick: () => onOpenAidLedger(caseId)
      }
    };
    return copy[key];
  };

  const recoveryCase = focus?.recoveryCase;
  const severity = recoveryCase ? normalizeRecoverySeverity(recoveryCase.severity_level) : 'unknown';
  const nextStep = focus?.journey.current ? stepCopy(focus.journey.current) : null;
  const hasMultiple = (data?.caseCount || 0) > 1;

  return (
    <section className="recovery-dashboard">
      <header className="dash-header">
        <h1>Recovery Dashboard</h1>
        {canViewCases && view.state === 'ready' && focus && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={refresh} disabled={loading}>
            <RefreshCw size={14} aria-hidden /> {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        )}
      </header>

      {!canViewCases && (
        <div className="modern-card guest-dashboard-notice">
          <p className="card-subheading">Your guest session is starting. You can view saved cases here once it’s ready.</p>
          <div className="dash-inline-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onStartCase}>
              Start new case <ArrowRight size={15} />
            </button>
          </div>
        </div>
      )}

      {canViewCases && view.state === 'loading' && (
        <div role="status" className="dash-skeleton" aria-label="Loading your recovery overview">
          <span className="dash-skel dash-skel-tall" />
          <div className="dash-skel-row">{[0, 1].map((i) => <span key={i} className="dash-skel" />)}</div>
        </div>
      )}

      {canViewCases && view.state === 'error' && (
        <div role="alert" className="modern-card recovery-dashboard-error dash-error">
          <p>The recovery overview could not be loaded.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={refresh}>Try again</button>
        </div>
      )}

      {canViewCases && view.state === 'ready' && (
        <>
          {view.refreshError && (
            <div role="alert" className="modern-card recovery-dashboard-error dash-error">
              The latest updates could not be loaded. The information shown may be out of date.
            </div>
          )}

          {!focus && (
            <section className="modern-card dash-welcome" aria-labelledby="dash-welcome-title">
              <div className="dash-welcome-intro">
                <p className="dash-welcome-eyebrow">A step-by-step way forward</p>
                <h2 id="dash-welcome-title">Let&apos;s get you started.</h2>
                <p className="dash-welcome-description">
                  Start with what happened. Alalai can help you assess damage, explore programs that may fit,
                  and organize your next steps.
                </p>
              </div>

              <ol className="dash-welcome-steps" aria-label="Your recovery journey">
                <li className="dash-welcome-step">
                  <span className="dash-welcome-step-number" aria-hidden="true">1</span>
                  <div className="dash-welcome-step-copy">
                    <h3>Assess the damage</h3>
                    <p>Describe what happened and document your losses.</p>
                  </div>
                </li>
                <li className="dash-welcome-step">
                  <span className="dash-welcome-step-number" aria-hidden="true">2</span>
                  <div className="dash-welcome-step-copy">
                    <h3>See matching aid programs</h3>
                    <p>Explore programs that may fit your situation.</p>
                  </div>
                </li>
                <li className="dash-welcome-step">
                  <span className="dash-welcome-step-number" aria-hidden="true">3</span>
                  <div className="dash-welcome-step-copy">
                    <h3>Apply and track what you receive</h3>
                    <p>Prepare applications and keep track of support.</p>
                  </div>
                </li>
              </ol>

              <p className="dash-welcome-disclaimer">
                <Info size={18} aria-hidden="true" />
                <span>Agencies make all assistance decisions. Alalai is not affiliated with any government agency.</span>
              </p>

              <div className="dash-welcome-actions">
                <button type="button" className="btn btn-primary dash-welcome-primary" onClick={onStartCase}>
                  <PlusCircle size={18} aria-hidden="true" /> Start damage assessment
                </button>
                <button type="button" className="btn btn-secondary dash-welcome-secondary" onClick={onOpenLogin}>
                  Sign In
                </button>
                <button type="button" className="dash-welcome-browse" onClick={onOpenAidOptions}>
                  Browse aid options <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>

              <p className="dash-welcome-reassurance">
                About 5 minutes <span aria-hidden="true">·</span> No account needed to begin
                <span aria-hidden="true">·</span> Your answers are submitted when you run the assessment.
              </p>

              <p className="dash-welcome-dashboard-summary">
                After your assessment, you&apos;ll see a damage summary, repair cost estimate, matched aid programs,
                a documents checklist, and key deadlines.
              </p>
            </section>
          )}

          {focus && (
            <>
              <section className={`modern-card dash-hero sev-${severity}`} aria-label="Your recovery case">
                {hasMultiple && (
                  <div className="dash-switch" role="group" aria-label="Choose which case to show">
                    {data.cases.map((item) => (
                      <button
                        type="button"
                        key={item.case_id}
                        className={`dash-chip${item.case_id === recoveryCase.case_id ? ' is-active' : ''}`}
                        aria-pressed={item.case_id === recoveryCase.case_id}
                        onClick={() => setFocusId(item.case_id)}
                      >
                        {getCaseTitle(item)}
                      </button>
                    ))}
                  </div>
                )}

                <div className="dash-hero-top">
                  <div className="dash-hero-info">
                    <div className="dash-hero-title">
                      <h2>{getCaseTitle(recoveryCase)}</h2>
                      <span className={`badge badge-${severity === 'unknown' ? 'agency' : severity}`}>
                        {SEVERITY_LABEL[severity]}
                      </span>
                    </div>
                    {describeCase(recoveryCase) && <p className="dash-hero-summary">{describeCase(recoveryCase)}</p>}
                  </div>
                  <div className="dash-hero-side">
                    {costRange(recoveryCase) && (
                      <div className="dash-hero-cost">
                        <span>Estimated damage</span>
                        <strong>{costRange(recoveryCase)}</strong>
                      </div>
                    )}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenCases(recoveryCase.case_id)}>
                      Open case details <ChevronRight size={14} aria-hidden />
                    </button>
                  </div>
                </div>

                <div className="dash-progress" aria-label={`Recovery progress: ${focus.journey.completed} of ${focus.journey.total} steps`}>
                  <div className="dash-progress-bar"><span style={{ width: `${focus.journey.percent}%` }} /></div>
                </div>

                <ol className="dash-steps">
                  {focus.journey.steps.map((step, index) => {
                    const copy = stepCopy(step.key);
                    const state = step.done ? 'done' : step.key === focus.journey.current ? 'current' : 'todo';
                    return (
                      <li key={step.key} className={`dash-step is-${state}`}>
                        <button type="button" onClick={copy.onClick} aria-current={state === 'current' ? 'step' : undefined}>
                          <span className="dash-step-dot" aria-hidden>
                            {step.done ? <Check size={14} /> : index + 1}
                          </span>
                          <span className="dash-step-text">
                            <strong>{copy.title}</strong>
                            <span>{copy.detail}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>

                {nextStep ? (
                  <div className="dash-next">
                    <div className="dash-next-body">
                      <span className="dash-next-eyebrow">Next step</span>
                      <strong>{nextStep.next.charAt(0).toUpperCase() + nextStep.next.slice(1)}</strong>
                    </div>
                    <button type="button" className="btn btn-primary btn-sm" onClick={nextStep.onClick}>
                      {nextStep.cta} <ArrowRight size={15} aria-hidden />
                    </button>
                  </div>
                ) : (
                  <div className="dash-next is-done">
                    <span className="dash-next-icon" aria-hidden><Check size={20} /></span>
                    <div className="dash-next-body">
                      <span className="dash-next-eyebrow">All done</span>
                      <strong>All steps complete</strong>
                      <p>Keep your aid ledger up to date as more help arrives.</p>
                    </div>
                  </div>
                )}
              </section>

              <div className="dash-main">
                <div className="dash-col">
                  <Panel
                    title={focus.programs.length ? `Matched aid programs (${focus.programs.length})` : 'Matched aid programs'}
                    icon={Search}
                    className="dash-programs"
                    panelRef={programsRef}
                    action={focus.programs.length > 0 && (
                      <button type="button" className="dash-link" onClick={onOpenAidOptions}>
                        Browse catalog <ChevronRight size={14} aria-hidden />
                      </button>
                    )}
                  >
                    {focus.programs.length === 0 ? (
                      <p className="dash-empty-line">No programs matched yet. Browse the catalog to see what you may qualify for.</p>
                    ) : (
                      <ProgramListBoundary><div className="recovery-case-recommendations dash-programs-scroll" role="region" aria-label="Matched aid programs, scrollable" tabIndex={0}>
                        {focus.programs.map((program, index) => {
                          const key = program.id || program.program_id || `${program.title || 'program'}-${index}`;
                          return (
                            <ProgramRow
                              key={key}
                              program={program}
                              onOpenDetails={setDetailsProgram}
                              existingApplication={findApplicationForProgram(data.applications, recoveryCase.case_id, program)}
                              onApply={(selected) => onApplyToProgram(recoveryCase, selected)}
                              onOpenApplication={onOpenApplication}
                            />
                          );
                        })}
                      </div></ProgramListBoundary>
                    )}
                  </Panel>
                </div>

                <div className="dash-col">
                  <Panel
                    title="Applications"
                    icon={FileText}
                    action={focus.journey.linkedApplications.length > 0 && (
                      <button type="button" className="dash-link" onClick={onOpenSaved}>
                        View all <ChevronRight size={14} aria-hidden />
                      </button>
                    )}
                  >
                    {focus.journey.linkedApplications.length === 0 ? (
                      <div className="dash-empty">
                        <p>No applications for this case yet.</p>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onPrepareApplication(recoveryCase)}>
                          Prepare application
                        </button>
                      </div>
                    ) : (
                      <ul className="dash-rows dash-rows-scroll">
                        {focus.journey.linkedApplications.map((application) => (
                          <li key={application.id}>
                            <button type="button" className="dash-row" onClick={() => onOpenApplication(application)}>
                              <span className="dash-row-main">
                                <strong>{getApplicationTitle(application)}</strong>
                                <span>{getApplicationProgram(application) || 'Saved application'}</span>
                              </span>
                              {(() => {
                                const tag = getApplicationCompletionTag(application);
                                return <span className={`badge badge-${tag.tone}`}>{tag.label}</span>;
                              })()}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Panel>
                  <Panel
                    title="Aid received"
                    icon={HandCoins}
                    action={(
                      <button type="button" className="dash-link" onClick={() => onOpenAidLedger(recoveryCase.case_id)}>
                        Open ledger <ChevronRight size={14} aria-hidden />
                      </button>
                    )}
                  >
                    {focus.aidRecords.length === 0 ? (
                      <div className="dash-empty">
                        <p>Nothing recorded yet. Log cash or goods as they arrive.</p>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenAidLedger(recoveryCase.case_id)}>
                          Add an entry
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="dash-aid-totals">
                          <div><span>Cash</span><strong>{peso(focus.aid.cash, { compact: true })}</strong></div>
                          <div>
                            <span>In-kind ({focus.aid.inKindCount})</span>
                            <strong>{focus.aid.inKindValue ? `≈ ${peso(focus.aid.inKindValue, { compact: true })}` : '—'}</strong>
                          </div>
                        </div>
                        <ul className="dash-rows">
                          {focus.aidRecords.slice(0, 3).map((record) => (
                            <li key={record.aid_id}>
                              <div className="dash-row is-static">
                                <span className={`aid-ledger-record-icon ${record.aid_type === 'CASH' ? 'is-cash' : 'is-kind'}`}>
                                  {record.aid_type === 'CASH' ? <Wallet size={16} aria-hidden /> : <Package size={16} aria-hidden />}
                                </span>
                                <span className="dash-row-main">
                                  <strong>{record.source || record.assistance_description || 'Assistance'}</strong>
                                  <span>{[dateLabel(record.received_on), record.aid_type === 'IN_KIND' && record.assistance_description].filter(Boolean).join(' · ')}</span>
                                </span>
                                <span className="dash-amount">
                                  {record.aid_type === 'CASH'
                                    ? peso(record.amount_php)
                                    : record.estimated_value_php != null && record.estimated_value_php !== ''
                                      ? `≈ ${peso(record.estimated_value_php)}`
                                      : '—'}
                                </span>
                              </div>
                            </li>
                          ))}
                        </ul>
                        {focus.aidRecords.length > 3 && <p className="dash-footnote">+{focus.aidRecords.length - 3} more in the ledger</p>}
                      </>
                    )}
                  </Panel>

                </div>
              </div>
            </>
          )}
        </>
      )}

      {detailsProgram && focus && (() => {
        const existing = findApplicationForProgram(data.applications, focus.recoveryCase.case_id, detailsProgram);
        return (
          <ProgramDetailsDialog
            program={detailsProgram}
            onClose={closeDetails}
            chooseLabel={existing ? 'Open application' : 'Apply for this program'}
            onChoose={() => {
              closeDetails();
              if (existing) onOpenApplication(existing);
              else onApplyToProgram(focus.recoveryCase, detailsProgram);
            }}
          />
        );
      })()}
    </section>
  );
}
