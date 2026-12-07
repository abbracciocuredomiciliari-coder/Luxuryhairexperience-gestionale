import { useEffect, useRef, useState } from 'react';
import api from '../api';
import { MEDIA_SLOTS, mediaSrc, type MediaSlotDef } from '../utils/siteMedia';

// Gestione posizioni media del sito pubblico: sostituisci foto e video
// in ogni posizione, con anteprima, didascalia e ripristino del default.
export default function MediaSito() {
  const [custom, setCustom] = useState<Record<string, any>>({});
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [cap, setCap] = useState<Record<string, string>>({});
  const fileRef = useRef<Record<string, File | null>>({});
  const posterRef = useRef<Record<string, File | null>>({});

  const carica = () => api.get('/media').then(r => {
    const map: Record<string, any> = {};
    (r.data || []).forEach((d: any) => { map[d.key] = d; });
    setCustom(map);
    setCap(Object.fromEntries((r.data || []).map((d: any) => [d.key, d.caption || ''])));
  }).catch(() => setErr('Errore caricamento media'));
  useEffect(() => { carica(); }, []);

  const salva = async (def: MediaSlotDef) => {
    const file = fileRef.current[def.key];
    const poster = posterRef.current[def.key];
    const caption = cap[def.key] ?? custom[def.key]?.caption ?? def.caption ?? '';
    if (!file && !custom[def.key]) return setErr(`Scegli un file per "${def.label}"`);
    setErr(''); setOk(''); setBusyKey(def.key);
    try {
      if (file || poster) {
        const fd = new FormData();
        if (file) fd.append('file', file);
        if (poster) fd.append('poster', poster);
        fd.append('caption', caption);
        await api.put(`/media/${def.key}`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      } else {
        await api.patch(`/media/${def.key}`, { caption });
      }
      fileRef.current[def.key] = null; posterRef.current[def.key] = null;
      setOk(`"${def.label}" aggiornata — visibile subito sul sito.`);
      await carica();
    } catch (e: any) {
      setErr(e?.response?.data?.message || 'Errore nel caricamento');
    } finally { setBusyKey(''); }
  };

  const ripristina = async (def: MediaSlotDef) => {
    if (!confirm(`Ripristinare "${def.label}" al contenuto originale del sito?`)) return;
    setErr(''); setOk(''); setBusyKey(def.key);
    try { await api.delete(`/media/${def.key}`); setOk(`"${def.label}" ripristinata al default.`); await carica(); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore'); }
    finally { setBusyKey(''); }
  };

  const gruppi = MEDIA_SLOTS.reduce<Record<string, MediaSlotDef[]>>((acc, s) => {
    (acc[s.group] = acc[s.group] || []).push(s); return acc;
  }, {});

  return (
    <div className="fade-in">
      <div className="row between mb wrap">
        <h3>Media sito — foto e video delle pagine pubbliche</h3>
        <span className="muted small">Le modifiche sono visibili subito su home, galleria e sezioni.</span>
      </div>
      {err && <div className="err mb">{err}</div>}
      {ok && <div className="mb" style={{ color: '#166534', fontWeight: 600 }}>{ok}</div>}

      {Object.entries(gruppi).map(([gruppo, slots]) => (
        <div key={gruppo} className="mPanel" style={{ marginBottom: 18 }}>
          <h3 style={{ marginTop: 0 }}>{gruppo}</h3>
          <div className="formgrid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(300px,1fr))' }}>
            {slots.map(def => {
              const cur = custom[def.key];
              const url = mediaSrc(cur?.url || def.url);
              const poster = mediaSrc(cur?.poster || def.poster);
              const isCustom = !!cur;
              return (
                <div key={def.key} style={{ border: '1px solid #e5e0d8', borderRadius: 10, padding: 12, background: '#fff' }}>
                  <div className="row between" style={{ marginBottom: 8 }}>
                    <b style={{ fontSize: '.9rem' }}>{def.label}</b>
                    {isCustom ? <span className="tag">personalizzato</span> : <span className="tag off">default</span>}
                  </div>
                  <div style={{ borderRadius: 8, overflow: 'hidden', background: '#111', aspectRatio: '16/10', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
                    {def.kind === 'video'
                      ? <video key={url} src={url} poster={poster} muted loop autoPlay playsInline style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      : <img src={url} alt={def.label} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
                  </div>
                  <div className="field" style={{ marginBottom: 6 }}>
                    <span>{def.kind === 'video' ? 'Video' : 'Immagine'} (max 60 MB)</span>
                    <input type="file" accept={def.kind === 'video' ? 'video/*' : 'image/*'}
                      onChange={e => { fileRef.current[def.key] = e.target.files?.[0] || null; }} />
                  </div>
                  {def.kind === 'video' && (
                    <div className="field" style={{ marginBottom: 6 }}>
                      <span>Copertina video (opzionale)</span>
                      <input type="file" accept="image/*"
                        onChange={e => { posterRef.current[def.key] = e.target.files?.[0] || null; }} />
                    </div>
                  )}
                  <div className="field" style={{ marginBottom: 8 }}>
                    <span>Didascalia</span>
                    <input value={cap[def.key] ?? cur?.caption ?? def.caption ?? ''}
                      onChange={e => setCap(c => ({ ...c, [def.key]: e.target.value }))}
                      placeholder="Testo mostrato sotto il media" />
                  </div>
                  <div className="row">
                    <button className="btn sm" disabled={busyKey === def.key} onClick={() => salva(def)}>
                      {busyKey === def.key ? 'Caricamento…' : 'Salva'}
                    </button>
                    {isCustom && <button className="btn alt sm" disabled={busyKey === def.key} onClick={() => ripristina(def)}>Ripristina</button>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
