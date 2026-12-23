import { useEffect, useState } from 'react';
import api from '../../api';

const euro = (c: number) => `€ ${(c / 100).toFixed(2)}`;
const fmtData = (d: string) => new Date(d).toLocaleString('it-IT', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const TAG: Record<string, { t: string; c: string }> = {
  prenotato: { t: 'Da confermare', c: 'wait' },
  confermato: { t: 'Confermato', c: '' },
  completato: { t: 'Completato', c: '' },
  annullato: { t: 'Annullato', c: 'off' },
  no_show: { t: 'No show', c: 'off' },
};

// Cartella cliente sulla cassa touch — SOLA VISUALIZZAZIONE, aperta a tutti
// gli operatori identificati. Contatti: stesse regole del gestionale
// (visibili con rubrica/master o clienti proprie, altrimenti mascherati).
// Le modifiche all'anagrafica restano nel gestionale → Clienti.
export default function TouchClienti() {
  const [q, setQ] = useState('');
  const [lista, setLista] = useState<any[]>([]);
  const [sel, setSel] = useState<{ client: any; appuntamenti: any[] } | null>(null);
  const [cards, setCards] = useState<any[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // Ricerca debounced: basta scrivere, non serve Invio
  useEffect(() => {
    const t = setTimeout(() => {
      const qq = q.trim();
      if (qq.length < 2) { setLista([]); return; }
      api.get('/clients', { params: { q: qq } })
        .then(r => setLista(r.data || []))
        .catch(() => setErr('Errore ricerca clienti'));
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const apri = async (id: string) => {
    setBusy(true); setErr('');
    try {
      const { data } = await api.get(`/clients/${id}`);
      setSel(data);
      api.get('/cards', { params: { client: id } }).then(r => setCards(r.data || [])).catch(() => setCards([]));
    } catch (e: any) { setErr(e?.response?.data?.message || 'Cartella non trovata'); }
    finally { setBusy(false); }
  };

  const c = sel?.client;
  const cardAttive = cards.filter(x => x.attiva);
  const prossimi = (sel?.appuntamenti || []).filter(a => !['completato', 'annullato', 'no_show'].includes(a.stato) && new Date(a.data) >= new Date());
  const passati = (sel?.appuntamenti || []).filter(a => !prossimi.includes(a));

  return (
    <div className="tvend">
      {/* ── SINISTRA: ricerca + risultati ── */}
      <div className="tvend-left">
        <input className="tscan" autoFocus placeholder="🔍 Nome, cognome, telefono o email della cliente…"
          value={q} onChange={e => { setQ(e.target.value); setErr(''); }}
          autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} />
        {err && <div className="tvend-scanmsg" style={{ color: '#a33' }}>{err}</div>}
        {q.trim().length >= 2 && !lista.length && <div className="muted" style={{ padding: 12 }}>Nessuna cliente per "{q.trim()}".</div>}
        <div className="ttiles" style={{ marginTop: 4 }}>
          {lista.map(cl => (
            <button key={cl._id} className={`ttile ${sel?.client?._id === cl._id ? 'on' : ''}`} onClick={() => apri(cl._id)}>
              <span className="ttile-nome">{cl.firstName} {cl.lastName}</span>
              <small className="muted">{cl.phone || cl.email || '—'}</small>
            </button>
          ))}
        </div>
      </div>

      {/* ── DESTRA: cartella ── */}
      <aside className="tvend-cart" style={{ width: 430 }}>
        {!c && <div className="muted" style={{ padding: 12 }}>{busy ? 'Apro la cartella…' : 'Cerca e tocca una cliente per vederne la cartella.'}</div>}
        {c && (
          <>
            <div className="trow between"><h3 style={{ margin: 0 }}>{c.firstName} {c.lastName}</h3>
              <button className="linkbtn" onClick={() => { setSel(null); setCards([]); }}>✕</button></div>
            <div className="muted small">{c.phone}{c.email ? ` · ${c.email}` : ''} · cliente dal {new Date(c.createdAt).toLocaleDateString('it-IT')}</div>
            <div className="trow" style={{ marginTop: 4 }}>
              {c.origine === 'operatore' && c.operatoreOrigine
                ? <span className="tag-sage">👤 di {c.operatoreOrigine.nome}</span>
                : c.acquisitaDa
                  ? <span className="tag-sage">acquisita da {c.acquisitaDa.nome}</span>
                  : <span className="tag-wait">del salone</span>}
              {c.birthDate && <span className="tag-sage">🎂 {new Date(c.birthDate).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}</span>}
            </div>

            {!!c.profilo && (c.profilo.stagione || c.profilo.palette || c.profilo.allergie || c.profilo.preferenze) && (
              <div style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 10px' }}>
                <b className="small">Profilo</b>
                {c.profilo.stagione && <div className="small">🎨 {c.profilo.stagione}{c.profilo.palette ? ` — ${c.profilo.palette}` : ''}</div>}
                {c.profilo.allergie && <div className="small" style={{ color: '#a33' }}>⚠ {c.profilo.allergie}</div>}
                {c.profilo.preferenze && <div className="small muted">{c.profilo.preferenze}</div>}
              </div>
            )}
            {c.notes && <div className="small" style={{ background: '#fdf6e8', borderRadius: 8, padding: '6px 10px' }}>📝 {c.notes}</div>}
            {!c.consensoPrivacy && <div className="small" style={{ color: '#a33' }}>⚠️ Consenso privacy non registrato</div>}

            {c.buonoCompleanno?.codice && (
              <div className="small" style={{ background: 'linear-gradient(135deg,#6f1146,#a02868)', borderRadius: 10, padding: '8px 12px', color: '#fdf6e7' }}>
                🎂 Buono piega <b>{c.buonoCompleanno.codice}</b> — {c.buonoCompleanno.utilizzato ? '✅ utilizzato' : 'attivo'}
              </div>
            )}

            <div>
              <b className="small">🎫 Card attive ({cardAttive.length})</b>
              {cardAttive.map(cd => (
                <div key={cd._id} className="row between" style={{ borderBottom: '1px dashed var(--line)', padding: '4px 0' }}>
                  <span className="small">{cd.nome}{cd.trattamento ? ` — ${cd.trattamento}` : ''}</span>
                  <span className="tag-sage">{cd.usate}/{cd.totale}</span>
                </div>
              ))}
              {!cardAttive.length && <div className="muted small">Nessuna card attiva.</div>}
            </div>

            <div style={{ minHeight: 0, overflow: 'auto', flex: 1 }}>
              {!!prossimi.length && <b className="small">📅 Prossimi ({prossimi.length})</b>}
              {prossimi.map(a => (
                <div key={a._id} className="row between" style={{ padding: '5px 0', borderBottom: '1px dashed var(--line)' }}>
                  <span className="small">{fmtData(a.data)} · {a.service?.nome || a.note || '—'}</span>
                  <span className={`tag-${TAG[a.stato]?.c || 'sage'}`} style={{ fontSize: 11 }}>{TAG[a.stato]?.t || a.stato}</span>
                </div>
              ))}
              <b className="small">🕘 Storico ({passati.length})</b>
              {passati.slice(0, 30).map(a => (
                <div key={a._id} className="row between" style={{ padding: '5px 0', borderBottom: '1px dashed var(--line)' }}>
                  <span className="small">{fmtData(a.data)} · {a.service?.nome || a.note || '—'} · {a.operatore || ''}</span>
                  <span className="small muted">{euro(Math.round(Number(a.prezzo ?? a.service?.prezzo ?? 0) * 100))}</span>
                </div>
              ))}
              {!sel?.appuntamenti?.length && <div className="muted small">Nessun appuntamento.</div>}
            </div>
          </>
        )}
      </aside>
    </div>
  );
}
