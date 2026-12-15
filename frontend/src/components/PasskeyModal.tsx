import { useEffect, useRef, useState } from 'react';
import { usePasskey } from '../context/Passkey';

// Modale PIN touchscreen per sbloccare le funzioni protette
export default function PasskeyModal() {
  const { modal, conferma, chiudi, err } = usePasskey();
  const [pin, setPin] = useState('');
  const inp = useRef<HTMLInputElement>(null);
  useEffect(() => { if (modal) { setPin(''); setTimeout(() => inp.current?.focus(), 60); } }, [modal]);
  if (!modal) return null;

  const invia = async () => { if (pin.length >= 4) await conferma(pin); };
  const dig = (d: string) => setPin(p => (p + d).slice(0, 8));

  return (
    <div className="pk-overlay" onClick={chiudi}>
      <div className="pk-box" onClick={e => e.stopPropagation()}>
        <div className="pk-lock">🔒</div>
        <h3>Funzione protetta</h3>
        <p className="muted small">Inserisci la passkey per continuare</p>
        {/* Testo mascherato, NON type=password: Chrome non propone di salvarla */}
        <input ref={inp} className="pk-pin" type="text" inputMode="numeric" value={pin}
          autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          style={{ WebkitTextSecurity: 'disc' } as any}
          onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 8))}
          onKeyDown={e => e.key === 'Enter' && invia()} placeholder="••••" />
        {err && <div className="pk-err">{err}</div>}
        <div className="pk-pad">
          {'123456789'.split('').map(d => <button key={d} onClick={() => dig(d)}>{d}</button>)}
          <button className="pk-fn" onClick={() => setPin(p => p.slice(0, -1))}>⌫</button>
          <button onClick={() => dig('0')}>0</button>
          <button className="pk-ok" onClick={invia} disabled={pin.length < 4}>✓</button>
        </div>
        <button className="linkbtn" onClick={chiudi}>Annulla</button>
      </div>
    </div>
  );
}
