import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../api';
import SiteHeader from '../components/SiteHeader';

const dstr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function PrenotaPage() {
  const [step, setStep] = useState(1);
  const [servizi, setServizi] = useState<any[]>([]);
  const [servizio, setServizio] = useState<any | null>(null);
  const [data, setData] = useState(dstr(new Date(Date.now() + 86400000)));
  const [slots, setSlots] = useState<{ ora: string; libera: boolean }[]>([]);
  const [chiuso, setChiuso] = useState(false);
  const [operatori, setOperatori] = useState<any[]>([]);
  const [operatore, setOperatore] = useState('');
  const [ora, setOra] = useState('');
  const [dati, setDati] = useState({ firstName: '', lastName: '', email: '', phone: '', note: '', consensoPrivacy: false });
  const [esito, setEsito] = useState<any | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // Accesso cartella via numero (link su WhatsApp)
  const [accessoTel, setAccessoTel] = useState('');
  const [accessoMsg, setAccessoMsg] = useState('');
  const [grp, setGrp] = useState('');

  const GRUPPI = [
    { key: 'donna', label: '👩 Donna', re: /donna|colore|schiar|trattament|extension|estetic/i },
    { key: 'uomo', label: '👨 Uomo & Barba', re: /uomo|barba/i },
    { key: 'bambini', label: '🧒 Bambini', re: /bambin/i },
    { key: 'offerte', label: '🎁 Offerte & Pacchetti', re: /promo|offerta|natale|pacchett/i },
  ];
  const gruppoDi = (s: any) => GRUPPI.find(g => g.re.test(s.categoria || ''))?.key || 'altri';
  const gruppiVisibili = [...GRUPPI, { key: 'altri', label: '➕ Altri servizi', re: /$/ }]
    .filter(g => servizi.some(s => gruppoDi(s) === g.key));

  const [searchParams] = useSearchParams();
  const servizioParam = searchParams.get('servizio');
  useEffect(() => { api.get('/public/services').then(r => setServizi(r.data || [])).catch(() => {}); }, []);
  // Arrivo dalla vetrina con un servizio già scelto (?servizio=<id o parola chiave>)
  // → salta diretto allo step data/ora
  useEffect(() => {
    if (servizioParam && servizi.length) {
      const k = servizioParam.toLowerCase();
      const s = servizi.find(x => x._id === servizioParam)
        || servizi.find(x => x.nome.toLowerCase().includes(k))
        || servizi.find(x => (x.categoria || '').toLowerCase().includes(k));
      if (s && s._id !== servizio?._id) { setServizio(s); setStep(2); }
    }
  }, [servizioParam, servizi]);
  useEffect(() => {
    if (!servizio) return;
    setSlots([]); setOra('');
    api.get('/public/slots', { params: { serviceId: servizio._id, data, operatorId: operatore || undefined } })
      .then(r => { setSlots(r.data.slots || []); setChiuso(!(r.data.slots || []).length); })
      .catch(() => setSlots([]));
  }, [servizio, data, operatore]);
  useEffect(() => {
    if (!servizio) { setOperatori([]); return; }
    const params = servizio._id === 'generico' ? {} : { reparto: servizio.reparto };
    api.get('/public/operatori', { params })
      .then(r => setOperatori(r.data || [])).catch(() => setOperatori([]));
  }, [servizio]);

  const prenota = async () => {
    setErr(''); setBusy(true);
    try {
      const res = await api.post('/public/prenota', { serviceId: servizio._id, data, ora, operatorId: operatore || undefined, ...dati });
      setEsito(res.data); setStep(4);
    } catch (e: any) {
      setErr(e?.response?.data?.message || 'Prenotazione non riuscita, riprova');
    } finally { setBusy(false); }
  };

  const richiediAccesso = async () => {
    setAccessoMsg('');
    try {
      const res = await api.post('/public/accesso-cartella', { phone: accessoTel });
      setAccessoMsg(res.data.message);
    } catch { setAccessoMsg('Servizio momentaneamente non disponibile.'); }
  };

  const STEPS = ['Servizio', 'Data e ora', 'I tuoi dati', 'Conferma'];

  return (
    <div className="site-shell">
      <SiteHeader attivo="prenota" />

      <div className="site-hero">
        <h1>Prenota il tuo appuntamento</h1>
        <p>Scegli il servizio, il giorno e l'orario: la prenotazione entra direttamente nell'agenda del salone e ti arriva conferma su WhatsApp.</p>
        <div className="promo-banner">🎄 <b>Regalo di Natale, fino alla Befana:</b> <b>BALAYAGE + REBONDING + PIEGA a 100€</b> · Botox Hair + piega a 36€ · Rebonding a 32€ · −10% sull'abbigliamento in negozio · a dicembre aperti anche la domenica!</div>
        <div className="step-pills">
          {STEPS.map((s, i) => <span key={s} className={`pill ${step > i + 1 || step === i + 1 ? 'done' : ''}`}>{i + 1} · {s}</span>)}
        </div>
      </div>

      <div className="site-wrap" style={{ maxWidth: 860 }}>
        {step === 1 && (
          <div className="fade-in">
            {!grp && (
              <div className="servizi-grid gruppi">
                {gruppiVisibili.map(g => (
                  <div key={g.key} className="servizio-card gruppo" onClick={() => setGrp(g.key)}>
                    <strong style={{ fontSize: '1.15em' }}>{g.label}</strong>
                    <p className="small" style={{ margin: '6px 0 0' }}>{servizi.filter(s => gruppoDi(s) === g.key).length} servizi →</p>
                  </div>
                ))}
              </div>
            )}
            {grp && (
              <>
                <div className="row between" style={{ marginBottom: 14 }}>
                  <button className="linkbtn" onClick={() => setGrp('')}>← tutte le categorie</button>
                  <h3 style={{ margin: 0 }}>{gruppiVisibili.find(g => g.key === grp)?.label}</h3>
                </div>
                <div className="servizi-grid">
                  {servizi.filter(s => gruppoDi(s) === grp).map(s => (
                <div key={s._id} className={`servizio-card ${servizio?._id === s._id ? 'sel' : ''}`}
                  onClick={() => { setServizio(s); setStep(2); }}>
                  <small>{s.categoria}</small>
                  <strong>{s.nome}</strong>
                  {s.descrizione && <p className="small" style={{ margin: '6px 0 0' }}>{s.descrizione}</p>}
                  <div className="prezzo">{s.prezzo > 0 ? <>{s.prezzoDa ? 'da ' : ''}€ {Number(s.prezzo).toFixed(2)}</> : 'su consulenza'} <small style={{ fontWeight: 400, color: 'var(--muted)' }}>· {s.durataMinuti} min</small></div>
                </div>
                  ))}
                </div>
              </>
            )}
            <div style={{ marginTop: 24, textAlign: 'center' }}>
              <button className="btn prenota-generico"
                onClick={() => { setServizio({ _id: 'generico', nome: 'Appuntamento', categoria: 'Generale', durataMinuti: 60, prezzo: 0 }); setStep(2); }}>
                Prenota appuntamento →
              </button>
            </div>
          </div>
        )}

        {step === 2 && servizio && (
          <div className="mPanel fade-in">
            <h3>{servizio.nome} · {servizio.durataMinuti} minuti · {servizio._id === 'generico' || !servizio.prezzo ? 'prezzo da concordare' : `${servizio.prezzoDa ? 'da ' : ''}€ ${Number(servizio.prezzo).toFixed(2)}`}</h3>
            <div className="formgrid">
              <div className="field"><span>Giorno</span>
                <input type="date" min={dstr(new Date())} value={data} onChange={e => setData(e.target.value)} />
                {data && <small className="muted">{new Date(`${data}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</small>}
              </div>
              <div className="field"><span>Professionista</span>
                <select value={operatore} onChange={e => { setOperatore(e.target.value); setOra(''); }}>
                  <option value="">Primo disponibile</option>
                  {operatori.map(o => <option key={o._id} value={o._id}>{o.nome}</option>)}
                </select>
              </div>
              <div className="field wide"><span>Orario disponibile</span>
                {chiuso && <div className="empty"><b>{data < dstr(new Date()) ? 'Data già passata' : 'Salone chiuso in questo giorno'}</b>Scegli un'altra data.</div>}
                {!chiuso && (
                  <div className="slot-grid">
                    {slots.map(s => (
                      <button key={s.ora} className={`slot ${ora === s.ora ? 'sel' : ''}`} disabled={!s.libera} onClick={() => setOra(s.ora)}>{s.ora}</button>
                    ))}
                    {slots.length === 0 && <div className="empty"><b>Nessuna fascia libera</b>Prova un altro giorno.</div>}
                  </div>
                )}
              </div>
            </div>
            <div className="row mt">
              <button className="btn alt" onClick={() => setStep(1)}>← Indietro</button>
              <button className="btn" disabled={!ora} onClick={() => setStep(3)}>Continua →</button>
            </div>
          </div>
        )}

        {step === 3 && servizio && (
          <div className="mPanel fade-in">
            <h3>{servizio.nome} — {new Date(`${data}T12:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })} alle {ora}</h3>
            {err && <div className="err mb">{err}</div>}
            <div className="formgrid">
              <div className="field"><span>Nome *</span><input value={dati.firstName} onChange={e => setDati({ ...dati, firstName: e.target.value })} /></div>
              <div className="field"><span>Cognome</span><input value={dati.lastName} onChange={e => setDati({ ...dati, lastName: e.target.value })} /></div>
              <div className="field"><span>Telefono * (conferma e promemoria su WhatsApp)</span><input type="tel" value={dati.phone} onChange={e => setDati({ ...dati, phone: e.target.value })} placeholder="Es. 333 123 4567" /></div>
              <div className="field"><span>Email (facoltativa — per accedere alla tua cartella)</span><input type="email" value={dati.email} onChange={e => setDati({ ...dati, email: e.target.value })} /></div>
              <div className="field wide"><span>{servizio._id === 'generico' ? 'Cosa ti serve? *' : 'Note per il salone'}</span>
                <input value={dati.note} onChange={e => setDati({ ...dati, note: e.target.value })}
                  placeholder={servizio._id === 'generico' ? 'Es. extension, trattamento particolare, cerimonia…' : 'Allergie, preferenze, richieste particolari…'} /></div>
              <div className="field wide">
                <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12 }}>
                  <input type="checkbox" checked={dati.consensoPrivacy} onChange={e => setDati({ ...dati, consensoPrivacy: e.target.checked })} />
                  Acconsento al trattamento dei miei dati per la gestione della prenotazione e della mia cartella cliente.
                </label>
              </div>
            </div>
            <div className="row mt">
              <button className="btn alt" onClick={() => setStep(2)}>← Indietro</button>
              <button className="btn" disabled={busy || !dati.firstName || dati.phone.replace(/\D/g, '').length < 6 || !dati.consensoPrivacy || (servizio._id === 'generico' && !dati.note.trim())} onClick={prenota}>
                {busy ? 'Registrazione…' : 'Conferma prenotazione'}
              </button>
            </div>
          </div>
        )}

        {step === 4 && esito && (
          <div className="confirm-box fade-in">
            <h2>✅ Prenotazione registrata</h2>
            <p><strong>{esito.prenotazione.servizio}</strong><br />
              {new Date(esito.prenotazione.data).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })} alle {new Date(esito.prenotazione.data).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
              {esito.prenotazione.operatore && <><br />con <strong>{esito.prenotazione.operatore}</strong></>}
            </p>
            <p className="small">Il salone confermerà l'appuntamento. Con questo link accedi alla tua cartella e puoi seguire o annullare la prenotazione:</p>
            <a className="btn" href={esito.linkCartella} style={{ display: 'inline-block', marginTop: 8 }}>Apri la mia cartella →</a>
          </div>
        )}

        <div className="mPanel">
          <h3>Hai già una cartella? Entra col tuo numero</h3>
          <div className="row">
            <input type="tel" placeholder="333 123 4567" value={accessoTel} onChange={e => setAccessoTel(e.target.value)}
              style={{ border: '1px solid var(--line)', borderRadius: 7, padding: '10px 12px', flex: 1, minWidth: 220 }} />
            <button className="btn" onClick={richiediAccesso} disabled={accessoTel.replace(/\D/g, '').length < 6}>Inviami il link su WhatsApp</button>
          </div>
          {accessoMsg && <p className="small mt">{accessoMsg}</p>}
        </div>
      </div>
    </div>
  );
}
