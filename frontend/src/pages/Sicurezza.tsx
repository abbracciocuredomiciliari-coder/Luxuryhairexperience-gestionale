import { useEffect, useState } from 'react';
import api from '../api';
import { usePasskey } from '../context/Passkey';

// Gestione passkey: la passkey sblocca le funzioni riservate per il
// personale; il MASTER (diverso, solo titolari) serve per cambiarla.
export default function Sicurezza() {
  const { elev, lock } = usePasskey();
  const [stato, setStato] = useState<{ configurata: boolean; sbloccata: boolean } | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // prima configurazione
  const [p1, setP1] = useState(''); const [m1, setM1] = useState('');
  // cambio passkey
  const [master, setMaster] = useState(''); const [nuovo, setNuovo] = useState(''); const [nuovo2, setNuovo2] = useState('');
  // cambio master
  const [mOld, setMOld] = useState(''); const [mNew, setMNew] = useState('');

  const carica = () => api.get('/passkey/stato').then(r => setStato(r.data)).catch(() => {});
  useEffect(() => { carica(); }, [elev]);

  const setup = async () => {
    setErr(''); setMsg('');
    try {
      const { data } = await api.post('/passkey/setup', { passkey: p1, master: m1 });
      setMsg(data.message); setP1(''); setM1(''); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore'); }
  };
  const cambia = async () => {
    setErr(''); setMsg('');
    if (nuovo !== nuovo2) return setErr('La nuova passkey non coincide con la conferma');
    try {
      const { data } = await api.post('/passkey/cambia', { master, nuovo });
      setMsg(data.message); setMaster(''); setNuovo(''); setNuovo2('');
      localStorage.removeItem('lux_elev'); lock(); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore'); }
  };
  const cambiaMaster = async () => {
    setErr(''); setMsg('');
    try {
      const { data } = await api.post('/passkey/master', { master: mOld, nuovoMaster: mNew });
      setMsg(data.message); setMOld(''); setMNew('');
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore'); }
  };

  // Testo mascherato, NON type=password: Chrome non propone di salvare la passkey
  const pin = (v: string, set: (s: string) => void, ph = '4–8 cifre') => (
    <input type="text" inputMode="numeric" placeholder={ph} value={v}
      autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
      onChange={e => set(e.target.value.replace(/\D/g, '').slice(0, 8))}
      style={{ width: 150, WebkitTextSecurity: 'disc' } as any} />
  );

  return (
    <div className="fade-in" style={{ maxWidth: 560 }}>
      {msg && <div className="alert ok">{msg}</div>}
      {err && <div className="alert err">{err}</div>}

      <div className="mPanel mb">
        <h3>⛨ Come funziona</h3>
        <p className="muted">
          Il gestionale resta sempre aperto, ma le funzioni riservate — cassa, prezzi, scorte,
          report, utili, contatti dei clienti — sono dietro la <b>passkey</b> e mostrano 🔒.
          La passkey si sblocca per 8 ore, poi si richiude da sola (o con "Riblocca funzioni" in basso a sinistra).
        </p>
        <p className="muted">
          La <b>master key</b> è un codice diverso, solo per titolari e amministratori delegati:
          serve unicamente a <b>cambiare la passkey</b> (e se stessa). Conservala fuori dal negozio.
        </p>
      </div>

      {stato && !stato.configurata && (
        <div className="mPanel mb">
          <h3>Prima configurazione</h3>
          <p className="muted small">Imposta la passkey per il personale e la master key per i titolari (devono essere diverse).</p>
          <div className="row mb">{pin(p1, setP1, 'Passkey')} <span className="muted small">passkey funzioni (personale)</span></div>
          <div className="row mb">{pin(m1, setM1, 'Master')} <span className="muted small">master key (solo titolari)</span></div>
          <button className="btn" onClick={setup} disabled={p1.length < 4 || m1.length < 4}>Crea passkey</button>
        </div>
      )}

      {stato?.configurata && (
        <>
          <div className="mPanel mb">
            <h3>Cambia la passkey</h3>
            <p className="muted small">Se la passkey circola, cambiala qui. Serve il <b>master</b> — al cambio tutti gli sblocchi attivi decadono subito.</p>
            <div className="row mb">{pin(master, setMaster, 'Master attuale')}</div>
            <div className="row mb">
              {pin(nuovo, setNuovo, 'Nuova passkey')}
              {pin(nuovo2, setNuovo2, 'Ripeti passkey')}
            </div>
            <button className="btn" onClick={cambia} disabled={master.length < 4 || nuovo.length < 4}>Cambia passkey</button>
          </div>

          <div className="mPanel">
            <h3>Cambia la master key</h3>
            <p className="muted small">Ruota il codice dei titolari (richiede il master attuale).</p>
            <div className="row mb">
              {pin(mOld, setMOld, 'Master attuale')}
              {pin(mNew, setMNew, 'Nuovo master')}
            </div>
            <button className="btn" onClick={cambiaMaster} disabled={mOld.length < 4 || mNew.length < 4}>Cambia master</button>
          </div>
        </>
      )}
    </div>
  );
}
