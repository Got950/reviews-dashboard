/** Optional access token kept in sessionStorage for mutation calls (never bundled as NEXT_PUBLIC). */
const STORAGE_KEY = 'azzurro_app_access_token';

export function getClientAccessHeaders(): HeadersInit {
  if (typeof window === 'undefined') return {};
  try {
    const token = sessionStorage.getItem(STORAGE_KEY)?.trim();
    if (!token) return {};
    return { 'x-app-access-token': token };
  } catch {
    return {};
  }
}

export function setClientAccessToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!token) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, token.trim());
  } catch {
    /* ignore */
  }
}
