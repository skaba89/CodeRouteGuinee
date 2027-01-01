import { ApiError, buildApiError } from './apiError';

function normalizeApiBaseUrl(value: string): string {
  return value.replace(/\/api\/v1\/?$/, '').replace(/\/$/, '');
}

const API_BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL ?? import.meta.env.VITE_API_URL ?? 'http://localhost:8000');
const AUTH_TOKEN_STORAGE_KEY = 'coderoute-auth-token';
const REFRESH_TOKEN_STORAGE_KEY = 'coderoute-refresh-token';

export type AuthToken = {
  access_token: string;
  requires_2fa?: boolean;
  user_id?: string | null;
  refresh_token: string;
  token_type: string;
};

export type AuthUser = {
  id: string;
  email: string;
  full_name: string;
  role: string;
  is_active: boolean;
  center_id?: string | null;
};

export type RegisterPayload = {
  email: string;
  full_name: string;
  password: string;
  role: string;
};

// ── Stockage tokens ────────────────────────────────────────────────────────

export function getAccessToken(): string | null {
  return window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
}

/** Vérifie si le JWT est expiré localement (sans appel réseau). */
export function isTokenExpired(token: string): boolean {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    return payload.exp ? Date.now() >= payload.exp * 1000 : false;
  } catch {
    return true; // token malformé = considéré expiré
  }
}

export function setAccessToken(token: string): void {
  window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
}

export function getRefreshToken(): string | null {
  return window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
}

export function setRefreshToken(token: string): void {
  window.localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, token);
}

export function clearTokens(): void {
  window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
}

export function getAuthHeaders(): HeadersInit {
  const token = getAccessToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// ── Renouvellement automatique ─────────────────────────────────────────────

type RefreshOutcome = 'renewed' | 'rejected' | 'unavailable';

let _refreshPromise: Promise<RefreshOutcome> | null = null;

/** Le serveur a-t-il refusé la session ? Une panne (5xx), une attente (408) ou une limite (429) n'est pas un refus. */
function isRefusal(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/** Vrai seulement si le serveur a répondu et refusé : une coupure réseau ne met pas fin à la session. */
export function isSessionRefused(error: unknown): boolean {
  return error instanceof ApiError && isRefusal(error.status);
}

async function tryRefreshToken(): Promise<RefreshOutcome> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return 'rejected';

  try {
    const response = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });

    if (!response.ok) {
      if (!isRefusal(response.status)) return 'unavailable';
      clearTokens();
      return 'rejected';
    }

    const data: AuthToken = await response.json();
    setAccessToken(data.access_token);
    if (data.refresh_token) setRefreshToken(data.refresh_token);
    return 'renewed';
  } catch {
    return 'unavailable';
  }
}

// Déduplique les appels de refresh simultanés — un seul fetch en parallèle
async function refreshOnce(): Promise<RefreshOutcome> {
  if (_refreshPromise) return _refreshPromise;
  _refreshPromise = tryRefreshToken().finally(() => { _refreshPromise = null; });
  return _refreshPromise;
}

/**
 * Les helpers historiques de api.ts attendent encore `detail` sous forme de
 * chaîne. Les nouveaux endpoints backend utilisent à juste titre des erreurs
 * structurées `{detail: {code, message, ...}}`. Pour les appels authentifiés,
 * on normalise uniquement les réponses en échec afin de préserver le vrai
 * message métier sans modifier le contrat des réponses de succès.
 */
async function normalizeAuthenticatedErrorResponse(response: Response): Promise<Response> {
  if (response.ok) return response;

  const error = await buildApiError(response.clone());
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  headers.set('content-type', 'application/json');

  return new Response(
    JSON.stringify({
      detail: error.message,
      ...(error.code ? { code: error.code } : {}),
      ...(error.validationErrors.length > 0 ? { errors: error.validationErrors } : {}),
    }),
    {
      status: response.status,
      statusText: response.statusText,
      headers,
    },
  );
}

// ── Fetch avec retry automatique sur 401 ──────────────────────────────────

