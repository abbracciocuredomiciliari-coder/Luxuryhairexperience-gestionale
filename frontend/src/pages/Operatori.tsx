import { useEffect, useState } from 'react';
import api from '../api';

const REPARTI = ['parrucchiere', 'estetica', 'unghie', 'altro'];
const GIORNI = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];

// Permessi cassa touch assegnabili dal titolare — 'master' = nessun limite
const PERMESSI: { k: string; label: string }[] = [
  { k: 'master', label: '⭐ Master — tutto + sicurezza (PIN operatori, passkey)' },
  { k: 'gestionale', label: '🖥 Gestionale completo — può passare dalla cassa al PC' },
  { k: 'rubrica', label: '📞 Vede telefoni e contatti (le proprie clienti sempre)' },
  { k: 'appuntamenti', label: 'Agenda: crea/modifica' },
  { k: 'vendita', label: 'Incassa + scontrino cortesia' },
  { k: 'rt_emetti', label: 'Emette documento RT' },
  { k: 'reso_cambio', label: 'Reso / cambio / buoni' },
  { k: 'storno', label: 'Storno vendita' },
  { k: 'void', label: '⛔ VOID fiscale' },
  { k: 'sconto', label: 'Sconti e prezzo libero' },
  { k: 'cassa_mov', label: 'Entrata / Uscita / movimenti' },
  { k: 'cassa_chiusura', label: 'Chiusura cassa + rapporti RT' },
  { k: 'storico', label: 'Storico vendite e report' },
  { k: 'magazzino', label: 'Boutique / prodotti / ordini' },
  { k: 'listino', label: 'Modifica prezzi listino' },
];

