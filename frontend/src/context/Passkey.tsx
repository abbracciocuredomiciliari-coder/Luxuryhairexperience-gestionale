import { createContext, useContext, useState, useCallback, useRef } from 'react';
import api from '../api';

// Passkey funzioni protette: il gestionale resta loggato col solo utente,
// ma prezzi/scorte/cassa/report/contatti si aprono solo con la passkey.
// Lo sblocco dura 8h (token elevato in lux_elev); "Blocca" richiude subito.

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

export function PasskeyProvider({ children }: { children: React.ReactNode }) {
  const [elev, setElev] = useState(() => !!localStorage.getItem('lux_elev'));
  const [modal, setModal] = useState(false);
  const [err, setErr] = useState('');
  const pending = useRef<{ cb?: () => void }>({});

  const chiedi = useCallback((cb?: () => void) => {
    if (localStorage.getItem('lux_elev')) { setElev(true); cb?.(); return; }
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

  const lock = useCallback(() => { localStorage.removeItem('lux_elev'); setElev(false); }, []);
  const chiudi = useCallback(() => { pending.current.cb = undefined; setModal(false); setErr(''); }, []);

  return (
    <PasskeyCtx.Provider value={{ elev, chiedi, lock, modal, conferma, chiudi, err }}>
      {children}
    </PasskeyCtx.Provider>
  );
}
