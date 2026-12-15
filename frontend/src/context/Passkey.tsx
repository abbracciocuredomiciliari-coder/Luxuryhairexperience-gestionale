import { createContext, useContext, useState, useCallback, useRef, useEffect } from 'react';
import api from '../api';

// Passkey funzioni protette: il gestionale resta loggato col solo utente,
// ma prezzi/scorte/cassa/report/contatti si aprono solo con la passkey.
// Lo sblocco dura 2h (token elevato in lux_elev); "Blocca" richiude subito.

interface Ctx {
  elev: boolean;
  chiedi: (cb?: () => void) => void;   // apre il PIN se bloccato, poi esegue cb
  lock: () => void;
  modal: boolean;
  conferma: (pin: string) => Promise<boolean>;
  chiudi: () => void;
  err: string;
}

const PasskeyCtx = createContext<Ctx>({} as Ctx);
export const usePasskey = () => useContext(PasskeyCtx);

// Il token di sblocco è un JWT (8h): controllo presenza E scadenza — un token
// scaduto/revocato nel browser bloccava tutto senza mai riaprire il PIN.
const elevValid = () => {
  const t = localStorage.getItem('lux_elev');
  if (!t) return false;
  try {
    const p = JSON.parse(atob(t.split('.')[1] || ''));
    if (p.exp && p.exp * 1000 < Date.now()) { localStorage.removeItem('lux_elev'); return false; }
    return true;
  } catch { localStorage.removeItem('lux_elev'); return false; }
};

export function PasskeyProvider({ children }: { children: React.ReactNode }) {
  const [elev, setElev] = useState(elevValid);
  const [modal, setModal] = useState(false);
  const [err, setErr] = useState('');
  const pending = useRef<{ cb?: () => void }>({});

  // Una chiamata protetta ha ricevuto 403 "locked": riapri il PIN ovunque sia successo
  useEffect(() => {
    const onLocked = () => { setElev(false); pending.current.cb = undefined; setErr(''); setModal(true); };
    window.addEventListener('lux:locked', onLocked);
    return () => window.removeEventListener('lux:locked', onLocked);
  }, []);

  const chiedi = useCallback((cb?: () => void) => {
    if (elevValid()) { setElev(true); cb?.(); return; }
    pending.current.cb = cb;
    setErr('');
    setModal(true);
  }, []);

  const conferma = useCallback(async (pin: string) => {
    try {
      const { data } = await api.post('/passkey/unlock', { pin });
      localStorage.setItem('lux_elev', data.elevation);
      setElev(true);
      setModal(false);
      setErr('');
      const cb = pending.current.cb; pending.current.cb = undefined;
      cb?.();
      return true;
    } catch (e: any) {
      setErr(e?.response?.data?.message || 'Passkey errata');
      return false;
    }
  }, []);

  const lock = useCallback(() => {
    localStorage.removeItem('lux_elev');
    // Il Blocca chiude anche le finestre separate "da battere" e "cassa completa"
    localStorage.removeItem('lux_dab_ts');
    localStorage.removeItem('lux_cassa_ts');
    setElev(false);
  }, []);
  const chiudi = useCallback(() => { pending.current.cb = undefined; setModal(false); setErr(''); }, []);

  return (
    <PasskeyCtx.Provider value={{ elev, chiedi, lock, modal, conferma, chiudi, err }}>
      {children}
    </PasskeyCtx.Provider>
  );
}
