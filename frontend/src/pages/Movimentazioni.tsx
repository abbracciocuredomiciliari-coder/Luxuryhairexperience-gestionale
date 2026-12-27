import { useEffect, useState } from 'react';
import api from '../api';
import { canPerm, getOp } from '../components/OpPinScreen';

const dstr = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ora = (iso: string) => new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const giorno = (iso: string) => new Date(iso).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

// Registro credenziali — SOLO master. Divide ogni operatore per nome e le
// movimentazioni per data: cosa ha fatto, visto o tentato sul gestionale.
export default function Movimentazioni() {
  const op = getOp();
  const master = canPerm(op, 'master') || !op;
  const [righe, setRighe] = useState<any[]>([]);
  const [ops, setOps] = useState<string[]>([]);
  const [f, setF] = useState({ op: '', dal: dstr(new Date(Date.now() - 7 * 864e5)), al: dstr(new Date()), q: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [aperta, setAperta] = useState('');

  const carica = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api.get('/movimentazioni', { params: { ...f, op: f.op || undefined, q: f.q || undefined } });
      setRighe(r.data || []);
    } catch (e: any) {
      setErr(e?.response?.status === 403 ? 'Registro riservato al master' : (e?.response?.data?.message || 'Errore caricamento'));
      setRighe([]);
    } finally { setBusy(false); }
  };

  useEffect(() => { api.get('/movimentazioni/operatori').then(r => setOps(r.data || [])).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (master) carica(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!master) return <div className="mPanel"><h3>⛨ Registro movimentazioni</h3><p className="muted">Funzione riservata al <b>master</b> — gli altri operatori non la vedono.</p></div>;

  // Raggruppa: operatore → giorno → righe (già ordinate desc dal backend)
  const gruppi = new Map<string, Map<string, any[]>>();
  for (const r of righe) {
    const o = r.operatore || '?';
    const g = String(r.createdAt).slice(0, 10);
    if (!gruppi.has(o)) gruppi.set(o, new Map());
    const gg = gruppi.get(o)!;
    if (!gg.has(g)) gg.set(g, []);
    gg.get(g)!.push(r);
  }

  return (
    <div className="fade-in">
      <div className="mPanel">
        <div className="row between wrap" style={{ gap: 10, alignItems: 'flex-end' }}>
          <div>
            <h3 style={{ margin: 0 }}>☷ Movimentazione credenziali</h3>
            <p className="muted small" style={{ margin: '4px 0 0' }}>Chi ha fatto cosa sul gestionale — visibile solo al master.</p>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            <select value={f.op} onChange={e => setF({ ...f, op: e.target.value })}>
              <option value="">Tutti gli operatori</option>
              {ops.map(o => <option key={o} value={o}>{o}</option>)}
            </select>
            <input type="date" value={f.dal} onChange={e => setF({ ...f, dal: e.target.value })} />
            <input type="date" value={f.al} onChange={e => setF({ ...f, al: e.target.value })} />
            <input placeholder="cerca azione/percorso…" value={f.q} onChange={e => setF({ ...f, q: e.target.value })}
              onKeyDown={e => e.key === 'Enter' && carica()} style={{ minWidth: 180 }} />
            <button className="btn" onClick={carica} disabled={busy}>{busy ? 'Carico…' : 'Filtra'}</button>
          </div>
        </div>
      </div>

      {err && <div className="mPanel"><div className="err">{err}</div></div>}

      {[...gruppi.entries()].map(([nome, giorni]) => (
        <div key={nome} className="mPanel" style={{ padding: '14px 18px' }}>
          <h3 style={{ margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="avatar" style={{ width: 34, height: 34, fontSize: 15 }}>{nome.slice(0, 1)}</span>
            {nome}
            <span className="muted small" style={{ fontWeight: 400 }}>{[...giorni.values()].flat().length} movimenti</span>
          </h3>
          {[...giorni.entries()].map(([g, rr]) => {
            const k = `${nome}#${g}`;
            const negati = rr.filter((x: any) => x.esito >= 400).length;
            return (
              <div key={k} style={{ borderTop: '1px solid var(--line)', padding: '8px 0' }}>
                <div className="row between" style={{ cursor: 'pointer' }} onClick={() => setAperta(aperta === k ? '' : k)}>
                  <b style={{ textTransform: 'capitalize' }}>{giorno(rr[0].createdAt)}</b>
                  <span className="small muted">{rr.length} azioni{negati ? ` · ${negati} negate` : ''} {aperta === k ? '▾' : '▸'}</span>
                </div>
                {aperta === k && (
                  <table className="tbl" style={{ marginTop: 8 }}>
                    <thead><tr><th style={{ width: 74 }}>Ora</th><th style={{ width: 60 }}>Da</th><th>Azione</th><th>Percorso</th><th style={{ width: 70 }}>Esito</th></tr></thead>
                    <tbody>
                      {rr.map((r: any) => (
                        <tr key={r._id} style={r.esito >= 400 ? { color: '#b03a2e' } : {}}>
                          <td className="small">{ora(r.createdAt)}</td>
                          <td className="small muted">{r.origine === 'touch' ? '📱' : '🖥'}</td>
                          <td className="small">
                            <b>{r.azione}</b>
                            {r.dettagli && <div className="muted" style={{ fontSize: 10, wordBreak: 'break-all' }}>{r.dettagli.slice(0, 160)}</div>}
                          </td>
                          <td className="small muted" style={{ fontFamily: 'monospace', fontSize: 10 }}>{r.metodo} {r.path}</td>
                          <td className="r small">{r.esito >= 400 ? <b style={{ color: '#b03a2e' }}>{r.esito}</b> : <span className="muted">{r.esito}</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}
        </div>
      ))}

      {!busy && !righe.length && !err && <div className="mPanel"><div className="empty">Nessun movimento nel periodo scelto.</div></div>}
    </div>
  );
}
