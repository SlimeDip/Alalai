import { friendlyMessage } from './friendlyError';
import { getCaseNames } from './caseNames';

export const readSavedApplications = () => {
  try {
    const saved = localStorage.getItem('alalai_applications');
    return saved ? JSON.parse(saved) : [];
  } catch {
    return [];
  }
};

export const writeSavedApplications = (applications) => {
  localStorage.setItem('alalai_applications', JSON.stringify(applications));
};

export const saveBrowserApplication = (application) => {
  const id = application.id || `LOCAL-${Date.now().toString(36).toUpperCase()}`;
  const referenceNumber = application.reference_number
    || `AL-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`;
  const savedApplication = {
    ...application,
    id,
    reference_number: referenceNumber,
    saved_at: new Date().toISOString()
  };
  const existing = readSavedApplications().filter((item) => item.id !== id);
  writeSavedApplications([savedApplication, ...existing]);
  return savedApplication;
};

export const APPLICATION_NAME_MAX_LENGTH = 80;

export function normalizeApplicationName(name) {
  return String(name ?? '').trim().slice(0, APPLICATION_NAME_MAX_LENGTH);
}

// Short form of a program name: the text in brackets, e.g. "Emergency Shelter Assistance (ESA)" -> "ESA".
// Without brackets, a leading all-caps word is used ("PCIC Crop Insurance" -> "PCIC"), otherwise the initials.
export function getProgramAcronym(program) {
  const name = String(program ?? '').trim();
  if (!name) return '';
  const bracketed = name.match(/\(([^)]+)\)\s*$/);
  if (bracketed && bracketed[1].trim()) return bracketed[1].trim();
  const words = name.split(/[\s/-]+/).filter(Boolean);
  if (/^[A-Z]{2,}$/.test(words[0])) return words[0];
  const skip = new Set(['of', 'for', 'and', 'the', 'to', 'in', 'on', 'a', 'an']);
  const initials = words
    .filter((word) => !skip.has(word.toLowerCase()))
    .map((word) => word[0].toUpperCase())
    .join('');
  return initials || name;
}

// Name of the recovery case an application belongs to: the custom case name if one was set, else the disaster type.
function getApplicationCaseName(application) {
  const names = getCaseNames();
  return String(names[application?.case_id] || application?.disaster_type || '').trim();
}

// A saved application is shown by its custom name when it has one, otherwise as
// "{Recovery case name} - {Program acronym} Application".
export function getApplicationTitle(application) {
  const custom = normalizeApplicationName(application?.application_name);
  if (custom) return custom;
  const acronym = getProgramAcronym(getApplicationProgram(application));
  if (acronym) {
    const caseName = getApplicationCaseName(application);
    return normalizeApplicationName(caseName ? `${caseName} - ${acronym} Application` : `${acronym} Application`);
  }
  return application?.reference_number || 'Untitled application';
}

// The aid program an application is for (applications are filed for one program).
export function getApplicationProgram(application) {
  const programs = Array.isArray(application?.applied_subsidies)
    ? application.applied_subsidies
    : [];
  return programs.find((program) => typeof program === 'string' && program.trim()) || '';
}

export function renameBrowserApplication(id, name) {
  const applicationName = normalizeApplicationName(name);
  const next = readSavedApplications().map((application) => {
    if (application.id !== id) return application;
    const { application_name: _previous, ...rest } = application;
    return applicationName ? { ...rest, application_name: applicationName } : rest;
  });
  writeSavedApplications(next);
  return next;
}

async function request(path, { csrfToken, ...options } = {}) {
  const response = await fetch(path, {
    credentials: 'include',
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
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
    throw new Error(friendlyMessage(result.error, 'Unable to access saved applications.'));
  }
  return result;
}

export async function fetchAccountApplications() {
  const applications = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages) {
    const result = await request(`/api/applications?limit=100&page=${page}`);
    applications.push(...result.data);
    totalPages = result.pagination.totalPages;
    page += 1;
  }
  return applications;
}

export async function saveAccountApplication(application, csrfToken) {
  const existingId = application.id?.startsWith('APP-') ? application.id : null;
  const result = await request(
    existingId ? `/api/applications/${encodeURIComponent(existingId)}` : '/api/applications',
    {
      method: existingId ? 'PUT' : 'POST',
      csrfToken,
      body: JSON.stringify(application)
    }
  );
  return result.data;
}

export async function deleteAccountApplication(id, csrfToken) {
  await request(`/api/applications/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    csrfToken
  });
}

export async function renameAccountApplication(id, name, csrfToken) {
  const result = await request(`/api/applications/${encodeURIComponent(id)}/name`, {
    method: 'PATCH',
    csrfToken,
    body: JSON.stringify({ name: normalizeApplicationName(name) })
  });
  return result.data;
}

export function removeBrowserApplication(id) {
  const next = readSavedApplications().filter((application) => application.id !== id);
  writeSavedApplications(next);
  return next;
}

let migrationInFlight = null;

// Moves browser-only records into the signed-in account. A record is removed from the browser
// only after the server has saved it; records the server rejects (for example, ones with no
// aid program) stay in the browser so nothing is lost.
export function migrateBrowserApplications(csrfToken) {
  if (migrationInFlight) return migrationInFlight;

  migrationInFlight = (async () => {
    const outcome = { migrated: 0, failed: 0 };
    for (const record of readSavedApplications()) {
      const { id, reference_number: _reference, saved_at: _savedAt, application_name: name, ...payload } = record;
      try {
        const saved = await saveAccountApplication(payload, csrfToken);
        if (name) {
          await renameAccountApplication(saved.id, name, csrfToken).catch(() => {});
        }
        removeBrowserApplication(id);
        outcome.migrated += 1;
      } catch {
        outcome.failed += 1;
      }
    }
    return outcome;
  })().finally(() => { migrationInFlight = null; });

  return migrationInFlight;
}
