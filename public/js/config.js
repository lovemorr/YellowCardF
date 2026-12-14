// API Configuration
// Use same-origin /api when hosted on Vercel or local backend; fallback for standalone static servers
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
