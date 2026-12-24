import { useEffect, useState } from 'react';
import api from '../api';

// Ponte WhatsApp del salone (Baileys = dispositivo collegato al numero del salone).
// Prima attivazione: scansione QR da WhatsApp → Dispositivi collegati → Collega.
const LABEL: Record<string, { t: string; c: string; d: string }> = {
  spento:     { t: 'Disabilitato',        c: 'off',  d: 'WA_DISABILITA=1 nel .env del server' },
  avvio:      { t: 'Avvio…',              c: 'wait', d: 'Connessione a WhatsApp in corso' },
  attesa_qr:  { t: 'Da accoppiare',       c: 'wait', d: 'Scansiona il QR: WhatsApp → Dispositivi collegati → Collega dispositivo' },
  online:     { t: 'Collegato',           c: '',     d: 'I promemoria appuntamento partono automaticamente ~1 ora prima' },
  caduto:     { t: 'Riconnessione…',      c: 'wait', d: 'Connessione caduta — riprova da solo' },
  scollegato: { t: 'Scollegato',          c: 'off',  d: 'Sessione revocata — premi Riavvia e scansiona il nuovo QR' },
};

export default function WhatsApp() {
  const [st, setSt] = useState<any>({});
  const [numero, setNumero] = useState('');
  const [msg, setMsg] = useState('');

  const carica = () => api.get('/whatsapp/stato').then(r => setSt(r.data)).catch(() => {});
  useEffect(() => {
    carica();
    const tm = setInterval(carica, 5000); // mentre c'è il QR lo aggiorna (ruota ogni ~20s)
    return () => clearInterval(tm);
  }, []);

  const test = async () => {
    setMsg('');
    try {
      const r = await api.post('/whatsapp/test', { numero });
      setMsg('✓ ' + r.data.message);
    } catch (e: any) { setMsg(e?.response?.data?.message || 'Invio fallito'); }
  };
  const prom = async () => {
    setMsg('');
    try {
      const r = await api.post('/whatsapp/promemorie-ora');
      setMsg(`Giro promemorie: ${r.data.visti} in finestra · ${r.data.inviati} inviati · ${r.data.saltati} senza telefono`);
    } catch (e: any) { setMsg(e?.response?.data?.message || 'Errore'); }
  };
  const riavvia = async () => { await api.post('/whatsapp/riavvia'); setMsg(''); carica(); };
  const scollega = async () => {
    if (!confirm('Scollegare il numero del salone da WhatsApp? I promemoria si fermano finché non rifai l\'accoppiamento.')) return;
    await api.post('/whatsapp/scollega'); setMsg(''); carica();
  };

  const L = LABEL[st.stato] || { t: st.stato || '…', c: 'wait', d: '' };

  return (
    <div className="fade-in">
      <div className="mPanel" style={{ maxWidth: 560 }}>
        <h3>☎ WhatsApp del salone</h3>
        <div className="row" style={{ gap: 10 }}>
          <span className={`tag ${L.c}`}>{L.t}</span>
          <span className="small muted">{L.d}</span>
        </div>

        {st.stato === 'attesa_qr' && st.qrPng && (
          <div className="tac" style={{ margin: '16px 0' }}>
            <img src={st.qrPng} alt="QR WhatsApp" style={{ width: 260, border: '8px solid #fff', borderRadius: 12 }} />
            <p className="small muted">Apri WhatsApp sul telefono del salone → ⋮ → <b>Dispositivi collegati</b> → <b>Collega dispositivo</b> → inquadra.<br />Il QR scade dopo ~20 secondi e si aggiorna da solo.</p>
          </div>
        )}

        {st.stato === 'online' && (
          <div className="mt">
            <div className="row">
              <input placeholder="393331234567" value={numero} onChange={e => setNumero(e.target.value)}
                style={{ border: '1px solid var(--line)', borderRadius: 7, padding: '10px 12px', flex: 1 }} />
              <button className="btn" onClick={test} disabled={!numero}>Invia test</button>
            </div>
            <div className="row mt">
              <button className="btn alt" onClick={prom}>▶ Esegui giro promemorie ora</button>
            </div>
          </div>
        )}

        <div className="row mt" style={{ gap: 8 }}>
          <button className="btn alt sm" onClick={riavvia}>↻ Riavvia connessione</button>
          {st.stato === 'online' && <button className="btn danger sm" onClick={scollega}>Scollega numero</button>}
        </div>
        {msg && <p className="small mt"><b>{msg}</b></p>}
      </div>

      <div className="mPanel" style={{ maxWidth: 560 }}>
        <h3>Come funziona</h3>
        <p className="small">
          Il numero del salone è accoppiato qui come <b>dispositivo collegato</b> (come WhatsApp Web):
          il telefono del salone continua a funzionare normalmente, purché si colleghi a internet
          almeno ogni ~2 settimane.<br /><br />
          <b>~1 ora prima</b> di ogni appuntamento la cliente riceve il promemoria con link:
          da lì può <b>confermare</b>, segnalare un <b>ritardo</b> (+10–60′, badge in agenda) o <b>annullare</b>.
          Le risposte arrivano come popup 🔔 nel gestionale.<br /><br />
          ⚠️ Canale non ufficiale: WhatsApp può scollegare o limitare il numero.
          I promemoria partono solo mentre lo stato è "Collegato".
        </p>
      </div>
    </div>
  );
}
