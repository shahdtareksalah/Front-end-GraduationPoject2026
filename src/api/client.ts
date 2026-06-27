import AsyncStorage from '@react-native-async-storage/async-storage';

// 💡 هنا تقدري تغيري الـ IP المباشر بتاع جهازك اللي شغال عليه سيرفر Django بكل سهولة
// export const API_BASE_URL = 'http://192.168.1.107:8000';
export const API_BASE_URL = 'http://192.168.1.9:8000';

export const API_PATHS = {
  read: '/ai/read/',
  describe: '/ai/describe/',
  ask: '/ai/ask/',
  communicate: '/ai/communicate/',
  nearest: '/ai/nearest/',
  cards: '/ai/cards/',
  products: '/ai/products/',
  money: '/ai/money/',
  dashboardStats: '/users/dashboard/stats/',
} as const;

export type DashboardChartPoint = { time: string; count: number };
export type DashboardRecentLog = { alert_type: string; timestamp: string };

export type DashboardStatsResponse = {
  total_users: number;
  children_monitored: number;
  emergency_cases: number;
  ai_events: number;
  chart_data: DashboardChartPoint[];
  recent_logs: DashboardRecentLog[];
};

const ACCESS_TOKEN_KEY = 'smartaid_access_token';
const REFRESH_TOKEN_KEY = 'smartaid_refresh_token';
const SAVED_PASSWORD_PREFIX = 'saved_password_';

type HttpMethod = 'GET' | 'POST' | 'DELETE';

type RequestOptions = {
  method?: HttpMethod;
  body?: unknown;
  requiresAuth?: boolean;
  headers?: Record<string, string>;
  isFormData?: boolean;
};

type BackendErrorData = {
  detail?: string;
  message?: string;
  error?: string;
  non_field_errors?: string[];
};

async function parseResponseBody(response: Response) {
  const raw = await response.text();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function buildUrl(path: string) {
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return `${API_BASE_URL}${path}`;
}

/* ── Token storage (AsyncStorage) ─────────────────────────────────── */

export async function saveTokens(tokens: { access?: string; refresh?: string }) {
  const operations: Promise<void>[] = [];
  if (tokens.access) {
    operations.push(AsyncStorage.setItem(ACCESS_TOKEN_KEY, tokens.access));
  }
  if (tokens.refresh) {
    operations.push(AsyncStorage.setItem(REFRESH_TOKEN_KEY, tokens.refresh));
  }
  await Promise.all(operations);
}

export async function clearTokens() {
  await Promise.all([
    AsyncStorage.removeItem(ACCESS_TOKEN_KEY),
    AsyncStorage.removeItem(REFRESH_TOKEN_KEY),
  ]);
}

export async function getStoredTokens() {
  const [access, refresh] = await Promise.all([
    AsyncStorage.getItem(ACCESS_TOKEN_KEY),
    AsyncStorage.getItem(REFRESH_TOKEN_KEY),
  ]);
  return { access, refresh };
}

export async function refreshAccessToken() {
  const { refresh } = await getStoredTokens();
  if (!refresh) return null;

  try {
    const url = buildUrl('/users/token/refresh/');
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'ngrok-skip-browser-warning': 'true',
      },
      body: JSON.stringify({ refresh }),
    });

    const data = await parseResponseBody(response);
    if (!response.ok || !data || typeof data !== 'object' || !('access' in data)) {
      await clearTokens();
      return null;
    }

    const payload = data as { access: string; refresh?: string };
    await saveTokens({ access: payload.access, refresh: payload.refresh ?? refresh });
    return payload.access;
  } catch (err) {
    return null;
  }
}

/* ── API requests ─────────────────────────────────────────────────── */

export async function apiRequest(path: string, options: RequestOptions = {}) {
  const { method = 'GET', body, requiresAuth = true, headers: customHeaders, isFormData = false } = options;
  const url = buildUrl(path);
  const { access } = await getStoredTokens();

  const execute = async (token: string | null) => {
    const headers: Record<string, string> = { 'ngrok-skip-browser-warning': 'true' };
    if (isFormData) {
      // Let fetch set the Content-Type with boundary for FormData
      delete headers['Content-Type'];
    } else {
      headers['Content-Type'] = 'application/json';
    }
    
    if (customHeaders) {
      Object.assign(headers, customHeaders);
    } 
    if (requiresAuth && token) {
      headers.Authorization = `Bearer ${token}`;
    }

    return fetch(url, {
      method,
      headers,
      body:
        body === undefined
          ? undefined
          : isFormData
            ? (body as FormData)
            : JSON.stringify(body),
    });
  };

  let response = await execute(access);

  if (response.status === 401 && requiresAuth) {
    const refreshedAccess = await refreshAccessToken();
    if (refreshedAccess) {
      response = await execute(refreshedAccess);
    }
  }

  const data = await parseResponseBody(response);
  return { response, data, url };
}

