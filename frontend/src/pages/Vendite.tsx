import { useEffect, useState } from 'react';
import api from '../api';
import { usePasskey } from '../context/Passkey';

const euro = (c: number) => `€ ${(c / 100).toFixed(2)}`;
const METODI = ['contanti', 'pos', 'mypos', 'bonifico'];

export default function Vendite() {
  const { elev, chiedi } = usePasskey();
  const [vendite, setVendite] = useState<any[]>([]);
  const [prodotti, setProdotti] = useState<any[]>([]);
  const [servizi, setServizi] = useState<any[]>([]);
  const [form, setForm] = useState(false);
  const [righe, setRighe] = useState<any[]>([]);
  const [metodo, setMetodo] = useState('contanti');
  const [nota, setNota] = useState('');
  const [err, setErr] = useState('');
  const [utile, setUtile] = useState<any | null>(null);
  const [showUtile, setShowUtile] = useState(false);
  const [scan, setScan] = useState('');
  const [scanMsg, setScanMsg] = useState('');
  const [scontrino, setScontrino] = useState(true);   // manda lo scontrino fiscale alla RT
  const [msg, setMsg] = useState('');                  // conferma operazioni (scontrino in coda ecc.)
  const [libDesc, setLibDesc] = useState('');          // vendita libera (tipo tastierino cassa)
  const [libPrezzo, setLibPrezzo] = useState('');
  const [posTab, setPosTab] = useState<'servizi' | 'prodotti'>('servizi'); // cassa touchscreen
  const [scGlobale, setScGlobale] = useState(false);   // sconto su tutto lo scontrino (opzionale)
  const [scPerc, setScPerc] = useState(10);            // default 10% quando lo attivi

  const carica = () => {
    api.get('/sales').then(r => setVendite(r.data || []));
    // Utile = dato riservato: si carica solo se la passkey è sbloccata
    if (localStorage.getItem('lux_elev')) {
      api.get('/sales/utile').then(r => setUtile(r.data)).catch(() => setUtile(null));
    } else setUtile(null);
  };
  useEffect(() => {
    carica();
    api.get('/products', { params: { attivi: '1' } }).then(r => setProdotti(r.data || []));
    api.get('/services/all').then(r => setServizi((r.data || []).filter((s: any) => s.attivo)));
  }, []);

  const aggiungi = (tipo: 'prodotto' | 'servizio', item: any) => {
    const desc = item.nome;
    const listino = tipo === 'prodotto' ? item.prezzoCent : Math.round(item.prezzo * 100);
    const reparto = tipo === 'prodotto' ? 'abbigliamento' : item.reparto;
    const scontoPerc = scGlobale ? scPerc : 0;
    const prezzoCent = Math.round(listino * (100 - scontoPerc) / 100);
    setRighe([...righe, { tipo, rifId: item._id, descrizione: desc, reparto, quantita: 1, prezzoCent, prezzoListino: listino, scontoPerc, prezzoAcquistoCent: tipo === 'prodotto' ? (item.prezzoAcquistoCent || 0) : 0 }]);
  };

  // Sconto globale: spunta → si applica a tutte le righe; togli → torna il listino
  const applicaSconto = (on: boolean, perc = scPerc) => {
    setScGlobale(on);
    setRighe(prev => prev.map(x => ({ ...x, scontoPerc: on ? perc : 0, prezzoCent: on ? Math.round(x.prezzoListino * (100 - perc) / 100) : x.prezzoListino })));
  };
  const cambiaPerc = (v: number) => {
    const p = Math.min(90, Math.max(0, v));
    setScPerc(p);
    if (scGlobale) applicaSconto(true, p);
  };

  const [sel, setSel] = useState<any | null>(null);   // articolo appena scansionato, in attesa
  const [selOn, setSelOn] = useState(false);        // sconto su quell'articolo
  const [selPerc, setSelPerc] = useState(10);       // % sconto (default 10)

  // Lettore barcode: mostra il pannello articolo (prezzo + sconto) prima di aggiungere
  const scansione = async () => {
    const code = scan.trim();
    if (!code) return;
    setScanMsg('');
    try {
      const { data: p } = await api.get(`/products/barcode/${code}`);
      setForm(true);
      setSel(p);
      setSelOn(scGlobale);
      setSelPerc(scGlobale ? scPerc : 10);
      setScanMsg('');
      setScan('');
    } catch { setScanMsg(`Codice ${code} non trovato in boutique`); }
  };

  const selPrezzo = sel ? Math.round(sel.prezzoCent * (100 - (selOn ? selPerc : 0)) / 100) : 0;

  const confermaSel = () => {
    if (!sel) return;
    const perc = selOn ? selPerc : 0;
    // stesso articolo già in vendita → +1 quantità invece di riga doppia
    const i = righe.findIndex(r => r.rifId === sel._id);
    if (i >= 0) setRighe(righe.map((x, j) => j === i ? { ...x, quantita: x.quantita + 1 } : x));
    else setRighe([...righe, { tipo: 'prodotto', rifId: sel._id, descrizione: sel.nome, reparto: 'abbigliamento', quantita: 1, prezzoCent: selPrezzo, prezzoListino: sel.prezzoCent, scontoPerc: perc, prezzoAcquistoCent: sel.prezzoAcquistoCent || 0 }]);
    setScanMsg(`${sel.nome} — ${euro(selPrezzo)}`);
    setSel(null);
  };

  // Voce libera: come il tastierino della cassa — descrizione + importo per merce
  // non in catalogo. Finisce nello scontrino RT e in cassa, senza scarico giacenza.
  const aggiungiLibera = () => {
    const p = Math.round(parseFloat(libPrezzo.replace(',', '.')) * 100);
    if (!libDesc.trim() || !(p > 0)) return;
    setRighe([...righe, { tipo: 'libera', rifId: null, descrizione: libDesc.trim(), reparto: 'generico', quantita: 1, prezzoCent: p, prezzoListino: p, scontoPerc: 0, prezzoAcquistoCent: 0 }]);
    setLibDesc(''); setLibPrezzo('');
  };

  // Sconto % sulla riga: ricalcola il prezzo dal listino
  const setSconto = (i: number, perc: number) => {
    const p = Math.min(90, Math.max(0, perc));
    setRighe(righe.map((x, j) => j === i ? { ...x, scontoPerc: p, prezzoCent: Math.round(x.prezzoListino * (100 - p) / 100) } : x));
  };

  const totale = righe.reduce((s, r) => s + r.prezzoCent * r.quantita, 0);
  const ivaTotale = totale - Math.round(totale / 1.22);

  const conferma = async () => {
    setErr('');
    try {
      const { data: v } = await api.post('/sales', { righe, metodo, note: nota });
      if (scontrino && v?._id) {
        try {
          await api.post('/printer/enqueue', { saleId: v._id });
          setMsg(`Vendita n. ${v.numero} — scontrino fiscale in coda alla RT 🧾`);
        } catch { setMsg(`Vendita n. ${v.numero} registrata — scontrino NON accodato: verifica il ponte stampante`); }
      }
      setRighe([]); setNota(''); setForm(false); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore vendita'); }
  };

  // Dopo lo sblocco con passkey ricarica anche il pannello utile
  useEffect(() => { if (elev) carica(); }, [elev]); // eslint-disable-line react-hooks/exhaustive-deps

  const storna = async (v: any) => {
    const motivo = window.prompt(`Motivo storno vendita n. ${v.numero}:`);
    if (motivo === null) return;
    try { await api.post(`/sales/${v._id}/storno`, { motivo }); carica(); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore storno'); }
  };

  const rifFiscale = async (v: any) => {
    const numero = window.prompt('Numero documento fiscale (RT) emesso:');
    if (numero === null) return;
    await api.patch(`/sales/${v._id}/fiscale`, { numero, data: new Date().toISOString().slice(0, 10), stato: 'emesso' });
    carica();
  };

  return (
    <div className="fade-in">
      <div className="row between mb">
        <h3>Vendite e promemoria interni</h3>
        <div className="row">
          {elev
            ? (utile && <button className="btn alt sm" onClick={() => setShowUtile(v => !v)}>Utile articoli: {euro(utile.utileCent)}</button>)
            : <button className="btn alt sm" onClick={() => chiedi(() => setShowUtile(true))}>🔒 Utile</button>}
          <button className="btn" onClick={() => setForm(v => !v)}>＋ Nuova vendita</button>
        </div>
      </div>
      <p className="muted small">I promemoria sono documenti interni <b>NON FISCALI</b>: il documento fiscale va emesso sul registratore telematico e il riferimento va annotato sulla vendita.</p>
      {err && <div className="err mb">{err}</div>}
      {msg && <div className="mb" style={{ background: '#eef7e9', border: '1px solid #bcd9a8', borderRadius: 8, padding: '10px 14px' }}>{msg}</div>}

      {showUtile && utile && (
        <div className="mPanel">
          <h3>Utile articoli (vendite + ordini sito)</h3>
          <p className="muted small">Margine = prezzo vendita − prezzo acquisto, calcolato sulle quantità vendute. Servizi esclusi (nessun costo registrato).</p>
          <table className="tbl">
            <thead><tr><th>Articolo</th><th className="r">Qtà venduta</th><th className="r">Ricavo</th><th className="r">Utile</th></tr></thead>
            <tbody>
              {utile.articoli.map((a: any) => (
                <tr key={a.descrizione}>
                  <td>{a.descrizione}</td><td className="r">{a.quantita}</td>
                  <td className="r">{euro(a.ricavoCent)}</td><td className="r"><b>{euro(a.utileCent)}</b></td>
                </tr>
              ))}
              <tr><td><b>Totale</b></td><td className="r">{utile.articoli.reduce((s: number, a: any) => s + a.quantita, 0)}</td>
                <td className="r"><b>{euro(utile.ricavoCent)}</b></td><td className="r"><b>{euro(utile.utileCent)}</b></td></tr>
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <div className="mPanel">
          <h3>Nuova vendita</h3>
          <div className="row mb wrap" style={{ gap: 10 }}>
            <input placeholder="🔫 Scansiona barcode (o digita + Invio)" value={scan}
              onChange={e => setScan(e.target.value)} onKeyDown={e => e.key === 'Enter' && scansione()}
              autoFocus style={{ flex: 1, minWidth: 240 }} />
            <button className="btn alt sm" onClick={scansione} disabled={!scan.trim()}>Cerca</button>
            {scanMsg && <span className="muted small">{scanMsg}</span>}
          </div>
          {/* Articolo scansionato: pannello grande con prezzo e sconto prima di aggiungere */}
          {sel && (
            <div className="row mb wrap" style={{ gap: 12, alignItems: 'center', background: 'rgba(120,80,200,.10)', border: '1px solid rgba(120,80,200,.35)', borderRadius: 12, padding: '10px 14px' }}>
              <div style={{ flex: 2, minWidth: 180 }}>
                <b style={{ fontSize: '1.1rem' }}>{sel.nome}</b>
                <div className="muted small">listino {euro(sel.prezzoCent)} · disp. {sel.giacenza}</div>
              </div>
              <label className="checkrow" style={{ fontSize: '1.05rem' }}>
                <input type="checkbox" checked={selOn} onChange={e => setSelOn(e.target.checked)} /> <b>Sconto</b>
              </label>
              <span className="row" style={{ gap: 6 }}>
                <input type="number" min={0} max={90} value={selPerc} disabled={!selOn}
                  onChange={e => setSelPerc(Math.min(90, Math.max(0, Number(e.target.value) || 0)))}
                  style={{ width: 64, textAlign: 'right' }} /> <b>%</b>
              </span>
              <button className="btn paga" style={{ fontSize: '1.1rem', padding: '10px 22px' }} onClick={confermaSel}>
                ➕ AGGIUNGI · {selOn && selPerc > 0 ? <><s style={{ opacity: .7 }}>{euro(sel.prezzoCent)}</s> {euro(selPrezzo)}</> : euro(sel.prezzoCent)}
              </button>
              <button className="linkbtn" style={{ fontSize: '1.2rem' }} onClick={() => setSel(null)} title="Annulla">✕</button>
            </div>
          )}
          <div className="row mb wrap" style={{ gap: 10 }}>
            <input placeholder="Voce libera (es. Servizio extra, Acconto…)" value={libDesc}
              onChange={e => setLibDesc(e.target.value)} style={{ flex: 2, minWidth: 200 }}
              onKeyDown={e => e.key === 'Enter' && aggiungiLibera()} />
            <input placeholder="Importo €" value={libPrezzo} inputMode="decimal"
              onChange={e => setLibPrezzo(e.target.value)} style={{ width: 110 }}
              onKeyDown={e => e.key === 'Enter' && aggiungiLibera()} />
            <button className="btn alt sm" onClick={aggiungiLibera} disabled={!libDesc.trim() || !libPrezzo.trim()}>＋ Voce libera</button>
            <span className="muted small">come il tastierino della cassa: per merce/servizi non in catalogo</span>
          </div>
          {/* Cassa touchscreen: tile grandi, tocco → in scontrino → paga → RT */}
          <div className="pos-tabs">
            <button className={posTab === 'servizi' ? 'on' : ''} onClick={() => setPosTab('servizi')}>💇 Prestazioni</button>
            <button className={posTab === 'prodotti' ? 'on' : ''} onClick={() => setPosTab('prodotti')}>🛍 Boutique</button>
          </div>
          <div className="row mb" style={{ gap: 8 }}>
            <label className="checkrow"><input type="checkbox" checked={scGlobale} onChange={e => applicaSconto(e.target.checked)} /> <b>Sconto su tutto</b></label>
            <input type="number" min={0} max={90} value={scPerc} onChange={e => cambiaPerc(Number(e.target.value) || 0)} style={{ width: 64, textAlign: 'right' }} disabled={!scGlobale} /> <span className="muted">%</span>
          </div>
          {posTab === 'servizi' && (
            <div className="pos-scroll">
              {[...servizi.reduce((m: Map<string, any[]>, s: any) => {
                const c = s.categoria || 'Servizi'; if (!m.has(c)) m.set(c, []); m.get(c)!.push(s); return m;
              }, new Map()).entries()].map(([cat, items]) => (
                <div key={cat}>
                  <div className="pos-catname">{cat}</div>
                  <div className="pos-grid">
                    {items.map((s: any) => (
                      <button key={s._id} className="pos-tile" onClick={() => aggiungi('servizio', s)}>
                        <b>{s.nome}</b>
                        <span>{s.prezzo > 0 ? `${s.prezzoDa ? 'da ' : ''}€ ${Number(s.prezzo).toFixed(2)}` : 'su consulenza'}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {posTab === 'prodotti' && (
            <div className="pos-scroll"><div className="pos-grid">
              {prodotti.map(p => (
                <button key={p._id} className="pos-tile" onClick={() => aggiungi('prodotto', p)} disabled={p.giacenza <= 0}>
                  <b>{p.nome}</b>
                  <span>{euro(p.prezzoCent)} · disp. {p.giacenza}</span>
                </button>
              ))}
            </div></div>
          )}
          {righe.length > 0 && (
            <>
              <table className="tbl mt">
                <thead><tr><th>Voce</th><th>Reparto</th><th className="r">Qtà</th><th className="r">Sc. %</th><th className="r">Prezzo</th><th className="r">Totale</th><th /></tr></thead>
                <tbody>{righe.map((r, i) => (
                  <tr key={i}><td>{r.descrizione}</td><td>{r.reparto}</td>
                    <td className="r"><input type="number" min={1} style={{ width: 60, textAlign: 'right' }} value={r.quantita}
                      onChange={e => { const q = Math.max(1, Number(e.target.value)); setRighe(righe.map((x, j) => j === i ? { ...x, quantita: q } : x)); }} /></td>
                    <td className="r"><input type="number" min={0} max={90} style={{ width: 56, textAlign: 'right' }} value={r.scontoPerc || ''} placeholder="0"
                      onChange={e => setSconto(i, Number(e.target.value) || 0)} /></td>
                    <td className="r">{r.scontoPerc > 0 ? <><s className="muted">{euro(r.prezzoListino)}</s> {euro(r.prezzoCent)}</> : euro(r.prezzoCent)}</td>
                    <td className="r">{euro(r.prezzoCent * r.quantita)}</td>
                    <td><button className="linkbtn" onClick={() => setRighe(righe.filter((_, j) => j !== i))}>✕</button></td>
                  </tr>
                ))}</tbody>
              </table>
              <div className="row between mt wrap">
                <div className="row">
                  <select value={metodo} onChange={e => setMetodo(e.target.value)}>{METODI.map(m => <option key={m}>{m}</option>)}</select>
                  <input placeholder="Nota" value={nota} onChange={e => setNota(e.target.value)} />
                </div>
                <div className="row"><span className="muted small">di cui IVA {euro(ivaTotale)}</span>
                  <label className="checkrow"><input type="checkbox" checked={scontrino} onChange={e => setScontrino(e.target.checked)} /> 🧾 Scontrino fiscale RT</label>
                  <b style={{ fontSize: 20 }}>Totale {euro(totale)}</b>
                  <button className="btn paga" onClick={conferma}>💶 PAGA · Incassa e registra</button></div>
              </div>
            </>
          )}
        </div>
      )}

      <table className="tbl">
        <thead><tr><th>N.</th><th>Data</th><th>Voci</th><th>Metodo</th><th>Rif. fiscale</th><th className="r">Totale</th>{elev && <th className="r">Utile</th>}<th /></tr></thead>
        <tbody>
          {vendite.map(v => (
            <tr key={v._id} className={v.stornata ? 'stornata' : ''}>
              <td>{v.numero}</td>
              <td>{new Date(v.createdAt).toLocaleDateString('it-IT')} {new Date(v.createdAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</td>
              <td>{v.righe.map((r: any) => `${r.quantita}× ${r.descrizione}`).join(', ')}</td>
              <td>{v.metodo}</td>
              <td>{v.stornata ? <span className="tag off">stornata</span>
                : v.rifFiscale?.numero ? <span className="tag">RT {v.rifFiscale.numero}</span>
                : <button className="linkbtn" onClick={() => rifFiscale(v)}>annota RT</button>}</td>
              <td className="r">{euro(v.totaleCent)}</td>
              {elev && <td className="r">{v.utileCent ? euro(v.utileCent) : '—'}</td>}
              <td>{!v.stornata && <button className="linkbtn neg" onClick={() => chiedi(() => storna(v))}>{elev ? 'storno' : '🔒 storno'}</button>}</td>
            </tr>
          ))}
          {!vendite.length && <tr><td colSpan={8} className="muted">Nessuna vendita registrata.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
