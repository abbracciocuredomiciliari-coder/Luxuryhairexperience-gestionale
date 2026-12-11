import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import { usePasskey } from '../context/Passkey';

export default function Clienti() {
  const nav = useNavigate();
  const { elev, chiedi } = usePasskey();
  const [clienti, setClienti] = useState<any[]>([]);
  const [operatori, setOperatori] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [festeggiate, setFesteggiate] = useState<any[]>([]);
  const [form, setForm] = useState(false);
  const [nuovo, setNuovo] = useState({ firstName: '', lastName: '', email: '', phone: '', notes: '', consensoPrivacy: false, origine: 'salone', operatoreOrigine: '' });
  const [err, setErr] = useState('');

  const carica = () => api.get('/clients', { params: { q } }).then(r => setClienti(r.data || [])).catch(() => {});
  useEffect(() => { carica(); api.get('/operators/all').then(r => setOperatori((r.data || []).filter((o: any) => o.attivo))).catch(() => {}); api.get('/clients/compleanni/oggi').then(r => setFesteggiate(r.data || [])).catch(() => {}); }, [elev]);
  useEffect(() => { const t = setTimeout(carica, 300); return () => clearTimeout(t); }, [q]);

  const crea = async () => {
    setErr('');
    try {
      const res = await api.post('/clients', {
        ...nuovo,
        operatoreOrigine: nuovo.origine === 'operatore' ? nuovo.operatoreOrigine : undefined,
      });
      nav(`/gestionale/clienti/${res.data._id}`);
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore creazione'); }
  };

  const tagOrigine = (c: any) => c.origine === 'operatore' && c.operatoreOrigine
    ? `di ${c.operatoreOrigine.nome}` : c.acquisitaDa
      ? `salone → ${c.acquisitaDa.nome}` : 'del salone';

  return (
    <div className="fade-in">
      <div className="row between mb">
        <input placeholder="Cerca nome, email, telefono…" value={q} onChange={e => setQ(e.target.value)}
          style={{ border: '1px solid var(--line)', borderRadius: 7, padding: '10px 12px', minWidth: 260, background: 'white' }} />
        <div className="row" style={{ gap: 8 }}>
          {!elev && <button className="btn alt" onClick={() => chiedi()}>🔒 Sblocca contatti</button>}
          <button className="btn" onClick={() => setForm(v => !v)}>＋ Nuova cartella</button>
        </div>
      </div>

      {festeggiate.length > 0 && (
        <div className="mPanel" style={{ border: '2px solid #d4af37', background: 'linear-gradient(135deg,#fdf9f0,#fdf3f8)' }}>
          <h3 style={{ marginTop: 0 }}>🎂 {festeggiate.length === 1 ? 'Oggi compie gli anni:' : 'Oggi compiono gli anni:'}</h3>
          {festeggiate.map(c => (
            <div key={c._id} className="row between" style={{ padding: '6px 0', borderBottom: '1px dashed #e5d9c8' }}>
              <div>
                <b>{c.firstName} {c.lastName}</b>
                <span className="small"> — buono piega gratuita {c.buonoCompleanno?.anno === new Date().getFullYear() ? `${c.buonoCompleanno.codice}${c.buonoCompleanno.emailInviata ? ' ✉️' : ''}` : 'in emissione'}</span>
              </div>
              <button className="btn alt sm" onClick={() => nav(`/gestionale/clienti/${c._id}`)}>Apri cartella</button>
            </div>
          ))}
          <p className="small" style={{ marginBottom: 0 }}>Falle gli auguri e ricordale che ha la piega in omaggio 🎁</p>
        </div>
      )}

      {form && (
        <div className="mPanel">
          <h3>Nuova cartella cliente</h3>
          {err && <div className="err mb">{err}</div>}
          <div className="formgrid">
            <div className="field"><span>Nome *</span><input value={nuovo.firstName} onChange={e => setNuovo({ ...nuovo, firstName: e.target.value })} /></div>
            <div className="field"><span>Cognome</span><input value={nuovo.lastName} onChange={e => setNuovo({ ...nuovo, lastName: e.target.value })} /></div>
            <div className="field"><span>Email</span><input type="email" value={nuovo.email} onChange={e => setNuovo({ ...nuovo, email: e.target.value })} /></div>
            <div className="field"><span>Telefono</span><input value={nuovo.phone} onChange={e => setNuovo({ ...nuovo, phone: e.target.value })} /></div>
            <div className="field"><span>Origine cliente</span>
              <div className="row" style={{ gap: 14 }}>
                <label className="checkrow"><input type="radio" checked={nuovo.origine === 'salone'} onChange={() => setNuovo({ ...nuovo, origine: 'salone', operatoreOrigine: '' })} /> Nuova del salone</label>
                <label className="checkrow"><input type="radio" checked={nuovo.origine === 'operatore'} onChange={() => setNuovo({ ...nuovo, origine: 'operatore' })} /> Cliente dell'operatore</label>
              </div>
            </div>
            {nuovo.origine === 'operatore' && (
              <div className="field"><span>Di quale operatore *</span>
                <select value={nuovo.operatoreOrigine} onChange={e => setNuovo({ ...nuovo, operatoreOrigine: e.target.value })}>
                  <option value="">— scegli —</option>
                  {operatori.map(o => <option key={o._id} value={o._id}>{o.nome}</option>)}
                </select>
              </div>
            )}
            <div className="field wide"><span>Note</span><input value={nuovo.notes} onChange={e => setNuovo({ ...nuovo, notes: e.target.value })} /></div>
            <div className="field wide">
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
                <input type="checkbox" checked={nuovo.consensoPrivacy} onChange={e => setNuovo({ ...nuovo, consensoPrivacy: e.target.checked })} />
                Consenso privacy registrato
              </label>
            </div>
          </div>
          <div className="mt"><button className="btn" onClick={crea} disabled={!nuovo.firstName || (nuovo.origine === 'operatore' && !nuovo.operatoreOrigine)}>Crea cartella</button></div>
        </div>
      )}

      <div className="mPanel">
        <h3>Cartelle clienti ({clienti.length})</h3>
        <div className="tablewrap"><table>
          <thead><tr><th>Cliente</th><th>Email</th><th>Telefono</th><th>Origine</th><th>Da</th><th /></tr></thead>
          <tbody>
            {clienti.map(c => (
              <tr key={c._id} style={{ cursor: 'pointer' }} onClick={() => nav(`/gestionale/clienti/${c._id}`)}>
                <td><strong>{c.firstName} {c.lastName}</strong></td>
                <td>{c.email}</td><td>{c.phone || '—'}</td>
                <td><span className={`tag ${c.origine === 'operatore' || c.acquisitaDa ? '' : 'alt'}`}>{tagOrigine(c)}</span></td>
                <td>{new Date(c.createdAt).toLocaleDateString('it-IT')}</td>
                <td><span className="tag">Apri →</span></td>
              </tr>
            ))}
            {clienti.length === 0 && <tr><td colSpan={5}><div className="empty"><b>Nessuna cartella</b>Le clienti che prenotano dal sito compaiono qui automaticamente.</div></td></tr>}
          </tbody>
        </table></div>
      </div>
    </div>
  );
}