export const apiGet = (path: string, requiresAuth = true) =>
  apiRequest(path, { method: 'GET', requiresAuth });

export const apiPost = (path: string, body: unknown, requiresAuth = true) =>
  apiRequest(path, { method: 'POST', body, requiresAuth });

export const apiPostFormData = (path: string, body: FormData, requiresAuth = true) =>
  apiRequest(path, { method: 'POST', body, requiresAuth, isFormData: true });

export const apiDelete = (path: string, body?: unknown, requiresAuth = true) =>
  apiRequest(path, { method: 'DELETE', body, requiresAuth });

export function createImageFormData(imageUri: string) {
  const formData = new FormData();
  formData.append(
    'image',
    {
      uri: imageUri,
      name: 'ocr_image.jpg',
      type: 'image/jpeg',
    } as unknown as Blob
  );
  return formData;
}

/* ── Email Verification ────────────────────────────────────────── */

export async function verifyEmail(token: string) {
  try {
    const response = await fetch(buildUrl(`/users/verify-email/${token}/`), {
      method: 'GET',
      headers: { 'ngrok-skip-browser-warning': 'true' },
    });
    const data = await parseResponseBody(response);
    return { response, data };
  } catch (err) {
    return { response: null, data: { error: 'Network error. Please check your connection.' } };
  }
}

export async function resendVerification(email: string) {
  try {
    const response = await fetch(buildUrl('/users/resend-verification/'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'ngrok-skip-browser-warning': 'true',
      },
      body: JSON.stringify({ email }),
    });
    const data = await parseResponseBody(response);
    return { response, data };
  } catch (err) {
    return { response: null, data: { error: 'Network error. Please check your connection.' } };
  }
}

/* ── Magic Link ────────────────────────────────────────────────── */

export async function registerMagic(data: {
  full_name: string; email: string; phone_number: string; role: string; fcm_token?: string;
}) {
  try {
    const response = await fetch(buildUrl('/users/register-magic/'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
      body: JSON.stringify(data),
    });
    const resData = await parseResponseBody(response);
    return { response, data: resData };
  } catch (err) {
    return { response: null, data: { error: 'Network error. Please check your connection.' } };
  }
}

export async function loginMagic(email: string) {
  try {
    const response = await fetch(buildUrl('/users/login-magic/'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
      body: JSON.stringify({ email }),
    });
    const resData = await parseResponseBody(response);
    return { response, data: resData };
  } catch (err) {
    return { response: null, data: { error: 'Network error. Please check your connection.' } };
  }
}

export async function magicLogin(token: string) {
  try {
    const response = await fetch(buildUrl(`/users/magic-login/${token}/`), {
      method: 'GET',
      headers: { 'ngrok-skip-browser-warning': 'true' },
    });
    const resData = await parseResponseBody(response);
    return { response, data: resData };
  } catch (err) {
    return { response: null, data: { error: 'Network error. Please check your connection.' } };
  }
}

/* ── Saved Password (AsyncStorage) ───────────────────────────────── */

function savedPasswordKey(email: string) {
  return SAVED_PASSWORD_PREFIX + email.trim().toLowerCase();
}

export async function savePassword(email: string, password: string) {
  await AsyncStorage.setItem(savedPasswordKey(email), password);
}

export async function getSavedPassword(email: string) {
  return AsyncStorage.getItem(savedPasswordKey(email));
}

export async function clearSavedPassword(email: string) {
  await AsyncStorage.removeItem(savedPasswordKey(email));
}

/* ── Error & Dashboard Handling ───────────────────────────────────── */

export function extractApiErrorMessage(data: unknown, status: number) {
  if (data && typeof data === 'object') {
    const payload = data as BackendErrorData;
    if (payload.detail) return String(payload.detail);
    if (payload.message) return String(payload.message);
    if (payload.error) return String(payload.error);
    if (Array.isArray(payload.non_field_errors) && payload.non_field_errors.length > 0) {
      return payload.non_field_errors.join(', ');
    }
  }
  if (status === 400) return 'Bad request. Please capture a valid image and try again.';
  return `Request failed with status ${status}.`;
}

export async function fetchDashboardStats(): Promise<DashboardStatsResponse> {
  const { response, data } = await apiGet(API_PATHS.dashboardStats);
  if (!response.ok) {
    throw new Error(extractApiErrorMessage(data, response.status));
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid response from server.');
  }
  return data as DashboardStatsResponse;
}