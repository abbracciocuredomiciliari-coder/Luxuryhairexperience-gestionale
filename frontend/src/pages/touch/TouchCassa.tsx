import { useCallback, useEffect, useState } from 'react';
import api from '../../api';
import { usePasskey } from '../../context/Passkey';
import { useTouchOp } from './TouchShell';

const euro = (c: number) => `€ ${(c / 100).toFixed(2).replace('.', ',')}`;
const cent = (s: string) => Math.round(parseFloat((s || '').replace(',', '.')) * 100) || 0;
const oggi = () => new Date().toISOString().slice(0, 10);
const REPARTI = ['parrucchiere', 'estetica', 'unghie', 'abbigliamento', 'altro'];

// Cassa touch — stesso lucchetto stealth del gestionale: bloccata = conta solo
// gli scontrini emessi/battuti a mano; chiusura e storico restano riservati.
export default function TouchCassa() {
  const { op, can } = useTouchOp();
  const { elev, conferma: confermaPin } = usePasskey();
  const [movs, setMovs] = useState<any[]>([]);
  const [giorno, setGiorno] = useState(oggi());
  const [giornata, setGiornata] = useState<any | null>(null);
  const [chiusure, setChiusure] = useState<any[] | null>(null);
  const [tab, setTab] = useState<'movimenti' | 'chiusura' | 'storico'>('movimenti');
  const [mov, setMov] = useState<'' | 'entrata' | 'uscita'>('');
  const [mPrezzo, setMPrezzo] = useState(''); const [mNota, setMNota] = useState('');
  const [mMetodo, setMMetodo] = useState('contanti'); const [mReparto, setMReparto] = useState('altro');
  const [verif, setVerif] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  // 🔒 stealth cassa completa (identico al desktop: lux_cassa_ts 30min + lux_cassa_lock)
  const [cassaTick, setCassaTick] = useState(0);
  const [cassaShowN, setCassaShowN] = useState(false);

  const cassaLocked = () => localStorage.getItem('lux_cassa_lock') === '1';
  const cassaOk = cassaTick >= 0 && !cassaLocked() && Date.now() - Number(localStorage.getItem('lux_cassa_ts') || 0) < 30 * 60 * 1000;
  const apriCassa = () => { localStorage.setItem('lux_cassa_ts', String(Date.now())); localStorage.removeItem('lux_cassa_lock'); setCassaTick(t => t + 1); };
  const chiudiCassa = () => { localStorage.removeItem('lux_cassa_ts'); localStorage.setItem('lux_cassa_lock', '1'); setCassaTick(t => t + 1); };

  const carica = useCallback(async () => {
    const par = cassaOk ? {} : { fiscali: '1' }; // vista pubblica: solo scontrini emessi
    try {
      const [m, g] = await Promise.all([
        api.get('/cash/movimenti', { params: { from: giorno, to: giorno, ...par } }),
        api.get(`/cash/giornata/${giorno}`, { params: par }),
      ]);
      setMovs(m.data || []); setGiornata(g.data);
      const v: Record<string, string> = {};
      (g.data?.perMetodo || []).forEach((p: any) => { v[p.metodo] = p.attesoCent ? (p.attesoCent / 100).toFixed(2) : '0'; });
      setVerif(v);
    } catch { /* permessi mancanti → schermata avvisa */ }
    if (cassaOk && can('cassa_chiusura')) api.get('/cash/chiusure').then(r => setChiusure(r.data || [])).catch(() => {});
  }, [cassaOk, can, giorno]);

  useEffect(() => { carica(); const t = setInterval(carica, 20000); return () => clearInterval(t); }, [carica]);

  const salvaMov = async () => {
    const imp = cent(mPrezzo);
    if (imp <= 0) return;
    setBusy(true); setMsg('');
    try {
      await api.post('/cash/movimenti', { tipo: mov, importoCent: imp, metodo: mMetodo, reparto: mReparto, nota: mNota, data: giorno });
      setMov(''); setMPrezzo(''); setMNota(''); carica();
    } catch (e: any) { setMsg(e?.response?.data?.message || 'Errore movimento'); }
    finally { setBusy(false); }
  };
  const eliminaMov = async (id: string) => {
    if (!confirm('Eliminare questo movimento manuale?')) return;
    try { await api.delete(`/cash/movimenti/${id}`); carica(); }
    catch (e: any) { alert(e?.response?.data?.message || 'Errore'); }
  };
  const riapriGiornata = async () => {
    if (!window.confirm(`Riaprire la giornata ${giorno}? Solo il master può farlo.`)) return;
    setMsg('');
    try { await api.post(`/cash/chiusura/${giorno}/riapri`); carica(); }
    catch (e: any) { setMsg(e?.response?.data?.message || 'Errore riapertura — serve il master'); }
  };

  const chiudiGiornata = async () => {
    if (!confirm(`Chiudere la giornata ${giorno} con gli importi verificati?`)) return;
    setBusy(true);
    try {
      await api.post('/cash/chiusura', {
        giorno, chiusaDa: `touch:${op.nome}`,
        perMetodo: (giornata?.perMetodo || []).map((p: any) => ({ metodo: p.metodo, attesoCent: p.attesoCent, verificatoCent: cent(verif[p.metodo] || '0') })),
      });
      carica();
    } catch (e: any) { setMsg(e?.response?.data?.message || 'Errore chiusura'); }
    finally { setBusy(false); }
  };
  // Rapporti fiscali sulla RT (X = lettura, Z = chiusura) — permesso cassa_chiusura
  const mandaRT = async (tipo: 'lettura' | 'chiusura') => {
    if (tipo === 'chiusura' && !confirm('CHIUSURA FISCALE Z: la RT chiude la giornata fiscale e azzera il corrispettivo. Confermi?')) return;
    try { await api.post('/printer/chiusura', { tipo }); alert(tipo === 'lettura' ? 'Lettura X in coda alla RT 📄' : 'Chiusura Z in coda alla RT 🖨'); }
    catch (e: any) { alert(e?.response?.data?.message || 'Errore invio alla RT'); }
  };

  const entrate = giornata?.entrateCent || 0, uscite = giornata?.usciteCent || 0;
  const tipoBadge = (m: any) => m.automatico ? (m.tipo === 'entrata' ? 'vendita' : 'auto') : 'manuale';
  const isOggi = giorno === oggi();
  const labelGiorno = isOggi ? 'oggi' : new Date(giorno + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'short', day: '2-digit', month: '2-digit' });
  const spostaGiorno = (d: number) => { const t = new Date(giorno + 'T12:00:00'); t.setDate(t.getDate() + d); setGiorno(t.toISOString().slice(0, 10)); };

  return (
    <div className="tcassa">
      {/* ── Testata: totali + lucchetto ── */}
      <div className="tcassa-head">
        <div className="tkpi"><span>Entrate {labelGiorno}</span><b className="pos">{euro(entrate)}</b></div>
        <div className="tkpi"><span>Uscite {labelGiorno}</span><b className="neg">{euro(uscite)}</b></div>
        <div className="tkpi"><span>Saldo</span><b>{euro(entrate - uscite)}</b></div>
        {giornata?.chiusura && <div className="tkpi ok"><span>Giornata</span><b>Chiusa ✓</b></div>}
        <div className="tkpi lock">
          {cassaOk ? (
            <button className="tcassa-lock open" onClick={chiudiCassa}>🔓 <b>✕</b></button>
          ) : (
            <button className="tcassa-lock" onClick={() => {
              if (elev && !cassaLocked()) { apriCassa(); return; }
              setCassaShowN(v => !v);
            }}>🔒</button>
          )}
        </div>
      </div>

      {/* ── Giorno visto: ieri/passati consultabili come sul gestionale ── */}
      <div className="row" style={{ gap: 8, margin: '8px 0', alignItems: 'center' }}>
        <button className="tbtn sm" onClick={() => spostaGiorno(-1)}>‹</button>
        <input type="date" className="tinput" style={{ width: 'auto', padding: '6px 10px' }} value={giorno} max={oggi()}
          onChange={e => { if (e.target.value) setGiorno(e.target.value); }} />
        <button className="tbtn sm" disabled={isOggi} onClick={() => spostaGiorno(1)}>›</button>
        {!isOggi && <button className="tbtn sm" onClick={() => setGiorno(oggi())}>Oggi</button>}
        {giornata?.chiusura && <span className="tag-sage">giornata chiusa ✓</span>}
      </div>
      {cassaShowN && !cassaOk && (
        <input autoFocus type="text" autoComplete="off" data-lpignore="true" data-form-type="other"
          style={{ opacity: 0, position: 'absolute', width: 1, height: 1, pointerEvents: 'none' }}
          onKeyDown={async e => {
            if (e.key !== 'Enter') return;
            const pin = (e.target as HTMLInputElement).value; (e.target as HTMLInputElement).value = '';
            if (await confermaPin(pin)) { setCassaShowN(false); apriCassa(); }
          }} />
      )}

      {/* ── Azioni grandi ── */}
      <div className="tcassa-actions">
        {can('cassa_mov') && <button className="taction in" onClick={() => { setMov('entrata'); setMPrezzo(''); setMNota(''); setMsg(''); }}>＋ ENTRATA</button>}
        {can('cassa_mov') && <button className="taction out" onClick={() => { setMov('uscita'); setMPrezzo(''); setMNota(''); setMsg(''); }}>− USCITA</button>}
        <div className="seg big">
          <button className={tab === 'movimenti' ? 'on' : ''} onClick={() => setTab('movimenti')}>Movimenti</button>
          <button className={tab === 'chiusura' ? 'on' : ''} onClick={() => setTab('chiusura')}>Chiusura giornata</button>
          <button className={tab === 'storico' ? 'on' : ''} onClick={() => {
            setTab('storico');
            if (cassaOk && can('cassa_chiusura') && chiusure === null)
              api.get('/cash/chiusure').then(r => setChiusure(r.data || [])).catch(() => setChiusure([]));
          }}>Storico</button>
        </div>
      </div>
      {msg && <div className="alert err" style={{ marginTop: 8 }}>{msg}</div>}

      {/* ── Movimenti ── */}
      {tab === 'movimenti' && (
        <div className="tlist">
          {movs.map(m => (
            <div key={m._id} className="tlist-row">
              <span className={`tag-${m.tipo === 'entrata' ? 'sage' : 'off'}`}>{m.tipo === 'entrata' ? '＋' : '−'} {tipoBadge(m)}</span>
              <div className="tlist-desc">
                <b>{m.nota || m.reparto}</b>
                <small>{new Date(m.data).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })} · {m.metodo}{m.operatore ? ` · ${m.operatore}` : ''}</small>
              </div>
              <b className={m.tipo === 'entrata' ? 'pos' : 'neg'}>{m.tipo === 'entrata' ? '+' : '−'}{euro(m.importoCent)}</b>
              {can('cassa_mov') && !m.automatico && <button className="tcart-del" title="Elimina questo movimento manuale" onClick={() => eliminaMov(m._id)}>✕</button>}
            </div>
          ))}
          {!movs.length && <div className="muted" style={{ padding: 20 }}>{cassaOk ? `Nessun movimento ${isOggi ? 'oggi' : 'il ' + labelGiorno}.` : `Nessuno scontrino emesso ${isOggi ? 'oggi' : 'il ' + labelGiorno}.`}</div>}
        </div>
      )}

      {/* ── Chiusura ── */}
      {tab === 'chiusura' && (
        <div className="tlist">
          {!cassaOk ? null : giornata?.chiusura ? (
            <div className="tmodal-flat">
              <p className="muted">Giornata {giorno} già chiusa{giornata.chiusura.chiusaDa ? ` da ${giornata.chiusura.chiusaDa}` : ''}.</p>
              {can('admin') && <button className="tbtn" onClick={riapriGiornata}>🔓 Riapri giornata (solo master)</button>}
              {giornata.chiusura.perMetodo.map((p: any) => (
                <div key={p.metodo} className="tlist-row">
                  <b style={{ textTransform: 'capitalize' }}>{p.metodo}</b>
                  <span className="muted">atteso {euro(p.attesoCent)}</span>
                  <b>{euro(p.verificatoCent)}</b>
                  <span className={p.differenzaCent ? 'neg' : 'pos'}>{p.differenzaCent ? `diff ${euro(p.differenzaCent)}` : '✓'}</span>
                </div>
              ))}
              {(() => {
                const att = giornata.chiusura.perMetodo.reduce((s: number, p: any) => s + (p.attesoCent || 0), 0);
                const ver = giornata.chiusura.perMetodo.reduce((s: number, p: any) => s + (p.verificatoCent || 0), 0);
                const dif = ver - att;
                return (
                  <div className="tlist-row" style={{ borderTop: '2px solid var(--forest)', fontWeight: 800 }}>
                    <b>TOTALE</b>
                    <span className="muted">atteso {euro(att)}</span>
                    <b>{euro(ver)}</b>
                    <span className={dif ? 'neg' : 'pos'}>{dif ? `diff ${euro(dif)}` : '✓'}</span>
                  </div>
                );
              })()}
            </div>
          ) : can('cassa_chiusura') ? (
            <div className="tmodal-flat">
              <h3>Chiusura {isOggi ? 'di oggi' : `del ${labelGiorno}`} — conta i soldi veri</h3>
              {giornata?.perMetodo?.map((p: any) => (
                <div key={p.metodo} className="tlist-row">
                  <b style={{ textTransform: 'capitalize', minWidth: 90 }}>{p.metodo}</b>
                  <span className="muted">atteso {euro(p.attesoCent)}</span>
                  <input className="tnum" style={{ width: 110 }} inputMode="decimal" placeholder="verificato €"
                    value={verif[p.metodo] || ''} onChange={e => setVerif({ ...verif, [p.metodo]: e.target.value })} />
                  {verif[p.metodo] !== undefined && verif[p.metodo] !== '' && (
                    <span className={cent(verif[p.metodo]) === p.attesoCent ? 'pos' : 'neg'}>
                      {cent(verif[p.metodo]) === p.attesoCent ? '✓' : `diff ${euro(cent(verif[p.metodo]) - p.attesoCent)}`}
                    </span>
                  )}
                </div>
              ))}
              {(() => {
                const att = (giornata?.perMetodo || []).reduce((s: number, p: any) => s + (p.attesoCent || 0), 0);
                const ver = (giornata?.perMetodo || []).reduce((s: number, p: any) => s + cent(verif[p.metodo] || '0'), 0);
                const dif = ver - att;
                return (
                  <div className="tlist-row" style={{ borderTop: '2px solid var(--forest)', fontWeight: 800 }}>
                    <b>TOTALE</b>
                    <span className="muted">atteso {euro(att)}</span>
                    <b>{euro(ver)}</b>
                    <span className={dif ? 'neg' : 'pos'}>{dif ? `diff ${euro(dif)}` : '✓'}</span>
                  </div>
                );
              })()}
              <button className="tbtn primary big" disabled={busy} onClick={chiudiGiornata}>🔒 CHIUDI LA GIORNATA</button>
            </div>
          ) : (
            <p className="muted">La chiusura richiede il permesso "chiusura cassa" — chiedi al titolare.</p>
          )}
          {can('cassa_chiusura') && (
            <div className="tmodal-flat" style={{ marginTop: 12 }}>
              <h3>🖨 Rapporti sulla stampante fiscale</h3>
              <p className="muted small">I comandi partono appena il "Ponte stampante" del salone li autorizza. La Z è la stessa che si batte la sera sulla stampante.</p>
              <div className="trow">
                <button className="tbtn" onClick={() => mandaRT('lettura')}>📄 Lettura X — non chiude</button>
                <button className="tbtn danger" onClick={() => mandaRT('chiusura')}>🖨 CHIUSURA FISCALE Z</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Storico chiusure ── */}
      {tab === 'storico' && (
        <div className="tlist">
          {!cassaOk ? null : !can('cassa_chiusura') ? (
            <p className="muted">Lo storico chiusure richiede il permesso "chiusura cassa" — chiedi al titolare di spuntarlo sulla tua scheda operatore.</p>
          ) : (chiusure || []).map(c => (
            <div key={c._id} className="tlist-row" style={{ cursor: 'pointer' }} onClick={() => { setGiorno(c.giorno); setTab('movimenti'); }}>
              <b>{new Date(c.giorno + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'short', day: '2-digit', month: '2-digit' })}</b>
              <span className="muted">{c.chiusaDa || ''}</span>
              <span className="pos">+{euro(c.entrateCent)}</span>
              <span className="neg">−{euro(c.usciteCent)}</span>
              <b>{euro(c.entrateCent - c.usciteCent)}</b>
            </div>
          ))}
          {cassaOk && can('cassa_chiusura') && chiusure && !chiusure.length && <div className="muted" style={{ padding: 20 }}>Nessuna chiusura registrata.</div>}
        </div>
      )}

      {/* ── Modale entrata/uscita con tastierino ── */}
      {mov && (
        <div className="pk-overlay" onClick={() => setMov('')}>
          <div className="tmodal" onClick={e => e.stopPropagation()}>
            <h3>{mov === 'entrata' ? '＋ Entrata manuale' : '− Uscita / spesa'}</h3>
            <div className="tpay-display"><b>{mPrezzo ? `€ ${mPrezzo}` : '—'}</b></div>
            <div className="pk-pad">
              {'123456789'.split('').map(d => <button key={d} onClick={() => setMPrezzo(p => (p + d).slice(0, 9))}>{d}</button>)}
              <button onClick={() => setMPrezzo(p => p.includes('.') ? p : p + '.')}>,</button>
              <button onClick={() => setMPrezzo(p => p + '0')}>0</button>
              <button onClick={() => setMPrezzo(p => p.slice(0, -1))}>⌫</button>
            </div>
            <div className="trow">
              <select className="tselect sm" value={mMetodo} onChange={e => setMMetodo(e.target.value)}>
                <option value="contanti">Contanti</option><option value="pos">POS</option>
              </select>
              <select className="tselect sm" value={mReparto} onChange={e => setMReparto(e.target.value)}>
                {REPARTI.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <input className="tinput" placeholder="Nota (es. resto, spesa, acquisto…)" value={mNota} onChange={e => setMNota(e.target.value)} />
            <button className={`taction ${mov === 'entrata' ? 'in' : 'out'}`} style={{ width: '100%', marginTop: 6 }}
              disabled={cent(mPrezzo) <= 0 || busy} onClick={salvaMov}>
              ✓ Registra {mov === 'entrata' ? 'entrata' : 'uscita'} a nome di {op.nome}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
