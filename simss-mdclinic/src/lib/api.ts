const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? 'http://127.0.0.1:3001';

const KEY_ACCESS = 'medclinic.access';
const KEY_REFRESH = 'medclinic.refresh';

export const tokens = {
  get access() { return typeof window === 'undefined' ? null : localStorage.getItem(KEY_ACCESS); },
  get refresh() { return typeof window === 'undefined' ? null : localStorage.getItem(KEY_REFRESH); },
  set(access: string, refresh: string) {
    localStorage.setItem(KEY_ACCESS, access);
    localStorage.setItem(KEY_REFRESH, refresh);
  },
  clear() {
    localStorage.removeItem(KEY_ACCESS);
    localStorage.removeItem(KEY_REFRESH);
  },
};

export class ApiError extends Error {
  constructor(public status: number, public code: string, public payload?: unknown) {
    super(code);
  }
}

async function raw(path: string, init: RequestInit = {}, token?: string | null) {
  const headers = new Headers(init.headers);
  if (!(typeof FormData !== 'undefined' && init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) headers.set('Authorization', `Bearer ${token}`);
  return fetch(`${API_BASE}${path}`, { ...init, headers });
}

/** Swap a refresh token for a new pair. Used on 401 and on page load. */
export async function refreshSession(): Promise<boolean> {
  const rt = tokens.refresh;
  if (!rt) return false;
  const res = await raw('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refreshToken: rt }),
  });
  if (!res.ok) { tokens.clear(); return false; }
  const data = await res.json();
  tokens.set(data.accessToken, data.refreshToken);
  return true;
}

/** Authenticated fetch. On 401 it refreshes once and replays the request. */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res = await raw(path, init, tokens.access);

  if (res.status === 401 && tokens.refresh) {
    const ok = await refreshSession();
    if (!ok) throw new ApiError(401, 'SESSION_EXPIRED');
    res = await raw(path, init, tokens.access);
  }

  const text = await res.text();
  const body = text ? JSON.parse(text) : null;

  if (!res.ok) {
    throw new ApiError(res.status, body?.error ?? 'REQUEST_FAILED', body);
  }
  return body as T;
}
