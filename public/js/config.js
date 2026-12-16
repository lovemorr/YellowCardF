// API Configuration
// Use same-origin /api when hosted on Vercel (yc.comesa.cc, lucaselmo.vercel.app) or local backend;
// fallback to lucaselmo.vercel.app only when opened via file:// or standalone static dev ports
const isStandaloneStatic =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'file:' ||
    ['5500', '5501', '8080'].includes(window.location.port));

const API_BASE_URL = isStandaloneStatic ? 'https://lucaselmo.vercel.app' : '';

window.API_CONFIG = {
  baseUrl: API_BASE_URL,
  endpoints: {
    policies: `${API_BASE_URL}/api/policies`,
    verify: `${API_BASE_URL}/api/policies/verify`,
    check: `${API_BASE_URL}/api/policies/check`,
    login: `${API_BASE_URL}/api/auth/login`,
    logout: `${API_BASE_URL}/api/auth/logout`,
    me: `${API_BASE_URL}/api/auth/me`
  }
};

window.fetchWithRetry = async function fetchWithRetry(url, options = {}, timeoutMs = 10000, maxAttempts = 2) {
  const externalSignal = options.signal;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (externalSignal && externalSignal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    if (externalSignal) externalSignal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      if (attempt < maxAttempts && res.status >= 502 && res.status <= 504) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      return res;
    } catch (err) {
      if (externalSignal && externalSignal.aborted) throw err;
      if (attempt >= maxAttempts) throw err;
      await new Promise((r) => setTimeout(r, 300));
    } finally {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onAbort);
    }
  }
};
