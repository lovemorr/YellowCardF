// API Configuration
// Use same-origin /api when hosted on lucaselmo.vercel.app or local backend;
// point yc.comesa.cc (static-only project) and standalone static servers to lucaselmo.vercel.app
const isSameOriginApiHost =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'lucaselmo.vercel.app' ||
    ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
      !['5500', '5501', '8080'].includes(window.location.port)));

const API_BASE_URL = isSameOriginApiHost ? '' : 'https://lucaselmo.vercel.app';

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
