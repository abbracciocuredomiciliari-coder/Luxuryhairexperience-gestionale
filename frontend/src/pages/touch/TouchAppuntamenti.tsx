import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api';
import { useTouchOp } from './TouchShell';

const dstr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtOra = (d: string) => new Date(d).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const ORA_IN = 8, ORA_OUT = 20, PX_ORA = 60;                       // griglia 8:00–20:00
const TAG: Record<string, { t: string; c: string }> = {
  prenotato: { t: 'Da confermare', c: 'wait' },
  confermato: { t: 'Confermato', c: '' },
  completato: { t: 'Completato', c: 'done' },
  annullato: { t: 'Annullato', c: 'off' },
  no_show: { t: 'No show', c: 'off' },
};

// Agenda touch: colonne per operatore, tocco sullo slot → nuovo appuntamento
// (cliente esistente o nuovo, assegnazione operatore identica al gestionale),
// tocco sul blocco → dettaglio/azioni esistenti. "Passa al pagamento" porta
// il contenuto nel carrello di Vendite touch (bozza condivisa).
export default function TouchAppuntamenti() {
  const { op, can } = useTouchOp();
  const nav = useNavigate();
  const [vista, setVista] = useState<'giorno' | 'settimana'>('giorno');
  const [giorno, setGiorno] = useState(dstr(new Date()));
  const [weekStart, setWeekStart] = useState(() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; });
  const [appuntamenti, setAppuntamenti] = useState<any[]>([]);
  const [operatori, setOperatori] = useState<any[]>([]);
  const [servizi, setServizi] = useState<any[]>([]);
  const [clienti, setClienti] = useState<any[]>([]);
  const [sel, setSel] = useState<any | null>(null);
  const [vediTel, setVediTel] = useState(false);
  const [form, setForm] = useState(false);
  const [nuovo, setNuovo] = useState({ clientId: '', serviceId: '', operatorId: '', data: dstr(new Date()), ora: '', durataMinuti: '60', note: '' });
  const [cercaCli, setCercaCli] = useState('');
  const [nuovoCli, setNuovoCli] = useState({ firstName: '', lastName: '', phone: '', origine: 'salone', operatoreOrigine: '' });
  const [cliForm, setCliForm] = useState(false);
  const [slots, setSlots] = useState<{ ora: string; libera: boolean }[]>([]);
  const [err, setErr] = useState('');
  const [move, setMove] = useState(false);
  const [moveData, setMoveData] = useState(''); const [moveOra, setMoveOra] = useState('');
  const [moveDur, setMoveDur] = useState(''); const [moveOp, setMoveOp] = useState(''); const [moveNote, setMoveNote] = useState('');

  const giorni = useMemo(() => Array.from({ length: 7 }, (_, i) => { const d = new Date(weekStart); d.setDate(d.getDate() + i); return d; }), [weekStart]);
  const from = vista === 'giorno' ? giorno : dstr(giorni[0]);
  const to = vista === 'giorno' ? giorno : dstr(giorni[6]);

  // Conteggi testata: appuntamenti di oggi + programmati futuri (totale / da completare)
  const [oggiApps, setOggiApps] = useState<any[]>([]);
  const [futuri, setFuturi] = useState<any[]>([]);
  const carica = () => {
    api.get('/appointments', { params: { from, to } }).then(r => setAppuntamenti(r.data || [])).catch(() => {});
    api.get('/appointments/today').then(r => setOggiApps(r.data || [])).catch(() => {});
    api.get('/appointments', { params: { from: dstr(new Date()), to: dstr(new Date(Date.now() + 90 * 86400000)) } })
      .then(r => setFuturi(r.data || [])).catch(() => {});
  };
  useEffect(() => { carica(); }, [from, to]);
  useEffect(() => {
    api.get('/operators/all').then(r => setOperatori(r.data || [])).catch(() => {});
    api.get('/services/all').then(r => setServizi(r.data || [])).catch(() => {});
    api.get('/clients').then(r => setClienti(r.data || [])).catch(() => {});
  }, []);

  // Disponibilità operatore nel form (stesso endpoint del gestionale)
  useEffect(() => {
    setSlots([]);
    if (!nuovo.serviceId || !nuovo.data || !nuovo.operatorId) return;
    api.get('/public/slots', { params: { serviceId: nuovo.serviceId, data: nuovo.data, operatorId: nuovo.operatorId } })
      .then(r => setSlots(r.data.slots || [])).catch(() => {});
  }, [nuovo.serviceId, nuovo.data, nuovo.operatorId]);

  const servizioScelto = servizi.find(s => s._id === nuovo.serviceId);
  // Gli operatori 'master' (titolare/admin) non prendono appuntamenti:
  // niente colonna e niente scelta nei form — né qui né sul sito pubblico.
  const opPren = (o: any) => o.attivo && !(o.permessi || []).includes('master');
  const opsReparto = operatori.filter(o => opPren(o) && (!servizioScelto || o.reparti?.includes(servizioScelto.reparto)));
  const clientiFiltrati = clienti.filter(c => !cercaCli || `${c.firstName} ${c.lastName} ${c.phone || ''}`.toLowerCase().includes(cercaCli.toLowerCase()));
  const delGiorno = (g: Date | string) => appuntamenti.filter(a => dstr(new Date(a.data)) === (typeof g === 'string' ? g : dstr(g)));
  const opsVista = operatori.filter(opPren);

  // Card/pacchetti attive della cliente dell'appuntamento aperto
  const [selCards, setSelCards] = useState<any[]>([]);
  useEffect(() => {
    setSelCards([]);
    const cid = sel?.client?._id || sel?.client;
    if (sel && cid) api.get(`/cards?client=${cid}&attive=1`).then(r => setSelCards(r.data || [])).catch(() => {});
  }, [sel?._id]);
  const scalaCard = async (cd: any) => {
    try {
      const { data } = await api.patch(`/cards/${cd._id}/scala`, { delta: 1 });
      setSelCards(cs => cs.map(x => x._id === cd._id ? data : x).filter(x => x.attiva));
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore scalatura card'); }
  };

  // Trattamenti extra fatti durante l'appuntamento (oltre quello prenotato)
  const [extra, setExtra] = useState<any[]>([]);
  useEffect(() => { setExtra([]); }, [sel?._id]);
  const cambiaServizio = async (a: any, serviceId: string) => {
    try {
      const { data } = await api.patch(`/appointments/${a._id}`, { serviceId: serviceId || null });
      setSel(data); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore cambio servizio'); }
  };
  const sovra = (a: any) => a.operator && appuntamenti.some(b =>
    b._id !== a._id && !['annullato', 'no_show'].includes(b.stato) &&
    String(b.operator?._id || b.operator) === String(a.operator?._id || a.operator) &&
    new Date(b.data) < new Date(a.fine) && new Date(b.fine) > new Date(a.data));

  const apriNuovo = (operatorId = '', ora = '') => {
    setNuovo({ clientId: '', serviceId: '', operatorId, data: giorno, ora, durataMinuti: '60', note: '' });
    setCercaCli(''); setCliForm(false); setErr(''); setForm(true);
  };
  const toccoSlot = (operatorId: string, min: number) => {
    if (!can('appuntamenti')) return;
    const h = Math.floor(min / 60), m = min % 60;
    apriNuovo(operatorId, `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  };

  // Cliente veloce — stesso flusso del gestionale: basta il nome
  const creaCliente = async () => {
    if (!nuovoCli.firstName.trim()) return;
    try {
      const { data: c } = await api.post('/clients', {
        firstName: nuovoCli.firstName.trim(), lastName: nuovoCli.lastName.trim(), phone: nuovoCli.phone.trim(),
        origine: nuovoCli.origine, operatoreOrigine: nuovoCli.origine === 'operatore' ? nuovoCli.operatoreOrigine : undefined,
      });
      setClienti([c, ...clienti]);
      setNuovo({ ...nuovo, clientId: c._id });
      setNuovoCli({ firstName: '', lastName: '', phone: '', origine: 'salone', operatoreOrigine: '' });
      setCliForm(false); setErr('');
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore creazione cliente'); }
  };

  const crea = async (forza = false) => {
    setErr('');
    try {
      await api.post('/appointments', { ...nuovo, durataMinuti: Number(nuovo.durataMinuti) || undefined, forzaOverlap: forza || undefined });
      setForm(false); setNuovo({ ...nuovo, ora: '', note: '' }); carica();
    } catch (e: any) {
      const d = e?.response?.data;
      if (d?.conflict && confirm(`${d.message}\n\nInserire comunque in sovrapposizione? (tempo tecnico di posa)`)) return crea(true);
      setErr(d?.message || 'Errore creazione');
    }
  };
  const setStato = async (a: any, stato: string) => {
    try { await api.patch(`/appointments/${a._id}/stato`, { stato }); setSel(null); carica(); } catch { /* noop */ }
  };
  const apriMove = (a: any) => {
    const d = new Date(a.data);
    setMoveData(dstr(d));
    setMoveOra(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    setMoveDur(String(Math.round((new Date(a.fine).getTime() - d.getTime()) / 60000)));
    setMoveOp(String(a.operator?._id || a.operator || ''));
    setMoveNote(a.note || ''); setMove(true);
  };
  const salvaMove = async (a: any, forza = false) => {
    setErr('');
    try {
      await api.patch(`/appointments/${a._id}`, { data: moveData, ora: moveOra, durataMinuti: Number(moveDur) > 0 ? Number(moveDur) : undefined, operatorId: moveOp, note: moveNote, forzaOverlap: forza || undefined });
      setMove(false); setSel(null); carica();
    } catch (e: any) {
      const d = e?.response?.data;
      if (d?.conflict && confirm(`${d.message}\n\nSalvare comunque in sovrapposizione? (tempo tecnico di posa)`)) return salvaMove(a, true);
      setErr(d?.message || 'Errore modifica');
    }
  };
  const elimina = async (a: any) => {
    if (!confirm(`Eliminare l'appuntamento di ${a.client?.firstName || 'questo cliente'} del ${new Date(a.data).toLocaleDateString('it-IT')}?`)) return;
    try { await api.delete(`/appointments/${a._id}`); setSel(null); carica(); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore eliminazione'); }
  };
  // Contenuto appuntamento → carrello Vendite touch (bozza, una sola volta).
  // Porta in cassa il servizio prenotato + i trattamenti extra fatti.
  const passaAlPagamento = (a: any) => {
    const opNome = a.operator?.nome || '';
    const righe = [
      { tipo: 'appuntamento', rifId: a._id, descrizione: a.service?.nome || a.note || 'Prestazione', reparto: a.service?.reparto || 'parrucchiere', quantita: 1, prezzoCent: Math.round((a.prezzo ?? a.service?.prezzo ?? 0) * 100), operatore: opNome },
      ...extra.map(s => ({ tipo: 'servizio', rifId: s._id, descrizione: s.nome, reparto: s.reparto || 'parrucchiere', quantita: 1, prezzoCent: Math.round((s.prezzo || 0) * 100), operatore: opNome })),
    ];
    sessionStorage.setItem('lux_touch_cart', JSON.stringify({
      appointmentId: a._id, clientId: a.client?._id || a.client, righe,
    }));
    setSel(null); nav('/gestionale/touch/vendite');
  };
  const sposta = (n: number) => {
    if (vista === 'giorno') { const d = new Date(giorno + 'T12:00:00'); d.setDate(d.getDate() + n); setGiorno(dstr(d)); }
    else { const d = new Date(weekStart); d.setDate(d.getDate() + n * 7); setWeekStart(d); }
  };
  // Conteggi: "presi" = non annullati/no-show; "da completare" = prenotato/confermato
  const attivi = (l: any[]) => l.filter(a => !['annullato', 'no_show'].includes(a.stato));
  const daFare = (l: any[]) => l.filter(a => ['prenotato', 'confermato'].includes(a.stato));
  const oggiT = attivi(oggiApps).length, oggiD = daFare(oggiApps).length;
  const progT = attivi(futuri).length, progD = daFare(futuri).length;

  const block = (a: any) => {
    const ini = new Date(a.data), fin = new Date(a.fine);
    const top = Math.max(0, (ini.getHours() * 60 + ini.getMinutes() - ORA_IN * 60) / 60 * PX_ORA);
    const h = Math.max(34, ((fin.getTime() - ini.getTime()) / 60000) / 60 * PX_ORA);
    return { top, h };
  };

  return (
    <div className="tagenda">
      <div className="tagenda-bar">
        <div>
          <div className="touch-crumb">LUXURY / APPUNTAMENTI</div>
          <h1 className="touch-h1">Appuntamenti</h1>
          <div className="muted">
            {vista === 'giorno'
              ? new Date(giorno + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })
              : `${giorni[0].toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })} — ${giorni[6].toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}`}
          </div>
          <div className="trow" style={{ gap: 8, marginTop: 5 }}>
            <span className="tag-sage">Oggi: {oggiT} · {oggiD} da completare</span>
            <span className="tag-wait">Programmati: {progT} · {progD} da completare</span>
          </div>
        </div>
        <div className="tagenda-nav">
          <button className="tbtn" title={vista === 'giorno' ? 'Giorno precedente' : 'Settimana precedente'} onClick={() => sposta(-1)}>‹</button>
          <button className="tbtn" title="Torna a oggi" onClick={() => { setGiorno(dstr(new Date())); setWeekStart(() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; }); }}>
            {vista === 'giorno'
              ? new Date(giorno + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })
              : 'Oggi'}
          </button>
          <button className="tbtn" title={vista === 'giorno' ? 'Giorno successivo' : 'Settimana successiva'} onClick={() => sposta(1)}>›</button>
          {vista === 'giorno' && <input type="date" className="tdate" value={giorno} onChange={e => setGiorno(e.target.value)} />}
          <div className="seg big">
            <button className={vista === 'giorno' ? 'on' : ''} onClick={() => setVista('giorno')}>Giorno</button>
            <button className={vista === 'settimana' ? 'on' : ''} onClick={() => setVista('settimana')}>Settimana</button>
          </div>
          <button className="tbtn primary" disabled={!can('appuntamenti')}
            title={can('appuntamenti') ? '' : 'Serve il permesso "Agenda" — lo assegna il titolare'}
            onClick={() => apriNuovo()}>＋ Appuntamento</button>
        </div>
      </div>

      {vista === 'giorno' && (
        <div className="tcal">
          <div className="tcal-hours">
            <div className="tcal-corner" />
            {Array.from({ length: ORA_OUT - ORA_IN }, (_, i) => (
              <div key={i} className="tcal-hour" style={{ height: PX_ORA }}>{String(ORA_IN + i).padStart(2, '0')}:00</div>
            ))}
          </div>
          {[...opsVista.map(o => ({ id: String(o._id), nome: o.nome })), { id: '', nome: 'Salone' }].map(col => (
            <div key={col.id || 'none'} className="tcal-col">
              <div className="tcal-opname">{col.nome}</div>
              <div className="tcal-grid" style={{ height: (ORA_OUT - ORA_IN) * PX_ORA }}
                onClick={e => {
                  if (!col.id) return;
                  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  toccoSlot(col.id, ORA_IN * 60 + Math.floor((e.clientY - r.top) / PX_ORA * 60 / 30) * 30);
                }}>
                {Array.from({ length: ORA_OUT - ORA_IN }, (_, i) => <div key={i} className="tcal-row" style={{ height: PX_ORA }} />)}
                {delGiorno(giorno).filter(a => String(a.operator?._id || a.operator || '') === col.id).map(a => {
                  const { top, h } = block(a);
                  return (
                    <div key={a._id} className={`tappt ${TAG[a.stato]?.c || ''}${h < 50 ? ' short' : ''}`} style={{ top, height: h }}
                      onClick={e => { e.stopPropagation(); setSel(a); setVediTel(false); }}>
                      {h < 50
                        ? <b>{fmtOra(a.data)} {a.client?.firstName} — {a.service?.nome || a.note || '—'}{sovra(a) ? ' ↔' : ''}{a.ritardoMin > 0 ? ` 🕐+${a.ritardoMin}′` : ''}</b>
                        : <><b>{a.client?.firstName} {a.client?.lastName}</b>
                          <small>{fmtOra(a.data)} · {a.service?.nome || a.note || 'Da definire'}{sovra(a) ? ' ↔' : ''}{a.ritardoMin > 0 ? ` · 🕐+${a.ritardoMin}′` : ''}</small></>}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {vista === 'settimana' && (
        <div className="tweek">
          {giorni.map(g => (
            <div key={dstr(g)} className={`tweek-day ${dstr(g) === dstr(new Date()) ? 'oggi' : ''}`} onClick={() => { setGiorno(dstr(g)); setVista('giorno'); }}>
              <div className="tweek-hd"><b>{g.toLocaleDateString('it-IT', { weekday: 'short' })}</b><span>{g.getDate()}</span></div>
              {delGiorno(g).map(a => (
                <div key={a._id} className={`tappt mini ${TAG[a.stato]?.c || ''}`}
                  onClick={e => { e.stopPropagation(); setGiorno(dstr(g)); setVista('giorno'); setSel(a); setVediTel(false); }}>
                  <b>{fmtOra(a.data)} {a.client?.firstName}{a.ritardoMin > 0 ? ` 🕐+${a.ritardoMin}′` : ''}</b>
                  <small>{a.operator?.nome || '?'} · {a.service?.nome || a.note || '—'}</small>
                </div>
              ))}
              {!delGiorno(g).length && <div className="muted small" style={{ padding: 6 }}>—</div>}
            </div>
          ))}
        </div>
      )}

      <div className="tagenda-foot">
        <span className="tag-sage">Confermato</span><span className="tag-wait">Da confermare</span><span className="tag-grey">Completato</span><span className="tag-off">Annullato</span>
      </div>

      {/* Dettaglio appuntamento */}
      {sel && (
        <div className="pk-overlay" onClick={() => { setSel(null); setMove(false); setVediTel(false); }}>
          <div className="tmodal" onClick={e => e.stopPropagation()}>
            <h3>{sel.client?.firstName} {sel.client?.lastName}</h3>
            <div className="row" style={{ gap: 8 }}>
              <button className="tbtn" onClick={() => setVediTel(v => !v)}>📞 {vediTel ? 'Nascondi' : 'Vedi telefono'}</button>
              {vediTel && (
                <b style={{ fontSize: 17 }}>
                  {sel.client?.phone === '••••••' || !sel.client?.phone
                    ? <span className="muted" style={{ fontWeight: 500 }}>Numero riservato — solo cliente propria o permesso 📞 rubrica</span>
                    : sel.client.phone}
                </b>
              )}
            </div>
            <p className="muted">
              {new Date(sel.data).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })} · {fmtOra(sel.data)}–{fmtOra(sel.fine)}
              {sel.operator?.nome ? ` · ${sel.operator.nome}` : ''}
            </p>
            <div className="row wrap" style={{ gap: 8, margin: '8px 0' }}>
              <span className={`tag-${TAG[sel.stato]?.c === 'wait' ? 'wait' : TAG[sel.stato]?.c === 'off' ? 'off' : TAG[sel.stato]?.c === 'done' ? 'grey' : 'sage'}`}>{TAG[sel.stato]?.t || sel.stato}</span>
              {sel.service && <span className="tag alt">{sel.service.nome} · €{(sel.prezzo || sel.service?.prezzoCent / 100 || 0).toFixed(2)}</span>}
              {sovra(sel) && <span className="tag-wait">↔ sovrapposto (posa)</span>}
              {sel.ritardoMin > 0 && <span className="tag-wait">🕐 arriva ~+{sel.ritardoMin}′</span>}
            </div>
            {sel.note && <p className="muted small">📝 {sel.note}</p>}

            {selCards.length > 0 && (
              <div className="row wrap" style={{ gap: 8, margin: '8px 0' }}>
                {selCards.map(cd => (
                  <span key={cd._id} className="tag-wait" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    🎫 {cd.nome} — {cd.usate}/{cd.totale} usate
                    <button className="tbtn sm" onClick={() => scalaCard(cd)}>Scala 1 utilizzo</button>
                  </span>
                ))}
              </div>
            )}

            {/* Trattamenti fatti → tutto quello che passa in cassa */}
            {!['completato', 'annullato', 'no_show'].includes(sel.stato) && (
              <div style={{ border: '1px dashed var(--line)', borderRadius: 10, padding: '8px 10px', margin: '8px 0' }}>
                <div className="muted small" style={{ marginBottom: 6 }}>In cassa porto:</div>
                <div className="row wrap" style={{ gap: 6 }}>
                  <span className="tag-sage">{sel.service?.nome || 'Prestazione'} · €{(sel.prezzo ?? sel.service?.prezzo ?? 0).toFixed(2)}</span>
                  {extra.map((x, xi) => (
                    <span key={xi} className="tag" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      ＋ {x.nome} · €{(x.prezzo || 0).toFixed(2)}
                      <button className="linkbtn" onClick={() => setExtra(extra.filter((_, j) => j !== xi))}>✕</button>
                    </span>
                  ))}
                </div>
                <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                  <select className="tselect sm" disabled={!can('appuntamenti')} value=""
                    onChange={e => { if (e.target.value) cambiaServizio(sel, e.target.value); }}>
                    <option value="">cambia servizio prenotato…</option>
                    {servizi.filter((s: any) => s.attivo && s._id !== sel.service?._id).map((s: any) => <option key={s._id} value={s._id}>{s.nome} · €{s.prezzo}</option>)}
                  </select>
                  <select className="tselect sm" value="" onChange={e => {
                    const s = servizi.find((x: any) => x._id === e.target.value);
                    if (s) setExtra([...extra, s]);
                  }}>
                    <option value="">＋ altro trattamento fatto…</option>
                    {servizi.filter((s: any) => s.attivo && s._id !== sel.service?._id && !extra.some((x: any) => x._id === s._id))
                      .map((s: any) => <option key={s._id} value={s._id}>{s.nome} · €{s.prezzo}</option>)}
                  </select>
                </div>
              </div>
            )}

            {move ? (
              <>
                <div className="formgrid" style={{ marginTop: 10 }}>
                  <div className="field"><span>Data</span><input type="date" value={moveData} onChange={e => setMoveData(e.target.value)} /></div>
                  <div className="field"><span>Ora</span><input type="time" value={moveOra} onChange={e => setMoveOra(e.target.value)} /></div>
                  <div className="field"><span>Durata (min)</span><input type="number" min={10} step={15} value={moveDur} onChange={e => setMoveDur(e.target.value)} /></div>
                  <div className="field"><span>Operatore</span>
                    <select value={moveOp} onChange={e => setMoveOp(e.target.value)}>
                      <option value="">— salone —</option>
                      {opsVista.map(o => <option key={o._id} value={o._id}>{o.nome}</option>)}
                    </select>
                  </div>
                  <div className="field wide"><span>Note</span><input value={moveNote} onChange={e => setMoveNote(e.target.value)} /></div>
                </div>
                <div className="row mt">
                  <button className="tbtn primary" onClick={() => salvaMove(sel)}>Salva modifica</button>
                  <button className="tbtn" onClick={() => setMove(false)}>Indietro</button>
                </div>
              </>
            ) : (
              <>
              <div className="tactions">
                {!['completato', 'annullato', 'no_show'].includes(sel.stato) && (
                  <button className="tbtn primary big" disabled={!can('vendita')} onClick={() => passaAlPagamento(sel)}>💶 PASSA AL PAGAMENTO →</button>
                )}
                {sel.stato === 'prenotato' && <button className="tbtn ok" disabled={!can('appuntamenti')} onClick={() => setStato(sel, 'confermato')}>✓ Conferma</button>}
                {sel.stato === 'confermato' && <button className="tbtn" disabled={!can('appuntamenti')} onClick={() => setStato(sel, 'completato')}>Completato</button>}
                <button className="tbtn" disabled={!can('appuntamenti')} onClick={() => apriMove(sel)}>✏️ Modifica / sposta</button>
                {!['annullato', 'no_show'].includes(sel.stato) && <button className="tbtn warn" disabled={!can('appuntamenti')} onClick={() => setStato(sel, 'annullato')}>Annulla</button>}
                <button className="tbtn danger" disabled={!can('appuntamenti')} onClick={() => elimina(sel)}>🗑 Elimina</button>
              </div>
              {!can('appuntamenti') && <p className="muted small" style={{ marginTop: 6 }}>Le azioni sono disattivate: serve il permesso "Agenda: crea/modifica" — lo spunta il titolare sulla tua scheda operatore.</p>}
              </>
            )}
            <button className="linkbtn" style={{ marginTop: 12 }} onClick={() => { setSel(null); setMove(false); setVediTel(false); }}>Chiudi</button>
          </div>
        </div>
      )}

      {/* Nuovo appuntamento */}
      {form && (
        <div className="pk-overlay" onClick={() => setForm(false)}>
          <div className="tmodal wide" onClick={e => e.stopPropagation()}>
            <h3>Nuovo appuntamento</h3>
            {err && <div className="alert err">{err}</div>}
            <div className="formgrid">
              <div className="field wide">
                <span>Cliente *</span>
                <div className="row" style={{ gap: 8 }}>
                  <input placeholder="Cerca nome o telefono…" value={cercaCli} onChange={e => setCercaCli(e.target.value)} style={{ flex: 1 }} />
                  <button type="button" className="tbtn" onClick={() => setCliForm(v => !v)}>{cliForm ? 'chiudi' : '＋ nuovo cliente'}</button>
                </div>
                {cliForm && (
                  <div className="row wrap" style={{ gap: 8, margin: '8px 0' }}>
                    <input placeholder="Nome *" value={nuovoCli.firstName} onChange={e => setNuovoCli({ ...nuovoCli, firstName: e.target.value })} style={{ minWidth: 130 }} />
                    <input placeholder="Cognome" value={nuovoCli.lastName} onChange={e => setNuovoCli({ ...nuovoCli, lastName: e.target.value })} style={{ minWidth: 130 }} />
                    <input placeholder="Telefono" value={nuovoCli.phone} onChange={e => setNuovoCli({ ...nuovoCli, phone: e.target.value })} style={{ minWidth: 140 }} />
                    <select value={nuovoCli.origine === 'operatore' ? nuovoCli.operatoreOrigine : 'salone'}
                      onChange={e => setNuovoCli({ ...nuovoCli, origine: e.target.value === 'salone' ? 'salone' : 'operatore', operatoreOrigine: e.target.value === 'salone' ? '' : e.target.value })}>
                      <option value="salone">Nuova del salone</option>
                      {opsVista.map(o => <option key={o._id} value={o._id}>Cliente di {o.nome}</option>)}
                    </select>
                    <button type="button" className="tbtn primary" onClick={creaCliente} disabled={!nuovoCli.firstName.trim()}>Crea e seleziona</button>
                  </div>
                )}
                <select value={nuovo.clientId} onChange={e => setNuovo({ ...nuovo, clientId: e.target.value })} size={4} className="tselect">
                  {clientiFiltrati.map(c => <option key={c._id} value={c._id}>{c.firstName} {c.lastName}{c.phone ? ` · ${c.phone}` : ''}</option>)}
                </select>
              </div>
              <div className="field"><span>Servizio</span>
                <select value={nuovo.serviceId} onChange={e => {
                  const s = servizi.find(x => x._id === e.target.value);
                  setNuovo({ ...nuovo, serviceId: e.target.value, operatorId: nuovo.operatorId || '', ora: '', durataMinuti: s ? String(s.durataMinuti) : nuovo.durataMinuti });
                }}>
                  <option value="">— si decide in negozio —</option>
                  {servizi.filter(s => s.attivo).map(s => <option key={s._id} value={s._id}>{s.nome} ({s.reparto} · {s.durataMinuti}′)</option>)}
                </select>
              </div>
              <div className="field"><span>Operatore</span>
                <select value={nuovo.operatorId} onChange={e => setNuovo({ ...nuovo, operatorId: e.target.value, ora: '' })}>
                  <option value="">— salone —</option>
                  {opsReparto.map(o => <option key={o._id} value={o._id}>{o.nome}</option>)}
                </select>
              </div>
              <div className="field"><span>Data</span>
                <input type="date" value={nuovo.data} onChange={e => setNuovo({ ...nuovo, data: e.target.value, ora: '' })} />
              </div>
              <div className="field"><span>Ora inizio</span>
                <input type="time" value={nuovo.ora} onChange={e => setNuovo({ ...nuovo, ora: e.target.value })} />
              </div>
              <div className="field"><span>Durata (min)</span>
                <input type="number" min={10} step={15} value={nuovo.durataMinuti} onChange={e => setNuovo({ ...nuovo, durataMinuti: e.target.value })} />
              </div>
              <div className="field wide"><span>Note / servizio richiesto</span>
                <input placeholder="Es. taglio + colpo di sole" value={nuovo.note} onChange={e => setNuovo({ ...nuovo, note: e.target.value })} />
              </div>
            </div>
            {slots.length > 0 && (
              <div className="slotrow mt">
                {slots.map(s => (
                  <button key={s.ora} disabled={!s.libera} className={`slotchip ${nuovo.ora === s.ora ? 'on' : ''} ${s.libera ? '' : 'off'}`}
                    onClick={() => setNuovo({ ...nuovo, ora: s.ora })}>{s.ora}</button>
                ))}
              </div>
            )}
            <div className="row mt">
              <button className="tbtn primary big" onClick={() => crea()} disabled={!nuovo.clientId || !nuovo.data || !nuovo.ora}>Registra in agenda</button>
              <button className="tbtn" onClick={() => setForm(false)}>Annulla</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
