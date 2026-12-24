import { useEffect, useMemo, useState } from 'react';
import api from '../api';

const dstr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtOra = (d: string) => new Date(d).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const REPARTI = ['parrucchiere', 'estetica', 'unghie', 'altro'];
const TAG: Record<string, { t: string; c: string }> = {
  prenotato: { t: 'Da confermare', c: 'wait' },
  confermato: { t: 'Confermato', c: '' },
  completato: { t: 'Completato', c: 'done' },
  annullato: { t: 'Annullato', c: 'off' },
  no_show: { t: 'No show', c: 'off' },
};

export default function Agenda() {
  const [vista, setVista] = useState<'giorno' | 'settimana' | 'mese'>('giorno');
  const [giorno, setGiorno] = useState(dstr(new Date()));
  const [weekStart, setWeekStart] = useState(() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; });
  const [mese, setMese] = useState(() => { const d = new Date(); d.setDate(1); return d; });
  const [fReparto, setFReparto] = useState('');
  const [fOperatore, setFOperatore] = useState('');

  const [appuntamenti, setAppuntamenti] = useState<any[]>([]);
  const [operatori, setOperatori] = useState<any[]>([]);
  const [servizi, setServizi] = useState<any[]>([]);
  const [clienti, setClienti] = useState<any[]>([]);
  const [sel, setSel] = useState<any | null>(null);
  const [form, setForm] = useState(false);
  const [nuovo, setNuovo] = useState({ clientId: '', serviceId: '', operatorId: '', data: dstr(new Date()), ora: '', durataMinuti: '60', note: '' });
  const [cercaCli, setCercaCli] = useState('');
  const [nuovoCli, setNuovoCli] = useState({ firstName: '', lastName: '', phone: '', origine: 'salone', operatoreOrigine: '' });
  const [cliForm, setCliForm] = useState(false);
  const [slots, setSlots] = useState<{ ora: string; libera: boolean }[]>([]);
  const [err, setErr] = useState('');
  const [incMetodo, setIncMetodo] = useState('contanti');

  const giorni = useMemo(() => Array.from({ length: 7 }, (_, i) => { const d = new Date(weekStart); d.setDate(d.getDate() + i); return d; }), [weekStart]);

  // Settimane che coprono il mese visibile (griglia lun–dom)
  const settimaneMese = useMemo(() => {
    const primo = new Date(mese.getFullYear(), mese.getMonth(), 1);
    const ultimo = new Date(mese.getFullYear(), mese.getMonth() + 1, 0);
    const start = new Date(primo); start.setDate(1 - ((primo.getDay() + 6) % 7));
    const weeks: Date[][] = [];
    const d = new Date(start);
    do {
      weeks.push(Array.from({ length: 7 }, () => { const x = new Date(d); d.setDate(d.getDate() + 1); return x; }));
    } while (d <= ultimo);
    return weeks;
  }, [mese]);

  const from = vista === 'giorno' ? giorno : vista === 'settimana' ? dstr(giorni[0]) : dstr(settimaneMese[0][0]);
  const to = vista === 'giorno' ? giorno : vista === 'settimana' ? dstr(giorni[6]) : dstr(settimaneMese[settimaneMese.length - 1][6]);

  const carica = () => {
    const params: any = { from, to };
    if (fReparto) params.reparto = fReparto;
    if (fOperatore) params.operatore = fOperatore;
    api.get('/appointments', { params }).then(r => setAppuntamenti(r.data || [])).catch(() => {});
  };
  useEffect(carica, [from, to, fReparto, fOperatore]);
  useEffect(() => {
    api.get('/operators/all').then(r => setOperatori(r.data || [])).catch(() => {});
    api.get('/services/all').then(r => setServizi(r.data || [])).catch(() => {});
    api.get('/clients').then(r => setClienti(r.data || [])).catch(() => {});
  }, []);

  // Disponibilità operatore nel form
  useEffect(() => {
    setSlots([]);
    if (!nuovo.serviceId || !nuovo.data || !nuovo.operatorId) return;
    api.get('/public/slots', { params: { serviceId: nuovo.serviceId, data: nuovo.data, operatorId: nuovo.operatorId } })
      .then(r => setSlots(r.data.slots || [])).catch(() => {});
  }, [nuovo.serviceId, nuovo.data, nuovo.operatorId]);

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

  const servizioScelto = servizi.find(s => s._id === nuovo.serviceId);
  const opsReparto = operatori.filter(o => o.attivo && !(o.permessi || []).includes('master') && (!servizioScelto || o.reparti?.includes(servizioScelto.reparto)));
  const clientiFiltrati = clienti.filter(c => !cercaCli || `${c.firstName} ${c.lastName} ${c.email}`.toLowerCase().includes(cercaCli.toLowerCase()));
  const delGiorno = (g: Date | string) => appuntamenti.filter(a => dstr(new Date(a.data)) === (typeof g === 'string' ? g : dstr(g)));

  // Cliente veloce al telefono: basta il nome, email/telefono se ce li danno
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
      // Operatore occupato: dal gestionale si può forzare (tempo tecnico di posa)
      if (d?.conflict && confirm(`${d.message}\n\nInserire comunque in sovrapposizione? (es. colore in posa mentre si fa una piega)`)) return crea(true);
      setErr(d?.message || 'Errore creazione');
    }
  };
  const setStato = async (a: any, stato: string) => {
    try { await api.patch(`/appointments/${a._id}/stato`, { stato }); setSel(null); carica(); } catch { /* noop */ }
  };
  // Modifica appuntamento: orario, durata, operatore, note — anche su confermato
  const [move, setMove] = useState(false);
  const [moveData, setMoveData] = useState('');
  const [moveOra, setMoveOra] = useState('');
  const [moveDur, setMoveDur] = useState('');
  const [moveOp, setMoveOp] = useState('');
  const [moveNote, setMoveNote] = useState('');
  const apriMove = (a: any) => {
    const d = new Date(a.data);
    setMoveData(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    setMoveOra(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    setMoveDur(String(Math.round((new Date(a.fine).getTime() - d.getTime()) / 60000)));
    setMoveOp(String(a.operator?._id || a.operator || ''));
    setMoveNote(a.note || '');
    setMove(true);
  };
  const salvaMove = async (a: any, forza = false) => {
    setErr('');
    try {
      await api.patch(`/appointments/${a._id}`, {
        data: moveData, ora: moveOra,
        durataMinuti: Number(moveDur) > 0 ? Number(moveDur) : undefined,
        operatorId: moveOp, note: moveNote,
        forzaOverlap: forza || undefined,
      });
      setMove(false); setSel(null); carica();
    } catch (e: any) {
      const d = e?.response?.data;
      if (d?.conflict && confirm(`${d.message}\n\nSalvare comunque in sovrapposizione? (tempo tecnico di posa)`)) return salvaMove(a, true);
      setErr(d?.message || 'Errore modifica');
    }
  };
  // Badge ↔ quando due appuntamenti dello stesso operatore si sovrappongono (posa)
  const sovra = (a: any) => a.operator && appuntamenti.some(b =>
    b._id !== a._id && !['annullato', 'no_show'].includes(b.stato) &&
    String(b.operator?._id || b.operator) === String(a.operator?._id || a.operator) &&
    new Date(b.data) < new Date(a.fine) && new Date(b.fine) > new Date(a.data));
  const nomeOp = (ref: any) => operatori.find(o => String(o._id) === String(ref?._id || ref))?.nome || '—';
  const acquisisci = async (a: any) => {
    try {
      await api.patch(`/clients/${a.client._id}/acquisizione`, { operatoreId: a.operator?._id || a.operator });
      setSel(null); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore acquisizione'); }
  };
  // Incasso diretto da agenda: crea la vendita collegata (operatore+cliente
  // vengono da soli → conteggio operatori e split salone/propri corretti)
  const incassa = async (a: any) => {
    setErr('');
    if (!confirm(`Incassare € ${(a.prezzo || 0).toFixed(2)} di ${a.client?.firstName || 'questo cliente'} come ${incMetodo.toUpperCase()}?`)) return;
    try {
      const { data } = await api.post(`/appointments/${a._id}/incassa`, { metodo: incMetodo });
      setSel(null); carica();
      alert(`Incassato — vendita n. ${data?.sale?.numero || ''}`);
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore incasso'); }
  };
  const elimina = async (a: any) => {
    if (!confirm(`Eliminare definitivamente l'appuntamento di ${a.client?.firstName || 'questo cliente'} del ${new Date(a.data).toLocaleDateString('it-IT')}?`)) return;
    try { await api.delete(`/appointments/${a._id}`); setSel(null); carica(); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore eliminazione'); }
  };
  const sposta = (n: number) => {
    if (vista === 'giorno') { const d = new Date(giorno + 'T12:00:00'); d.setDate(d.getDate() + n); setGiorno(dstr(d)); }
    else if (vista === 'settimana') { const d = new Date(weekStart); d.setDate(d.getDate() + n * 7); setWeekStart(d); }
    else setMese(new Date(mese.getFullYear(), mese.getMonth() + n, 1));
  };

  // Gli operatori 'master' (titolare/admin) non prendono appuntamenti: niente
  // colonna né scelta — restano per gestione e permessi.
  const opPren = (o: any) => o.attivo && !(o.permessi || []).includes('master');
  const opsVista = operatori.filter(o => opPren(o) && (!fReparto || o.reparti?.includes(fReparto)) && (!fOperatore || o._id === fOperatore));
  const senzaOp = delGiorno(giorno).filter(a => !a.operator);

  return (
    <div className="fade-in">
      <div className="row between mb wrap">
        <div className="row wrap">
          <div className="seg">
            <button className={vista === 'giorno' ? 'on' : ''} onClick={() => setVista('giorno')}>Giorno</button>
            <button className={vista === 'settimana' ? 'on' : ''} onClick={() => setVista('settimana')}>Settimana</button>
            <button className={vista === 'mese' ? 'on' : ''} onClick={() => setVista('mese')}>Mese</button>
          </div>
          <button className="btn alt sm" onClick={() => sposta(-1)}>‹</button>
          <strong>
            {vista === 'giorno'
              ? new Date(giorno + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })
              : vista === 'settimana'
                ? `${giorni[0].toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })} — ${giorni[6].toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}`
                : mese.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}
          </strong>
          <button className="btn alt sm" onClick={() => sposta(1)}>›</button>
          {vista === 'giorno' && <input type="date" value={giorno} onChange={e => setGiorno(e.target.value)} className="datepick" />}
        </div>
        <div className="row wrap">
          <select value={fReparto} onChange={e => { setFReparto(e.target.value); setFOperatore(''); }}>
            <option value="">Tutti i reparti</option>
            {REPARTI.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
          <select value={fOperatore} onChange={e => setFOperatore(e.target.value)}>
            <option value="">Tutti gli operatori</option>
            {operatori.filter(o => opPren(o) && (!fReparto || o.reparti?.includes(fReparto))).map(o => <option key={o._id} value={o._id}>{o.nome}</option>)}
          </select>
          <button className="btn" onClick={() => setForm(v => !v)}>＋ Appuntamento</button>
        </div>
      </div>

      {form && (
        <div className="mPanel">
          <h3>Nuovo appuntamento</h3>
          {err && <div className="err mb">{err}</div>}
          <div className="formgrid">
            <div className="field wide">
              <span>Cliente *</span>
              <div className="row" style={{ gap: 8 }}>
                <input placeholder="Cerca nome o email…" value={cercaCli} onChange={e => setCercaCli(e.target.value)} style={{ flex: 1 }} />
                <button type="button" className="btn alt sm" onClick={() => setCliForm(v => !v)}>{cliForm ? 'chiudi' : '＋ nuovo'}</button>
              </div>
              {cliForm && (
                <div className="row wrap" style={{ gap: 8, margin: '8px 0' }}>
                  <input placeholder="Nome *" value={nuovoCli.firstName} onChange={e => setNuovoCli({ ...nuovoCli, firstName: e.target.value })} style={{ minWidth: 120 }} />
                  <input placeholder="Cognome" value={nuovoCli.lastName} onChange={e => setNuovoCli({ ...nuovoCli, lastName: e.target.value })} style={{ minWidth: 120 }} />
                  <input placeholder="Telefono (se ce lo lascia)" value={nuovoCli.phone} onChange={e => setNuovoCli({ ...nuovoCli, phone: e.target.value })} style={{ minWidth: 140 }} />
                  <select value={nuovoCli.origine === 'operatore' ? nuovoCli.operatoreOrigine : 'salone'}
                    onChange={e => setNuovoCli({ ...nuovoCli, origine: e.target.value === 'salone' ? 'salone' : 'operatore', operatoreOrigine: e.target.value === 'salone' ? '' : e.target.value })}>
                    <option value="salone">Nuova del salone</option>
                    {operatori.filter(o => o.attivo && !(o.permessi || []).includes('master')).map(o => <option key={o._id} value={o._id}>Cliente di {o.nome}</option>)}
                  </select>
                  <button type="button" className="btn sm" onClick={creaCliente} disabled={!nuovoCli.firstName.trim()}>Crea e seleziona</button>
                </div>
              )}
              <select value={nuovo.clientId} onChange={e => setNuovo({ ...nuovo, clientId: e.target.value })} size={4} style={{ height: 'auto' }}>
                {clientiFiltrati.map(c => <option key={c._id} value={c._id}>{c.firstName} {c.lastName}{c.email ? ` — ${c.email}` : ''}{c.phone ? ` · ${c.phone}` : ''}</option>)}
              </select>
            </div>
            <div className="field"><span>Servizio</span>
              <select value={nuovo.serviceId} onChange={e => {
                const s = servizi.find(x => x._id === e.target.value);
                setNuovo({ ...nuovo, serviceId: e.target.value, operatorId: '', ora: '', durataMinuti: s ? String(s.durataMinuti) : nuovo.durataMinuti });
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
              <input type="time" value={nuovo.ora} onChange={e => setNuovo({ ...nuovo, ora: e.target.value })} list="slot-op" />
            </div>
            <div className="field"><span>Durata blocco (min)</span>
              <input type="number" min={10} step={15} value={nuovo.durataMinuti}
                onChange={e => setNuovo({ ...nuovo, durataMinuti: e.target.value })} />
              {nuovo.ora && Number(nuovo.durataMinuti) > 0 && (
                <small className="muted">blocca l'operatore {nuovo.ora} → {new Date(new Date(`2000-01-01T${nuovo.ora}:00`).getTime() + Number(nuovo.durataMinuti) * 60000).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</small>
              )}
            </div>
            <div className="field wide"><span>Note / servizio richiesto</span>
              <input placeholder="Es. taglio + colpo di sole — se non ha scelto dal listino" value={nuovo.note} onChange={e => setNuovo({ ...nuovo, note: e.target.value })} />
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
          <div className="mt"><button className="btn" onClick={() => crea()} disabled={!nuovo.clientId || !nuovo.data || !nuovo.ora}>Registra in agenda</button></div>
        </div>
      )}

      {/* Vista GIORNO: una colonna per operatore */}
      {vista === 'giorno' && (
        <div className="cal-ops">
          {opsVista.map(o => (
            <div key={o._id} className="cal-ocol">
              <div className="opname">{o.nome}<small>{(o.reparti || []).join(' · ')}</small></div>
              {delGiorno(giorno).filter(a => a.operator?._id === o._id || a.operator === o._id).map(a => (
                <div key={a._id} className={`appt ${TAG[a.stato]?.c || ''}`} onClick={() => setSel(a)}>
                  <b>{fmtOra(a.data)}–{fmtOra(a.fine)}</b>{sovra(a) && <span title="Sovrapposto ad altro appuntamento (tempo tecnico)"> ↔</span>}
                  {a.ritardoMin > 0 && <span style={{ color: '#b45309' }} title={`La cliente arriva ~${a.ritardoMin}' tardi`}> 🕐+{a.ritardoMin}′</span>}
                  {a.client?.firstName} {a.client?.lastName}
                  <small>{a.service?.nome || a.note || 'Da definire'}</small>
                </div>
              ))}
            </div>
          ))}
          <div className="cal-ocol">
            <div className="opname">Salone<small>senza operatore</small></div>
            {senzaOp.map(a => (
              <div key={a._id} className={`appt ${TAG[a.stato]?.c || ''}`} onClick={() => setSel(a)}>
                <b>{fmtOra(a.data)}</b>{a.ritardoMin > 0 && <span style={{ color: '#b45309' }} title={`La cliente arriva ~${a.ritardoMin}' tardi`}> 🕐+{a.ritardoMin}′</span>}
                {a.client?.firstName} {a.client?.lastName}
                <small>{a.service?.nome || a.note || 'Da definire'}</small>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Vista SETTIMANA */}
      {vista === 'settimana' && (
        <div className="cal-week">
          {giorni.map(g => (
            <div key={dstr(g)} className={`cal-day ${dstr(g) === dstr(new Date()) ? 'oggi' : ''}`}>
              <div className="giorno">{g.toLocaleDateString('it-IT', { weekday: 'short' })}</div>
              <div className="numero">{g.getDate()}</div>
              {delGiorno(g).map(a => (
                <div key={a._id} className={`appt ${TAG[a.stato]?.c || ''}`} onClick={() => setSel(a)}>
                  <b>{fmtOra(a.data)}–{fmtOra(a.fine)} {a.operator?.nome || '?'}</b>{a.ritardoMin > 0 && <span style={{ color: '#b45309' }}> 🕐+{a.ritardoMin}′</span>}
                  {a.client?.firstName}
                  <small>{a.service?.nome || a.note || 'Da definire'}</small>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Vista MESE: griglia settimane × giorni */}
      {vista === 'mese' && (
        <div className="cal-month">
          {['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'].map(g => <div key={g} className="cal-month-hd">{g}</div>)}
          {settimaneMese.flat().map(g => (
            <div key={dstr(g)}
              className={`cal-mday ${g.getMonth() !== mese.getMonth() ? 'fuori' : ''} ${dstr(g) === dstr(new Date()) ? 'oggi' : ''}`}
              onClick={() => { setGiorno(dstr(g)); setVista('giorno'); }} title="Apri il giorno">
              <div className="mday-num">{g.getDate()}</div>
              {delGiorno(g).map(a => (
                <div key={a._id} className={`appt mini ${TAG[a.stato]?.c || ''}`}
                  onClick={e => { e.stopPropagation(); setSel(a); }}>
                  <b>{fmtOra(a.data)}–{fmtOra(a.fine)}</b>{a.ritardoMin > 0 ? ` 🕐+${a.ritardoMin}′` : ''} {a.client?.firstName} {a.operator?.nome ? `· ${a.operator.nome}` : ''}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {sel && (
        <div className="mPanel">
          <div className="row between">
            <h3>{fmtOra(sel.data)} · {sel.client?.firstName} {sel.client?.lastName}</h3>
            <button className="btn alt sm" onClick={() => setSel(null)}>✕ Chiudi</button>
          </div>
          <p className="small">
            {sel.service?.nome || 'Servizio da definire in negozio'} · {fmtOra(sel.data)}–{fmtOra(sel.fine)}{sel.service || sel.prezzo ? ` · € ${Number(sel.prezzo ?? sel.service?.prezzo).toFixed(2)}` : ''}
            <br />Operatore: {sel.operator?.nome || 'salone'} · reparto {sel.reparto} · origine {sel.origine}
            {sel.client && (
              <><br />Cliente:{' '}
                {sel.client.origine === 'operatore' && sel.client.operatoreOrigine
                  ? <>originaria di <b>{nomeOp(sel.client.operatoreOrigine)}</b> (resta sua anche se assegnata ad altri)</>
                  : sel.client.acquisitaDa
                    ? <>del salone — acquisita da <b>{nomeOp(sel.client.acquisitaDa)}</b></>
                    : 'del salone'}
              </>
            )}
            {sel.note && <><br />Note: {sel.note}</>}
          </p>
          {selCards.length > 0 && (
            <div className="row wrap mb" style={{ gap: 6 }}>
              {selCards.map(cd => (
                <span key={cd._id} className="tag" style={{ background: '#fdf3d8', gap: 6 }}>
                  🎫 {cd.nome} — {cd.usate}/{cd.totale} usate
                  <button className="btn sm" onClick={() => scalaCard(cd)}>Scala 1</button>
                </span>
              ))}
            </div>
          )}
          {sel.client && sel.client.origine !== 'operatore' && !sel.client.acquisitaDa && sel.operator && (
            <div className="row mb">
              <button className="btn alt sm" onClick={() => acquisisci(sel)}>
                ★ È diventata cliente di {sel.operator?.nome}
              </button>
            </div>
          )}
          {!sel.service && (
            <div className="row mb">
              <span className="small muted">Abbina il servizio scelto in negozio:</span>
              <select defaultValue="" onChange={async e => {
                if (!e.target.value) return;
                try { await api.patch(`/appointments/${sel._id}`, { serviceId: e.target.value }); carica(); setSel(null); }
                catch (ex: any) { setErr(ex?.response?.data?.message || 'Errore'); }
              }}>
                <option value="">— scegli servizio —</option>
                {servizi.filter(s => s.attivo).map(s => <option key={s._id} value={s._id}>{s.nome} · € {s.prezzo}</option>)}
              </select>
            </div>
          )}
          <div className="row wrap">
            <span className={`tag ${TAG[sel.stato]?.c || ''}`}>{TAG[sel.stato]?.t || sel.stato}</span>
            {sel.stato === 'prenotato' && <button className="btn sm" onClick={() => setStato(sel, 'confermato')}>Conferma</button>}
            {(sel.stato === 'prenotato' || sel.stato === 'confermato') && <>
              <button className="btn alt sm" onClick={() => setStato(sel, 'completato')}>Completato</button>
              <button className="btn alt sm" onClick={() => setStato(sel, 'no_show')}>No show</button>
              <button className="btn danger sm" onClick={() => setStato(sel, 'annullato')}>Annulla</button>
            </>}
            {!sel.sale && sel.stato !== 'annullato' && sel.stato !== 'no_show' && (
              <span className="row" style={{ gap: 4 }}>
                <select value={incMetodo} onChange={e => setIncMetodo(e.target.value)}
                  style={{ padding: '5px 8px', borderRadius: 8, border: '1.5px solid var(--line)' }}>
                  <option value="contanti">contanti</option><option value="pos">pos</option>
                  <option value="mypos">mypos</option><option value="bonifico">bonifico</option>
                </select>
                <button className="btn sm" onClick={() => incassa(sel)}>💶 Incassa</button>
              </span>
            )}
            {sel.sale && <span className="tag" style={{ background: '#eef2ea', color: '#5c6e62' }}>💶 incassato</span>}
            {sel.stato !== 'completato' &&
              <button className="btn alt sm" onClick={() => move ? setMove(false) : apriMove(sel)}>{move ? '✕ chiudi modifica' : '✏️ Modifica'}</button>}
            {(sel.stato === 'annullato' || sel.stato === 'no_show') && <>
              <button className="btn sm" onClick={() => setStato(sel, 'prenotato')}>↺ Riapri</button>
              <button className="btn danger sm" onClick={() => elimina(sel)}>elimina</button>
            </>}
          </div>
          {move && (
            <div className="mt" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <label className="small">Data <input type="date" value={moveData} onChange={e => setMoveData(e.target.value)} /></label>
              <label className="small">Ora <input type="time" value={moveOra} onChange={e => setMoveOra(e.target.value)} /></label>
              <label className="small">Durata min <input type="number" min={10} step={15} style={{ width: 70 }} value={moveDur} onChange={e => setMoveDur(e.target.value)} /></label>
              <label className="small">Operatore <select value={moveOp} onChange={e => setMoveOp(e.target.value)}>
                <option value="">— salone —</option>
                {operatori.filter(opPren).map(o => <option key={o._id} value={o._id}>{o.nome}</option>)}
              </select></label>
              <input placeholder="Note" style={{ flex: 1, minWidth: 160 }} value={moveNote} onChange={e => setMoveNote(e.target.value)} />
              <button className="btn sm" onClick={() => salvaMove(sel)}>💾 Salva modifiche</button>
              <span className="muted small">riduci la durata per accorciare · se l'operatore è occupato ti chiede conferma (posa)</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
