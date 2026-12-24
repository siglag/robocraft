/** The signed-in session token, kept in localStorage (account sessions; dev tokens for samples). */
const KEY = 'friday.token';

/**
 * Where core is. Opened on this computer, core is next door; opened from anywhere else (the
 * tunnel's public address), the page talks to core's public address instead.
 */
const opensLocally =
  typeof location === 'undefined' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
export const API_URL: string =
  import.meta.env.VITE_API_URL ??
  (opensLocally ? undefined : import.meta.env.VITE_PUBLIC_API_URL) ??
  'http://localhost:3000';

export function getToken(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  if (!token) renewed = false;
  try {
    if (token) localStorage.setItem(KEY, token);
    else localStorage.removeItem(KEY);
  } catch {
    // Private mode: the session lasts until reload.
  }
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'x';

export function devToken(business: string, name: string): string {
  const clean = (s: string) => s.replace(/:/g, ' ').trim();
  return `dev:${slug(business)}:${slug(name)}:${clean(name)}:${clean(business)}`;
}

/**
 * Swaps the session for a fresh one on every visit, so people who keep using Friday never have
 * to sign in again. A session that can't be renewed (account removed, expired) signs out.
 */
let renewed = false;

export async function renewSession(refresh: () => Promise<{ token: string }>): Promise<void> {
  if (renewed) return; // once per visit
  renewed = true;
  const token = getToken();
  if (!token?.startsWith('fa1.')) return; // dev tokens don't expire
  try {
    const fresh = (await refresh()).token;
    // Ignore if the user signed out or switched accounts while refresh was in flight.
    if (getToken() !== token) return;
    setToken(fresh);
  } catch (error) {
    if ((error as { status?: number }).status === 401 && getToken() === token) {
      setToken(null);
      window.location.assign('/signin');
    }
  }
}
