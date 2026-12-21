import { useEffect, useRef, useState } from 'react';
import api from '../api';
import { usePasskey } from '../context/Passkey';

const dstr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const euro = (c: number) => `€ ${(c / 100).toFixed(2)}`;
const METODI = ['contanti', 'pos', 'mypos', 'bonifico'];
const REPARTI = ['parrucchiere', 'estetica', 'unghie', 'abbigliamento', 'altro'];

export default function Cassa() {
  const [tab, setTab] = useState<'movimenti' | 'chiusura' | 'storico'>('movimenti');
  const [giorno, setGiorno] = useState(dstr(new Date()));
  const [movs, setMovs] = useState<any[]>([]);
  const [giornata, setGiornata] = useState<any>(null);
  const [chiusure, setChiusure] = useState<any[]>([]);
  const [verificato, setVerificato] = useState<Record<string, string>>({});
  const [nuovo, setNuovo] = useState({ tipo: 'entrata', reparto: 'parrucchiere', metodo: 'contanti', importo: '', nota: '' });
  const [msg, setMsg] = useState('');
  const { elev, chiedi, conferma: confermaPin } = usePasskey();
  const [rtJob, setRtJob] = useState<any | null>(null);

  // 🔒 Cassa completa: di default contano SOLO gli scontrini emessi/battuti a
  // mano. Lucchetto → click silenzioso → passkey invisibile + Invio
  // → cassa completa per 30 minuti, poi si richiude da sola.
  const [cassaMsg, setCassaMsg] = useState('');
  const [cassaShowN, setCassaShowN] = useState(false); // 2° click 🔒 → mostra quante vendite non battute
  const [nNascoste, setNNascoste] = useState(0);
  const [cassaPin, setCassaPin] = useState('');
  const cassaPinRef = useRef<HTMLInputElement>(null);
  const [cassaTick, setCassaTick] = useState(0);
  useEffect(() => { const t = setInterval(() => setCassaTick(Date.now()), 15000); return () => clearInterval(t); }, []);
  // lux_cassa_lock=1: chiuso a mano con la ✕ → anche con passkey attiva serve il PIN
  const cassaLocked = () => localStorage.getItem('lux_cassa_lock') === '1';
  const cassaOk = cassaTick >= 0 && !cassaLocked() && Date.now() - Number(localStorage.getItem('lux_cassa_ts') || 0) < 30 * 60 * 1000;
  const apriCassa = () => {
    localStorage.setItem('lux_cassa_ts', String(Date.now()));
    localStorage.removeItem('lux_cassa_lock');
    setCassaTick(Date.now());
  };
  const chiudiCassa = () => {
    localStorage.removeItem('lux_cassa_ts');
    localStorage.setItem('lux_cassa_lock', '1');
    setCassaTick(Date.now());
  };

  // Report storico: split parrucchiere/abbigliamento + incassato per operatore
  const [repPer, setRepPer] = useState<'oggi' | 'settimana' | 'mese' | 'custom'>('oggi');
  const [repDa, setRepDa] = useState(dstr(new Date()));
  const [repA, setRepA] = useState(dstr(new Date()));
  const [rep, setRep] = useState<any | null>(null);
  const [repOp, setRepOp] = useState('');

  const caricaReport = async () => {
    const now = new Date();
    let from = repDa, to = repA;
    if (repPer === 'oggi') { from = to = dstr(now); }
    else if (repPer === 'settimana') {
      const d = new Date(now); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); from = dstr(d); to = dstr(now);
    } else if (repPer === 'mese') { from = dstr(new Date(now.getFullYear(), now.getMonth(), 1)); to = dstr(now); }
    try { setRep((await api.get('/sales/report/periodo', { params: { from, to } })).data); }
    catch { setRep(null); }
  };
  useEffect(() => { if (tab === 'storico') caricaReport(); }, [tab, repPer, repDa, repA]); // eslint-disable-line react-hooks/exhaustive-deps

  const carica = () => {
    const par = cassaOk ? {} : { fiscali: '1' }; // vista pubblica: solo scontrini emessi
    api.get('/cash/movimenti', { params: { from: giorno, to: giorno, ...par } }).then(r => setMovs(r.data || []));
    api.get(`/cash/giornata/${giorno}`, { params: par }).then(r => setGiornata(r.data));
    api.get('/cash/chiusure').then(r => setChiusure(r.data || []));
    // Quante vendite del giorno sono senza scontrino (numero mostrato col 2° click 🔒)
    api.get('/sales', { params: { from: giorno, to: giorno } }).then(r =>
      setNNascoste((r.data || []).filter((v: any) =>
        !v.stornata && !(v.rifFiscale?.numero || v.rifFiscale?.stato === 'manuale')).length)
    ).catch(() => {});
  };
  useEffect(carica, [giorno, cassaOk]); // eslint-disable-line react-hooks/exhaustive-deps

  const salva = async () => {
    setMsg('');
    try {
      await api.post('/cash/movimenti', { ...nuovo, importoCent: Math.round(parseFloat(nuovo.importo) * 100), data: giorno });
      setNuovo({ ...nuovo, importo: '', nota: '' }); carica();
    } catch (e: any) { setMsg(e?.response?.data?.message || 'Errore'); }
  };

  const chiudi = async () => {
    setMsg('');
    try {
      await api.post('/cash/chiusura', {
        giorno,
        perMetodo: (giornata?.perMetodo || []).map((p: any) => ({
          metodo: p.metodo, attesoCent: p.attesoCent,
          verificatoCent: Math.round(parseFloat(verificato[p.metodo] || '0') * 100),
        })),
      });
      setVerificato({}); carica();
    } catch (e: any) { setMsg(e?.response?.data?.message || 'Errore chiusura'); }
  };

  // Rapporti fiscali sulla RT: X = lettura (non chiude), Z = chiusura fiscale
  // giornaliera — l'equivalente del codice battuto la sera sul tastierino.
  const riapriGiornata = async () => {
    if (!window.confirm(`Riaprire la giornata ${giorno}?\nSolo il master può farlo: poi potrai correggere metodi e movimenti e chiudere di nuovo.`)) return;
    setMsg('');
    try { await api.post(`/cash/chiusura/${giorno}/riapri`); carica(); }
    catch (e: any) { setMsg(e?.response?.data?.message || 'Errore riapertura — serve il master'); }
  };

  const mandaRT = async (tipo: 'lettura' | 'chiusura') => {
    if (tipo === 'chiusura' && !window.confirm(
      'CHIUSURA FISCALE (rapporto Z): chiude il giorno fiscale sulla RT — la stessa cosa che fai la sera dal tastierino. Si esegue una volta sola. Procedo?'
    )) return;
    setMsg('');
    try {
      const { data } = await api.post('/printer/chiusura', { tipo });
      setRtJob(data);
      pollRT(data._id);
    } catch (e: any) { setMsg(e?.response?.data?.message || 'Errore invio alla RT'); }
  };
  const pollRT = (id: string) => {
    let n = 0;
    const t = setInterval(async () => {
      n++;
      try {
        const { data } = await api.get('/printer/jobs');
        const j = (data || []).find((x: any) => x._id === id);
        if (j) setRtJob(j);
        if (!j || j.stato === 'stampato' || j.stato === 'errore' || j.stato === 'annullato' || n > 15) clearInterval(t);
      } catch { if (n > 15) clearInterval(t); }
    }, 4000);
  };

  return (
    <div className="fade-in">
      <div className="row between mb wrap">
        <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
          <div className="seg">
            <button className={tab === 'movimenti' ? 'on' : ''} onClick={() => setTab('movimenti')}>Movimenti</button>
            <button className={tab === 'chiusura' ? 'on' : ''} onClick={() => setTab('chiusura')}>Chiusura giornata</button>
            <button className={tab === 'storico' ? 'on' : ''} onClick={() => setTab('storico')}>Storico chiusure</button>
          </div>
          {cassaOk
            ? <span className="row" style={{ gap: 4 }}>
                <span className="tag" style={{ background: '#eef2ea', color: '#5c6e62' }}>🔓</span>
                <button className="pbtn red sm"
                  onClick={chiudiCassa}>✕</button>
              </span>
            : <>
                <button className="pbtn grey sm" onClick={() => {
                  if (elev && !cassaLocked()) { apriCassa(); return; } // mai chiusa a mano: la sessione riapre i 30min
                  if (cassaMsg) { setCassaShowN(v => !v); return; } // 2° click → mostra/nasconde il numero
                  setCassaMsg(' '); setCassaPin('');
                  cassaPinRef.current?.focus();
                }}>🔒{cassaMsg && cassaShowN && nNascoste ? ` (${nNascoste})` : ''}</button>
                {/* PIN invisibile sempre nel DOM: il primo tasto digitato non si perde */}
                <input ref={cassaPinRef} type="text" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                  value={cassaPin}
                  onChange={e => setCassaPin(e.target.value)}
                  onKeyDown={async e => {
                    if (e.key !== 'Enter' || !cassaPin) return;
                    const pin = cassaPin; setCassaPin('');
                    if (await confermaPin(pin)) { setCassaMsg(''); setCassaShowN(false); apriCassa(); }
                  }}
                  onBlur={() => { setCassaMsg(''); setCassaShowN(false); setCassaPin(''); }}
                  style={{ width: 1, height: 1, opacity: 0.02, border: 'none', padding: 0, position: 'absolute' }} />
              </>}
        </div>
        <input type="date" value={giorno} onChange={e => setGiorno(e.target.value)} className="datepick" />
      </div>

      {msg && <div className="err mb">{msg}</div>}

      {giornata && (
        <div className="kpis">
          <div className="kpi"><span>Entrate</span><b>{euro(giornata.entrateCent)}</b></div>
          <div className="kpi"><span>Uscite</span><b>{euro(giornata.usciteCent)}</b></div>
          <div className="kpi"><span>Saldo giorno</span><b>{euro(giornata.entrateCent - giornata.usciteCent)}</b></div>
          {giornata.chiusura && <div className="kpi ok"><span>Giornata</span><b>Chiusa ✓</b></div>}
        </div>
      )}

      {tab === 'movimenti' && (
        <>
          {!giornata?.chiusura && (
            <div className="mPanel">
              <h3>Registra movimento</h3>
              <div className="formgrid">
                <div className="field"><span>Tipo</span>
                  <select value={nuovo.tipo} onChange={e => setNuovo({ ...nuovo, tipo: e.target.value })}>
                    <option value="entrata">Entrata</option><option value="uscita">Uscita</option>
                  </select>
                </div>
                <div className="field"><span>Reparto</span>
                  <select value={nuovo.reparto} onChange={e => setNuovo({ ...nuovo, reparto: e.target.value })}>
                    {REPARTI.map(r => <option key={r}>{r}</option>)}
                  </select>
                </div>
                <div className="field"><span>Metodo</span>
                  <select value={nuovo.metodo} onChange={e => setNuovo({ ...nuovo, metodo: e.target.value })}>
                    {METODI.map(m => <option key={m}>{m}</option>)}
                  </select>
                </div>
                <div className="field"><span>Importo €</span>
                  <input type="number" step="0.01" min="0" value={nuovo.importo} onChange={e => setNuovo({ ...nuovo, importo: e.target.value })} />
                </div>
                <div className="field wide"><span>Nota</span>
                  <input value={nuovo.nota} onChange={e => setNuovo({ ...nuovo, nota: e.target.value })} />
                </div>
              </div>
              <button className="btn" onClick={salva} disabled={!nuovo.importo || parseFloat(nuovo.importo) <= 0}>Registra</button>
            </div>
          )}
          <table className="tbl">
            <thead><tr><th>Ora</th><th>Tipo</th><th>Reparto</th><th>Metodo</th><th>Nota</th><th className="r">Importo</th></tr></thead>
            <tbody>
              {movs.map(m => (
                <tr key={m._id}>
                  <td>{new Date(m.data).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</td>
                  <td><span className={`tag ${m.tipo === 'uscita' ? 'off' : ''}`}>{m.tipo}</span>{m.automatico && <small> auto</small>}</td>
                  <td>{m.reparto}</td><td>{m.metodo}</td><td>{m.nota}</td>
                  <td className={`r ${m.tipo === 'uscita' ? 'neg' : ''}`}>{m.tipo === 'uscita' ? '−' : ''}{euro(m.importoCent)}</td>
                </tr>
              ))}
              {!movs.length && <tr><td colSpan={6} className="muted">Nessun movimento in questa giornata.</td></tr>}
            </tbody>
          </table>
        </>
      )}

      {tab === 'chiusura' && (
        <div className="mPanel">
          <h3>Chiusura di giornata — {new Date(giorno + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
          {!cassaOk ? (
            <p className="muted">Contenuto riservato — importi e metodi della chiusura si vedono solo con la cassa completa (🔒 in alto → passkey invisibile + Invio).</p>
          ) : giornata?.chiusura ? (
            <>
              <p className="muted">Giornata già chiusa{giornata.chiusura.chiusaDa ? ` da ${giornata.chiusura.chiusaDa}` : ''}.
                {' '}<button className="btn alt sm" onClick={riapriGiornata} title="Solo master: annulla la chiusura per correggere e richiudere">🔓 Riapri giornata</button></p>
              <table className="tbl">
                <thead><tr><th>Metodo</th><th className="r">Atteso</th><th className="r">Verificato</th><th className="r">Differenza</th></tr></thead>
                <tbody>{giornata.chiusura.perMetodo.map((p: any) => (
                  <tr key={p.metodo}><td>{p.metodo}</td><td className="r">{euro(p.attesoCent)}</td><td className="r">{euro(p.verificatoCent)}</td>
                    <td className={`r ${p.differenzaCent !== 0 ? 'neg' : ''}`}>{p.differenzaCent ? euro(p.differenzaCent) : '—'}</td></tr>
                ))}</tbody>
                <tfoot>{(() => {
                  const att = giornata.chiusura.perMetodo.reduce((s: number, p: any) => s + (p.attesoCent || 0), 0);
                  const ver = giornata.chiusura.perMetodo.reduce((s: number, p: any) => s + (p.verificatoCent || 0), 0);
                  const dif = ver - att;
                  return <tr style={{ fontWeight: 800, borderTop: '2px solid var(--forest)' }}>
                    <td>TOTALE</td><td className="r">{euro(att)}</td><td className="r">{euro(ver)}</td>
                    <td className={`r ${dif !== 0 ? 'neg' : ''}`}>{dif ? euro(dif) : '—'}</td></tr>;
                })()}</tfoot>
              </table>
            </>
          ) : (
            <>
              <p className="muted">Conta gli importi reali per metodo e confronta con l'atteso calcolato dai movimenti.</p>
              <table className="tbl">
                <thead><tr><th>Metodo</th><th className="r">Atteso</th><th className="r">Verificato €</th><th className="r">Differenza</th></tr></thead>
                <tbody>{(giornata?.perMetodo || []).map((p: any) => {
                  const verCent = verificato[p.metodo] !== '' && verificato[p.metodo] != null
                    ? Math.round(parseFloat(String(verificato[p.metodo]).replace(',', '.')) * 100) : null;
                  const dif = verCent != null && !isNaN(verCent) ? verCent - p.attesoCent : null;
                  return (
                  <tr key={p.metodo}><td>{p.metodo}</td><td className="r">{euro(p.attesoCent)}</td>
                    <td className="r"><input type="number" step="0.01" min="0" style={{ width: 110, textAlign: 'right' }}
                      value={verificato[p.metodo] || ''} onChange={e => setVerificato({ ...verificato, [p.metodo]: e.target.value })} /></td>
                    <td className={`r ${dif ? 'neg' : ''}`}>{dif != null ? euro(dif) : '—'}</td></tr>
                  );
                })}</tbody>
                <tfoot>{(() => {
                  const att = (giornata?.perMetodo || []).reduce((s: number, p: any) => s + (p.attesoCent || 0), 0);
                  const ver = (giornata?.perMetodo || []).reduce((s: number, p: any) => {
                    const n = parseFloat(String(verificato[p.metodo] || '').replace(',', '.'));
                    return s + (isNaN(n) ? 0 : Math.round(n * 100));
                  }, 0);
                  const dif = ver - att;
                  return <tr style={{ fontWeight: 800, borderTop: '2px solid var(--forest)' }}>
                    <td>TOTALE</td><td className="r">{euro(att)}</td><td className="r">{euro(ver)}</td>
                    <td className={`r ${dif !== 0 ? 'neg' : ''}`}>{dif ? euro(dif) : '—'}</td></tr>;
                })()}</tfoot>
              </table>
              <button className="btn mt" onClick={chiudi}>Chiudi giornata</button>
            </>
          )}

          {/* Rapporti fiscali sulla RT via ponte: X = lettura, Z = chiusura del giorno */}
          <div style={{ marginTop: 22, borderTop: '1px solid var(--line)', paddingTop: 16 }}>
            <h3 style={{ marginBottom: 6 }}>🖨 Stampante fiscale — rapporti RT</h3>
            <p className="muted small">I comandi partono entro pochi secondi se il "Ponte stampante" è aperto sul PC del salone. La chiusura Z è la stessa che si batte la sera dal tastierino della stampante.</p>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <button className="btn alt" onClick={() => chiedi(() => mandaRT('lettura'))}>📄 Lettura giornaliera (X) — non chiude</button>
              <button className="btn" style={{ background: 'var(--wine, #7a2545)' }} onClick={() => chiedi(() => mandaRT('chiusura'))}>🖨 CHIUSURA FISCALE (Z)</button>
            </div>
            {rtJob && (rtJob.tipo === 'lettura' || rtJob.tipo === 'chiusura') && (
              <p className="mt">
                {rtJob.stato === 'coda' && '⏳ In coda — il ponte la prende entro pochi secondi…'}
                {rtJob.stato === 'inviato' && '🖨 In esecuzione sulla RT…'}
                {rtJob.stato === 'stampato' && `✅ Fatto — ${rtJob.tipo === 'chiusura' ? 'chiusura Z' : 'lettura X'}${rtJob.numeroScontrino ? ` n. ${rtJob.numeroScontrino}` : ''} eseguita dalla RT`}
                {rtJob.stato === 'errore' && `⚠ Errore RT: ${rtJob.errore || 'la stampante non ha risposto'}`}
                {rtJob.stato === 'annullato' && '✕ Tolto dalla coda'}
              </p>
            )}
          </div>
        </div>
      )}

      {tab === 'storico' && (
        !cassaOk ? (
          <p className="muted">Contenuto riservato — lo storico chiusure e i report si vedono solo con la cassa completa (🔒 in alto → passkey invisibile + Invio).</p>
        ) : (
        <>
        <table className="tbl">
          <thead><tr><th>Giorno</th><th className="r">Entrate</th><th className="r">Uscite</th><th>Differenze</th></tr></thead>
          <tbody>
            {chiusure.map(c => (
              <tr key={c._id}><td>{c.giorno}</td><td className="r">{euro(c.entrateCent)}</td><td className="r">{euro(c.usciteCent)}</td>
                <td>{c.perMetodo.filter((p: any) => p.differenzaCent !== 0).map((p: any) => `${p.metodo}: ${euro(p.differenzaCent)}`).join(' · ') || '—'}</td></tr>
            ))}
            {!chiusure.length && <tr><td colSpan={4} className="muted">Nessuna chiusura registrata.</td></tr>}
          </tbody>
          {chiusure.length > 0 && (
            <tfoot>
              <tr style={{ fontWeight: 800, borderTop: '2px solid var(--forest)' }}>
                <td>TOTALE {chiusure.length} giornate</td>
                <td className="r">{euro(chiusure.reduce((s, c) => s + (c.entrateCent || 0), 0))}</td>
                <td className="r">{euro(chiusure.reduce((s, c) => s + (c.usciteCent || 0), 0))}</td>
                <td className="r">Saldo: {euro(chiusure.reduce((s, c) => s + (c.entrateCent - c.usciteCent || 0), 0))}</td>
              </tr>
            </tfoot>
          )}
        </table>
        {/* Totali per metodo su tutte le chiusure */}
        {chiusure.length > 0 && (
          <table className="tbl" style={{ maxWidth: 560, marginTop: 8 }}>
            <thead><tr><th>Metodo</th><th className="r">Atteso</th><th className="r">Verificato</th><th className="r">Differenza</th></tr></thead>
            <tbody>
              {METODI.map(m => {
                const rows = chiusure.flatMap(c => (c.perMetodo || []).filter((p: any) => p.metodo === m));
                if (!rows.length) return null;
                const att = rows.reduce((s, p) => s + (p.attesoCent || 0), 0);
                const ver = rows.reduce((s, p) => s + (p.verificatoCent || 0), 0);
                return <tr key={m}><td>{m}</td><td className="r">{euro(att)}</td><td className="r">{euro(ver)}</td>
                  <td className={`r ${ver - att !== 0 ? 'neg' : ''}`}>{ver - att ? euro(ver - att) : '—'}</td></tr>;
              })}
            </tbody>
          </table>
        )}

        {/* Report venduto: reparto + operatore, filtrato per periodo */}
        <div className="mPanel" style={{ marginTop: 20 }}>
          <div className="row between wrap" style={{ gap: 8, alignItems: 'center' }}>
            <h3 style={{ margin: 0 }}>📊 Venduto nel periodo — reparti e operatori</h3>
            <div className="row wrap" style={{ gap: 6 }}>
              {([['oggi', '📅 Oggi'], ['settimana', '🗓 Settimana'], ['mese', '📆 Mese'], ['custom', '🔎 Periodo']] as const).map(([k, lbl]) => (
                <button key={k} className={`pbtn ${repPer === k ? 'blue' : 'grey'}`} onClick={() => setRepPer(k)}>{lbl}</button>
              ))}
              {repPer === 'custom' && <>
                <input type="date" className="datepick" value={repDa} onChange={e => setRepDa(e.target.value)} />
                <input type="date" className="datepick" value={repA} onChange={e => setRepA(e.target.value)} />
              </>}
            </div>
          </div>
          {rep ? (
            <>
              <div className="kpis" style={{ marginTop: 12 }}>
                <div className="kpi"><span>💇 Parrucchiere (servizi)</span><b>{euro(rep.parrucchiereCent)}</b></div>
                <div className="kpi"><span>👗 Articoli / abbigliamento</span><b>{euro(rep.abbigliamentoCent)}</b></div>
                <div className="kpi ok"><span>Totale venduto</span><b>{euro(rep.totaleCent)}</b></div>
              </div>
              <div className="row between wrap" style={{ gap: 8, alignItems: 'center', marginTop: 8 }}>
                <b>Incassato per operatore</b>
                <select value={repOp} onChange={e => setRepOp(e.target.value)} style={{ padding: '7px 10px', borderRadius: 8, border: '1.5px solid var(--line)' }}>
                  <option value="">Tutti</option>
                  {rep.operatori.map((o: any) => <option key={o.nome} value={o.nome}>{o.nome}</option>)}
                </select>
              </div>
              <table className="tbl" style={{ marginTop: 6 }}>
                <thead><tr><th>Operatore</th><th className="r">Prestazioni</th><th className="r">Salone</th><th className="r">Clienti propri</th><th className="r">Incassato</th></tr></thead>
                <tbody>
                  {rep.operatori.filter((o: any) => !repOp || o.nome === repOp).map((o: any) => (
                    <tr key={o.nome}><td><b>{o.nome}</b>{o.daAgendaCent > 0 && <small className="muted" title={`${euro(o.daAgendaCent)} da appuntamenti completati non ancora incassati`}> · 📅</small>}</td><td className="r">{o.prestazioni}</td>
                      <td className="r">{euro(o.saloneCent)}</td><td className="r">{euro(o.proprioCent)}</td>
                      <td className="r">{euro(o.totaleCent)}</td></tr>
                  ))}
                  {!rep.operatori.filter((o: any) => !repOp || o.nome === repOp).length &&
                    <tr><td colSpan={5} className="muted">Nessuna prestazione con operatore registrato nel periodo.</td></tr>}
                  {rep.operatori.length > 0 && !repOp && (
                    <tr style={{ fontWeight: 800, borderTop: '2px solid var(--forest)' }}>
                      <td>TOTALE</td>
                      <td className="r">{rep.operatori.reduce((s: number, o: any) => s + o.prestazioni, 0)}</td>
                      <td className="r">{euro(rep.operatori.reduce((s: number, o: any) => s + o.saloneCent, 0))}</td>
                      <td className="r">{euro(rep.operatori.reduce((s: number, o: any) => s + o.proprioCent, 0))}</td>
                      <td className="r">{euro(rep.operatori.reduce((s: number, o: any) => s + o.totaleCent, 0))}</td>
                    </tr>
                  )}
                </tbody>
              </table>
              <p className="muted small" style={{ marginTop: 6 }}>
                "Clienti propri" = cliente originaria o acquisita dall'operatore. Conta anche gli appuntamenti completati non ancora incassati (badge "da agenda": {rep.operatori.some((o: any) => o.daAgendaCent) ? 'presente — incassa da Agenda' : 'nessuno'}). Per incassare un appuntamento: Agenda → appuntamento → 💶 Incassa.
              </p>
            </>
          ) : <p className="muted">Report protetto da passkey — sblocca per vederlo.</p>}
        </div>
        </>
        )
      )}
    </div>
  );
}
