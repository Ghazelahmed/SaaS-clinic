/**
 * Browser-side staff session. Signs in with Supabase Auth (email + password),
 * keeps the tokens in sessionStorage for this tab, and refreshes them when needed.
 * Every staff API call goes through staffFetch so the access token is attached.
 */

type Session = { access_token: string; refresh_token: string; expires_at: number };

const KEY = 'staffSession';

function env() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new Error('Supabase env vars are missing');
  return { url, anon };
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function toSession(j: { access_token: string; refresh_token: string; expires_at?: number; expires_in?: number }): Session {
  return {
    access_token: j.access_token,
    refresh_token: j.refresh_token,
    expires_at: j.expires_at ?? nowSec() + (j.expires_in ?? 3600),
  };
}

export function readSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

function saveSession(s: Session) {
  sessionStorage.setItem(KEY, JSON.stringify(s));
}

export function signOut() {
  sessionStorage.removeItem(KEY);
}

export async function signIn(email: string, password: string): Promise<void> {
  const { url, anon } = env();
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error('Wrong email or password');
  saveSession(toSession(await res.json()));
}

async function refresh(s: Session): Promise<Session | null> {
  const { url, anon } = env();
  const res = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST',
    headers: { apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: s.refresh_token }),
  });
  if (!res.ok) return null;
  const next = toSession(await res.json());
  saveSession(next);
  return next;
}

/** fetch() with the staff access token. Refreshes once on expiry or 401. Throws 'signed_out' when no session is left. */
export async function staffFetch(input: string, init: RequestInit = {}): Promise<Response> {
  let s = readSession();
  if (!s) throw new Error('signed_out');
  if (s.expires_at - 60 <= nowSec()) {
    s = await refresh(s);
    if (!s) { signOut(); throw new Error('signed_out'); }
  }
  const send = (token: string) =>
    fetch(input, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } });

  let res = await send(s.access_token);
  if (res.status === 401) {
    const next = await refresh(s);
    if (!next) { signOut(); throw new Error('signed_out'); }
    res = await send(next.access_token);
    if (res.status === 401) { signOut(); throw new Error('signed_out'); }
  }
  return res;
}
