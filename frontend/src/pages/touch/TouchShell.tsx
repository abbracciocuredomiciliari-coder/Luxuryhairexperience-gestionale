import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useNavigate, useOutletContext } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import OpPinScreen, { TouchOp, canPerm, getOp, setOpSess } from '../../components/OpPinScreen';

// ── Cassa touchscreen: shell a schermo intero con 3 sezioni.
// L'operatore si identifica col PIN personale assegnato dal titolare
// (Operatori → PIN cassa). Diverso dalla passkey stealth del gestionale.
export const useTouchOp = () => useOutletContext<{ op: TouchOp; can: (p: string) => boolean }>();

export default function TouchShell() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [op, setOp] = useState<TouchOp | null>(getOp);
  const [ora, setOra] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setOra(new Date()), 20000); return () => clearInterval(t); }, []);
  // Token operatore scaduto lato server → torna al tastierino PIN
  useEffect(() => {
    const h = () => { setOp(null); setOpSess(null); };
    window.addEventListener('lux:op-expired', h);
    return () => window.removeEventListener('lux:op-expired', h);
  }, []);

  if (!user) return <Navigate to="/gestionale/login" replace />;

  const scegli = (o: TouchOp) => { setOp(o); setOpSess(o); };
  const cambia = () => { setOp(null); setOpSess(null); };
  const full = () => document.fullscreenElement
    ? document.exitFullscreen().catch(() => {})
    : document.documentElement.requestFullscreen?.().catch(() => {});

  // ── Schermata identificazione operatore ──
  if (!op) return <OpPinScreen titolo="Cassa touchscreen" onOk={scegli} esci={() => nav('/gestionale')} />;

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
          <NavLink to="/gestionale/touch/clienti" className={({ isActive }) => `touch-tab${isActive ? ' on' : ''}`}>Clienti</NavLink>
          <NavLink to="/gestionale/touch/cassa" className={({ isActive }) => `touch-tab${isActive ? ' on' : ''}`}>Cassa</NavLink>
        </nav>
        <div className="touch-right">
          <span className="touch-clock">
            {ora.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })} · {ora.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
          </span>
          <button className="touch-op" onClick={cambia} title="Cambia operatore">👤 {op.nome} ▾</button>
          <button className="touch-iconbtn" onClick={full} title="Schermo intero">⛶</button>
          {canPerm(op, 'gestionale') && <button className="touch-exit" onClick={() => nav('/gestionale')}>Gestionale computer</button>}
        </div>
      </header>
      <main className="touch-body">
        <Outlet context={{ op, can: (p: string) => canPerm(op, p) }} />
      </main>
    </div>
  );
}
