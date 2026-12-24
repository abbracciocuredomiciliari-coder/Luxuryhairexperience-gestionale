import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import api from '../api';
import SiteHeader from '../components/SiteHeader';

const fmtData = (d: string) => new Date(d).toLocaleString('it-IT', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const TAG: Record<string, { t: string; c: string }> = {
  prenotato: { t: 'In attesa di conferma', c: 'wait' },
  confermato: { t: 'Confermato', c: '' },
  completato: { t: 'Completato', c: '' },
  annullato: { t: 'Annullato', c: 'off' },
  no_show: { t: 'Mancato', c: 'off' },
};
const RITARDI = [10, 20, 30, 45, 60];

export default function CartellaPubblica() {
  const [params] = useSearchParams();
  const t = params.get('t') || '';
  // ?a=<id> — arriva dal promemoria WhatsApp: apre il pannello azioni su quell'appuntamento
  const focusId = params.get('a') || '';
  const [data, setData] = useState<any | null>(null);
  const [err, setErr] = useState('');
  const [accessoTel, setAccessoTel] = useState('');
  const [accessoMsg, setAccessoMsg] = useState('');
  const [ritardoPer, setRitardoPer] = useState<string>('');   // id appuntamento in scelta ritardo
  const [esitoAz, setEsitoAz] = useState('');

  const carica = () => {
    if (!t) { setErr(''); return; }
    api.get('/public/cartella', { params: { t } }).then(r => setData(r.data))
      .catch(e => setErr(e?.response?.data?.message || 'Link non valido'));
  };
  useEffect(() => { carica(); }, [t]);

  const richiediAccesso = async () => {
    setAccessoMsg('');
    try {
      const res = await api.post('/public/accesso-cartella', { phone: accessoTel });
      setAccessoMsg(res.data.message);
    } catch { setAccessoMsg('Servizio momentaneamente non disponibile.'); }
  };

  const azione = async (path: string, appointmentId: string, extra: object = {}) => {
    setEsitoAz('');
    try {
      const r = await api.post(`/public/cartella/${path}`, { t, appointmentId, ...extra });
      setEsitoAz(r.data.message || 'Fatto');
      setRitardoPer('');
      carica();
    } catch (e: any) {
      setEsitoAz(e?.response?.data?.message || 'Operazione non riuscita');
    }
  };

  const annulla = async (id: string) => {
    if (!confirm('Vuoi annullare questo appuntamento?')) return;
    azione('annulla', id);
  };

  const futuri = (data?.appuntamenti || []).filter((a: any) => new Date(a.data) > new Date() && a.stato !== 'annullato');
  const passati = (data?.appuntamenti || []).filter((a: any) => !(new Date(a.data) > new Date() && a.stato !== 'annullato'));
  const focus = futuri.find((a: any) => a._id === focusId) || (focusId ? null : futuri[0]);

  // Pannello azioni su un appuntamento (dal link WA o dal tasto sotto la riga)
  const azioniAppuntamento = (a: any) => (
    <div style={{ marginTop: 8 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        {a.stato !== 'confermato' || a.ritardoMin > 0
          ? <button className="btn sm" onClick={() => azione('conferma', a._id)}>✓ Confermo — arrivo puntuale</button>
          : <span className="tag">✓ Confermato</span>}
        <button className="btn alt sm" onClick={() => setRitardoPer(ritardoPer === a._id ? '' : a._id)}>🕐 Farò tardi</button>
        <button className="btn danger sm" onClick={() => annulla(a._id)}>✗ Annulla</button>
      </div>
      {ritardoPer === a._id && (
        <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
          <span className="small">Di quanto?</span>
          {RITARDI.map(m => (
            <button key={m} className="btn alt sm" onClick={() => azione('ritardo', a._id, { minuti: m })}>+{m}′</button>
          ))}
        </div>
      )}
      {a.ritardoMin > 0 && <p className="small" style={{ marginTop: 6 }}>🕐 Ritardo segnalato: <b>+{a.ritardoMin}′</b></p>}
    </div>
  );

  return (
    <div className="site-shell">
      <SiteHeader attivo="cartella" />
      <div className="site-wrap" style={{ maxWidth: 720 }}>
        {(!t || err) && (
          <div className="mPanel">
            {err && <div className="err mb">{err}</div>}
            <h3>La mia cartella</h3>
            <p className="small">Accedi con il numero di telefono usato per prenotare o ordinare: ti arriva su WhatsApp un link personale che apre direttamente questa pagina (appuntamenti, ordini, annullamenti). Il link non va incollato da nessuna parte — basta cliccarlo.</p>
            <div className="row mt">
              <input type="tel" placeholder="333 123 4567" value={accessoTel}
                onChange={e => setAccessoTel(e.target.value)}
                style={{ border: '1px solid var(--line)', borderRadius: 7, padding: '10px 12px', flex: 1, minWidth: 220 }} />
              <button className="btn" onClick={richiediAccesso} disabled={accessoTel.replace(/\D/g, '').length < 6}>Inviami il link su WhatsApp</button>
            </div>
            {accessoMsg && <p className="small mt">{accessoMsg}</p>}
          </div>
        )}
        {data && (
          <div className="fade-in">
            <div className="mPanel tac">
              <div className="avatar" style={{ margin: '0 auto 10px', width: 52, height: 52, fontSize: 20 }}>{data.cliente.firstName.slice(0, 1)}</div>
              <h2>La mia cartella</h2>
              <p className="small">{data.cliente.firstName} {data.cliente.lastName} · {data.cliente.email}</p>
            </div>

            {/* Link dal promemoria WhatsApp → pannello azioni in evidenza */}
            {focus && (
              <div className="mPanel" style={{ borderColor: 'var(--forest)' }}>
                <h3>Il tuo appuntamento</h3>
                <p>
                  <strong>{focus.service?.nome || 'Appuntamento'}</strong><br />
                  <span className="small">{fmtData(focus.data)}{focus.operator?.nome ? ` · ${focus.operator.nome}` : ''}</span>
                </p>
                {azioniAppuntamento(focus)}
                {esitoAz && <p className="small" style={{ marginTop: 8 }}><b>{esitoAz}</b></p>}
              </div>
            )}
            {esitoAz && !focus && <div className="mPanel"><b>{esitoAz}</b></div>}

            <div className="mPanel">
              <h3>Prossimi appuntamenti</h3>
              {futuri.length === 0 && <div className="empty"><b>Nessun appuntamento in programma</b><Link to="/" style={{ color: 'var(--forest)', fontWeight: 700 }}>Prenota ora →</Link></div>}
              {futuri.map((a: any) => (
                <div key={a._id} style={{ padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
                  <div className="row">
                    <div className="grow">
                      <strong>{a.service?.nome}</strong><br />
                      <span className="small">{fmtData(a.data)}</span>
                    </div>
                    <span className={`tag ${TAG[a.stato]?.c || ''}`}>{TAG[a.stato]?.t || a.stato}</span>
                  </div>
                  {azioniAppuntamento(a)}
                </div>
              ))}
            </div>

            {!!data.ordini?.length && (
              <div className="mPanel">
                <h3>I miei ordini</h3>
                {data.ordini.map((o: any) => (
                  <div key={o._id} className="row" style={{ padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
                    <div className="grow">
                      <strong>Ordine n. {o.numero}</strong> <span className="small">— € {(o.totaleCent / 100).toFixed(2)} · {o.consegna === 'ritiro' ? 'ritiro in salone' : 'consegna domicilio'}</span><br />
                      <span className="small">{o.righe.map((r: any) => `${r.quantita}× ${r.descrizione}`).join(', ')}</span>
                    </div>
                    <span className={`tag ${o.stato === 'annullato' ? 'off' : o.stato === 'inserito' ? 'wait' : ''}`}>
                      {{ inserito: 'Ricevuto', preparazione: 'In preparazione', consegnato: 'Consegnato', annullato: 'Annullato' }[o.stato as string] || o.stato}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="mPanel">
              <h3>Storico</h3>
              {passati.length === 0 && <div className="empty"><b>Nessuno storico</b></div>}
              {passati.map((a: any) => (
                <div key={a._id} className="row" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)', opacity: .75 }}>
                  <div className="grow"><strong>{a.service?.nome}</strong> <span className="small">— {fmtData(a.data)}</span></div>
                  <span className={`tag ${TAG[a.stato]?.c || ''}`}>{TAG[a.stato]?.t || a.stato}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
