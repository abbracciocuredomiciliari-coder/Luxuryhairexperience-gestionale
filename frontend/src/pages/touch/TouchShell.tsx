import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useNavigate, useOutletContext } from 'react-router-dom';
import api from '../../api';
import { useAuth } from '../../context/AuthContext';

// ── Cassa touchscreen: shell a schermo intero con 3 sezioni.
// Prima di operare, l'operatore si identifica col PIN personale assegnato
// dal titolare (Operatori → PIN cassa). Diverso dalla passkey del gestionale.
export type TouchOp = { _id: string; nome: string; permessi: string[]; token: string };
export const useTouchOp = () => useOutletContext<{ op: TouchOp; can: (p: string) => boolean }>();
const KEY = 'lux_touch_op';

// 'master' = nessun limite (titolare); i lucchetti stealth restano comunque
// solo passkey — nessun operatore li apre.
export const canPerm = (op: TouchOp | null, p: string) =>
  !!op && (op.permessi.includes('master') || op.permessi.includes(p));

export default function TouchShell() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [op, setOp] = useState<TouchOp | null>(() => {
    try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; }
  });
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [ora, setOra] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setOra(new Date()), 20000); return () => clearInterval(t); }, []);

  if (!user) return <Navigate to="/gestionale/login" replace />;

  const scegli = (o: TouchOp) => { setOp(o); sessionStorage.setItem(KEY, JSON.stringify(o)); };
  const cambia = () => { setOp(null); setPin(''); setErr(''); sessionStorage.removeItem(KEY); };
  const invia = async () => {
    if (pin.length < 4 || busy) return;
    setBusy(true); setErr('');
    try {
      const { data } = await api.post('/operators/identify', { pin });
      scegli({ ...data.op, token: data.token }); setPin('');
    }
    catch (e: any) { setErr(e?.response?.data?.message || 'PIN non riconosciuto'); setPin(''); }
    finally { setBusy(false); }
  };
  const full = () => document.fullscreenElement
    ? document.exitFullscreen().catch(() => {})
    : document.documentElement.requestFullscreen?.().catch(() => {});

  // ── Schermata identificazione operatore ──
  if (!op) return (
    <div className="touch-pinscreen">
      <div className="touch-pinbox">
        <div className="brandmark" style={{ margin: '0 auto 10px' }}>LH</div>
        <h2>Cassa touchscreen</h2>
        <p className="muted">Identificati col PIN personale per operare.<br />Le operazioni vengono registrate a tuo nome.</p>
        <input className="pk-pin" type="text" inputMode="numeric" value={pin} autoFocus
          autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          style={{ WebkitTextSecurity: 'disc' } as any}
          onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
          onKeyDown={e => e.key === 'Enter' && invia()} placeholder="••••" />
        {err && <div className="pk-err">{err}</div>}
        <div className="pk-pad">
          {'123456789'.split('').map(d => <button key={d} onClick={() => setPin(p => (p + d).slice(0, 8))}>{d}</button>)}
          <button className="pk-fn" onClick={() => setPin(p => p.slice(0, -1))}>⌫</button>
          <button onClick={() => setPin(p => (p + '0').slice(0, 8))}>0</button>
          <button className="pk-ok" onClick={invia} disabled={pin.length < 4 || busy}>✓</button>
        </div>
        <button className="linkbtn" onClick={() => nav('/gestionale')}>← Gestionale computer</button>
      </div>
    </div>
  );

  // ── Shell a 3 sezioni ──
  return (
    <div className="touch-root">
      <header className="touch-top">
        <div className="touch-brand">
          <div className="brandmark">LH</div>
          <div><b>LUXURY HAIR EXPERIENCE</b><small>Postazione touchscreen</small></div>
        </div>
        <nav className="touch-tabs">
          <NavLink to="/gestionale/touch" end className={({ isActive }) => `touch-tab${isActive ? ' on' : ''}`}>Appuntamenti</NavLink>
          <NavLink to="/gestionale/touch/vendite" className={({ isActive }) => `touch-tab${isActive ? ' on' : ''}`}>Vendite</NavLink>
          <NavLink to="/gestionale/touch/cassa" className={({ isActive }) => `touch-tab${isActive ? ' on' : ''}`}>Cassa</NavLink>
        </nav>
        <div className="touch-right">
          <span className="touch-clock">
            {ora.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })} · {ora.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
          </span>
          <button className="touch-op" onClick={cambia} title="Cambia operatore">👤 {op.nome} ▾</button>
          <button className="touch-iconbtn" onClick={full} title="Schermo intero">⛶</button>
          <button className="touch-exit" onClick={() => nav('/gestionale')}>Gestionale computer</button>
        </div>
      </header>
      <main className="touch-body">
        <Outlet context={{ op, can: (p: string) => canPerm(op, p) }} />
      </main>
    </div>
  );
}
