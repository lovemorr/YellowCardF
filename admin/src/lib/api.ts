const API_BASE = process.env.NEXT_PUBLIC_API_URL || '';

export interface PolicySummaryItem {
  id: number;
  yellow_card_number: string;
  customer_name: string;
  valid_from: string;
  valid_upto: string;
  created_at?: string;
}

export interface DashboardSummary {
  total: number;
  prefixes: { name: string; count: number }[];
  recent: PolicySummaryItem[];
}

export interface PolicyListItem {
  id: number;
  yellow_card_number: string;
  customer_name: string;
  vehicle_reg_number: string;
  valid_from: string;
  valid_upto: string;
}

export interface PaginatedPoliciesResponse {
  items: PolicyListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface QrExportPolicy {
  id: number;
  yellow_card_number: string;
}

export interface PolicyDetail extends Record<string, string> {
  yellow_card_number: string;
  policy_number: string;
  pic_name: string;
  customer_name: string;
  issued_on: string;
  issued_timestamp: string;
  valid_from: string;
  valid_upto: string;
  vehicle_make: string;
  vehicle_reg_number: string;
  vehicle_color: string;
  vehicle_engine_number: string;
  vehicle_chassis_number: string;
  no_of_seats: string;
  countries_covered: string;
  issuing_nb_contact: string;
  secretariat_contact: string;
}

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const AUTH_CACHE_TTL_MS = 60_000;
const DATA_CACHE_TTL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 12_000;
const AUTH_STORAGE_KEY = 'eyc_auth_cache';
const DATA_STORAGE_PREFIX = 'eyc_data_';

let authCache: CacheEntry<{ user: { id: number; username: string } }> | null = null;
let authInFlight: Promise<{ user: { id: number; username: string } }> | null = null;

const dataCache = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();

function readSessionCache<T>(storageKey: string): CacheEntry<T> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (!parsed || typeof parsed.expiresAt !== 'number' || Date.now() > parsed.expiresAt) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeSessionCache<T>(storageKey: string, entry: CacheEntry<T>) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(entry));
  } catch {
    // Ignore quota or private mode storage restrictions
  }
}

function clearSessionDataCaches() {
  if (typeof window === 'undefined') return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(DATA_STORAGE_PREFIX)) toRemove.push(k);
    }
    toRemove.forEach((k) => window.sessionStorage.removeItem(k));
  } catch {
    // Ignore
  }
}

export function invalidatePolicyCaches() {
  dataCache.clear();
  inFlightRequests.clear();
  clearSessionDataCaches();
}

export function invalidateAuthCache() {
  authCache = null;
  authInFlight = null;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
}

function getCached<T>(key: string): T | null {
  const entry = dataCache.get(key);
  if (entry) {
    if (Date.now() <= entry.expiresAt) return entry.data as T;
    dataCache.delete(key);
  }
  const stored = readSessionCache<T>(`${DATA_STORAGE_PREFIX}${key}`);
  if (stored) {
    dataCache.set(key, stored);
    return stored.data;
  }
  return null;
}

function setCached<T>(key: string, data: T, ttlMs = DATA_CACHE_TTL_MS) {
  const entry = { data, expiresAt: Date.now() + ttlMs };
  dataCache.set(key, entry);
  writeSessionCache(`${DATA_STORAGE_PREFIX}${key}`, entry);
}

