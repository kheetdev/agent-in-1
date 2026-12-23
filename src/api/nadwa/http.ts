// One way to call the API from the app.
//
// Every call goes to the base declared in ./config, carries the bearer token when there is
// one, and only sends credentials when the API is same-origin (the API answers CORS without
// Access-Control-Allow-Credentials, so a credentialed cross-origin request is refused).
import { API } from './config';

const TOKEN_KEY = 'nadwa-token';

export function getStoredToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}

export function apiFetch(path: string, init: RequestInit = {}) {
  const token = getStoredToken();
  const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) };
  if (token) headers.authorization = `Bearer ${token}`;
  return fetch(`${API}${path}`, {
    ...init,
    credentials: API ? 'omit' : 'include',
    headers,
  });
}
