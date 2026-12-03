import { auth } from '../firebase.js';

export async function apiFetch(url, options = {}) {
  const headers = new Headers(options.headers || {});
  const user = auth?.currentUser;
  if (user) {
    headers.set('Authorization', `Bearer ${await user.getIdToken()}`);
  }
  return fetch(url, { ...options, headers });
}