export default function Operatori() {
  const [operatori, setOperatori] = useState<any[]>([]);
  const [daAssegnare, setDaAssegnare] = useState<any[]>([]);
  const [edit, setEdit] = useState<any | null>(null);
  const [nuovo, setNuovo] = useState({ nome: '', reparti: [] as string[] });
  const [ferie, setFerie] = useState('');
  const [err, setErr] = useState('');
  const [salone, setSalone] = useState<any[] | null>(null);
  const [salMsg, setSalMsg] = useState('');
  const [repMese, setRepMese] = useState(new Date().toISOString().slice(0, 7));
  const [report, setReport] = useState<any | null>(null);

  const carica = () => {
    api.get('/operators/all').then(r => setOperatori(r.data || []));
    api.get('/operators/da-assegnare').then(r => setDaAssegnare(r.data || []));
    api.get('/salon').then(r => setSalone(r.data.turni || []));
  };
  useEffect(() => { carica(); }, []);

  const crea = async () => {
    setErr('');
    try {
      await api.post('/operators', nuovo);
      setNuovo({ nome: '', reparti: [] }); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore'); }
  };

  const salva = async (o: any) => {
    setErr('');
    try {
      await api.put(`/operators/${o._id}`, o); setEdit(null); carica();
    } catch (e: any) {
      setErr(e?.response?.data?.message || 'Errore salvataggio — riprova');
    }
  };
  // PIN personale cassa touch: lo decide il titolare, l'operatore non lo vede qui
  const salvaPin = async (o: any, rimuovi = false) => {
    setErr('');
    try {
      await api.post(`/operators/${o._id}/pin`, { pin: rimuovi ? '' : (edit?.pinCassa || '') });
      setEdit(edit ? { ...edit, pinCassa: '' } : edit); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore PIN'); }
  };
  const toggleAttivo = async (o: any) => {
    try { await api.put(`/operators/${o._id}`, { attivo: !o.attivo }); carica(); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore'); }
  };
  const elimina = async (o: any) => {
    if (!confirm(`Eliminare definitivamente ${o.nome}?`)) return;
    try { await api.delete(`/operators/${o._id}`); carica(); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore eliminazione'); }
  };
  const addFerie = async (o: any) => {
    if (!ferie) return;
    await api.post(`/operators/${o._id}/assenze`, { giorni: [ferie] });
    setFerie(''); carica();
  };
  const delFerie = async (o: any, g: string) => {
    await api.post(`/operators/${o._id}/assenze`, { giorni: [g], rimuovi: true });
    carica();
  };
  const assegna = async (appId: string, operatorId: string) => {
    try { await api.patch(`/appointments/${appId}`, { operatorId }); carica(); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore assegnazione'); }
  };

  const setTurno = (o: any, i: number, campo: string, val: any) => {
    const turni = [...(o.turni || Array(7).fill({ attivo: false, inizio: '09:00', fine: '19:00', pausaInizio: '13:00', pausaFine: '14:00' }))];
    turni[i] = { ...turni[i], [campo]: val };
    setEdit({ ...o, turni });
  };

  const caricaFoto = (file: File | undefined, done: (foto: any) => void) => {
    if (!file) return;
    if (file.size > 400 * 1024) { setErr('Foto troppo grande — max 400 KB'); return; }
    const rd = new FileReader();
    rd.onload = () => done({ nome: file.name, tipo: file.type, dati: String(rd.result).split(',')[1] });
    rd.readAsDataURL(file);
  };

  const caricaReport = () => {
    api.get('/stats/operatori', { params: { mese: repMese } })
      .then(r => setReport(r.data))
      .catch(e => setErr(e?.response?.data?.message || 'Errore report'));
  };
  const csvReport = () => {
    if (!report) return;
    const righe = [['Operatore', 'Appuntamenti', 'Completati', 'App. clienti proprie', '€ clienti proprie', '€ fatturato totale', 'Clienti acquisite nel mese'],
      ...report.righe.map((r: any) => [r.operatore.nome, r.appuntamenti, r.completati, r.appuntamentiClientiProprie,
        r.fatturatoClientiProprie.toFixed(2), r.fatturato.toFixed(2), r.clientiAcquisite])];
    const csv = righe.map(r => r.join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    a.download = `report-operatori-${report.mese}.csv`; a.click();
  };
  const setSal = (i: number, campo: string, val: any) =>
    setSalone(s => { const t = [...(s || [])]; t[i] = { ...t[i], [campo]: val }; return t; });
  const salvaSalone = async () => {
    setSalMsg('');
    try { await api.put('/salon', { turni: salone }); setSalMsg('Orari salvati'); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore salvataggio orari'); }
  };

  return (
    <div className="fade-in">
      <div className="row between mb">
        <h3>Operatori, turni e ferie</h3>
      </div>
      {err && <div className="err mb">{err}</div>}

      <div className="mPanel">
        <div className="row between wrap">
          <h3>Report mensile operatori</h3>
          <div className="row">
            <input type="month" value={repMese} onChange={e => setRepMese(e.target.value)} />
            <button className="btn sm" onClick={caricaReport}>Calcola</button>
            {report && <button className="btn alt sm" onClick={csvReport}>⬇ Scarica CSV</button>}
          </div>
        </div>
        <p className="muted small">Appuntamenti e fatturato contano solo gli appuntamenti <b>completati</b> del mese. "Clienti proprie" = clienti originarie dell'operatore oppure clienti del salone che ha acquisito.</p>
        {report && (
          <table className="tbl mt">
            <thead><tr><th>Operatore</th><th className="r">Appuntamenti</th><th className="r">Completati</th><th className="r">App. clienti proprie</th><th className="r">€ clienti proprie</th><th className="r">€ totale</th><th className="r">Acquisite nel mese</th></tr></thead>
            <tbody>
              {report.righe.filter((r: any) => r.appuntamenti > 0 || r.operatore.attivo).map((r: any) => (
                <tr key={r.operatore._id}>
                  <td><b>{r.operatore.nome}</b>{!r.operatore.attivo && <span className="tag off"> off</span>}</td>
                  <td className="r">{r.appuntamenti}</td>
                  <td className="r">{r.completati}</td>
                  <td className="r">{r.appuntamentiClientiProprie}</td>
                  <td className="r">€ {r.fatturatoClientiProprie.toFixed(2)}</td>
                  <td className="r"><b>€ {r.fatturato.toFixed(2)}</b></td>
                  <td className="r">{r.clientiAcquisite}</td>
                </tr>
              ))}
              <tr>
                <td><b>Totale salone</b>{report.nonAssegnati > 0 && <small className="muted"> (di cui {report.nonAssegnati} senza operatore)</small>}</td>
                <td className="r"><b>{report.righe.reduce((s: number, r: any) => s + r.appuntamenti, 0) + report.nonAssegnati}</b></td>
                <td className="r"><b>{report.righe.reduce((s: number, r: any) => s + r.completati, 0)}</b></td>
                <td className="r"><b>{report.righe.reduce((s: number, r: any) => s + r.appuntamentiClientiProprie, 0)}</b></td>
                <td className="r"><b>€ {report.righe.reduce((s: number, r: any) => s + r.fatturatoClientiProprie, 0).toFixed(2)}</b></td>
                <td className="r"><b>€ {(report.righe.reduce((s: number, r: any) => s + r.fatturato, 0) + report.totaleFatturatoSenzaOp).toFixed(2)}</b></td>
                <td className="r"><b>{report.righe.reduce((s: number, r: any) => s + r.clientiAcquisite, 0)}</b></td>
              </tr>
            </tbody>
          </table>
        )}
      </div>

      {!!daAssegnare.length && (
        <div className="mPanel">
          <h3>Appuntamenti senza operatore ({daAssegnare.length})</h3>
          <table className="tbl">
            <thead><tr><th>Data</th><th>Cliente</th><th>Servizio</th><th>Assegna a</th></tr></thead>
            <tbody>{daAssegnare.map(a => (
              <tr key={a._id}>
                <td>{new Date(a.data).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                <td>{a.client?.firstName} {a.client?.lastName}</td>
                <td>{a.service?.nome}</td>
                <td><select value="" onChange={e => e.target.value && assegna(a._id, e.target.value)}>
                  <option value="">— scegli —</option>
                  {operatori.filter(o => o.attivo).map(o => <option key={o._id} value={o._id}>{o.nome}</option>)}
                </select></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {salone && (
        <div className="mPanel">
          <h3>Orari del salone</h3>
          <p className="muted small">Giorni e orari di apertura del negozio: valgono per tutti gli operatori senza un turno proprio. Per un'apertura straordinaria o un orario diverso, imposta il turno sul singolo operatore — vince sempre quello.</p>
          <table className="tbl">
            <thead><tr><th>Giorno</th><th>Aperto</th><th>Inizio</th><th>Fine</th><th>Pausa</th></tr></thead>
            <tbody>{GIORNI.map((g, i) => {
              const t = salone[i] || { aperto: false, inizio: '09:00', fine: '19:00' };
              return (
                <tr key={g}>
                  <td>{g}</td>
                  <td><input type="checkbox" checked={t.aperto} onChange={e => setSal(i, 'aperto', e.target.checked)} /></td>
                  <td><input type="time" value={t.inizio} disabled={!t.aperto} onChange={e => setSal(i, 'inizio', e.target.value)} /></td>
                  <td><input type="time" value={t.fine} disabled={!t.aperto} onChange={e => setSal(i, 'fine', e.target.value)} /></td>
                  <td>
                    <input type="time" value={t.pausaInizio || ''} disabled={!t.aperto} style={{ width: 80 }} onChange={e => setSal(i, 'pausaInizio', e.target.value)} />
                    <input type="time" value={t.pausaFine || ''} disabled={!t.aperto} style={{ width: 80, marginLeft: 6 }} onChange={e => setSal(i, 'pausaFine', e.target.value)} />
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
          <button className="btn sm mt" onClick={salvaSalone}>Salva orari salone</button>
          {salMsg && <span className="muted small"> ✓ {salMsg}</span>}
        </div>
      )}

      <div className="mPanel">
        <h3>Aggiungi operatore</h3>
        <div className="row wrap">
          <input placeholder="Nome" value={nuovo.nome} onChange={e => setNuovo({ ...nuovo, nome: e.target.value })} />
          {REPARTI.map(r => (
            <label key={r} className="checkrow">
              <input type="checkbox" checked={nuovo.reparti.includes(r)}
                onChange={e => setNuovo({ ...nuovo, reparti: e.target.checked ? [...nuovo.reparti, r] : nuovo.reparti.filter(x => x !== r) })} />
              {r}
            </label>
          ))}
          <button className="btn sm" onClick={crea} disabled={!nuovo.nome}>Aggiungi</button>
        </div>
      </div>

      {operatori.map(o => (
        <div key={o._id} className="mPanel">
          <div className="row between wrap">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {o.foto?.dati
                ? <img src={`data:${o.foto.tipo};base64,${o.foto.dati}`} alt={o.nome} style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: '50%' }} />
                : <span style={{ width: 40, height: 40, borderRadius: '50%', background: 'var(--line)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, color: 'var(--muted)' }}>{o.nome.slice(0, 1)}</span>}
              {o.nome} {!o.attivo && <span className="tag off">disattivo</span>}
              {o.mostraSito === false && <span className="tag off">non sul sito</span>}
              {o.prenotabile === false && <span className="tag off" title="Lavora internamente: i clienti gli vengono assegnati dal gestionale, ma non e' prenotabile dal sito">solo interno</span>}
              {o.pinSet && <span className="tag" title="PIN cassa touch assegnato">🔑 PIN</span>}
              {(o.permessi || []).includes('master') && <span className="tag" title="Nessun limite sulla cassa touch">⭐ master</span>}
            </h3>
            <div className="row">
              <button className="btn alt sm" onClick={() => setEdit(edit?._id === o._id ? null : JSON.parse(JSON.stringify(o)))}>
                {edit?._id === o._id ? 'Chiudi' : 'Turni e reparti'}
              </button>
              <button className="linkbtn" onClick={() => toggleAttivo(o)}>{o.attivo ? 'disattiva' : 'attiva'}</button>
              <button className="linkbtn" onClick={() => elimina(o)}>elimina</button>
            </div>
          </div>
          <div className="row wrap">
            {(o.reparti || []).map((r: string) => <span key={r} className="tag alt">{r}</span>)}
          </div>

          {edit?._id === o._id && (
            <>
              <h4 className="mt">Reparti abilitati</h4>
              <div className="row wrap">
                {REPARTI.map(r => (
                  <label key={r} className="checkrow">
                    <input type="checkbox" checked={(edit.reparti || []).includes(r)}
                      onChange={e => setEdit({ ...edit, reparti: e.target.checked ? [...(edit.reparti || []), r] : (edit.reparti || []).filter((x: string) => x !== r) })} />
                    {r}
                  </label>
                ))}
              </div>
              <h4 className="mt">Turni settimanali <small className="muted">— se impostati vincono sull'orario del salone (anche aperture straordinarie)</small></h4>
              <table className="tbl">
                <thead><tr><th>Giorno</th><th>Attivo</th><th>Inizio</th><th>Fine</th><th>Pausa</th></tr></thead>
                <tbody>{GIORNI.map((g, i) => {
                  const t = (edit.turni || [])[i] || { attivo: false, inizio: '09:00', fine: '19:00', pausaInizio: '13:00', pausaFine: '14:00' };
                  return (
                    <tr key={g}>
                      <td>{g}</td>
                      <td><input type="checkbox" checked={t.attivo} onChange={e => setTurno(edit, i, 'attivo', e.target.checked)} /></td>
                      <td><input type="time" value={t.inizio} disabled={!t.attivo} onChange={e => setTurno(edit, i, 'inizio', e.target.value)} /></td>
                      <td><input type="time" value={t.fine} disabled={!t.attivo} onChange={e => setTurno(edit, i, 'fine', e.target.value)} /></td>
                      <td>
                        <input type="time" value={t.pausaInizio || ''} disabled={!t.attivo} style={{ width: 80 }} onChange={e => setTurno(edit, i, 'pausaInizio', e.target.value)} />
                        <input type="time" value={t.pausaFine || ''} disabled={!t.attivo} style={{ width: 80, marginLeft: 6 }} onChange={e => setTurno(edit, i, 'pausaFine', e.target.value)} />
                      </td>
                    </tr>
                  );
                })}</tbody>
              </table>
              <button className="btn sm mt" onClick={() => salva(edit)}>Salva turni e reparti</button>

              <h4 className="mt">Profilo sul sito — "La nostra squadra"</h4>
              <div className="formgrid">
                <div className="field wide"><span>Descrizione (ruolo, specialità, esperienza)</span>
                  <textarea rows={2} value={edit.descrizione || ''} onChange={e => setEdit({ ...edit, descrizione: e.target.value })}
                    placeholder="Es. Master colorist — 15 anni di esperienza in balayage e tagli sartoriali" /></div>
                <div className="field"><span>Foto</span>
                  <input type="file" accept="image/*" onChange={e => caricaFoto(e.target.files?.[0], f => setEdit({ ...edit, foto: f }))} />
                  {edit.foto?.dati && (
                    <div className="row" style={{ marginTop: 6 }}>
                      <img src={`data:${edit.foto.tipo};base64,${edit.foto.dati}`} alt="foto" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8 }} />
                      <button className="linkbtn" onClick={() => setEdit({ ...edit, foto: {} })}>rimuovi</button>
                    </div>
                  )}
                </div>
                <div className="field"><span>Pubblicazione</span>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, marginTop: 8 }}>
                    <input type="checkbox" checked={edit.mostraSito !== false} onChange={e => setEdit({ ...edit, mostraSito: e.target.checked })} />
                    Mostra nella squadra sul sito
                  </label>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, marginTop: 6 }}>
                    <input type="checkbox" checked={edit.prenotabile !== false} onChange={e => setEdit({ ...edit, prenotabile: e.target.checked })} />
                    Prenotabile dal sito <small className="muted">(off = solo interno: il gestionale gli assegna clienti)</small>
                  </label>
                </div>
              </div>

              <h4 className="mt">🔑 PIN personale cassa touch <small className="muted">— lo decide il titolare; l'operatore lo usa per identificarsi</small></h4>
              <div className="row">
                <input type="text" inputMode="numeric" placeholder={o.pinSet ? 'Nuovo PIN (4–8 cifre)' : 'Assegna PIN (4–8 cifre)'}
                  value={edit.pinCassa || ''} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                  onChange={e => setEdit({ ...edit, pinCassa: e.target.value.replace(/\D/g, '').slice(0, 8) })}
                  style={{ width: 190, WebkitTextSecurity: 'disc' } as any} />
                <button className="btn sm" onClick={() => salvaPin(o)} disabled={!edit.pinCassa || edit.pinCassa.length < 4}>
                  {o.pinSet ? 'Cambia PIN' : 'Assegna PIN'}
                </button>
                {o.pinSet && <button className="linkbtn" onClick={() => salvaPin(o, true)}>rimuovi PIN</button>}
                {o.pinSet && <span className="tag">🔑 assegnato</span>}
              </div>

              <h4 className="mt">Permessi cassa touch <small className="muted">— cosa può fare quando si identifica col PIN</small></h4>
              <div className="row wrap">
                {PERMESSI.map(p => (
                  <label key={p.k} className="checkrow" style={{ minWidth: 200 }}>
                    <input type="checkbox"
                      checked={(edit.permessi || []).includes(p.k) || (p.k !== 'master' && (edit.permessi || []).includes('master'))}
                      disabled={p.k !== 'master' && (edit.permessi || []).includes('master')}
                      onChange={e => setEdit({ ...edit, permessi: e.target.checked ? [...(edit.permessi || []), p.k] : (edit.permessi || []).filter((x: string) => x !== p.k) })} />
                    {p.label}
                  </label>
                ))}
              </div>
              <small className="muted">Salva con "Salva turni e reparti" — i lucchetti stealth (vendite da battere, cassa completa) restano protetti dalla passkey segreta per tutti, anche per master.</small>

              <h4 className="mt">Condivisione clienti <small className="muted">— vede i telefoni anche delle clienti di:</small></h4>
              <div className="row wrap">
                {operatori.filter(x => x._id !== o._id && x.attivo).map(x => (
                  <label key={x._id} className="checkrow" style={{ minWidth: 200 }}>
                    <input type="checkbox"
                      checked={(edit.condividiClienti || []).map(String).includes(String(x._id))}
                      onChange={e => setEdit({ ...edit, condividiClienti: e.target.checked ? [...(edit.condividiClienti || []), x._id] : (edit.condividiClienti || []).filter((id: any) => String(id) !== String(x._id)) })} />
                    {x.nome}
                  </label>
                ))}
                {operatori.filter(x => x._id !== o._id && x.attivo).length === 0 && <span className="muted small">Nessun altro operatore.</span>}
              </div>
              <small className="muted">Per due profili della stessa persona (es. "Michele" e "Michele pacchetto"): spunta qui e sul profilo dell'altro, così vedono le stesse clienti.</small>
            </>
          )}

          <h4 className="mt">Ferie / assenze</h4>
          <div className="row wrap">
            <input type="date" value={ferie} onChange={e => setFerie(e.target.value)} />
            <button className="btn alt sm" onClick={() => addFerie(o)} disabled={!ferie}>Aggiungi giorno</button>
            {(o.assenze || []).map((g: string) => (
              <span key={g} className="tag alt">{g} <button className="linkbtn" onClick={() => delFerie(o, g)}>✕</button></span>
            ))}
            {!o.assenze?.length && <span className="muted small">Nessuna assenza programmata.</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
