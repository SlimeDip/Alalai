import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  FileText,
  FolderOpen,
  HandCoins,
  PlusCircle,
  Search,
  Printer
} from 'lucide-react';
import { fetchAccountApplications } from '../utils/applicationStorage';
import { fetchAidLedger } from '../utils/aidApi';
import { fetchOwnedRecoveryCases } from '../utils/assessmentApi';
import {
  getRecoveryDashboardNextActions,
  getRecoveryDashboardView,
  summarizeRecoveryDashboard
} from '../utils/recoveryDashboard';
import { getCaseTitle } from '../utils/caseNames';
import { getCaseLocation } from '../utils/recoveryCaseWorkspace';

const ACTION_LABELS = {
  'start-case': 'Start a new recovery case',
  'prepare-application': 'Prepare an application',
  'review-application': 'Review saved application'
};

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

  useEffect(() => {
    if (!isAccountUser) {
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
          fetchAccountApplications(),
          fetchAidLedger()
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
  }, [isAccountUser, refreshVersion]);

  const view = getRecoveryDashboardView({ loading, error, data });

  return (
    <section className="recovery-dashboard">
      <header className="dash-header">
        <h1>{"Recovery Dashboard"}</h1>
        {!isAccountUser && (
          <button type="button" className="btn btn-primary" onClick={onOpenLogin}>
            {"Sign In"} <ArrowRight size={16} />
          </button>
        )}
      </header>

      {!isAccountUser && (
        <div className="modern-card guest-dashboard-notice">
          <p className="card-subheading">{"Sign in to see your saved cases. Guest assessments can't be viewed here."}</p>
          <button type="button" className="btn btn-secondary" onClick={onStartCase}>
            {"Start New Case"} <ArrowRight size={15} />
          </button>
        </div>
      )}

      {isAccountUser && view.state === 'loading' && (
        <div role="status" className="modern-card">{"Loading your recovery overview…"}</div>
      )}
      {isAccountUser && view.state === 'error' && (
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

      {isAccountUser && view.state === 'ready' && (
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
                    <strong>{getCaseTitle(recoveryCase)}</strong>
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
          <button type="button" className="dash-quick" onClick={isAccountUser ? onOpenSaved : onOpenLogin}>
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
