import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import api from '../api';
import { usePasskey } from '../context/Passkey';

const fmtData = (d: string) => new Date(d).toLocaleString('it-IT', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const TAG: Record<string, { t: string; c: string }> = {
  prenotato: { t: 'Da confermare', c: 'wait' },
  confermato: { t: 'Confermato', c: '' },
  completato: { t: 'Completato', c: '' },
  annullato: { t: 'Annullato', c: 'off' },
  no_show: { t: 'No show', c: 'off' },
};

export default function CartellaCliente() {
  const { id } = useParams();
  const nav = useNavigate();
  const [data, setData] = useState<{ client: any; appuntamenti: any[] } | null>(null);
  const [edit, setEdit] = useState<any>(null);
  const [link, setLink] = useState('');
  const [err, setErr] = useState('');
  const [operatori, setOperatori] = useState<any[]>([]);
  const [prop, setProp] = useState('');
  const [cards, setCards] = useState<any[]>([]);
  const [nuovaCard, setNuovaCard] = useState<any>(null);
  const { elev, chiedi } = usePasskey();

  const carica = () => api.get(`/clients/${id}`).then(r => {
    setData(r.data); setEdit(r.data.client);
    setProp(r.data.client.operatoreOrigine?._id || r.data.client.acquisitaDa?._id || '');
  }).catch(() => {});
  const caricaCards = () => api.get(`/cards?client=${id}`).then(r => setCards(r.data || [])).catch(() => {});
  useEffect(() => { carica(); caricaCards(); }, [id, elev]);
  useEffect(() => { api.get('/operators/all').then(r => setOperatori((r.data || []).filter((o: any) => o.attivo))).catch(() => {}); }, []);

  const salva = async () => {
    // Senza passkey i contatti arrivano mascherati: non rispedirli al server
    const payload = { ...edit };
    if (!elev) { delete payload.phone; delete payload.email; }
    await api.patch(`/clients/${id}`, payload);
    carica();
  };

  const generaLink = async () => {
    const res = await api.post(`/clients/${id}/link-accesso`);
    setLink(res.data.link);
  };

  const cambiaProp = async () => {
    const nome = prop ? (operatori.find(o => o._id === prop)?.nome || 'operatore') : 'il salone';
    if (!confirm(`Assegnare ${c.firstName} ${c.lastName} a ${nome}?\nVale per il conteggio "clienti propri" in cassa.`)) return;
    setErr('');
    try { await api.patch(`/clients/${id}/proprietario`, { operatoreId: prop || null }); carica(); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore assegnazione'); }
  };

  const scalaCard = async (card: any, delta: number) => {
    setErr('');
    try { const { data } = await api.patch(`/cards/${card._id}/scala`, { delta }); setCards(cards.map(x => x._id === card._id ? data : x)); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore scalatura'); }
  };
  const eliminaCard = async (card: any) => {
    if (!confirm(`Eliminare la card "${card.nome}"?`)) return;
    setErr('');
    try { await api.delete(`/cards/${card._id}`); setCards(cards.filter(x => x._id !== card._id)); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Solo il master può eliminare le card'); }
  };
  const registraCard = async () => {
    setErr('');
    try {
      const { data } = await api.post('/cards', {
        clientId: id, nome: nuovaCard.nome, trattamento: nuovaCard.trattamento,
        totale: nuovaCard.totale, note: nuovaCard.note,
      });
      setCards([data, ...cards]); setNuovaCard(null);
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore registrazione card'); }
  };

  const elimina = async () => {
    if (!confirm(`Eliminare definitivamente la cartella di ${c.firstName} ${c.lastName}?`)) return;
    setErr('');
    try { await api.delete(`/clients/${id}`); nav('/gestionale/clienti'); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore eliminazione'); }
  };

  if (!data || !edit) return <div className="empty"><b>Caricamento…</b></div>;
  const c = data.client;

  return (
    <div className="fade-in">
      <div className="row between mb">
        <div>
          <h2 style={{ border: 'none', padding: 0, margin: 0 }}>{c.firstName} {c.lastName}</h2>
          <span className="small">{c.email} {c.phone && `· ${c.phone}`} · cliente dal {new Date(c.createdAt).toLocaleDateString('it-IT')}</span>
          <div className="row" style={{ marginTop: 6 }}>
            {c.origine === 'operatore' && c.operatoreOrigine
              ? <span className="tag">👤 cliente originaria di {c.operatoreOrigine.nome}</span>
              : c.acquisitaDa
                ? <span className="tag">del salone → acquisita da {c.acquisitaDa.nome}{c.acquisitaIl ? ` il ${new Date(c.acquisitaIl).toLocaleDateString('it-IT')}` : ''}</span>
                : <span className="tag alt">cliente del salone</span>}
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <span className="small">Cliente di:</span>
            <select value={prop} onChange={e => setProp(e.target.value)} style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 13 }}>
              <option value="">🏠 Salone</option>
              {operatori.map(o => <option key={o._id} value={o._id}>{o.nome}</option>)}
            </select>
            {prop !== (c.operatoreOrigine?._id || c.acquisitaDa?._id || '') &&
              <button className="btn sm" onClick={cambiaProp}>✓ Assegna</button>}
          </div>
        </div>
        <div className="row">
          <Link to="/gestionale/clienti"><button className="btn alt sm">← Tutti i clienti</button></Link>
          {!elev && <button className="btn alt sm" onClick={() => chiedi()}>🔒 Sblocca contatti</button>}
          <button className="btn danger sm" onClick={() => chiedi(elimina)}>{elev ? 'elimina' : '🔒 elimina'}</button>
        </div>
      </div>
      {err && <div className="err mb">{err}</div>}

      <div className="twocol">
        <div className="mPanel">
          <h3>Profilo e note</h3>
          <div className="formgrid">
            <div className="field"><span>Nome</span><input value={edit.firstName || ''} onChange={e => setEdit({ ...edit, firstName: e.target.value })} /></div>
            <div className="field"><span>Cognome</span><input value={edit.lastName || ''} onChange={e => setEdit({ ...edit, lastName: e.target.value })} /></div>
            <div className="field"><span>Telefono</span>{elev
              ? <input value={edit.phone || ''} onChange={e => setEdit({ ...edit, phone: e.target.value })} />
              : <input value="🔒 protetto da passkey" disabled />}</div>
            <div className="field"><span>Email</span>{elev
              ? <input type="email" value={edit.email || ''} onChange={e => setEdit({ ...edit, email: e.target.value })} placeholder="manca — la cliente la lascia dopo" />
              : <input value="🔒 protetto da passkey" disabled />}</div>
            <div className="field"><span>Data di nascita</span><input type="date" value={edit.birthDate ? String(edit.birthDate).slice(0, 10) : ''} onChange={e => setEdit({ ...edit, birthDate: e.target.value })} /></div>
            <div className="field"><span>Stagione armocromia</span><input value={edit.profilo?.stagione || ''} onChange={e => setEdit({ ...edit, profilo: { ...edit.profilo, stagione: e.target.value } })} placeholder="es. Inverno freddo" /></div>
            <div className="field"><span>Palette consigliata</span><input value={edit.profilo?.palette || ''} onChange={e => setEdit({ ...edit, profilo: { ...edit.profilo, palette: e.target.value } })} /></div>
            <div className="field"><span>Allergie / avvertenze</span><input value={edit.profilo?.allergie || ''} onChange={e => setEdit({ ...edit, profilo: { ...edit.profilo, allergie: e.target.value } })} /></div>
            <div className="field"><span>Preferenze</span><input value={edit.profilo?.preferenze || ''} onChange={e => setEdit({ ...edit, profilo: { ...edit.profilo, preferenze: e.target.value } })} /></div>
            <div className="field wide"><span>Note interne</span><textarea rows={3} value={edit.notes || ''} onChange={e => setEdit({ ...edit, notes: e.target.value })} /></div>
          </div>
          <div className="mt"><button className="btn" onClick={salva}>Salva modifiche</button></div>
        </div>

        <div>
          <div className="mPanel">
            <h3>Accesso cliente alla cartella</h3>
            <p className="small">La cliente entra nella sua cartella dal sito con un link riservato (in futuro inviato via email).</p>
            <button className="btn alt" onClick={() => chiedi(generaLink)}>{elev ? 'Genera link di accesso' : '🔒 Genera link di accesso'}</button>
            {link && (
              <div className="mt">
                <code style={{ display: 'block', fontSize: 11, background: '#f4f7f1', border: '1px solid var(--line)', borderRadius: 6, padding: 8, wordBreak: 'break-all' }}>{link}</code>
                <button className="btn sm mt" onClick={() => { navigator.clipboard?.writeText(link); alert('Link copiato'); }}>📋 Copia link</button>
              </div>
            )}
          </div>
          <div className="mPanel">
            <h3>🎂 Buono compleanno</h3>
            {!c.birthDate && <p className="small">⚠️ Manca la data di nascita: senza quella la cliente non riceve gli auguri automatici.</p>}
            {c.buonoCompleanno?.codice ? (
              <>
                <div style={{ background: 'linear-gradient(135deg,#6f1146,#a02868)', border: '2px solid #d4af37', borderRadius: 10, padding: '12px 16px', textAlign: 'center', color: '#fdf6e7', marginBottom: 10 }}>
                  <div style={{ fontSize: 10, letterSpacing: 2, color: '#f0c75e' }}>PIEGA GRATUITA {c.buonoCompleanno.anno}</div>
                  <div style={{ fontSize: 18, fontWeight: 'bold', letterSpacing: 1 }}>{c.buonoCompleanno.codice}</div>
                </div>
                <p className="small">
                  Email auguri: {c.buonoCompleanno.emailInviata ? '✅ inviata' : '⚠️ non inviata'}<br />
                  Stato: {c.buonoCompleanno.utilizzato
                    ? <b>✅ utilizzato{c.buonoCompleanno.utilizzatoIl ? ` il ${new Date(c.buonoCompleanno.utilizzatoIl).toLocaleDateString('it-IT')}` : ''}</b>
                    : 'attivo — valido entro il mese del compleanno'}
                </p>
                <button className="btn alt sm" onClick={async () => { await api.patch(`/clients/${id}/buono`, { utilizzato: !c.buonoCompleanno.utilizzato }); carica(); }}>
                  {c.buonoCompleanno.utilizzato ? '↩ Annulla utilizzo' : '✓ Segna buono utilizzato'}
                </button>
              </>
            ) : c.birthDate ? (
              <p className="small">Il giorno del compleanno ({new Date(c.birthDate).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}) il sistema emette in automatico il buono <b>piega gratuita</b> e glielo manda via email.</p>
            ) : null}
          </div>
          <div className="mPanel">
            <h3>🎫 Card e pacchetti ({cards.filter(x => x.attiva).length} attive)</h3>
            {cards.length === 0 && !nuovaCard && <p className="small">Nessuna card attiva. Le card vendute in cassa alla cliente compaiono qui da sole.</p>}
            {cards.map(cd => (
              <div key={cd._id} style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '8px 10px', marginBottom: 8, opacity: cd.attiva ? 1 : 0.55 }}>
                <div className="row between">
                  <b>{cd.nome}</b>
                  <span className={`tag ${cd.attiva ? '' : 'off'}`}>{cd.attiva ? `${cd.usate}/${cd.totale} usate` : 'esaurita'}</span>
                </div>
                {cd.trattamento && <div className="small muted" style={{ marginTop: 2 }}>{cd.trattamento}</div>}
                <div style={{ height: 6, background: '#eee', borderRadius: 3, margin: '6px 0' }}>
                  <div style={{ height: 6, borderRadius: 3, width: `${Math.min(100, (cd.usate / cd.totale) * 100)}%`, background: cd.attiva ? 'var(--forest)' : '#999' }} />
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {cd.attiva && <button className="btn sm" onClick={() => scalaCard(cd, 1)}>✓ Scala 1 utilizzo</button>}
                  {cd.usate > 0 && <button className="btn alt sm" onClick={() => scalaCard(cd, -1)}>−1</button>}
                  <button className="btn danger sm" onClick={() => eliminaCard(cd)}>✕</button>
                </div>
              </div>
            ))}
            {!nuovaCard
              ? <button className="btn alt sm" onClick={() => setNuovaCard({ nome: '', trattamento: '', totale: 1, note: '' })}>＋ Registra card a mano</button>
              : (
                <div style={{ border: '1px dashed var(--line)', borderRadius: 8, padding: 10 }}>
                  <div className="field"><span>Nome card</span><input value={nuovaCard.nome} onChange={e => setNuovaCard({ ...nuovaCard, nome: e.target.value })} placeholder="es. CARD 8 PIEGHE" /></div>
                  <div className="field"><span>Trattamento coperto</span><input value={nuovaCard.trattamento} onChange={e => setNuovaCard({ ...nuovaCard, trattamento: e.target.value })} placeholder="es. piega" /></div>
                  <div className="field"><span>Utilizzi compresi</span><input type="number" min={1} value={nuovaCard.totale} onChange={e => setNuovaCard({ ...nuovaCard, totale: Number(e.target.value) })} /></div>
                  <div className="row mt">
                    <button className="btn sm" onClick={registraCard}>Salva card</button>
                    <button className="btn alt sm" onClick={() => setNuovaCard(null)}>annulla</button>
                  </div>
                </div>
              )}
          </div>
          <div className="mPanel">
            <h3>Privacy</h3>
            <p className="small">{c.consensoPrivacy ? `✅ Consenso registrato il ${c.consensoPrivacyIl ? new Date(c.consensoPrivacyIl).toLocaleDateString('it-IT') : '—'}` : '⚠️ Consenso non registrato'}</p>
          </div>
        </div>
      </div>

      <div className="mPanel">
        <h3>Storico appuntamenti ({data.appuntamenti.length})</h3>
        <div className="tablewrap"><table>
          <thead><tr><th>Data</th><th>Servizio</th><th>Operatore</th><th>Prezzo</th><th>Stato</th><th>Origine</th></tr></thead>
          <tbody>
            {data.appuntamenti.map(a => (
              <tr key={a._id}>
                <td><strong>{fmtData(a.data)}</strong></td>
                <td>{a.service?.nome}</td><td>{a.operatore || '—'}</td>
                <td>€ {Number(a.prezzo ?? a.service?.prezzo ?? 0).toFixed(2)}</td>
                <td><span className={`tag ${TAG[a.stato]?.c || ''}`}>{TAG[a.stato]?.t || a.stato}</span></td>
                <td>{a.origine}</td>
              </tr>
            ))}
            {data.appuntamenti.length === 0 && <tr><td colSpan={6}><div className="empty"><b>Nessun appuntamento</b></div></td></tr>}
          </tbody>
        </table></div>
      </div>
    </div>
  );
}