async function fetchWithTimeout(url: string, options?: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const externalSignal = options?.signal;

  if (externalSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...options?.headers,
      },
    });
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function fetchApi(endpoint: string, options?: RequestInit) {
  const method = (options?.method || 'GET').toUpperCase();
  const url = `${API_BASE}${endpoint}`;
  const maxAttempts = method === 'GET' ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchWithTimeout(url, options);
      if (res.status === 401) {
        invalidateAuthCache();
      }
      if (attempt < maxAttempts && res.status >= 502 && res.status <= 504) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      return res;
    } catch (err) {
      if (options?.signal?.aborted) throw err;
      if (attempt >= maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  throw new Error('Request failed');
}

async function fetchJsonCached<T>(key: string, endpoint: string, ttlMs = DATA_CACHE_TTL_MS): Promise<T> {
  const cached = getCached<T>(key);
  if (cached !== null) return cached;

  const existing = inFlightRequests.get(key);
  if (existing) return existing as Promise<T>;

  const request = (async () => {
    const res = await fetchApi(endpoint);
    if (!res.ok) {
      throw new Error(`Request failed (${res.status})`);
    }
    const data = (await res.json()) as T;
    setCached(key, data, ttlMs);
    return data;
  })();

  inFlightRequests.set(key, request);
  try {
    return await request;
  } finally {
    inFlightRequests.delete(key);
  }
}

export async function login(username: string, password: string) {
  invalidateAuthCache();
  const res = await fetchApi('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  const data = await res.json();
  if (res.ok && data.success && data.user) {
    const entry = { data: { user: data.user }, expiresAt: Date.now() + AUTH_CACHE_TTL_MS };
    authCache = entry;
    writeSessionCache(AUTH_STORAGE_KEY, entry);
  }
  return data;
}

export async function logout() {
  invalidateAuthCache();
  invalidatePolicyCaches();
  const res = await fetchApi('/api/auth/logout', { method: 'POST' });
  return res.json();
}

export async function getMe() {
  if (authCache && Date.now() < authCache.expiresAt) {
    return authCache.data;
  }
  const stored = readSessionCache<{ user: { id: number; username: string } }>(AUTH_STORAGE_KEY);
  if (stored) {
    authCache = stored;
    return stored.data;
  }
  if (authInFlight) return authInFlight;

  authInFlight = (async () => {
    const res = await fetchApi('/api/auth/me');
    if (!res.ok) throw new Error('Not authenticated');
    const data = await res.json();
    const entry = { data, expiresAt: Date.now() + AUTH_CACHE_TTL_MS };
    authCache = entry;
    writeSessionCache(AUTH_STORAGE_KEY, entry);
    return data;
  })();

  try {
    return await authInFlight;
  } finally {
    authInFlight = null;
  }
}

export async function getDashboardSummary(): Promise<DashboardSummary> {
  return fetchJsonCached<DashboardSummary>('summary', '/api/policies?summary=true');
}

export async function getPoliciesPaginated(
  { page = 1, limit = 25, search = '' }: { page?: number; limit?: number; search?: string } = {},
  signal?: AbortSignal
): Promise<PaginatedPoliciesResponse> {
  const trimmedSearch = search.trim();
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (trimmedSearch) params.set('search', trimmedSearch);

  const key = `list:${params.toString()}`;
  if (!signal) {
    return fetchJsonCached<PaginatedPoliciesResponse>(key, `/api/policies?${params.toString()}`);
  }

  const cached = getCached<PaginatedPoliciesResponse>(key);
  if (cached !== null) return cached;

  const res = await fetchApi(`/api/policies?${params.toString()}`, { signal });
  if (!res.ok) throw new Error('Failed to load policies');
  const data = (await res.json()) as PaginatedPoliciesResponse;
  setCached(key, data);
  return data;
}

export async function getPoliciesForExport(): Promise<QrExportPolicy[]> {
  return fetchJsonCached<QrExportPolicy[]>('export:qr', '/api/policies?fields=qr');
}

export async function getPolicies(): Promise<PolicyDetail[]> {
  return fetchJsonCached<PolicyDetail[]>('all', '/api/policies');
}

export async function getPolicy(id: number): Promise<PolicyDetail> {
  return fetchJsonCached<PolicyDetail>(`policy:${id}`, `/api/policies/${id}`, 15_000);
}

export async function createPolicy(data: Record<string, string>) {
  const res = await fetchApi('/api/policies', {
    method: 'POST',
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to create policy');
  }
  invalidatePolicyCaches();
  return res.json();
}

export async function updatePolicy(id: number, data: Record<string, string>) {
  const res = await fetchApi(`/api/policies/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to update policy');
  }
  invalidatePolicyCaches();
  return res.json();
}

export async function deletePolicy(id: number) {
  const res = await fetchApi(`/api/policies/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to delete policy');
  }
  invalidatePolicyCaches();
  return res.json();
}

export async function getNBContact(prefix: string, signal?: AbortSignal) {
  const normalized = prefix.trim().toUpperCase();
  const key = `nb:${normalized}`;
  const cached = getCached<{ issuing_nb_contact: string | null }>(key);
  if (cached !== null) return cached;

  const res = await fetchApi(`/api/policies/nb-contact?prefix=${encodeURIComponent(normalized)}`, {
    signal,
  });
  if (!res.ok) throw new Error('Failed to load NB contact');
  const data = await res.json();
  setCached(key, data, 300_000);
  return data;
}
