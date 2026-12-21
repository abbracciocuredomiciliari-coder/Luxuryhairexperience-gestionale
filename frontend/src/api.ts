import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('lux_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  const elev = localStorage.getItem('lux_elev');
  if (elev) config.headers['x-elevation'] = elev;
  // Operatore identificato sulla cassa touch: il server verifica i permessi
  try {
    const op = JSON.parse(sessionStorage.getItem('lux_touch_op') || 'null');
    if (op?.token) config.headers['x-operator'] = op.token;
  } catch { /* ignore */ }
  return config;
});

// Token scaduto/non valido → logout pulito e ritorno al login
api.interceptors.response.use(
  res => res,
  err => {
    const url = String(err?.config?.url || '');
    // Sblocco passkey scaduto o revocato (es. passkey cambiata): il token
    // salvato non vale più — lo butto e il provider riapre il PIN da solo.
    // Sessione operatore scaduta (token PIN 12h): la butto e avviso le shell
    // così il tastierino di identificazione riappare SUBITO.
    if (err?.response?.data?.opExpired) {
      sessionStorage.removeItem('lux_touch_op');
      window.dispatchEvent(new Event('lux:op-expired'));
    }
    if (err?.response?.status === 403 && err?.response?.data?.locked) {
      localStorage.removeItem('lux_elev');
      window.dispatchEvent(new Event('lux:locked'));
    }
    if (err?.response?.status === 401 && localStorage.getItem('lux_token')
        && !url.startsWith('/public')
        && !window.location.pathname.endsWith('/login')) {
      localStorage.removeItem('lux_token');
      localStorage.removeItem('lux_user');
      window.location.href = '/gestionale/login';
    }
    return Promise.reject(err);
  },
);

export default api;