async function fetchWithAuth(input: RequestInfo, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, {
    ...init,
    // Les cookies (dont csrf_token) doivent accompagner la requête : le
    // backend vérifie que le token du header CORRESPOND à celui du cookie
    // (pattern double-submit). Sans cela, les requêtes mutatives sont
    // rejetées en 403.
    credentials: 'include',
    headers: { ...getAuthHeaders(), ...init?.headers },
  });

  if (response.status === 401) {
    const refreshed = await refreshOnce();
    if (refreshed === 'unavailable') {
      throw new ApiError(503, 'Connexion au serveur impossible. Vérifiez le réseau, puis réessayez.');
    }
    if (refreshed === 'renewed') {
      // Renouvellement réussi → rejouer la requête avec le nouveau token
      const retried = await fetch(input, {
        ...init,
        credentials: 'include',
        headers: { ...getAuthHeaders(), ...init?.headers },
      });
      return normalizeAuthenticatedErrorResponse(retried);
    }
    // Refresh échoué → déconnexion automatique
    clearTokens();
    window.dispatchEvent(new CustomEvent('coderoute:session-expired'));
  }

  return normalizeAuthenticatedErrorResponse(response);
}

// ── Helpers JSON ──────────────────────────────────────────────────────────

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    throw await buildApiError(response);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

async function readJsonAuth<T>(response: Response): Promise<T> {
  return readJson<T>(response);
}

// ── Auth endpoints ────────────────────────────────────────────────────────

export async function loginUser(email: string, password: string): Promise<AuthToken> {
  const body = new URLSearchParams();
  body.set('username', email);
  body.set('password', password);

  const token = await readJson<AuthToken>(await fetch(`${API_BASE_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  }));

  if (token.requires_2fa) {
    // Ne pas stocker le token partiel — attendre la vérification 2FA
    return token;
  }

  setAccessToken(token.access_token);
  if (token.refresh_token) setRefreshToken(token.refresh_token);
  return token;
}


/** Vérifie le code 2FA et finalise le login — retourne le token complet. */
export async function verify2FA(userId: string, partialToken: string, code: string): Promise<AuthToken> {
  const r = await fetch(`${API_BASE_URL}/api/v1/auth/2fa/check?user_id=${encodeURIComponent(userId)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${partialToken}`,
    },
    body: JSON.stringify({ code }),
  });
  if (!r.ok) {
    throw await buildApiError(r);
  }
  const data = await r.json();
  // Le backend retourne maintenant les vrais access_token + refresh_token
  const fullToken: AuthToken = {
    access_token:  data.access_token  ?? partialToken, // fallback si ancien backend
    refresh_token: data.refresh_token ?? '',
    token_type:    'bearer',
    requires_2fa:  false,
  };
  setAccessToken(fullToken.access_token);
  if (fullToken.refresh_token) setRefreshToken(fullToken.refresh_token);
  return fullToken;
}

export async function registerUser(payload: RegisterPayload): Promise<AuthUser> {
  return readJson<AuthUser>(await fetch(`${API_BASE_URL}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }));
}

export async function getCurrentUser(): Promise<AuthUser> {
  return readJsonAuth<AuthUser>(await fetchWithAuth(`${API_BASE_URL}/api/v1/auth/me`));
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  // Récupérer le CSRF token avant la requête mutative
  let csrfToken = '';
  try {
    const cookieMatch = document.cookie.split('; ').find(r => r.startsWith('csrf_token='));
    if (cookieMatch) {
      csrfToken = cookieMatch.split('=')[1];
    } else {
      const r = await fetch(`${API_BASE_URL}/api/v1/auth/csrf-token`, { credentials: 'include' });
      if (r.ok) csrfToken = (await r.json()).csrf_token ?? '';
    }
  } catch { /* silencieux */ }

  const response = await fetchWithAuth(`${API_BASE_URL}/api/v1/auth/change-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
    },
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
    }),
  });

  if (!response.ok) {
    throw await buildApiError(response);
  }
}

export function logoutUser(): void {
  clearTokens();
}

export { fetchWithAuth };
