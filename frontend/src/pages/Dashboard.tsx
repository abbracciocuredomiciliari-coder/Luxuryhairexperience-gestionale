import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';
import { usePasskey } from '../context/Passkey';

const fmtOra = (d: string) => new Date(d).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const euro = (c: number) => `€ ${(c / 100).toFixed(2).replace('.', ',')}`;
const oggiStr = () => new Date().toISOString().slice(0, 10);
const TAG: Record<string, { t: string; c: string }> = {
  prenotato: { t: 'Da confermare', c: 'wait' },
  confermato: { t: 'Confermato', c: '' },
  completato: { t: 'Completato', c: '' },
  annullato: { t: 'Annullato', c: 'off' },
  no_show: { t: 'No show', c: 'off' },
};

export default function Dashboard() {
  const [oggi, setOggi] = useState<any[]>([]);
  const [clienti, setClienti] = useState(0);
  const [settimana, setSettimana] = useState(0);
  const [daConfermare, setDaConfermare] = useState(0);
  const [ordiniAperti, setOrdiniAperti] = useState(0);
  const [scorte, setScorte] = useState(0);
  const [venditeOggi, setVenditeOggi] = useState<any[]>([]);
  const [movsOggi, setMovsOggi] = useState<any[]>([]);
  const [giornata, setGiornata] = useState<any | null>(null);
  // 🔒 stealth cassa completa — IDENTICA alla pagina Cassa: bloccata = conta
  // solo scontrini emessi/battuti a mano; PIN invisibile + Invio sblocca 30 min.
  const { elev, conferma: confermaPin } = usePasskey();
  const [cassaTick, setCassaTick] = useState(0);
  const [cassaShowN, setCassaShowN] = useState(false);
  const [cassaMsg, setCassaMsg] = useState('');
  const cassaLocked = () => localStorage.getItem('lux_cassa_lock') === '1';
  const cassaOk = cassaTick >= 0 && !cassaLocked() && Date.now() - Number(localStorage.getItem('lux_cassa_ts') || 0) < 30 * 60 * 1000;
  const apriCassa = () => { localStorage.setItem('lux_cassa_ts', String(Date.now())); localStorage.removeItem('lux_cassa_lock'); setCassaTick(t => t + 1); };
  const chiudiCassa = () => { localStorage.removeItem('lux_cassa_ts'); localStorage.setItem('lux_cassa_lock', '1'); setCassaTick(t => t + 1); };

  useEffect(() => {
    const oggiD = oggiStr();
    api.get('/appointments/today').then(r => setOggi(r.data || [])).catch(() => {});
    api.get('/clients').then(r => setClienti((r.data || []).length)).catch(() => {});
    api.get('/orders', { params: { stato: 'inserito' } }).then(r => setOrdiniAperti((r.data || []).length)).catch(() => {});
    api.get('/products', { params: { attivi: '1' } }).then(r =>
      setScorte((r.data || []).filter((p: any) => p.giacenzaMinima > 0 && p.giacenza <= p.giacenzaMinima).length)).catch(() => {});
    const to = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    api.get('/appointments', { params: { from: oggiD, to } }).then(r => {
      const futuri = (r.data || []).filter((a: any) => a.stato !== 'annullato' && a.stato !== 'completato');
      setSettimana(futuri.length);
      setDaConfermare(futuri.filter((a: any) => a.stato === 'prenotato').length);
    }).catch(() => {});
    // Chi ha fatto cosa — vendite e movimenti tracciati per operatore.
    // Cassa bloccata → come nella pagina Cassa: solo scontrini emessi.
    const par = cassaOk ? {} : { fiscali: '1' };
    api.get('/sales', { params: { from: oggiD, to: oggiD } }).then(r => setVenditeOggi(r.data || [])).catch(() => {});
    api.get('/cash/movimenti', { params: { from: oggiD, to: oggiD, ...par } }).then(r => setMovsOggi(r.data || [])).catch(() => {});
    api.get(`/cash/giornata/${oggiD}`, { params: par }).then(r => setGiornata(r.data)).catch(() => {});
  }, [cassaOk]);

  // Aggregati per operatore (cassiere = chi ha incassato sulla touch/registrato la vendita)
  const perOp: Record<string, { vendite: number; incassatoCent: number; appuntamenti: number; movimenti: number }> = {};
  const op = (n: string) => (perOp[n] ||= { vendite: 0, incassatoCent: 0, appuntamenti: 0, movimenti: 0 });
  venditeOggi.forEach(v => {
    const n = v.cassiere || 'gestionale';
    op(n).vendite++; if (!v.stornata) op(n).incassatoCent += v.totaleCent || 0;
  });
  oggi.forEach(a => op(a.operator?.nome || 'Da assegnare').appuntamenti++);
  movsOggi.filter(m => !m.automatico).forEach(m => op(m.operatore || 'gestionale').movimenti++);
  const ops = Object.entries(perOp).sort((a, b) => b[1].incassatoCent - a[1].incassatoCent);

  return (
    <div className="fade-in">
      {/* ── Cassa touchscreen in evidenza ── */}
      <Link to="/gestionale/touch" className="touch-banner">
        <span className="touch-banner-ico">▣</span>
        <span>
          <b>APRI CASSA TOUCHSCREEN</b>
          <small>Postazione touch per il salone — ogni operatore entra col suo PIN, tutto tracciato</small>
        </span>
        <span className="touch-banner-go">Apri →</span>
      </Link>

      <div className="dashgrid">
        <div className="stat"><span className="small">APPUNTAMENTI OGGI</span><strong>{oggi.length}</strong></div>
        <div className="stat"><span className="small">PROSSIMI 7 GIORNI</span><strong>{settimana}</strong></div>
        <div className="stat"><span className="small">DA CONFERMARE</span><strong>{daConfermare}</strong></div>
        <div className="stat"><span className="small">ORDINI DA GESTIRE</span><strong>{ordiniAperti}</strong></div>
        <div className="stat"><span className="small">CARTELLE CLIENTI</span><strong>{clienti}</strong></div>
        <div className="stat"><span className="small">SOTTO SCORTA</span><strong>{scorte}</strong></div>
      </div>

      {/* ── Cassa di oggi + chi ha fatto cosa ── */}
      <div className="twocol">
        <div className="mPanel">
          <h3>👥 Oggi in salone — chi ha fatto cosa</h3>
          {!ops.length && <div className="empty"><b>Nessuna attività ancora</b>Vendite, incassi e movimenti appariranno qui a nome di chi li fa.</div>}
          {ops.map(([nome, s]) => (
            <div key={nome} className="row" style={{ padding: '9px 0', borderBottom: '1px solid var(--line)', gap: 10 }}>
              <strong className="grow">{nome}</strong>
              {s.vendite > 0 && <span className="tag">{s.vendite} vendit{s.vendite === 1 ? 'a' : 'e'} · {euro(s.incassatoCent)}</span>}
              {s.appuntamenti > 0 && <span className="tag wait">{s.appuntamenti} appunt.</span>}
              {s.movimenti > 0 && <span className="tag off">{s.movimenti} mov. cassa</span>}
            </div>
          ))}
          <p className="small mt muted">Sono contate le vendite e i movimenti registrati con il PIN personale sulla cassa touch; "gestionale" = operazioni fatte da questa postazione.</p>
        </div>
        <div className="mPanel">
          <h3>▤ Cassa di oggi{' '}
            {cassaOk
              ? <button className="tcassa-lock open" style={{ float: 'right' }} onClick={chiudiCassa} title="Blocca: torna la vista solo scontrini emessi">🔓 completa <b>✕</b></button>
              : <button className="tcassa-lock" style={{ float: 'right' }} onClick={() => {
                  if (elev && !cassaLocked()) { apriCassa(); return; }
                  setCassaShowN(v => !v); setCassaMsg('');
                }} title="Cassa completa — PIN invisibile + Invio">🔒</button>}
          </h3>
          {cassaShowN && !cassaOk && (
            <div className="muted small" style={{ marginBottom: 6 }}>
              {cassaMsg || 'Funzione non disponibile'}
              <input autoFocus type="text" autoComplete="off" data-lpignore="true" data-form-type="other"
                style={{ opacity: 0, position: 'absolute', width: 1, height: 1, pointerEvents: 'none' }}
                onKeyDown={async e => {
                  if (e.key !== 'Enter') return;
                  const pin = (e.target as HTMLInputElement).value; (e.target as HTMLInputElement).value = '';
                  if (await confermaPin(pin)) { setCassaShowN(false); apriCassa(); }
                  else setCassaMsg('Funzione non disponibile');
                }} />
            </div>
          )}
          {!cassaOk && <p className="muted small">Vista riservata: contano solo gli scontrini emessi o battuti a mano.</p>}
          <div className="dashgrid" style={{ gridTemplateColumns: 'repeat(3,1fr)' }}>
            <div className="stat"><span className="small">ENTRATE</span><strong style={{ color: 'var(--forest)' }}>{euro(giornata?.entrateCent || 0)}</strong></div>
            <div className="stat"><span className="small">USCITE</span><strong style={{ color: 'var(--danger, #b23)' }}>{euro(giornata?.usciteCent || 0)}</strong></div>
            <div className="stat"><span className="small">SALDO</span><strong>{euro((giornata?.entrateCent || 0) - (giornata?.usciteCent || 0))}</strong></div>
          </div>
          <div className="mt" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link to="/gestionale/cassa"><button className="btn alt">Apri la cassa completa →</button></Link>
            {giornata?.chiusura && <span className="tag">Giornata chiusa ✓</span>}
          </div>
          <h3 className="mt">Azioni rapide</h3>
          <div style={{ display: 'grid', gap: 10 }}>
            <Link to="/gestionale/agenda"><button className="btn" style={{ width: '100%' }}>＋ Nuovo appuntamento</button></Link>
            <Link to="/gestionale/vendite"><button className="btn" style={{ width: '100%' }}>💶 Nuova vendita</button></Link>
            <Link to="/gestionale/clienti"><button className="btn alt" style={{ width: '100%' }}>✦ Nuova cartella cliente</button></Link>
            <Link to="/gestionale/ordini"><button className="btn alt" style={{ width: '100%' }}>☰ Gestisci ordini shop</button></Link>
            <a href="/" target="_blank" rel="noreferrer"><button className="btn alt" style={{ width: '100%' }}>◈ Vedi il sito prenotazioni</button></a>
            <a href="/shop" target="_blank" rel="noreferrer"><button className="btn alt" style={{ width: '100%' }}>✿ Vedi lo shop online</button></a>
          </div>
          <p className="small mt">Le prenotazioni fatte dai clienti sul sito entrano direttamente in agenda con stato «da confermare».</p>
        </div>
      </div>

      <div className="twocol" style={{ marginTop: 16 }}>
        <div className="mPanel">
          <h3>Agenda di oggi</h3>
          {oggi.length === 0 && <div className="empty"><b>Nessun appuntamento oggi</b>Le prenotazioni dal sito appariranno qui in tempo reale.</div>}
          {oggi.map(a => (
            <div key={a._id} className="row" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
              <strong style={{ minWidth: 48 }}>{fmtOra(a.data)}</strong>
              <span className="grow"><strong>{a.client?.firstName} {a.client?.lastName}</strong> — {a.service?.nome}
                <small className="muted"> · {a.operator?.nome || 'da assegnare'}</small></span>
              <span className={`tag ${TAG[a.stato]?.c || ''}`}>{TAG[a.stato]?.t || a.stato}</span>
            </div>
          ))}
          <div className="mt"><Link to="/gestionale/agenda"><button className="btn alt">Apri l'agenda completa →</button></Link></div>
        </div>
        <div className="mPanel">
          <h3>💶 Ultime vendite di oggi</h3>
          {!venditeOggi.length && <div className="empty"><b>Nessuna vendita oggi</b>Gli incassi da cassa touch e gestionale appariranno qui.</div>}
          {venditeOggi.slice(0, 8).map(v => (
            <div key={v._id} className="row" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
              <strong style={{ minWidth: 48 }}>#{v.numero}</strong>
              <span className="grow">{v.righe?.map((r: any) => r.descrizione).join(', ').slice(0, 50)}
                <small className="muted"> · {v.cassiere || 'gestionale'} · {v.metodo}</small></span>
              <b>{euro(v.totaleCent)}</b>
              {v.stornata && <span className="tag off">stornata</span>}
            </div>
          ))}
          <div className="mt"><Link to="/gestionale/vendite"><button className="btn alt">Apri vendite →</button></Link></div>
        </div>
      </div>
    </div>
  );
}
