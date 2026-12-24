import { useEffect, useState } from 'react';
// @ts-ignore — jsbarcode non ha tipi bundled
import JsBarcode from 'jsbarcode';
import api from '../api';
import { getOp, canPerm } from '../components/OpPinScreen';

const euro = (c: number) => `€ ${(c / 100).toFixed(2)}`;

// Magazzino parrucchiere: prodotti a consumo interno (tipo='consumo').
// Carico con pistola barcode o a mano; scarico quando il prodotto viene usato
// in salone (stesso endpoint /uso della cassa touch). Sotto scorta → ordine.
export default function Magazzino() {
  const [prodotti, setProdotti] = useState<any[]>([]);
  const [fornitori, setFornitori] = useState<any[]>([]);
  const [form, setForm] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [nuovo, setNuovo] = useState({ nome: '', categoria: '', codice: '', codiceBarra: '', fornitore: '', prezzoAcq: '', giacenza: '0', giacenzaMinima: '0', note: '' });
  const [rett, setRett] = useState<any | null>(null);
  const [delta, setDelta] = useState('');
  const [err, setErr] = useState('');
  const [scan, setScan] = useState('');
  const [scanMode, setScanMode] = useState<'cerca' | 'carico' | 'scarico'>('carico');
  const [hl, setHl] = useState('');
  const [scanMsg, setScanMsg] = useState('');
  const [sconosciuto, setSconosciuto] = useState('');
  const [associaId, setAssociaId] = useState('');
  const [ordine, setOrdine] = useState(false);
  const [qtyOrd, setQtyOrd] = useState<Record<string, string>>({});
  const [giacReale, setGiacReale] = useState('');

  const carica = () => api.get('/products').then(r => setProdotti((r.data || []).filter((p: any) => p.tipo === 'consumo')));
  useEffect(() => {
    carica();
    api.get('/suppliers').then(r => setFornitori(r.data || [])).catch(() => {});
  }, []);

  const vuoto = { nome: '', categoria: '', codice: '', codiceBarra: '', fornitore: '', prezzoAcq: '', giacenza: '0', giacenzaMinima: '0', note: '' };

  // Scritture: niente passkey — decide il permesso 'magazzino'. Un operatore
  // identificato senza la spunta viene bloccato qui (il backend nega comunque).
  const protetta = (cb: () => void) => {
    const op = getOp();
    if (op && !canPerm(op, 'magazzino')) return setErr(`${op.nome} non è abilitato al magazzino — serve la spunta in Operatori`);
    cb();
  };

  const apriNuovo = (prefill?: any) => { setEditId(null); setNuovo({ ...vuoto, ...prefill }); setErr(''); setForm(true); };
  const apriModifica = (p: any) => {
    setErr('');
    setEditId(p._id);
    setNuovo({
      nome: p.nome, categoria: p.categoria || '', codice: p.codice || '', codiceBarra: p.codiceBarra || '',
      fornitore: p.fornitore || '', prezzoAcq: p.prezzoAcquistoCent ? (p.prezzoAcquistoCent / 100).toFixed(2) : '',
      giacenza: String(p.giacenza ?? 0), giacenzaMinima: String(p.giacenzaMinima ?? 0), note: p.note || '',
    });
    setForm(true);
  };

  const nomeFornitore = (p: any) => fornitori.find(f => String(f._id) === String(p.fornitore))?.nome || '';

  // Lettore barcode: invia il codice con Invio. Modalità:
  // carico → +1 giacenza (permesso magazzino) · scarico → −1 (uso in salone)
  // cerca → evidenzia e apre modifica. Codice scritto a mano: stessa cosa.
  const scansione = async () => {
    const code = scan.trim();
    if (!code) return;
    setScanMsg(''); setErr('');
    try {
      const { data: p } = await api.get(`/products/barcode/${code}`);
      if (p.tipo !== 'consumo') {
        setScanMsg(`"${p.nome}" è un articolo boutique — caricalo/scaricalo dalla pagina Boutique`);
        setScan(''); return;
      }
      if (scanMode === 'carico') {
        protetta(async () => {
          try {
            const { data: agg } = await api.post(`/products/${p._id}/rettifica`, { delta: 1, nota: `carico barcode ${code}` });
            setScanMsg(`📦 +1 ${p.nome} → giacenza ${agg.giacenza}`);
            carica();
          } catch (e: any) { setErr(e?.response?.data?.message || 'Errore carico'); }
        });
      } else if (scanMode === 'scarico') {
        try {
          const { data: agg } = await api.post(`/products/${p._id}/uso`, { qty: 1 });
          setScanMsg(`🧪 −1 ${p.nome} (usato) → giacenza ${agg.giacenza}${agg.giacenzaMinima > 0 && agg.giacenza <= agg.giacenzaMinima ? ' ⚠ sotto scorta' : ''}`);
          carica();
        } catch (e: any) { setErr(e?.response?.data?.message || 'Errore scarico'); }
      } else {
        apriModifica(p);
        setHl(p._id);
        setTimeout(() => setHl(''), 4000);
        requestAnimationFrame(() => document.getElementById('row-' + p._id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
        setScanMsg(`Trovato: ${p.nome}`);
      }
      setScan('');
    } catch {
      setSconosciuto(code); setAssociaId('');
      setScanMsg(`Codice ${code} non registrato — associa o crea qui sotto`);
    }
  };

  // Codice sconosciuto → alias barcode dell'articolo scelto, o nuovo prodotto
  const associa = async () => {
    if (!associaId || !sconosciuto) return;
    try {
      const { data: p } = await api.post(`/products/${associaId}/barcode`, { code: sconosciuto });
      setScanMsg(`Codice ${sconosciuto} associato a ${p.nome} ✓`);
      setSconosciuto(''); setScan(''); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore associazione'); }
  };

  const salva = async () => {
    setErr('');
    try {
      const body: any = {
        nome: nuovo.nome, tipo: 'consumo', categoria: nuovo.categoria || 'Parrucchiere',
        codice: nuovo.codice, codiceBarra: nuovo.codiceBarra, fornitore: nuovo.fornitore || '',
        prezzoAcquistoCent: nuovo.prezzoAcq ? Math.round(parseFloat(nuovo.prezzoAcq) * 100) : 0,
        giacenzaMinima: Number(nuovo.giacenzaMinima), note: nuovo.note,
      };
      if (editId) {
        await api.put(`/products/${editId}`, body);
        const orig = prodotti.find(x => x._id === editId);
        const nuovaG = Number(nuovo.giacenza);
        if (orig && Number.isFinite(nuovaG) && nuovaG !== orig.giacenza)
          await api.post(`/products/${editId}/rettifica`, { delta: nuovaG - orig.giacenza, nota: 'correzione da modifica' });
      } else {
        await api.post('/products', { ...body, giacenza: Number(nuovo.giacenza) });
      }
      setForm(false); setEditId(null); setNuovo(vuoto); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore'); }
  };

  const rettifica = async () => {
    try {
      await api.post(`/products/${rett._id}/rettifica`, { delta: Number(delta), nota: 'rettifica manuale' });
      setRett(null); setDelta(''); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore'); }
  };

  const toggleAttivo = async (p: any) => { await api.put(`/products/${p._id}`, { attivo: !p.attivo }); carica(); };

  // Etichetta barcode per prodotti senza codice stampato (si assegna un codice interno)
  const stampaEtichetta = (p: any) => {
    const code = p.codiceBarra || '';
    if (!code) { setErr(`"${p.nome}" non ha un codice a barre: assegnalo prima`); return; }
    const copie = Number(prompt(`Quante etichette per "${p.nome}"?`, String(Math.max(p.giacenza, 1))));
    if (!copie || copie < 1) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    try {
      JsBarcode(svg, code, { format: 'CODE128', displayValue: false, height: 30, width: 1.3, margin: 0 });
    } catch { setErr(`Il codice "${code}" non è stampabile come barcode`); return; }
    const nome = p.nome.length > 36 ? p.nome.slice(0, 35) + '…' : p.nome;
    const escNome = nome.replace(/</g, '&lt;'), escCode = code.replace(/</g, '&lt;');
    const label = `<div class="lbl">
      <div class="brand">LUXURY HAIR EXPERIENCE — MAGAZZINO</div>
      <div class="name">${escNome}</div>
      <div class="bc">${svg.outerHTML}</div>
      <div class="code">${escCode}</div>
    </div>`;
    const html = `<html><head><meta charset="utf-8"><title>Etichette — ${escNome}</title>
      <style>
        @page{size:50mm 30mm;margin:0}
        body{margin:0;font-family:Arial,sans-serif}
        .lbl{width:50mm;height:30mm;box-sizing:border-box;padding:1.6mm 2mm;text-align:center;page-break-after:always;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between}
        .brand{font-size:5pt;letter-spacing:1.1px;color:#555}
        .name{font-size:6pt;font-weight:bold;white-space:nowrap;overflow:hidden}
        .bc svg{width:42mm;height:10mm}
        .code{font-size:5pt;color:#333}
        @media screen{body{padding:8px}.lbl{border:1px dashed #bbb;margin-bottom:8px}}
      </style></head><body>${label.repeat(Math.min(copie, 200))}<script>window.onload=()=>window.print()</script></body></html>`;
    const w = window.open('', '_blank'); w?.document.write(html); w?.document.close();
  };

  const elimina = async (p: any) => {
    if (!confirm(`Eliminare definitivamente "${p.nome}"?`)) return;
    try { await api.delete(`/products/${p._id}`); carica(); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore eliminazione'); }
  };

  // Riepilogo magazzino: pezzi e valore a costo
  const attivi = prodotti.filter(p => p.attivo);
  const pezzi = attivi.reduce((s, p) => s + p.giacenza, 0);
  const valoreCosto = attivi.reduce((s, p) => s + p.giacenza * (p.prezzoAcquistoCent || 0), 0);

  // Sotto scorta: giacenza al minimo o sotto → da riordinare
  const sotto = attivi.filter(p => p.giacenzaMinima > 0 && p.giacenza <= p.giacenzaMinima);
  const suggerita = (p: any) => Math.max(p.giacenzaMinima * 2 - p.giacenza, 1);
  const qtyDi = (p: any) => Number(qtyOrd[p._id] ?? suggerita(p)) || 0;
  const totaleOrdine = sotto.reduce((s, p) => s + qtyDi(p) * (p.prezzoAcquistoCent || 0), 0);
  const fornOrdine = [...new Set(sotto.map(p => nomeFornitore(p)).filter(Boolean))];
  const emailOrdine = fornitori.filter(f => fornOrdine.includes(f.nome) && f.email).map(f => `${f.nome} <${f.email}>`);

  const apriOrdine = () => { setQtyOrd({}); setOrdine(true); };

  // Ordine di riassortimento stampabile/PDF (da allegare alla email al fornitore)
  const stampaOrdine = () => {
    const esc = (s: string) => s.replace(/</g, '&lt;');
    const righe = sotto.map(p => {
      const q = qtyDi(p);
      return `<tr><td>${esc(p.nome)}</td><td>${esc(p.codice || '')}</td><td>${p.codiceBarra || ''}${p.barcodes?.length ? ` (+${p.barcodes.length})` : ''}</td>
        <td>${esc(nomeFornitore(p) || p.categoria || '')}</td><td class="r">${p.giacenza}</td><td class="r">${p.giacenzaMinima}</td>
        <td class="r"><b>${q}</b></td><td class="r">${p.prezzoAcquistoCent ? euro(p.prezzoAcquistoCent) : '—'}</td>
        <td class="r">${p.prezzoAcquistoCent ? euro(q * p.prezzoAcquistoCent) : '—'}</td></tr>`;
    }).join('');
    const html = `<html><head><meta charset="utf-8"><title>Ordine riassortimento magazzino</title>
      <style>body{font-family:Arial,sans-serif;padding:28px;color:#222}h1{font-size:20px}p{color:#555;font-size:12px}
      table{border-collapse:collapse;width:100%;margin-top:14px}td,th{border:1px solid #ccc;padding:7px 9px;font-size:13px}
      th{background:#f5f0e6;text-align:left}.r{text-align:right}.tot{font-size:15px;font-weight:bold;margin-top:14px;text-align:right}</style></head>
      <body><h1>Luxury Hair Experience — Ordine riassortimento magazzino parrucchiere</h1>
      <p>Generato il ${new Date().toLocaleString('it-IT')} · ${sotto.length} prodotti sotto scorta (giacenza ≤ scorta minima)</p>
      <table><tr><th>Prodotto</th><th>Cod. fornitore</th><th>Barcode</th><th>Fornitore</th><th>Giacenza</th><th>Min.</th><th>Da ordinare</th><th>Costo unit.</th><th>Subtotale</th></tr>${righe}</table>
      <div class="tot">Totale ordine stimato: ${euro(totaleOrdine)}</div>
      <script>window.onload=()=>window.print()</script></body></html>`;
    const w = window.open('', '_blank'); w?.document.write(html); w?.document.close();
  };

  return (
    <div className="fade-in">
      <div className="row between mb wrap">
        <h3>Magazzino parrucchiere — prodotti a consumo</h3>
        <button className="btn" onClick={() => (form ? setForm(false) : apriNuovo())}>＋ Prodotto</button>
      </div>
      <div className="kpis mb">
        <div className="kpi"><span>Prodotti</span><b>{attivi.length}</b></div>
        <div className="kpi"><span>Pezzi in magazzino</span><b>{pezzi}</b></div>
        <div className="kpi"><span>Valore a costo</span><b>{euro(valoreCosto)}</b></div>
        <div className="kpi" style={{ cursor: sotto.length ? 'pointer' : 'default' }} onClick={() => sotto.length && apriOrdine()}>
          <span>Sotto scorta</span><b className={sotto.length ? 'neg' : ''}>{sotto.length}</b></div>
      </div>
      {sotto.length > 0 && (
        <div className="err mb row between wrap">
          <span>⚠ {sotto.length} prodott{sotto.length === 1 ? 'o sotto' : 'i sotto'} scorta minima — va riordinato</span>
          <button className="btn sm" onClick={apriOrdine}>Genera ordine di riassortimento</button>
        </div>
      )}
      {err && <div className="err mb">{err}</div>}

      <div className="mPanel">
        <h3>Scansione codice a barre</h3>
        <div className="row wrap">
          <input placeholder="Punta la pistola e scansiona (o digita il codice + Invio)" value={scan}
            onChange={e => setScan(e.target.value)} onKeyDown={e => e.key === 'Enter' && scansione()}
            style={{ minWidth: 280 }} autoFocus={false} />
          <select value={scanMode} onChange={e => setScanMode(e.target.value as any)}>
            <option value="carico">📦 Carico +1 (merce arrivata)</option>
            <option value="scarico">🧪 Scarico −1 (usato in salone)</option>
            <option value="cerca">Cerca / modifica</option>
          </select>
          <button className="btn alt sm" onClick={scansione} disabled={!scan.trim()}>Vai</button>
          {scanMsg && <span className="muted small">{scanMsg}</span>}
        </div>
        <p className="muted small" style={{ marginTop: 6 }}>
          Carico: ogni colpo di pistola aggiunge 1 pezzo (per quantità grosse usa "rettifica" o la giacenza nel modulo).
          Scarico: registra l'uso di un prodotto — la stessa scansione funziona anche dalla cassa touch.
        </p>
        {sconosciuto && (
          <div className="row wrap mt" style={{ gap: 10, alignItems: 'center', background: '#fdf6e8', borderRadius: 8, padding: '10px 14px' }}>
            <b>Codice {sconosciuto}</b>
            <select value={associaId} onChange={e => setAssociaId(e.target.value)}>
              <option value="">— scegli il prodotto a cui appartiene —</option>
              {prodotti.map(p => <option key={p._id} value={p._id}>{p.nome} ({p.codiceBarra || p.codice || 'senza codice'})</option>)}
            </select>
            <button className="btn sm" onClick={() => protetta(associa)} disabled={!associaId}>Associa codice</button>
            <button className="btn alt sm" onClick={() => { apriNuovo({ codiceBarra: sconosciuto }); setSconosciuto(''); setScan(''); }}>Crea nuovo prodotto</button>
            <button className="linkbtn" onClick={() => setSconosciuto('')}>✕</button>
          </div>
        )}
      </div>

      {ordine && (
        <div className="mPanel">
          <div className="row between"><h3>Ordine di riassortimento — {sotto.length} prodott{sotto.length === 1 ? 'o' : 'i'} sotto scorta</h3>
            <div className="row"><button className="btn sm" onClick={stampaOrdine}>Stampa / salva PDF</button>
              <button className="btn alt sm" onClick={() => setOrdine(false)}>✕</button></div></div>
          <p className="muted small">Quantità suggerita = riporta la giacenza a 2× la scorta minima — modificabile. Costo stimato all'ultimo prezzo d'acquisto registrato.</p>
          {emailOrdine.length > 0 && <p className="muted small">📧 Invia il PDF a: {emailOrdine.join(' · ')}</p>}
          <table className="tbl">
            <thead><tr><th>Prodotto</th><th>Cod. fornitore</th><th>Fornitore</th><th className="r">Giacenza</th><th className="r">Min.</th><th className="r">Da ordinare</th><th className="r">Costo unit.</th><th className="r">Subtotale</th></tr></thead>
            <tbody>
              {sotto.map(p => (
                <tr key={p._id}>
                  <td>{p.nome}</td><td><small>{p.codice || '—'}</small></td><td><small>{nomeFornitore(p) || '—'}</small></td>
                  <td className="r neg">{p.giacenza}</td><td className="r">{p.giacenzaMinima}</td>
                  <td className="r"><input type="number" style={{ width: 70 }} value={qtyOrd[p._id] ?? suggerita(p)}
                    onChange={e => setQtyOrd({ ...qtyOrd, [p._id]: e.target.value })} /></td>
                  <td className="r">{p.prezzoAcquistoCent ? euro(p.prezzoAcquistoCent) : '—'}</td>
                  <td className="r">{p.prezzoAcquistoCent ? euro(qtyDi(p) * p.prezzoAcquistoCent) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row between mt"><b>Totale ordine stimato</b><b>{euro(totaleOrdine)}</b></div>
        </div>
      )}

      {form && (
        <div className="notif-overlay" onClick={() => { setForm(false); setEditId(null); }}>
        <div className="mPanel bmodal-box" onClick={e => e.stopPropagation()}>
          <div className="row between"><h3>{editId ? 'Modifica prodotto' : 'Nuovo prodotto'}</h3>
            <button className="btn alt sm" onClick={() => { setForm(false); setEditId(null); }}>✕</button></div>
          <div className="formgrid">
            <div className="field"><span>Nome</span><input value={nuovo.nome} onChange={e => setNuovo({ ...nuovo, nome: e.target.value })} /></div>
            <div className="field"><span>Categoria</span><input value={nuovo.categoria} onChange={e => setNuovo({ ...nuovo, categoria: e.target.value })} placeholder="Colore, Decoloranti, Monouso…" /></div>
            <div className="field"><span>Codice fornitore</span><input value={nuovo.codice} onChange={e => setNuovo({ ...nuovo, codice: e.target.value })} placeholder="Es. 010C02+ (da fattura)" /></div>
            <div className="field"><span>Codice a barre</span><input value={nuovo.codiceBarra} onChange={e => setNuovo({ ...nuovo, codiceBarra: e.target.value })} placeholder="EAN — o spara la pistola qui" /></div>
            <div className="field"><span>Fornitore</span>
              <select value={nuovo.fornitore} onChange={e => setNuovo({ ...nuovo, fornitore: e.target.value })}>
                <option value="">— nessuno —</option>
                {fornitori.map(f => <option key={f._id} value={f._id}>{f.nome}</option>)}
              </select>
            </div>
            <div className="field"><span>Costo acquisto € (ultimo pagato)</span><input type="number" step="0.01" value={nuovo.prezzoAcq} onChange={e => setNuovo({ ...nuovo, prezzoAcq: e.target.value })} /></div>
            <div className="field"><span>Giacenza</span><input type="number" value={nuovo.giacenza} onChange={e => setNuovo({ ...nuovo, giacenza: e.target.value })} /></div>
            <div className="field"><span>Scorta minima (sotto → va in ordine)</span><input type="number" value={nuovo.giacenzaMinima} onChange={e => setNuovo({ ...nuovo, giacenzaMinima: e.target.value })} /></div>
            <div className="field wide"><span>Note</span><input value={nuovo.note} onChange={e => setNuovo({ ...nuovo, note: e.target.value })} /></div>
          </div>
          {err && <div className="err mb">{err}</div>}
          <div className="row">
            <button className="btn" onClick={() => protetta(salva)} disabled={!nuovo.nome}>{editId ? 'Salva modifiche' : 'Salva prodotto'}</button>
          </div>
        </div>
        </div>
      )}

      {rett && (
        <div className="mPanel">
          <div className="row between"><h3>Rettifica giacenza — {rett.nome}</h3>
            <button className="btn alt sm" onClick={() => { setRett(null); setGiacReale(''); }}>✕</button></div>
          <div className="row wrap">
            <input type="number" style={{ width: 110 }} placeholder="± quantità" value={delta} onChange={e => { setDelta(e.target.value); setGiacReale(''); }} />
            <span className="muted">oppure</span>
            <input type="number" style={{ width: 110 }} placeholder="giacenza reale" value={giacReale}
              onChange={e => { setGiacReale(e.target.value); setDelta(String(Number(e.target.value || 0) - rett.giacenza)); }} />
            <button className="btn sm" onClick={() => protetta(rettifica)} disabled={!delta || Number(delta) === 0}>Applica ({rett.giacenza} → {rett.giacenza + Number(delta || 0)})</button>
          </div>
          <p className="muted small">Inventario: conta i pezzi reali e scrivili in "giacenza reale" — la differenza si calcola da sola.</p>
        </div>
      )}

      <table className="tbl">
        <thead><tr><th>Prodotto</th><th>Categoria</th><th>Cod. fornitore</th><th>Fornitore</th><th className="r">Costo</th><th className="r">Giacenza</th><th className="r">Min.</th><th>Stato</th><th /></tr></thead>
        <tbody>
          {prodotti.map(p => (
            <tr key={p._id} id={'row-' + p._id} className={(!p.attivo ? 'stornata ' : '') + (hl === p._id ? 'hl' : '')}>
              <td>{p.nome}{p.codiceBarra && <small className="muted"> · {p.codiceBarra}</small>}{p.barcodes?.length > 0 && <small className="muted"> (+{p.barcodes.length})</small>}</td>
              <td>{p.categoria}</td>
              <td><small>{p.codice || '—'}</small></td>
              <td><small>{nomeFornitore(p) || '—'}</small></td>
              <td className="r">{p.prezzoAcquistoCent ? euro(p.prezzoAcquistoCent) : '—'}</td>
              <td className={`r ${p.giacenzaMinima > 0 && p.giacenza <= p.giacenzaMinima ? 'neg' : ''}`}>{p.giacenza}</td>
              <td className="r">{p.giacenzaMinima || '—'}</td>
              <td>{p.giacenzaMinima > 0 && p.giacenza <= p.giacenzaMinima ? <span className="tag wait">sotto scorta</span>
                : p.attivo ? <span className="tag">attivo</span> : <span className="tag off">disattivo</span>}</td>
              <td className="r nowrap">
                <button className="linkbtn" onClick={() => stampaEtichetta(p)} title="Stampa etichetta con barcode">🏷</button>
                <button className="linkbtn" onClick={() => apriModifica(p)}>modifica</button>
                <button className="linkbtn" onClick={() => { setRett(p); setDelta(''); setGiacReale(''); }}>rettifica</button>
                <button className="linkbtn" onClick={() => protetta(() => toggleAttivo(p))}>{p.attivo ? 'disattiva' : 'attiva'}</button>
                <button className="linkbtn" onClick={() => protetta(() => elimina(p))}>elimina</button>
              </td>
            </tr>
          ))}
          {!prodotti.length && <tr><td colSpan={9} className="muted">Nessun prodotto a consumo in magazzino — scansiona un codice e crealo, oppure "＋ Prodotto".</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
