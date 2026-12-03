function caseRecency(item) {
  const value = item.created_at || item.incident_date;
  const dateValue = value == null ? '' : String(value);
  const timestamp = dateValue
    ? new Date(dateValue.includes(' ') ? `${dateValue.replace(' ', 'T')}Z` : dateValue).getTime()
    : 0;
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function numericValue(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function getRecoveryDashboardView({ loading, error, data }) {
  if (loading && !data) return { state: 'loading' };
  if (error && !data) return { state: 'error' };
  if (!data) return { state: 'empty' };
  return { state: 'ready', data, refreshError: error || '' };
}

function severityOf(recoveryCase) {
  const value = String(recoveryCase?.severity_level ?? '').trim().toLowerCase();
  if (value === 'catastrophic' || value === 'severe') return 'severe';
  if (value === 'moderate') return 'moderate';
  if (value === 'low') return 'low';
  return 'unknown';
}

export function summarizeRecoveryDashboard({
  cases = [],
  applications = [],
  aidSummary = {},
  aidRecords = []
}) {
  const recentCases = [...cases].sort((a, b) => caseRecency(b) - caseRecency(a));
  const severityCounts = { severe: 0, moderate: 0, low: 0, unknown: 0 };
  let estimatedLossMin = 0;
  let estimatedLossMax = 0;
  let estimatedCases = 0;
  const applicationCounts = {};
  for (const application of applications) {
    if (application.case_id) {
      applicationCounts[application.case_id] = (applicationCounts[application.case_id] || 0) + 1;
    }
  }
  for (const recoveryCase of cases) {
    severityCounts[severityOf(recoveryCase)] += 1;
    const min = numericValue(recoveryCase.estimated_cost_min);
    const max = numericValue(recoveryCase.estimated_cost_max);
    if (min != null || max != null) {
      estimatedCases += 1;
      estimatedLossMin += min ?? max;
      estimatedLossMax += max ?? min;
    }
  }
  const sortedAid = [...(Array.isArray(aidRecords) ? aidRecords : [])]
    .sort((a, b) => String(b.received_on || '').localeCompare(String(a.received_on || '')));
  return {
    cases: recentCases,
    applications,
    aidRecords: sortedAid,
    recentAid: sortedAid.slice(0, 4),
    severityCounts,
    applicationCounts,
    casesWithoutApplication: cases.filter((c) => c.case_id && !applicationCounts[c.case_id]).length,
    estimatedLossMin,
    estimatedLossMax,
    estimatedCases,
    recentApplications: [...applications]
      .sort((a, b) => String(b.updated_at || b.saved_at || b.created_at || '')
        .localeCompare(String(a.updated_at || a.saved_at || a.created_at || '')))
      .slice(0, 4),
    recentCases: recentCases.slice(0, 3),
    caseCount: cases.length,
    applicationCount: applications.length,
    cashTotal: numericValue(aidSummary.cash_total_php),
    inKindCount: numericValue(aidSummary.in_kind_entries),
    inKindEstimatedValue: Number(aidSummary.valued_in_kind_entries) > 0
      ? numericValue(aidSummary.in_kind_estimated_value_php)
      : null
  };
}

export function getRecoveryDashboardNextActions(summary) {
  const actions = [];
  const { cases, applications } = summary;

  if (!cases.length) {
    actions.push({ type: 'start-case' });
  } else {
    const unlinkedCase = cases.find((recoveryCase) => (
      recoveryCase.case_id
      && !applications.some((application) => application.case_id === recoveryCase.case_id)
    ));
    if (unlinkedCase) {
      actions.push({ type: 'prepare-application', recoveryCase: unlinkedCase });
    }

  }

  return actions;
}

// Most people have one case, so the dashboard follows that case through five steps.
export const JOURNEY_STEPS = Object.freeze(['assessed', 'matched', 'application', 'submitted', 'aid']);

export function getCaseAidRecords(aidRecords, caseId) {
  return (Array.isArray(aidRecords) ? aidRecords : [])
    .filter((record) => !record.case_id || record.case_id === caseId);
}

export function summarizeCaseAid(records) {
  let cash = 0;
  let inKindCount = 0;
  let inKindValue = 0;
  for (const record of records) {
    if (record.aid_type === 'CASH') cash += numericValue(record.amount_php) ?? 0;
    else {
      inKindCount += 1;
      inKindValue += numericValue(record.estimated_value_php) ?? 0;
    }
  }
  return { cash, inKindCount, inKindValue };
}

export function getRecoveryJourney({ recoveryCase, applications = [], aidRecords = [], matchedCount = 0 }) {
  const linked = applications.filter((application) => application.case_id === recoveryCase?.case_id);
  const submitted = linked.filter((application) => (
    String(application.status || 'DRAFT').trim().toUpperCase() !== 'DRAFT'
  ));
  const draft = linked.find((application) => (
    String(application.status || 'DRAFT').trim().toUpperCase() === 'DRAFT'
  )) || null;
  const done = {
    assessed: Boolean(recoveryCase),
    matched: matchedCount > 0 || linked.length > 0,
    application: linked.length > 0,
    submitted: submitted.length > 0,
    aid: aidRecords.length > 0
  };
  const steps = JOURNEY_STEPS.map((key) => ({ key, done: done[key] }));
  const current = steps.find((step) => !step.done)?.key || null;
  const completed = steps.filter((step) => step.done).length;
  return {
    steps,
    current,
    completed,
    total: steps.length,
    percent: Math.round((completed / steps.length) * 100),
    linkedApplications: linked,
    draftApplication: draft
  };
}
