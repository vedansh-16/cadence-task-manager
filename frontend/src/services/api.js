import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api/v1';

// Strictly in-memory token storage (never localStorage/sessionStorage per SRS Section 11)
let inMemoryAccessToken = null;
let inMemoryCsrfToken = null;
let refreshPromise = null;
let onSessionExpiredCallback = null;

export function setAccessToken(token) {
  inMemoryAccessToken = token || null;
}

export function getAccessToken() {
  return inMemoryAccessToken;
}

export function setCsrfToken(token) {
  inMemoryCsrfToken = token || null;
}

export function getCsrfToken() {
  if (inMemoryCsrfToken) return inMemoryCsrfToken;
  if (typeof document !== 'undefined') {
    const match = document.cookie.match(/(?:^|;\s*)cadence_csrf=([^;]+)/);
    if (match) return decodeURIComponent(match[1]);
  }
  return null;
}

export function setOnSessionExpired(cb) {
  onSessionExpiredCallback = cb;
}

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  if (inMemoryAccessToken && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
  }
  const csrf = getCsrfToken();
  if (csrf && (config.url?.includes('/auth/refresh') || config.url?.includes('/auth/logout'))) {
    config.headers['X-CSRF-Token'] = csrf;
  }
  return config;
});

/**
 * Single-flight refresh helper so concurrent 401 responses share one rotation call
 * and never falsely trigger refresh token reuse detection.
 */
export async function performTokenRefresh() {
  if (!refreshPromise) {
    const csrf = getCsrfToken();
    refreshPromise = axios
      .post(
        `${API_BASE_URL}/auth/refresh`,
        {},
        {
          withCredentials: true,
          headers: csrf ? { 'X-CSRF-Token': csrf } : {},
        }
      )
      .then((res) => {
        const { accessToken, csrfToken, user } = res.data.data;
        setAccessToken(accessToken);
        if (csrfToken) setCsrfToken(csrfToken);
        return { accessToken, user };
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const status = error.response?.status;
    const url = original?.url || '';

    const isAuthRoute =
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/logout') ||
      url.includes('/auth/verify') ||
      url.includes('/auth/reset');

    if (status === 401 && !original?._retry && !isAuthRoute && inMemoryAccessToken) {
      original._retry = true;
      try {
        const { accessToken } = await performTokenRefresh();
        original.headers.Authorization = `Bearer ${accessToken}`;
        return api(original);
      } catch {
        setAccessToken(null);
        setCsrfToken(null);
        onSessionExpiredCallback?.();
        return Promise.reject(error);
      }
    }

    return Promise.reject(error);
  }
);
