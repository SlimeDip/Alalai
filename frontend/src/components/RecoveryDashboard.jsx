import { useEffect, useState } from 'react';
import {
  ArrowRight,
  FileText,
  FolderOpen,
  HandCoins,
  PlusCircle,
  Search,
  Printer
} from 'lucide-react';
import { fetchAccountApplications, readSavedApplications } from '../utils/applicationStorage';
import { fetchAidLedger } from '../utils/aidApi';
import { fetchOwnedRecoveryCases } from '../utils/assessmentApi';
import {
  getRecoveryDashboardView,
  summarizeRecoveryDashboard
} from '../utils/recoveryDashboard';
import { getCaseLocation } from '../utils/recoveryCaseWorkspace';

function dateLabel(value) {
  if (!value) return '';
  const dateValue = String(value);
  const date = new Date(dateValue.includes(' ') ? `${dateValue.replace(' ', 'T')}Z` : `${dateValue}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? dateValue
    : date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
}

function peso(value) {
  return `₱${Number(value).toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

function DashboardMetric({ title, children, icon: Icon }) {
  return (
    <article className="modern-card recovery-dashboard-metric">
      <div className="recovery-dashboard-metric-heading">
        <h2>{title}</h2>
        <Icon size={20} color="var(--primary)" aria-hidden />
      </div>
      {children}
    </article>
  );
}

export default function RecoveryDashboard({
  user,
  onStartCase,
  onOpenLogin,
  onOpenCases,
  onPrepareApplication,
  onOpenApplication,
  onOpenAidOptions,
  onOpenSaved,
  onOpenAidLedger}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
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
          isAccountUser ? fetchAidLedger() : Promise.resolve({ summary: {} })
        ]);
        const summary = summarizeRecoveryDashboard({
          cases,
          applications,
          aidSummary: aidResult.summary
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
  }, [canViewCases, isAccountUser, refreshVersion]);

  const view = getRecoveryDashboardView({ loading, error, data });

  return (
    <section className="recovery-dashboard">
      <header className="dash-header">
        <h1>{"Recovery Dashboard"}</h1>
      </header>

      {!canViewCases && (
        <div className="modern-card guest-dashboard-notice">
          <p className="card-subheading">{"Your guest session is starting. You can view saved cases here once it’s ready."}</p>
          <button type="button" className="btn btn-secondary" onClick={onStartCase}>
            {"Start New Case"} <ArrowRight size={15} />
          </button>
        </div>
      )}

      {canViewCases && view.state === 'loading' && (
        <div role="status" className="modern-card">{"Loading your recovery overview…"}</div>
      )}
      {canViewCases && view.state === 'error' && (
        <div role="alert" className="modern-card recovery-dashboard-error">
          <p>{"The recovery overview could not be loaded."}</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setRefreshVersion((version) => version + 1)}
          >
            {"Try again"}
          </button>
        </div>
      )}

      {canViewCases && view.state === 'ready' && (
        <>
          {view.refreshError && (
            <div role="alert" className="modern-card recovery-dashboard-error">
              {"The latest updates could not be loaded. The information shown may be out of date."}
            </div>
          )}
          <div className="recovery-dashboard-grid">
            <DashboardMetric title={"Recovery cases"} icon={FolderOpen}>
              <p className="recovery-dashboard-total">{data.caseCount}</p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenCases()}>
                {"Open recovery cases"}
              </button>
              <div className="recovery-dashboard-recent-list">
                {data.recentCases.map((recoveryCase) => (
                  <button
                    type="button"
                    className="recovery-dashboard-record"
                    key={recoveryCase.case_id}
                    onClick={() => onOpenCases(recoveryCase.case_id)}
                  >
                    <strong>{recoveryCase.custom_name || recoveryCase.disaster_type || 'Disaster type not recorded'}</strong>
                    <span>{getCaseLocation(recoveryCase) || "Location not recorded"}</span>
                    {recoveryCase.incident_date && (
                      <span>{"Incident Date"}: {dateLabel(recoveryCase.incident_date)}</span>
                    )}
                    {recoveryCase.created_at && (
                      <span>{"Created"}: {dateLabel(recoveryCase.created_at)}</span>
                    )}
                  </button>
                ))}
                {data.caseCount === 0 && <p className="card-subheading">{"No saved recovery cases yet"}</p>}
              </div>
            </DashboardMetric>

            <DashboardMetric title={"Saved applications"} icon={FileText}>
              <p className="recovery-dashboard-total">{data.applicationCount}</p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenSaved()}>
                {"View saved applications"}
              </button>
            </DashboardMetric>

            {isAccountUser && (
              <DashboardMetric title={"Assistance recorded as received"} icon={HandCoins}>
                <p className="recovery-dashboard-assistance-label">{"Recorded cash assistance (self-reported)"}</p>
                <p className="recovery-dashboard-total">
                  {data.cashTotal == null ? "Unavailable" : peso(data.cashTotal)}
                </p>
                <p className="recovery-dashboard-assistance-label">
                  {"In-kind entries recorded"}: {data.inKindCount == null ? "Unavailable" : data.inKindCount}
                </p>
                {data.inKindEstimatedValue != null && (
                  <p>{"Estimated in-kind value (self-reported)"}: {peso(data.inKindEstimatedValue)}</p>
                )}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenAidLedger()}>
                  {"Open aid ledger"}
                </button>
              </DashboardMetric>
            )}

          </div>

        </>
      )}
      <section className="modern-card dash-card" aria-labelledby="dash-quick-heading">
        <h2 id="dash-quick-heading" className="dash-card-title">{"Quick actions"}</h2>
        <div className="dash-quick-grid">
          <button type="button" className="dash-quick" onClick={onStartCase}>
            <PlusCircle size={22} aria-hidden /><strong>{"Start new case"}</strong><span>{"Assess damage"}</span>
          </button>
          <button type="button" className="dash-quick" onClick={onOpenAidOptions}>
            <Search size={22} aria-hidden /><strong>{"Find aid"}</strong><span>{"Browse programs"}</span>
          </button>
          <button type="button" className="dash-quick" onClick={onOpenSaved}>
            <Printer size={22} aria-hidden /><strong>{"Applications"}</strong><span>{"Print or review"}</span>
          </button>
          <button type="button" className="dash-quick" onClick={isAccountUser ? () => onOpenAidLedger() : onOpenLogin}>
            <HandCoins size={22} aria-hidden /><strong>{"Aid ledger"}</strong><span>{"Track what you received"}</span>
          </button>
        </div>
      </section>
    </section>
  );
}
