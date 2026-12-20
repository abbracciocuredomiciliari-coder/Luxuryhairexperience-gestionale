import { useState } from 'react';
import api from '../api';

export type TouchOp = { _id: string; nome: string; permessi: string[]; token: string };
// 'master' = nessun limite (titolare); i lucchetti stealth restano comunque
// solo passkey — nessun operatore li apre.
export const canPerm = (op: TouchOp | null, p: string) =>
  !!op && (op.permessi.includes('master') || op.permessi.includes(p));

export const OP_KEY = 'lux_touch_op';
export const getOp = (): TouchOp | null => {
  try { return JSON.parse(sessionStorage.getItem(OP_KEY) || 'null'); } catch { return null; }
};
export const setOpSess = (o: TouchOp | null) => {
  if (o) sessionStorage.setItem(OP_KEY, JSON.stringify(o)); else sessionStorage.removeItem(OP_KEY);
};

// Schermata di identificazione operatore col PIN personale: usata dopo il
// login del gestionale e dalla cassa touchscreen. Il PIN lo assegna il
// titolare in Operatori; le operazioni sono tracciate a nome di chi entra.
export default function OpPinScreen({ onOk, titolo, sotto, esci }: {
  onOk: (op: TouchOp) => void; titolo: string; sotto?: string; esci?: () => void;
}) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const invia = async () => {
    if (pin.length < 4 || busy) return;
    setBusy(true); setErr('');
    try {
      const { data } = await api.post('/operators/identify', { pin });
      onOk({ ...data.op, token: data.token }); setPin('');
    } catch (e: any) { setErr(e?.response?.data?.message || 'PIN non riconosciuto'); setPin(''); }
    finally { setBusy(false); }
  };
  return (
    <div className="touch-pinscreen">
      <div className="touch-pinbox">
        <div className="brandmark" style={{ margin: '0 auto 10px' }}>LH</div>
        <h2>{titolo}</h2>
        <p className="muted">{sotto || 'Identificati col PIN personale per operare.'}<br />Le operazioni vengono registrate a tuo nome.</p>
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
        {esci && <button className="linkbtn" onClick={esci}>Esci</button>}
      </div>
    </div>
  );
}
