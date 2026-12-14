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

let authCache: CacheEntry<{ user: { id: number; username: string } }> | null = null;
let authInFlight: Promise<{ user: { id: number; username: string } }> | null = null;

const dataCache = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();

export function invalidatePolicyCaches() {
  dataCache.clear();
  inFlightRequests.clear();
}

export function invalidateAuthCache() {
  authCache = null;
  authInFlight = null;
}

function getCached<T>(key: string): T | null {
  const entry = dataCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    dataCache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setCached<T>(key: string, data: T, ttlMs = DATA_CACHE_TTL_MS) {
  dataCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

export async function fetchApi(endpoint: string, options?: RequestInit) {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  });
  return res;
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
    authCache = { data: { user: data.user }, expiresAt: Date.now() + AUTH_CACHE_TTL_MS };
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
  if (authInFlight) return authInFlight;

  authInFlight = (async () => {
    const res = await fetchApi('/api/auth/me');
    if (!res.ok) throw new Error('Not authenticated');
    const data = await res.json();
    authCache = { data, expiresAt: Date.now() + AUTH_CACHE_TTL_MS };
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
