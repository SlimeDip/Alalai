import { apiFetch } from './apiFetch.js';
import { friendlyMessage } from './friendlyError.js';

async function request(path, options = {}) {
  const response = await apiFetch(path, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers
    }
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error('The server returned an invalid response.');
  }
  if (!response.ok || !result.success) {
    throw new Error(friendlyMessage(result.error, 'Unable to access the aid ledger.'));
  }
  return result;
}

export async function fetchAidLedger(caseId = '') {
  const query = caseId ? `?case_id=${encodeURIComponent(caseId)}` : '';
  return request(`/api/aid${query}`);
}

export async function createAidRecord(record) {
  return (await request('/api/aid', {
    method: 'POST',
    body: JSON.stringify(record)
  })).data;
}

export async function updateAidRecord(id, record) {
  return (await request(`/api/aid/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(record)
  })).data;
}

export async function deleteAidRecord(id) {
  await request(`/api/aid/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
