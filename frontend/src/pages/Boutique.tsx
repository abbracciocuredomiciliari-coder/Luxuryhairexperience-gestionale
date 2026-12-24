import { useEffect, useState } from 'react';
// @ts-ignore — jsbarcode non ha tipi bundled
import JsBarcode from 'jsbarcode';
import api from '../api';
import { getOp, canPerm } from '../components/OpPinScreen';

const euro = (c: number) => `€ ${(c / 100).toFixed(2)}`;

export default function Boutique() {
  const [prodotti, setProdotti] = useState<any[]>([]);
  const [form, setForm] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [nuovo, setNuovo] = useState({ nome: '', categoria: '', descrizione: '', codiceBarra: '', prezzo: '', prezzoAcq: '', giacenza: '0', giacenzaMinima: '0', vendibileOnline: false });
  const [foto, setFoto] = useState<File | null>(null);
  const [togliFoto, setTogliFoto] = useState(false);
  const [rett, setRett] = useState<any | null>(null);
  const [delta, setDelta] = useState('');
  const [err, setErr] = useState('');
  const [scan, setScan] = useState('');
  const [scanMode, setScanMode] = useState<'cerca' | 'carico'>('cerca');
  const [hl, setHl] = useState('');                         // riga evidenziata dopo ricerca
  const [scanMsg, setScanMsg] = useState('');
  const [sconosciuto, setSconosciuto] = useState('');       // barcode letto ma non registrato
  const [associaId, setAssociaId] = useState('');           // articolo scelto per l'associazione
  const [ordine, setOrdine] = useState(false);              // pannello riordino scorte
  const [qtyOrd, setQtyOrd] = useState<Record<string, string>>({});
  const [giacReale, setGiacReale] = useState('');           // rettifica: valore inventario reale

  // Solo articoli di vendita: i prodotti a consumo (uso salone) sono in Magazzino
  const carica = () => api.get('/products').then(r => setProdotti((r.data || []).filter((p: any) => p.tipo !== 'consumo')));
  useEffect(() => { carica(); }, []);

  const fileB64 = (f: File) => new Promise<string>((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1]);
    r.onerror = ko;
    r.readAsDataURL(f);
  });

  const vuoto = { nome: '', categoria: '', descrizione: '', codiceBarra: '', prezzo: '', prezzoAcq: '', giacenza: '0', giacenzaMinima: '0', vendibileOnline: false };

  // Scritture: niente passkey — decide il permesso 'magazzino'. Un operatore
  // identificato senza la spunta viene bloccato qui (il backend nega comunque).
  const protetta = (cb: () => void) => {
    const op = getOp();
    if (op && !canPerm(op, 'magazzino')) return setErr(`${op.nome} non è abilitato al magazzino — serve la spunta in Operatori`);
    cb();
  };

  // Ricarico standard: costo +110% sull'imponibile + IVA 22% → costo × 2,562 → cifra ,90
  const prezzoSuggerito = (acq: string) => {
    const c = Math.round(parseFloat(acq) * 100);
    return Number.isFinite(c) && c > 0 ? ((Math.floor(c * 2.562 / 100) * 100 + 90) / 100).toFixed(2) : '';
  };
  const setAcq = (v: string) => setNuovo(n => ({ ...n, prezzoAcq: v, prezzo: prezzoSuggerito(v) || n.prezzo }));

  const apriNuovo = (prefill?: any) => { setEditId(null); setNuovo({ ...vuoto, ...prefill }); setFoto(null); setTogliFoto(false); setErr(''); setForm(true); };

  const apriModifica = (p: any) => {
    setErr('');
    setEditId(p._id);
    setNuovo({
      nome: p.nome, categoria: p.categoria || '', descrizione: p.descrizione || '',
      codiceBarra: p.codiceBarra || '',
      prezzo: (p.prezzoCent / 100).toFixed(2), prezzoAcq: p.prezzoAcquistoCent ? (p.prezzoAcquistoCent / 100).toFixed(2) : '',
      giacenza: String(p.giacenza ?? 0),
      giacenzaMinima: String(p.giacenzaMinima ?? 0), vendibileOnline: !!p.vendibileOnline,
    });
    setFoto(null); setTogliFoto(false); setForm(true);
  };

  // Lettore barcode: invia il codice con Invio. Modalità:
  // 'carico' → +1 giacenza istantaneo · 'cerca' → apre modifica (o nuovo con codice)
  const scansione = async () => {
    const code = scan.trim();
    if (!code) return;
    setScanMsg(''); setErr('');
    try {
      const { data: p } = await api.get(`/products/barcode/${code}`);
      if (scanMode === 'carico') {
        // Il carico è una scrittura: serve il permesso 'magazzino' sull'operatore
        protetta(async () => {
          try {
            await api.post(`/products/${p._id}/rettifica`, { delta: 1, nota: `carico barcode ${code}` });
            setScanMsg(`+1 ${p.nome} → giacenza ${p.giacenza + 1}`);
            carica();
          } catch (e: any) { setErr(e?.response?.data?.message || 'Errore carico'); }
        });
      } else {
        apriModifica(p);
        setHl(p._id);
        setTimeout(() => setHl(''), 4000);
        requestAnimationFrame(() => document.getElementById('row-' + p._id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
        setScanMsg(`Trovato: ${p.nome}`);
      }
      setScan('');
    } catch {
      // Codice sconosciuto: lascia scegliere se associarlo a un articolo esistente o crearne uno nuovo
      setSconosciuto(code); setAssociaId('');
      setScanMsg(`Codice ${code} non registrato — associa o crea qui sotto`);
    }
  };

  // Il barcode letto (es. EAN dell'etichetta fornitore) diventa un alias dell'articolo scelto:
  // da quel momento la scansione trova il capo sia in carico che in vendita.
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
      let immagine: any;
      if (foto) {
        if (foto.size > 300 * 1024) return setErr('Foto troppo grande (max 300 KB)');
        immagine = { nome: foto.name, tipo: foto.type, dati: await fileB64(foto) };
      } else if (togliFoto) {
        immagine = { nome: '', tipo: '', dati: '' };
      }
      const body: any = {
        nome: nuovo.nome, categoria: nuovo.categoria || 'Boutique', descrizione: nuovo.descrizione,
        codiceBarra: nuovo.codiceBarra,
        prezzoCent: Math.round(parseFloat(nuovo.prezzo) * 100),
        prezzoAcquistoCent: nuovo.prezzoAcq ? Math.round(parseFloat(nuovo.prezzoAcq) * 100) : 0,
        giacenzaMinima: Number(nuovo.giacenzaMinima),
        vendibileOnline: nuovo.vendibileOnline,
      };
      if (immagine !== undefined) body.immagine = immagine;
      if (editId) {
        await api.put(`/products/${editId}`, body);
        // Giacenza cambiata nel form → registra la differenza come rettifica (resta nel log)
        const orig = prodotti.find(x => x._id === editId);
        const nuovaG = Number(nuovo.giacenza);
        if (orig && Number.isFinite(nuovaG) && nuovaG !== orig.giacenza)
          await api.post(`/products/${editId}/rettifica`, { delta: nuovaG - orig.giacenza, nota: 'correzione da modifica' });
      } else {
        await api.post('/products', { ...body, giacenza: Number(nuovo.giacenza), immagine });
      }
      setForm(false); setEditId(null); setNuovo(vuoto); setFoto(null); setTogliFoto(false); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore'); }
  };

  const rettifica = async () => {
    try {
      await api.post(`/products/${rett._id}/rettifica`, { delta: Number(delta), nota: 'rettifica manuale' });
      setRett(null); setDelta(''); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore'); }
  };

  const toggleAttivo = async (p: any) => {
    await api.put(`/products/${p._id}`, { attivo: !p.attivo }); carica();
  };
  const toggleOnline = async (p: any) => {
    await api.put(`/products/${p._id}`, { vendibileOnline: !p.vendibileOnline }); carica();
  };
  // Etichetta con barcode del codice articolo + prezzo listino — per Phomemo 50×30mm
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
      <div class="brand">LUXURY HAIR EXPERIENCE</div>
      <div class="name">${escNome}</div>
      <div class="bc">${svg.outerHTML}</div>
      <div class="code">${escCode}</div>
      <div class="price">${euro(p.prezzoCent)}</div>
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
        .price{font-size:12pt;font-weight:bold;line-height:1}
        @media screen{body{padding:8px}.lbl{border:1px dashed #bbb;margin-bottom:8px}}
      </style></head><body>${label.repeat(Math.min(copie, 200))}<script>window.onload=()=>window.print()</script></body></html>`;
    const w = window.open('', '_blank'); w?.document.write(html); w?.document.close();
  };

  // Stampa etichetta direttamente dal form: usa nome/prezzo/codice appena
  // modificati, anche prima di salvare — niente ricerca dopo il salvataggio.
  const stampaDalForm = () => {
    stampaEtichetta({
      nome: nuovo.nome || 'Articolo',
      codiceBarra: nuovo.codiceBarra,
      prezzoCent: Math.round(parseFloat(nuovo.prezzo || '0') * 100) || 0,
      giacenza: Number(nuovo.giacenza) || 1,
    });
  };

  const elimina = async (p: any) => {
    if (!confirm(`Eliminare definitivamente "${p.nome}"?`)) return;
    try { await api.delete(`/products/${p._id}`); carica(); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore eliminazione'); }
  };

  // Riepilogo magazzino: pezzi, valore a costo, a vendita, utile potenziale
  const attivi = prodotti.filter(p => p.attivo);
  const pezzi = attivi.reduce((s, p) => s + p.giacenza, 0);
  const valoreCosto = attivi.reduce((s, p) => s + p.giacenza * (p.prezzoAcquistoCent || 0), 0);
  const valore = attivi.reduce((s, p) => s + p.giacenza * p.prezzoCent, 0);

  // Articoli sotto scorta: giacenza al minimo o sotto → da riordinare
  const sotto = attivi.filter(p => p.giacenzaMinima > 0 && p.giacenza <= p.giacenzaMinima);
  const suggerita = (p: any) => Math.max(p.giacenzaMinima * 2 - p.giacenza, 1); // riporta a 2× la scorta minima
  const qtyDi = (p: any) => Number(qtyOrd[p._id] ?? suggerita(p)) || 0;
  const totaleOrdine = sotto.reduce((s, p) => s + qtyDi(p) * (p.prezzoAcquistoCent || 0), 0);

  const apriOrdine = () => { setQtyOrd({}); setOrdine(true); };

  // Report stampabile/PDF dell'ordine di riassortimento
  const stampaOrdine = () => {
    const righe = sotto.map(p => {
      const q = qtyDi(p);
      return `<tr><td>${p.nome}</td><td>${p.codice || p.codiceBarra || ''}${p.barcodes?.length ? ` (+${p.barcodes.length})` : ''}</td>
        <td>${p.categoria || ''}</td><td class="r">${p.giacenza}</td><td class="r">${p.giacenzaMinima}</td>
        <td class="r"><b>${q}</b></td><td class="r">${p.prezzoAcquistoCent ? euro(p.prezzoAcquistoCent) : '—'}</td>
        <td class="r">${p.prezzoAcquistoCent ? euro(q * p.prezzoAcquistoCent) : '—'}</td></tr>`;
    }).join('');
    const html = `<html><head><meta charset="utf-8"><title>Ordine riassortimento boutique</title>
      <style>body{font-family:Arial,sans-serif;padding:28px;color:#222}h1{font-size:20px}p{color:#555;font-size:12px}
      table{border-collapse:collapse;width:100%;margin-top:14px}td,th{border:1px solid #ccc;padding:7px 9px;font-size:13px}
      th{background:#f5f0e6;text-align:left}.r{text-align:right}.tot{font-size:15px;font-weight:bold;margin-top:14px;text-align:right}</style></head>
      <body><h1>Luxury Hair Experience — Ordine di riassortimento boutique</h1>
      <p>Generato il ${new Date().toLocaleString('it-IT')} · ${sotto.length} articoli sotto scorta (giacenza ≤ scorta minima)</p>
      <table><tr><th>Articolo</th><th>Cod. fornitore</th><th>Categoria</th><th>Giacenza</th><th>Min.</th><th>Da ordinare</th><th>Costo unit.</th><th>Subtotale</th></tr>${righe}</table>
      <div class="tot">Totale ordine stimato: ${euro(totaleOrdine)}</div>
      <script>window.onload=()=>window.print()</script></body></html>`;
    const w = window.open('', '_blank'); w?.document.write(html); w?.document.close();
  };

  return (
    <div className="fade-in">
      <div className="row between mb wrap">
        <h3>Boutique — catalogo e giacenze</h3>
        <button className="btn" onClick={() => (form ? setForm(false) : apriNuovo())}>＋ Articolo</button>
      </div>
      <div className="kpis mb">
        <div className="kpi"><span>Pezzi in magazzino</span><b>{pezzi}</b></div>
        <div className="kpi"><span>Valore a costo (pagato)</span><b>{euro(valoreCosto)}</b></div>
        <div className="kpi"><span>Valore a vendita</span><b>{euro(valore)}</b></div>
        <div className="kpi"><span>Utile potenziale</span><b className={valore - valoreCosto >= 0 ? '' : 'neg'}>{euro(valore - valoreCosto)}</b></div>
        <div className="kpi" style={{ cursor: sotto.length ? 'pointer' : 'default' }} onClick={() => sotto.length && apriOrdine()}>
          <span>Sotto scorta</span><b className={sotto.length ? 'neg' : ''}>{sotto.length}</b></div>
      </div>
      {sotto.length > 0 && (
        <div className="err mb row between wrap">
          <span>⚠ {sotto.length} articol{sotto.length === 1 ? 'o sotto' : 'i sotto'} scorta minima — va riordinata merce</span>
          <button className="btn sm" onClick={apriOrdine}>Genera ordine di riassortimento</button>
        </div>
      )}
      {err && <div className="err mb">{err}</div>}

      <div className="mPanel">
        <h3>Scansione codice a barre</h3>
        <div className="row wrap">
          <input placeholder="Punta il lettore e scansiona (o digita + Invio)" value={scan}
            onChange={e => setScan(e.target.value)} onKeyDown={e => e.key === 'Enter' && scansione()}
            style={{ minWidth: 280 }} autoFocus={false} />
          <select value={scanMode} onChange={e => setScanMode(e.target.value as any)}>
            <option value="cerca">Cerca / modifica</option>
            <option value="carico">Carico +1 giacenza</option>
          </select>
          <button className="btn alt sm" onClick={scansione} disabled={!scan.trim()}>Vai</button>
          {scanMsg && <span className="muted small">{scanMsg}</span>}
        </div>
        {sconosciuto && (
          <div className="row wrap mt" style={{ gap: 10, alignItems: 'center', background: '#fdf6e8', borderRadius: 8, padding: '10px 14px' }}>
            <b>Codice {sconosciuto}</b>
            <select value={associaId} onChange={e => setAssociaId(e.target.value)}>
              <option value="">— scegli l'articolo a cui appartiene —</option>
              {prodotti.map(p => <option key={p._id} value={p._id}>{p.nome} ({p.codiceBarra || 'senza codice'})</option>)}
            </select>
            <button className="btn sm" onClick={() => protetta(associa)} disabled={!associaId}>Associa codice</button>
            <button className="btn alt sm" onClick={() => { apriNuovo({ codiceBarra: sconosciuto }); setSconosciuto(''); setScan(''); }}>Crea nuovo articolo</button>
            <button className="linkbtn" onClick={() => setSconosciuto('')}>✕</button>
          </div>
        )}
      </div>

      {ordine && (
        <div className="mPanel">
          <div className="row between"><h3>Ordine di riassortimento — {sotto.length} articol{sotto.length === 1 ? 'o' : 'i'} sotto scorta</h3>
            <div className="row"><button className="btn sm" onClick={stampaOrdine}>Stampa / salva PDF</button>
              <button className="btn alt sm" onClick={() => setOrdine(false)}>✕</button></div></div>
          <p className="muted small">Quantità suggerita = riporta la giacenza a 2× la scorta minima — modificabile. Costo stimato al prezzo d'acquisto registrato.</p>
          <table className="tbl">
            <thead><tr><th>Articolo</th><th>Cod. fornitore</th><th className="r">Giacenza</th><th className="r">Min.</th><th className="r">Da ordinare</th><th className="r">Costo unit.</th><th className="r">Subtotale</th></tr></thead>
            <tbody>
              {sotto.map(p => (
                <tr key={p._id}>
                  <td>{p.nome}</td><td><small>{p.codiceBarra || '—'}</small></td>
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
          <div className="row between"><h3>{editId ? 'Modifica articolo' : 'Nuovo articolo'}</h3>
            <button className="btn alt sm" onClick={() => { setForm(false); setEditId(null); }}>✕</button></div>
          <div className="formgrid">
            <div className="field"><span>Nome</span><input value={nuovo.nome} onChange={e => setNuovo({ ...nuovo, nome: e.target.value })} /></div>
            <div className="field"><span>Categoria</span><input value={nuovo.categoria} onChange={e => setNuovo({ ...nuovo, categoria: e.target.value })} placeholder="Abbigliamento, Haircare…" /></div>
            <div className="field"><span>Codice a barre</span><input value={nuovo.codiceBarra} onChange={e => setNuovo({ ...nuovo, codiceBarra: e.target.value })} placeholder="EAN / codice fornitore" /></div>
            <div className="field"><span>Prezzo acquisto € (costo pagato)</span><input type="number" step="0.01" value={nuovo.prezzoAcq} onChange={e => setAcq(e.target.value)} placeholder="Quello che hai pagato al fornitore" /></div>
            <div className="field"><span>Prezzo vendita € (cliente)</span><input type="number" step="0.01" value={nuovo.prezzo} onChange={e => setNuovo({ ...nuovo, prezzo: e.target.value })} />
              <small className="muted">Auto: costo +110% + IVA 22% — modificabile</small></div>
            <div className="field"><span>Giacenza</span><input type="number" value={nuovo.giacenza} onChange={e => setNuovo({ ...nuovo, giacenza: e.target.value })} /></div>
            <div className="field"><span>Scorta minima</span><input type="number" value={nuovo.giacenzaMinima} onChange={e => setNuovo({ ...nuovo, giacenzaMinima: e.target.value })} /></div>
            <div className="field"><span>Foto vetrina (max 300 KB)</span><input type="file" accept="image/*" onChange={e => { setFoto(e.target.files?.[0] || null); setTogliFoto(false); }} />
              {editId && !foto && <label className="checkrow" style={{ marginTop: 4 }}><input type="checkbox" checked={togliFoto} onChange={e => setTogliFoto(e.target.checked)} /> Rimuovi foto attuale</label>}
            </div>
            <div className="field wide"><span>Descrizione (visibile nello shop)</span><input value={nuovo.descrizione} onChange={e => setNuovo({ ...nuovo, descrizione: e.target.value })} /></div>
            <div className="field">
              <label className="checkrow"><input type="checkbox" checked={nuovo.vendibileOnline} onChange={e => setNuovo({ ...nuovo, vendibileOnline: e.target.checked })} /> Vendibile online nello shop</label>
            </div>
          </div>
          {err && <div className="err mb">{err}</div>}
          <div className="row">
            <button className="btn" onClick={() => protetta(salva)} disabled={!nuovo.nome || !nuovo.prezzo}>{editId ? 'Salva modifiche' : 'Salva articolo'}</button>
            <button className="btn alt" onClick={stampaDalForm} disabled={!nuovo.codiceBarra} title="Stampa subito l'etichetta con i dati di questo modulo">🏷 Stampa etichetta</button>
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
        <thead><tr><th>Articolo</th><th>Categoria</th><th className="r">Costo</th><th className="r">Vendita</th><th className="r">Utile/pz</th><th className="r">Giacenza</th><th className="r">Min.</th><th>Shop</th><th>Stato</th><th /></tr></thead>
        <tbody>
          {prodotti.map(p => (
            <tr key={p._id} id={'row-' + p._id} className={(!p.attivo ? 'stornata ' : '') + (hl === p._id ? 'hl' : '')}>
              <td>{p.nome}{p.immagine?.dati && ' 🖼'}{p.codiceBarra && <small className="muted"> · {p.codiceBarra}</small>}{p.barcodes?.length > 0 && <small className="muted"> (+{p.barcodes.length} etichette)</small>}</td><td>{p.categoria}</td>
              <td className="r">{p.prezzoAcquistoCent ? euro(p.prezzoAcquistoCent) : '—'}</td>
              <td className="r">{euro(p.prezzoCent)}</td>
              <td className={`r ${p.prezzoAcquistoCent && p.prezzoCent - p.prezzoAcquistoCent < 0 ? 'neg' : ''}`}>{p.prezzoAcquistoCent ? euro(p.prezzoCent - p.prezzoAcquistoCent) : '—'}</td>
              <td className={`r ${p.giacenzaMinima > 0 && p.giacenza <= p.giacenzaMinima ? 'neg' : ''}`}>{p.giacenza}</td>
              <td className="r">{p.giacenzaMinima || '—'}</td>
              <td><button className="linkbtn" onClick={() => protetta(() => toggleOnline(p))}>{p.vendibileOnline ? <span className="tag">online</span> : 'off'}</button></td>
              <td>{p.giacenzaMinima > 0 && p.giacenza <= p.giacenzaMinima ? <span className="tag wait">sotto scorta</span>
                : p.attivo ? <span className="tag">attivo</span> : <span className="tag off">disattivo</span>}</td>
              <td className="r nowrap">
                <button className="linkbtn" onClick={() => stampaEtichetta(p)} title="Stampa etichetta con barcode e prezzo">🏷</button>
                <button className="linkbtn" onClick={() => apriModifica(p)}>modifica</button>
                <button className="linkbtn" onClick={() => { setRett(p); setDelta(''); setGiacReale(''); }}>rettifica</button>
                <button className="linkbtn" onClick={() => protetta(() => toggleAttivo(p))}>{p.attivo ? 'disattiva' : 'attiva'}</button>
                <button className="linkbtn" onClick={() => protetta(() => elimina(p))}>elimina</button>
              </td>
            </tr>
          ))}
          {!prodotti.length && <tr><td colSpan={10} className="muted">Nessun articolo in boutique.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
