import { apiFetch } from './apiFetch.js';

export async function runDamageAssessment(formPayload) {
  const body = new FormData();

  Object.entries(formPayload).forEach(([key, value]) => {
    if (key !== 'damageImage' && value !== undefined && value !== null) {
      body.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
    }
  });

  if (formPayload.damageImage) {
    body.append('damageImage', formPayload.damageImage);
  }

  let response;
  try {
    response = await apiFetch('/api/assessments', {
      method: 'POST',
      body
    });
  } catch (error) {
    const unavailable = new Error('The damage assessment service is unavailable.');
    unavailable.code = 'AI_UNAVAILABLE';
    unavailable.cause = error;
    throw unavailable;
  }

  const payload = await response.json().catch(() => ({}));
  if (response.ok && payload.success) {
    return payload.data;
  }

  const error = new Error(payload.error || 'The damage assessment could not be completed.');
  error.code = payload.code || 'ASSESSMENT_FAILED';
  error.firebaseCode = payload.firebaseCode;
  error.stage = payload.stage;
  error.diagnosticCode = payload.diagnosticCode;
  error.isRelevanceError = error.code === 'IRRELEVANT_IMAGE';
  throw error;
}

export async function fetchOwnedRecoveryCases() {
  const cases = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages) {
    const response = await apiFetch(`/api/assessments?limit=100&page=${page}`);
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      throw new Error(result.error || 'Unable to load recovery cases.');
    }
    cases.push(...(result.data || []));
    totalPages = result.pagination?.totalPages || 1;
    page += 1;
  }
  return cases;
}

export async function fetchAssessmentDraft() {
  const response = await apiFetch('/api/assessment-drafts/current');
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) {
    throw new Error(result.error || 'Unable to load your assessment draft.');
  }
  return result.data;
}

export async function saveAssessmentDraft(draft) {
  const response = await apiFetch('/api/assessment-drafts/current', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(draft)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) {
    const error = new Error(result.error || 'Unable to save your assessment draft.');
    error.code = result.code;
    error.firebaseCode = result.firebaseCode;
    throw error;
  }
  return result.data;
}

export async function uploadAssessmentDraftImage(file) {
  const body = new FormData();
  body.append('damageImage', file);
  const response = await apiFetch('/api/assessment-drafts/current/image', {
    method: 'POST',
    body
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) {
    throw new Error(result.error || 'Unable to save your draft photo.');
  }
  return result.data;
}

export async function fetchAssessmentDraftImage() {
  const response = await apiFetch('/api/assessment-drafts/current/image');
  if (response.status === 404) return null;
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || 'Unable to load your draft photo.');
  }
  return response.blob();
}

export async function deleteAssessmentDraftImage() {
  await caseRequest('/api/assessment-drafts/current/image', { method: 'DELETE' });
}

export async function deleteAssessmentDraft() {
  await caseRequest('/api/assessment-drafts/current', { method: 'DELETE' });
}

async function caseRequest(path, options = {}) {
  const response = await apiFetch(path, {
    ...options,
    headers: {
      ...options.headers
    }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) {
    throw new Error(result.error || 'Unable to complete the request for this recovery case.');
  }
  return result;
}

// What deleting a case would permanently remove, so the user can be warned first.
export async function fetchCaseDeletionImpact(caseId) {
  const result = await caseRequest(`/api/assessments/${encodeURIComponent(caseId)}/delete-impact`);
  return result.data;
}

export async function deleteRecoveryCase(caseId) {
  await caseRequest(`/api/assessments/${encodeURIComponent(caseId)}`, {
    method: 'DELETE'
  });
}

export async function renameRecoveryCase(caseId, name) {
  const result = await caseRequest(`/api/assessments/${encodeURIComponent(caseId)}/name`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name })
  });
  return result.data;
}

export async function fetchRecoveryCaseImage(caseId) {
  const response = await apiFetch(`/api/assessments/${encodeURIComponent(caseId)}/image`);
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || 'Unable to load the case image.');
  }
  return response.blob();
}
