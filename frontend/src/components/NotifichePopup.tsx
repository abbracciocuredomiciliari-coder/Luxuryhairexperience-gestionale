import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';

// Popup "nuovo ordine / nuova prenotazione dal sito".
// Interroga /api/notifications/recenti ogni 30 s e mostra gli elementi
// non ancora visti (visti memorizzati in localStorage — restano tra i riavvii).

const CHIAVE = 'lux_notif_visti';
const visti = (): Set<string> => {
  try { return new Set(JSON.parse(localStorage.getItem(CHIAVE) || '[]')); } catch { return new Set(); }
};
const salvaVisti = (s: Set<string>) => {
  const arr = [...s].slice(-500);   // tieni gli ultimi 500 id
  localStorage.setItem(CHIAVE, JSON.stringify(arr));
};

const euro = (c: number) => `€ ${(c / 100).toFixed(2)}`;
const dataIt = (d: string) => new Date(d).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
const oraIt = (d: string) => new Date(d).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

interface Notif { tipo: 'ordine' | 'prenotazione' | 'risposta'; id: string; titolo: string; dettaglio: string; extra?: string }

export default function NotifichePopup() {
  const [nuove, setNuove] = useState<Notif[]>([]);
  const [aperto, setAperto] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const controlla = async () => {
    try {
      const r = await api.get('/notifications/recenti');
      const v = visti();
      const lista: Notif[] = [];
      for (const o of r.data.ordini || []) {
        const id = `o_${o.id}`;
        if (v.has(id)) continue;
        lista.push({
          tipo: 'ordine', id,
          titolo: `Ordine n. ${o.numero} — ${euro(o.totaleCent)}`,
          dettaglio: `${o.cliente} · ${o.articoli}`,
          extra: o.consegna === 'domicilio'
            ? `🏠 Consegna a domicilio${o.indirizzo ? ` — ${o.indirizzo}` : ''}`
            : '🏬 Ritiro in salone',
        });
      }
      for (const a of r.data.appuntamenti || []) {
        const id = `a_${a.id}`;
        if (v.has(id)) continue;
        lista.push({
          tipo: 'prenotazione', id,
          titolo: `Prenotazione — ${a.servizio}`,
          dettaglio: `${a.cliente} · ${dataIt(a.data)} ${oraIt(a.data)}–${oraIt(a.fine)} · ${a.operatore}`,
        });
      }
      // Risposte dal link promemoria WhatsApp: conferma / ritardo / annulla
      for (const rp of r.data.risposte || []) {
        const id = `r_${rp.id}_${rp.tipo}`;
        if (v.has(id)) continue;
        const icona = rp.tipo === 'conferma' ? '✓' : rp.tipo === 'ritardo' ? '🕐' : '✗';
        const cosa = rp.tipo === 'conferma' ? 'ha confermato' : rp.tipo === 'ritardo' ? `arriva ~+${rp.ritardoMin}' tardi` : 'ha ANNULLATO';
        lista.push({
          tipo: 'risposta', id,
          titolo: `${rp.cliente} ${cosa}`,
          dettaglio: `${rp.servizio} · ${dataIt(rp.data)} ${oraIt(rp.data)}`,
          extra: rp.tipo === 'annulla' ? 'La fascia si è liberata' : undefined,
        });
      }
      setNuove(lista);
      if (lista.length) setAperto(true);
    } catch { /* offline / token scaduto: riprova al prossimo giro */ }
  };

  useEffect(() => {
    controlla();
    timer.current = setInterval(controlla, 30000);
    return () => { if (timer.current) clearInterval(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const segnaVisti = () => {
    const v = visti();
    nuove.forEach(n => v.add(n.id));
    salvaVisti(v);
    setNuove([]); setAperto(false);
  };

  const nOrd = nuove.filter(n => n.tipo === 'ordine').length;
  const nPren = nuove.filter(n => n.tipo === 'prenotazione').length;
  const nRisp = nuove.filter(n => n.tipo === 'risposta').length;
  if (!nuove.length) return null;

  return (
    <>
      {/* Badge sempre visibile finché ci sono novità */}
      {!aperto && (
        <button className="notif-badge" onClick={() => setAperto(true)}>
          🔔 {nuove.length} nuov{nuove.length === 1 ? 'a' : 'e'} dal sito
        </button>
      )}
      {aperto && (
        <div className="notif-overlay" onClick={segnaVisti}>
          <div className="notif-box fade-in" onClick={e => e.stopPropagation()}>
            <h3>🔔 Novità dal sito</h3>
            <p className="small muted">
              {nOrd > 0 && `${nOrd} ordin${nOrd === 1 ? 'e' : 'i'}`}
              {nOrd > 0 && (nPren > 0 || nRisp > 0) && ' · '}
              {nPren > 0 && `${nPren} prenotazion${nPren === 1 ? 'e' : 'i'}`}
              {nPren > 0 && nRisp > 0 && ' · '}
              {nRisp > 0 && `${nRisp} rispost${nRisp === 1 ? 'a' : 'e'} WhatsApp`}
            </p>
            <div className="notif-list">
              {nuove.map(n => (
                <div key={n.id} className={`notif-item ${n.tipo}`}>
                  <strong>{n.tipo === 'ordine' ? '🛍' : n.tipo === 'risposta' ? '💬' : '◷'} {n.titolo}</strong>
                  <div className="small">{n.dettaglio}</div>
                  {n.extra && <div className="small"><b>{n.extra}</b></div>}
                </div>
              ))}
            </div>
            <div className="row mt" style={{ justifyContent: 'flex-end', gap: 8 }}>
              {nPren > 0 && <Link to="/gestionale/agenda"><button className="btn alt">Apri agenda</button></Link>}
              {nOrd > 0 && <Link to="/gestionale/ordini"><button className="btn alt">Apri ordini</button></Link>}
              <button className="btn" onClick={segnaVisti}>Ok, visti</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
