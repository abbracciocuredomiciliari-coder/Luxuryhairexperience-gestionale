import { useEffect, useMemo, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import api from '../../api';
import { usePasskey } from '../../context/Passkey';
import { useTouchOp } from './TouchShell';

const euro = (c: number) => `€ ${(c / 100).toFixed(2).replace('.', ',')}`;
const cent = (s: string) => Math.round(parseFloat((s || '').replace(',', '.')) * 100) || 0;

// Vendite touch: tessere listino a sinistra, carrello sempre visibile a destra.
// CONTANTI e POS sono i tasti di incasso: registrano la vendita e accodano
// lo scontrino alla RT (autorizzazione manuale dal ponte, come sempre).
export default function TouchVendite() {
  const { op, can } = useTouchOp();
  const [servizi, setServizi] = useState<any[]>([]);
  const [prodotti, setProdotti] = useState<any[]>([]);
  const [operatori, setOperatori] = useState<any[]>([]);
  const [posTab, setPosTab] = useState<'parrucchiere' | 'boutique'>('parrucchiere');
  const [posGruppo, setPosGruppo] = useState('donna');
   const [boutRes, setBoutRes] = useState<any[]>([]);
  const [boutMsg, setBoutMsg] = useState('');
  const [scan, setScan] = useState('');
  const [scanMsg, setScanMsg] = useState('');
  // Pannello "Usa prodotto": scarico magazzino dedicato — aperto a tutti gli
  // operatori (il carico resta solo nel gestionale → Magazzino).
  const [usoOpen, setUsoOpen] = useState(false);
  const [usoScan, setUsoScan] = useState('');
  const [usoMsg, setUsoMsg] = useState('');
  const [usoRes, setUsoRes] = useState<any[]>([]);
  const [usoLog, setUsoLog] = useState<any[]>([]);
  const [righe, setRighe] = useState<any[]>([]);
  const [vendOp, setVendOp] = useState(op.nome);
  const [nota, setNota] = useState('');
  const [clientId, setClientId] = useState('');
  const [clienteNome, setClienteNome] = useState('');
  const [cercaCli, setCercaCli] = useState('');
  const [listaCli, setListaCli] = useState<any[]>([]);
  const [buonoCod, setBuonoCod] = useState('');
  const [buonoInfo, setBuonoInfo] = useState<any | null>(null);
  const [scPerc, setScPerc] = useState('');
  const [scAppl, setScAppl] = useState(0);   // % sconto attualmente applicata al carrello
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // Pannelli
  const [pay, setPay] = useState<'' | 'contanti' | 'pos' | 'extra'>('');
  const [payExtra, setPayExtra] = useState<'' | 'mano' | 'solo'>('');
  const [payM, setPayM] = useState('contanti');
  const [ricevuto, setRicevuto] = useState('');
  const [esito, setEsito] = useState<any | null>(null);
  const [prezzoDa, setPrezzoDa] = useState<any | null>(null);   // servizio "da X" → chiedi importo
  const [libero, setLibero] = useState(false);                 // tastierino cassa libera
  const [libPrezzo, setLibPrezzo] = useState(''); const [libQty, setLibQty] = useState(1);
  const [libDesc, setLibDesc] = useState(''); const [libSc, setLibSc] = useState(0); const [libMode, setLibMode] = useState<'prezzo' | 'sconto'>('prezzo');
  const [storico, setStorico] = useState<any[] | null>(null);
  const [resV, setResV] = useState<any | null>(null);
  const [resoScan, setResoScan] = useState('');       // scansione articolo reso → evidenzia la riga venduta
  const [resoHl, setResoHl] = useState(-1);
  const [resoScanMsg, setResoScanMsg] = useState('');
  const resoHlPending = useRef(-1);                 // riga da evidenziare all'apertura del reso
  useEffect(() => {
    setResoScan(''); setResoScanMsg('');
    setResoHl(resoHlPending.current); resoHlPending.current = -1;
  }, [resV?._id]);
  // Pistola nello storico: "trova articolo venduto" — spari il codice del capo
  // reso (o buono LUX / cortesia LHX / numero vendita) e si apre il reso giusto
  const [trovaQ, setTrovaQ] = useState('');
  const [trovaMsg, setTrovaMsg] = useState('');
  const [trovaRes, setTrovaRes] = useState<{ prodotto: any; vendite: any[] } | null>(null);
  const apriResDaVendita = (v: any, prodotto?: any) => {
    if (prodotto) {
      const idx = (v.righe || []).findIndex((r: any) => r.rifId === prodotto._id && !r.stornata);
      if (idx >= 0) {
        resoHlPending.current = idx;
        setTimeout(() => { document.getElementById(`reso-row-${idx}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => setResoHl(-1), 6000); }, 300);
      }
    }
    // La vendita trovata entra nello storico anche se è più vecchia delle ultime 25
    setStorico(prev => prev?.some(x => x._id === v._id) ? prev : [v, ...(prev || [])]);
    setCambio(null); setResV(v); setTrovaRes(null); setTrovaQ(''); setTrovaMsg('');
  };
  const trovaVendita = async () => {
    const code = trovaQ.trim().replace(/['’‘`]/g, '-');
    if (!code) return;
    setTrovaMsg('');
    if (/^lux-buono-/i.test(code)) {
      try {
        const { data } = await api.get(`/sales/buono/${encodeURIComponent(code)}`);
        setTrovaMsg(`🎟 Buono ${data.codice} — residuo ${euro(data.residuoCent || 0)}${data.attivo ? '' : ' (esaurito)'}`); setTrovaQ('');
      } catch { setTrovaMsg(`Buono ${code} non trovato`); }
      return;
    }
    if (/^lhx-?\d+$/i.test(code)) {
      try { return apriResDaVendita((await api.get(`/sales/cortesia/${encodeURIComponent(code)}`)).data); }
      catch { return setTrovaMsg(`Codice cortesia ${code} non trovato`); }
    }
    try {
      const { data } = await api.get(`/sales/cerca-articolo/${encodeURIComponent(code)}`);
      if (!data.vendite.length) { setTrovaRes(null); setTrovaMsg(`"${data.prodotto?.nome}" non compare in nessuna vendita attiva`); return; }
      if (data.vendite.length === 1) return apriResDaVendita(data.vendite[0], data.prodotto);
      setTrovaRes(data); setTrovaMsg('');
    } catch {
      // Codice numerico che non è un articolo: forse è il numero della vendita
      if (/^\d{1,6}$/.test(code)) {
        try { return apriResDaVendita((await api.get(`/sales/cortesia/${code}`)).data); } catch { /* no */ }
      }
      setTrovaRes(null); setTrovaMsg(`Nessuna vendita trovata per "${code}"`);
    }
  };
  const chiudiStorico = () => { setStorico(null); setResV(null); setCambio(null); setTrovaQ(''); setTrovaMsg(''); setTrovaRes(null); };
  // 🔒 stealth "da battere" — IDENTICO alla pagina Vendite del gestionale:
  // lucchetto chiuso = nello storico si vedono solo scontrini emessi/a mano;
  // click 🔒 silenzioso → PIN invisibile + Invio → 30 min di vista completa.
  const { elev, conferma: confermaPin } = usePasskey();
  const [dabTick, setDabTick] = useState(0);
  const [dabShowN, setDabShowN] = useState(false);
  useEffect(() => { const t = setInterval(() => setDabTick(Date.now()), 15000); return () => clearInterval(t); }, []);
  const dabLocked = () => localStorage.getItem('lux_dab_lock') === '1';
  const dabOk = dabTick >= 0 && Date.now() - Number(localStorage.getItem('lux_dab_ts') || 0) < 30 * 60 * 1000 && !dabLocked();
  const apriDab = () => { localStorage.setItem('lux_dab_ts', String(Date.now())); localStorage.removeItem('lux_dab_lock'); setDabTick(Date.now()); };
  const chiudiDab = () => { localStorage.removeItem('lux_dab_ts'); localStorage.setItem('lux_dab_lock', '1'); setDabTick(Date.now()); setResV(null); };
  const fiscOk = (v: any) => !!v.rifFiscale?.numero || v.rifFiscale?.stato === 'manuale';
  const storicoVis = (storico || []).filter(v => dabOk || fiscOk(v) || v.stornata || v._id === resV?._id);

  // ── Caricamento ──
  const caricaStorico = () => api.get('/sales', { params: { limit: 25 } }).then(r => setStorico(r.data || [])).catch(() => setStorico([]));
  useEffect(() => {
    api.get('/services/all').then(r => setServizi((r.data || []).filter((s: any) => s.attivo))).catch(() => {});
    api.get('/products', { params: { attivi: '1' } }).then(r => setProdotti(r.data || [])).catch(() => {});
    api.get('/operators/all').then(r => setOperatori((r.data || []).filter((o: any) => o.attivo))).catch(() => {});
    // Bozza da agenda ("passa al pagamento") o carrello sospeso
    try {
      const bozza = JSON.parse(sessionStorage.getItem('lux_touch_cart') || 'null');
      if (bozza?.righe?.length) {
        setRighe(bozza.righe); setClientId(bozza.clientId || '');
        setClienteNome(bozza.clienteNome || ''); sessionStorage.removeItem('lux_touch_cart');
      } else {
        const draft = JSON.parse(sessionStorage.getItem('lux_touch_draft') || 'null');
        if (draft?.righe?.length) {
          setRighe(draft.righe); setClientId(draft.clientId || ''); setClienteNome(draft.clienteNome || '');
          const sc = draft.righe[0]?.scontoPerc || 0;
          if (sc && draft.righe.every((r: any) => (r.scontoPerc || 0) === sc)) { setScAppl(sc); setScPerc(String(sc)); }
        }
      }
    } catch { /* ignore */ }
  }, []);
  // Mantieni la bozza al cambio sezione
  useEffect(() => {
    if (righe.length) sessionStorage.setItem('lux_touch_draft', JSON.stringify({ righe, clientId, clienteNome }));
    else sessionStorage.removeItem('lux_touch_draft');
  }, [righe, clientId, clienteNome]);

  // ── Gruppi parrucchiere (stessa logica del gestionale) ──
  const GRUPPI = [
    { key: 'donna', label: '👩 Donna', re: /donna|colore|schiar|trattament|extension|estetic/i },
    { key: 'uomo', label: '👨 Uomo & barba', re: /uomo|barba/i },
    { key: 'bambini', label: '🧒 Bambini', re: /bambin/i },
    { key: 'offerte', label: '🎁 Pacchetti', re: /promo|offerta|natale|pacchett/i },
  ];
  const gruppoDi = (s: any) => GRUPPI.find(g => g.re.test(s.categoria || ''))?.key || 'altri';
  const gruppiAttivi = [...GRUPPI, { key: 'altri', label: '➕ Altri servizi', re: /$/ }].filter(g => servizi.some(s => gruppoDi(s) === g.key));
  const q = scan.trim().toLowerCase();
  const serviziVis = servizi.filter(s => gruppoDi(s) === posGruppo && (!q || s.nome.toLowerCase().includes(q)));
  // Boutique: la barra in alto è l'unico punto di scansione — barcode →
  // carrello; nome/codice non-barcode → mini-lista qui sotto (boutRes).

  // ── Carrello ──
  const aggiungi = (riga0: any) => {
    // Se lo sconto globale è attivo vale anche per le righe aggiunte dopo
    const riga = scAppl ? { ...riga0, prezzoListino: riga0.prezzoListino || riga0.prezzoCent, scontoPerc: scAppl, prezzoCent: Math.round((riga0.prezzoListino || riga0.prezzoCent) * (100 - scAppl) / 100) } : riga0;
    const i = riga.rifId ? righe.findIndex(r => r.rifId === riga.rifId && r.prezzoCent === riga.prezzoCent) : -1;
    if (i >= 0) setRighe(righe.map((x, j) => j === i ? { ...x, quantita: x.quantita + 1 } : x));
    else setRighe([...righe, riga]);
  };
  const toccaServizio = (s: any) => {
    if (!(s.prezzo > 0)) { setPrezzoDa(s); setLibPrezzo(''); return; }
    aggiungi({ tipo: 'servizio', rifId: s._id, descrizione: s.nome, reparto: s.reparto || 'parrucchiere', quantita: 1, prezzoCent: Math.round(s.prezzo * 100), prezzoListino: Math.round(s.prezzo * 100), scontoPerc: 0 });
  };
  // Prodotti a consumo (magazzino parrucchiere): sparati in cassa = USATI
  // in salone → −1 giacenza via /uso. Non entrano mai nel carrello/vendita.
  const scaricoUso = async (p: any): Promise<{ agg?: any; msg: string }> => {
    try {
      const { data: agg } = await api.post(`/products/${p._id}/uso`, { qty: 1 });
      setProdotti(prev => prev.map(x => x._id === agg._id ? agg : x));
      return { agg, msg: `🧪 ${agg.nome} usato — restano ${agg.giacenza}${agg.giacenzaMinima > 0 && agg.giacenza <= agg.giacenzaMinima ? ' ⚠ SOTTO SCORTA — da riordinare' : ''}` };
    } catch (e: any) {
      return { msg: `⚠️ ${e?.response?.data?.message || 'Errore scarico uso'}` };
    }
  };

  // ── Pannello "Usa prodotto": scarico magazzino dedicato ──
  const usoRegistra = async (p: any) => {
    const { agg, msg } = await scaricoUso(p);
    setUsoMsg(msg);
    if (agg) setUsoLog(l => [{ nome: agg.nome, giacenza: agg.giacenza, ora: new Date() }, ...l].slice(0, 20));
    setUsoRes([]); setUsoScan('');
  };
  const usoGo = async () => {
    const code = usoScan.trim().replace(/['’‘`]/g, '-');
    if (!code) return;
    setUsoMsg(''); setUsoRes([]);
    try {
      const { data: p } = await api.get(`/products/barcode/${code}`);
      if (p.tipo !== 'consumo') { setUsoMsg(`"${p.nome}" è un articolo boutique — qui si scaricano solo prodotti del magazzino`); setUsoScan(''); return; }
      await usoRegistra(p);
      return;
    } catch { /* non è un barcode registrato → prova per nome/codice */ }
    const qq = code.toLowerCase();
    const trov = prodotti.filter(p => p.tipo === 'consumo' && (
      p.nome.toLowerCase().includes(qq) || (p.codiceBarra || '').toLowerCase().includes(qq) || (p.codice || '').toLowerCase().includes(qq)
    )).slice(0, 12);
    if (trov.length === 1) await usoRegistra(trov[0]);
    else if (trov.length) { setUsoRes(trov); setUsoMsg(`${trov.length} prodotti — tocca quello usato`); }
    else setUsoMsg(`Nessun prodotto magazzino per "${code}"`);
  };
  const toccaProdotto = async (p: any) => {
    if (p.tipo === 'consumo') { setScanMsg((await scaricoUso(p)).msg); return; }
    if (p.giacenza <= 0) { setScanMsg(`⚠️ ${p.nome}: esaurito in boutique`); return; }
    aggiungi({ tipo: 'prodotto', rifId: p._id, descrizione: p.nome, reparto: 'abbigliamento', quantita: 1, prezzoCent: p.prezzoCent, prezzoListino: p.prezzoCent, scontoPerc: 0, prezzoAcquistoCent: p.prezzoAcquistoCent || 0 });
    setScanMsg('');
  };
  const setQty = (i: number, d: number) => setRighe(righe.map((x, j) => j === i ? { ...x, quantita: Math.max(1, x.quantita + d) } : x));
  const togli = (i: number) => setRighe(righe.filter((_, j) => j !== i));
  const totale = righe.reduce((s, r) => s + r.prezzoCent * r.quantita, 0);
  // Sconto % su tutto: la base è sempre prezzoListino; per le righe che non
  // ce l'hanno (es. passate dall'agenda) lo ricava dal prezzo, così cambiare
  // la % non sconta due volte sul prezzo già ribassato.
  const baseRiga = (r: any) => r.prezzoListino || (r.scontoPerc ? Math.round(r.prezzoCent * 100 / (100 - Math.min(90, r.scontoPerc))) : r.prezzoCent);
  const applicaSconto = () => {
    const p = Math.min(90, Math.max(0, Number(scPerc) || 0));
    setScAppl(p); setScPerc(p ? String(p) : '');
    setRighe(prev => prev.map(r => { const b = baseRiga(r); return { ...r, prezzoListino: b, scontoPerc: p, prezzoCent: Math.round(b * (100 - p) / 100) }; }));
  };

  // ── Tastierino cassa libera (stile RT) ──
  const digLib = (d: string) => {
    if (libMode === 'sconto') { setLibSc(p => Math.min(90, p * 10 + Number(d))); return; }
    setLibPrezzo(p => d === '.' ? (p.includes('.') ? p : p + '.') : (p + d).slice(0, 9));
  };
  const aggiungiLibera = () => {
    const base = cent(libPrezzo);
    if (base <= 0) return;
    aggiungi({ tipo: 'libera', descrizione: libDesc.trim() || (posTab === 'parrucchiere' ? 'Servizio parrucchiere' : 'Voce libera'), reparto: posTab === 'parrucchiere' ? 'parrucchiere' : 'abbigliamento', quantita: libQty, prezzoCent: Math.round(base * (100 - libSc) / 100), prezzoListino: base, scontoPerc: libSc });
    setLibPrezzo(''); setLibQty(1); setLibDesc(''); setLibSc(0); setLibMode('prezzo'); setLibero(false);
  };

  // ── Scan: barcode articolo / buono LUX / cortesia LHX ──
  const scansione = async () => {
    const code = scan.trim().replace(/['’‘`]/g, '-');
    if (!code) return;
    setScanMsg('');
    try {
      const { data: p } = await api.get(`/products/barcode/${code}`);
      if (p.tipo === 'consumo') { setScanMsg((await scaricoUso(p)).msg); setScan(''); return; }
      toccaProdotto(p); setScan(''); setScanMsg(`${p.nome} — ${euro(p.prezzoCent)}`); return;
    } catch { /* non è un articolo */ }
    if (/^lux-buono-/i.test(code)) {
      try {
        const { data: b } = await api.get(`/sales/buono/${encodeURIComponent(code)}`);
        if (b.attivo && b.residuoCent > 0) { setBuonoCod(b.codice); setBuonoInfo(b); setScan(''); setScanMsg(`🎟 Buono ${b.codice} — copre ${euro(b.residuoCent)}`); return; }
        setScanMsg(`Buono ${code} esaurito o non attivo`); return;
      } catch { setScanMsg(`Buono ${code} non trovato`); return; }
    }
    if (/^lhx-?\d+$/i.test(code)) {
      try {
        const { data: v } = await api.get(`/sales/cortesia/${encodeURIComponent(code)}`);
        setResV(v); setScan(''); caricaStorico(); return;
      } catch { setScanMsg(`Codice cortesia ${code} non trovato`); return; }
    }
    // Non è un barcode/buono/cortesia → cerca l'articolo per nome o codice
    const qq = code.toLowerCase();
    const trov = prodotti.filter(p =>
      p.nome.toLowerCase().includes(qq) || (p.codiceBarra || '').toLowerCase().includes(qq) || (p.codice || '').toLowerCase().includes(qq)
    ).slice(0, 12);
    // Cercato un prodotto a consumo del magazzino → tocco = scarico uso (non vendita)
    if (trov.length === 1 && trov[0].tipo === 'consumo') { setScanMsg((await scaricoUso(trov[0])).msg); setScan(''); setBoutRes([]); return; }
    if (trov.length === 1) { toccaProdotto(trov[0]); setScanMsg(`✓ ${trov[0].nome} — ${euro(trov[0].prezzoCent)} aggiunto al carrello`); setScan(''); return; }
    if (!trov.length) { setScanMsg(`Nessun articolo per "${code}"`); return; }
    setBoutRes(trov); setBoutMsg(`${trov.length} articoli trovati — tocca quello giusto`); setPosTab('boutique'); setScan('');
  };

  // ── Buono in pagamento ──
  const verificaBuono = async () => {
    setErr('');
    try {
      const { data } = await api.get(`/sales/buono/${encodeURIComponent(buonoCod.trim())}`);
      setBuonoInfo(data.attivo && data.residuoCent > 0 ? data : null);
      if (!data.attivo || data.residuoCent <= 0) setErr('Buono esaurito');
    } catch { setBuonoInfo(null); setErr('Buono non trovato'); }
  };
  const buonoCopre = buonoInfo ? Math.min(buonoInfo.residuoCent, totale) : 0;
  const daIncassare = totale - buonoCopre;

  // ── INCASSA: Contanti / POS → vendita + scontrino in coda RT ──
  const incassa = async (metodo: string, battutaMano = false, noRT = false) => {
    setErr('');
    if (!righe.length) return setErr('Carrello vuoto');
    const servSenzaOp = righe.some(r => (r.reparto === 'parrucchiere' || r.tipo === 'appuntamento') && !(r.operatore || vendOp));
    if (servSenzaOp) return setErr('👩‍💼 Scegli l\'operatore — obbligatorio in parrucchiere');
    const righeFin = righe.map(r => ({ ...r, operatore: r.operatore || vendOp }));
    setBusy(true);
    try {
      const { data: v } = await api.post('/sales', { righe: righeFin, metodo, note: nota, clientId: clientId || undefined, codiceBuono: buonoInfo ? buonoCod.trim() : undefined });
      let rtMsg = '';
      if (battutaMano) {
        await api.patch(`/sales/${v._id}/fiscale`, { stato: 'manuale' }).catch(() => {});
        rtMsg = 'marcata "⌨ a mano" — scontrino già battuto sul tastierino RT';
      } else if (noRT) {
        await api.patch(`/sales/${v._id}/fiscale`, { stato: 'senza_fiscale' }).catch(() => {});
        rtMsg = 'archiviata senza documento fiscale';
      } else {
        // Lo scontrino è obbligatorio a ogni incasso: la vendita riuscita
        // garantisce già il permesso 'vendita' → accodamento sempre tentato.
        try { await api.post('/printer/enqueue', { saleId: v._id }); rtMsg = 'scontrino in coda alla RT 🧾 (autorizzala dal ponte)'; }
        catch { rtMsg = '⚠️ vendita registrata ma scontrino NON accodato — controlla il ponte'; }
      }
      const cardNonAss = righeFin.some(r => /card|pacchett/i.test(r.descrizione || '')) && !clientId;
      setEsito({ v, rtMsg, cardNonAss, cards: v.cardsEmesse || [], resto: metodo === 'contanti' ? Math.max(0, cent(ricevuto) - daIncassare) : 0 });
      setPay(''); setPayExtra('');
      setRighe([]); setNota(''); setClienteNome(''); setClientId(''); setBuonoCod(''); setBuonoInfo(null);
      setRicevuto(''); setPay(''); setScPerc(''); setScAppl(0);
      sessionStorage.removeItem('lux_touch_draft');
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore vendita'); }
    finally { setBusy(false); }
  };

  // ── Azioni storico / documenti ──
  // Scontrino di cortesia: ANTEPRIMA identica alla carta prima di stampare
  // (come sul gestionale) — il popup di conferma è il preview stesso.
  const [cortV, setCortV] = useState<any | null>(null);
  const cortBc = useRef<SVGSVGElement | null>(null);
  useEffect(() => {
    if (cortV && cortBc.current) {
      try { JsBarcode(cortBc.current, `LHX-${cortV.numero}`, { format: 'CODE128', height: 44, width: 1.6, fontSize: 14, margin: 4 }); }
      catch { /* barcode di sola anteprima */ }
    }
  }, [cortV]);
  const cortesia = (v: any) => setCortV(v);
  const confermaCortesia = async () => {
    if (!cortV) return;
    try {
      await api.post('/printer/cortesia', { saleId: cortV._id });
      alert(`Cortesia LHX-${cortV.numero} in coda alla RT 🎁`);
      setCortV(null);
    } catch (e: any) { alert(e?.response?.data?.message || 'Errore cortesia'); }
  };
  const stampaOra = async (v: any) => {
    if (!window.confirm(`Sei sicuro? Mando in stampa lo scontrino fiscale della vendita n. ${v.numero} sulla RT.`)) return;
    try { await api.post('/printer/enqueue', { saleId: v._id }); alert('Scontrino fiscale in coda alla RT 🧾'); caricaStorico(); }
    catch (e: any) { alert(e?.response?.data?.message || 'Errore accodamento'); }
  };
  const storna = async (v: any) => {
    if (!window.confirm(`Sei sicuro? STORNO la vendita n. ${v.numero} (${euro(v.totaleCent)}): gli articoli rientrano e l'incasso si storna.`)) return;
    const motivo = window.prompt(`Motivo dello storno (obbligatorio):`, '') || '';
    if (!motivo.trim()) return;
    try { await api.post(`/sales/${v._id}/storno`, { motivo }); caricaStorico(); }
    catch (e: any) { alert(e?.response?.data?.message || 'Errore storno'); }
  };
  const voidFiscale = async (v: any) => {
    let zNum = String(v.rifFiscale?.zNum || '').trim();
    if (!zNum) { zNum = (window.prompt(`VOID scontrino n. ${v.rifFiscale?.numero} — numero CHIUSURA Z di quel giorno (riga "Rif. Z" sullo scontrino):`, '') || '').trim(); if (!zNum) return; }
    if (!confirm(`La RT stamperà il VOID dello scontrino n. ${v.rifFiscale?.numero}. Solo se la giornata NON è ancora chiusa (Z). Procedere?`)) return;
    try { await api.post('/printer/annullo', { saleId: v._id, zNum }); alert('VOID in coda alla RT ⛔'); }
    catch (e: any) { alert(e?.response?.data?.message || 'Errore VOID'); }
  };
  const resoRiga = async (v: any, i: number, modalita: 'cassa' | 'buono' | 'cambio') => {
    const r = v.righe[i];
    const msg = modalita === 'cassa'
      ? `Sei sicuro? RIMBORSO CASSA: escono ${euro(r.prezzoCent * r.quantita)} dalla cassa per "${r.descrizione}".`
      : modalita === 'buono'
        ? `Sei sicuro? Emetti un BUONO da ${euro(r.prezzoCent * r.quantita)} per "${r.descrizione}" — niente uscita di cassa.`
        : `Sei sicuro? Reso di "${r.descrizione}" su buono interno — poi sparerai il barcode dell'articolo nuovo.`;
    if (!window.confirm(msg)) return;
    try {
      const { data } = await api.post(`/sales/${v._id}/storno-riga`, { indice: i, quantita: 1, motivo: 'reso da cassa touch', modalita: modalita === 'cambio' ? 'buono' : modalita });
      if (modalita === 'cambio') {
        // Il reso genera il buono interno → si spara l'articolo nuovo (come da gestionale)
        setResV(data.sale || v);
        setCambio({ buono: data.buono, righe: [], scan: '', scanMsg: '', metodo: 'contanti' });
      } else {
        alert(modalita === 'buono' ? `Buono emesso: ${data?.buono?.codice || '—'}` : 'Reso registrato — importo uscito dalla cassa');
        setResV(null);
      }
      caricaStorico();
    } catch (e: any) { alert(e?.response?.data?.message || 'Errore reso'); }
  };
  // Annulla un reso fatto per errore: la riga torna venduta, sparisce
  // l'uscita di cassa (o il buono) e l'articolo esce di nuovo dallo stock.
  const annullaReso = async (v: any, i: number) => {
    const r = v.righe[i];
    if (!window.confirm(`Annullare il reso di "${r.descrizione}"? La vendita torna com'era e il rimborso/buono emesso viene eliminato.`)) return;
    try {
      await api.post(`/sales/${v._id}/reso-annulla`, { indice: i });
      setResV(null); caricaStorico();
    } catch (e: any) { alert(e?.response?.data?.message || 'Errore annullamento reso'); }
  };

  // Nella lista degli articoli venduti la pistola trova la riga da rendere:
  // barcode di boutique oppure pezzo di nome — la riga si evidenzia a vista.
  const resoScanGo = async () => {
    const code = resoScan.trim().replace(/['’‘`]/g, '-');
    if (!code || !resV) return;
    setResoScanMsg('');
    let idx = -1;
    try {
      const { data: p } = await api.get(`/products/barcode/${code}`);
      idx = resV.righe.findIndex((r: any) => r.rifId === p._id && !r.stornata);
      if (idx < 0) setResoScanMsg(`"${p.nome}" non è in questa vendita`);
    } catch {
      const qq = code.toLowerCase();
      idx = resV.righe.findIndex((r: any) => !r.stornata && String(r.descrizione || '').toLowerCase().includes(qq));
      if (idx < 0) setResoScanMsg(`Nessuna riga venduta corrisponde a "${code}"`);
    }
    if (idx >= 0) {
      setResoHl(idx); setResoScan('');
      setResoScanMsg(`→ ${resV.righe[idx].descrizione} — scegli rimborso, buono o cambio`);
      requestAnimationFrame(() => document.getElementById(`reso-row-${idx}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      setTimeout(() => setResoHl(-1), 6000);
    }
  };

  // ⇄ Cambio articolo (stessa logica del gestionale): il reso diventa buono
  // interno, si spara l'articolo nuovo, il buono chiude la differenza.
  const [cambio, setCambio] = useState<any | null>(null);
  const addCambioRiga = (p: any) => {
    if (p.tipo === 'consumo') { setCambio({ ...cambio, scanMsg: `⚠️ ${p.nome} è a consumo — non si può dare in cambio` }); return; }
    if (p.giacenza <= 0) { setCambio({ ...cambio, scanMsg: `⚠️ ${p.nome}: esaurito in boutique` }); return; }
    const i = cambio.righe.findIndex((x: any) => x.rifId === p._id);
    const righe = i >= 0
      ? cambio.righe.map((x: any, j: number) => j === i ? { ...x, quantita: x.quantita + 1 } : x)
      : [...cambio.righe, { tipo: 'prodotto', rifId: p._id, descrizione: p.nome, reparto: 'abbigliamento', quantita: 1, prezzoCent: p.prezzoCent, prezzoListino: p.prezzoCent, scontoPerc: 0, prezzoAcquistoCent: p.prezzoAcquistoCent || 0 }];
    setCambio({ ...cambio, righe, scan: '', cercaRes: [], scanMsg: `${p.nome} — ${euro(p.prezzoCent)} · disp. ${p.giacenza}` });
  };
  const cambioScan = async () => {
    const code = (cambio?.scan || '').trim().replace(/['’‘`]/g, '-');
    if (!code) return;
    try {
      const { data: p } = await api.get(`/products/barcode/${code}`);
      addCambioRiga(p);
    } catch {
      // Non è un barcode: ricerca per nome tra gli articoli — tocca il risultato
      const qq = code.toLowerCase();
      const trov = prodotti.filter(p => p.nome.toLowerCase().includes(qq) || (p.codiceBarra || '').toLowerCase() === qq).slice(0, 8);
      if (trov.length) setCambio({ ...cambio, cercaRes: trov, scanMsg: `${trov.length} articol${trov.length === 1 ? 'o' : 'i'} trovati — tocca quello giusto` });
      else setCambio({ ...cambio, cercaRes: [], scanMsg: `Codice ${code} non trovato in boutique` });
    }
  };
  const cambioTot = cambio?.righe.reduce((s: number, r: any) => s + r.prezzoCent * r.quantita, 0) || 0;
  const cambioDiff = cambioTot - (cambio?.buono?.residuoCent || 0);
  const confermaCambio = async () => {
    if (!cambio?.righe.length) return;
    const cosa = cambio.righe.map((r: any) => `${r.quantita}× ${r.descrizione}`).join(', ');
    if (!window.confirm(`Sei sicuro? Cambio: ${cosa} — ${cambioDiff > 0 ? `incasso ${euro(cambioDiff)} (${cambio.metodo})` : 'coperto dal buono'}.`)) return;
    try {
      const { data: v } = await api.post('/sales', {
        righe: cambio.righe, metodo: cambio.metodo,
        codiceBuono: cambio.buono.codice,
        note: `Cambio su reso vendita n. ${resV?.numero || ''}`,
      });
      if (v?._id) { try { await api.post('/printer/enqueue', { saleId: v._id }); } catch { /* coda RT opzionale */ } }
      alert(`Cambio registrato — vendita n. ${v.numero}${v?.buonoResiduoCent > 0 ? ` — restano ${euro(v.buonoResiduoCent)} sul buono ${cambio.buono.codice}` : ''}`);
      setCambio(null); setResV(null); caricaStorico();
    } catch (e: any) { alert(e?.response?.data?.message || 'Errore cambio'); }
  };

  const resto = Math.max(0, cent(ricevuto) - daIncassare);
  const fisc = (v: any) => v.rifFiscale?.stato === 'emesso' ? `RT n. ${v.rifFiscale.numero}` : v.rifFiscale?.stato === 'manuale' ? '⌨ a mano' : v.stornata ? 'stornata' : v.rifFiscale?.stato === 'senza_fiscale' ? '📄 non fiscale' : '⏳ da battere';

  return (
    <div className="tvend">
      {/* ── SINISTRA: ricerca + tessere ── */}
      <div className="tvend-left">
        <div className="row" style={{ gap: 10 }}>
          <input className="tscan" placeholder="🔫 Barcode / nome: articolo → carrello · prodotto magazzino → usa · buono LUX o LHX…" value={scan}
            onChange={e => setScan(e.target.value)} onKeyDown={e => e.key === 'Enter' && scansione()}
            autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} />
          <div className="seg big">
            <button className={posTab === 'parrucchiere' ? 'on' : ''} onClick={() => setPosTab('parrucchiere')}>Parrucchiere</button>
            <button className={posTab === 'boutique' ? 'on' : ''} onClick={() => setPosTab('boutique')}>Boutique</button>
          </div>
        </div>
        {scanMsg && <div className="tvend-scanmsg">{scanMsg}</div>}

        {posTab === 'parrucchiere' ? (
          <>
            <div className="tchips">
              {gruppiAttivi.map(g => (
                <button key={g.key} className={`tchip ${posGruppo === g.key ? 'on' : ''}`} onClick={() => setPosGruppo(g.key)}>{g.label}</button>
              ))}
            </div>
            <div className="ttiles">
              {serviziVis.map(s => (
                <button key={s._id} className="ttile" onClick={() => toccaServizio(s)}>
                  <span className="ttile-nome">{s.nome}</span>
                  <span className="ttile-prezzo">{s.prezzoDa ? `da ${(s.prezzo).toFixed(2)} €` : s.prezzo > 0 ? `${s.prezzo.toFixed(2)} €` : 'Su consulenza'}</span>
                </button>
              ))}
              {!serviziVis.length && <div className="muted" style={{ padding: 20 }}>Nessun servizio in questo gruppo.</div>}
            </div>
          </>
        ) : (
          <div className="tbout">
            <div className="tbout-hero">
              <div style={{ fontSize: 44, lineHeight: 1 }}>🔫</div>
              <h3 style={{ margin: '8px 0 2px' }}>Scansiona o cerca dalla barra in alto</h3>
              <p className="muted" style={{ margin: 0 }}>barcode articolo → carrello · barcode magazzino → 🧪 usa · nome o codice → esce qui sotto</p>
            </div>
            {boutMsg && <div className="tvend-scanmsg">{boutMsg}</div>}
            {!!boutRes.length && (
              <div className="ttiles" style={{ marginTop: 10 }}>
                {boutRes.map(p => p.tipo === 'consumo' ? (
                  <button key={p._id} className={`ttile ${p.giacenza <= 0 ? 'off' : ''}`} onClick={async () => { setScanMsg((await scaricoUso(p)).msg); setBoutRes([]); setBoutMsg(''); }}>
                    <span className="ttile-nome">{p.nome}</span>
                    <span className="ttile-prezzo">🧪 usa −1</span>
                    <small className="muted">{p.giacenza > 0 ? `stock ${p.giacenza}` : 'esaurito'} · magazzino</small>
                  </button>
                ) : (
                  <button key={p._id} className={`ttile ${p.giacenza <= 0 ? 'off' : ''}`} onClick={() => { toccaProdotto(p); setBoutMsg(`✓ ${p.nome} — ${euro(p.prezzoCent)} aggiunto al carrello`); setBoutRes([]); }}>
                    <span className="ttile-nome">{p.nome}</span>
                    <span className="ttile-prezzo">{euro(p.prezzoCent)}</span>
                    <small className="muted">{p.giacenza > 0 ? `stock ${p.giacenza}` : 'esaurito'}</small>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="tvend-bottom">
          <button className="tbtn big" onClick={() => setLibero(true)}>＋ Cassa libera</button>
          <button className="tbtn big" title="Scarico magazzino — spara il barcode del prodotto usato in salone (−1 giacenza). Il carico si fa solo dal gestionale" onClick={() => { setUsoOpen(true); setUsoScan(''); setUsoMsg(''); setUsoRes([]); }}>🧪 Usa prodotto</button>
          <button className="tbtn big" onClick={() => { setPay(''); setErr(''); const el = document.getElementById('buono-input') as HTMLInputElement; el?.focus(); }}>🎟 Buono</button>
          <button className="tbtn big" onClick={caricaStorico}>🧾 Storico</button>
          <button className="tbtn big warn" title="Apre lo storico vendite — tocca una vendita per reso, cambio articolo o storno" onClick={caricaStorico}>⇄ Reso · cambio · storno</button>
        </div>
      </div>

      {/* ── DESTRA: carrello ── */}
      <aside className="tvend-cart">
        <div className="trow between"><h3>Carrello</h3><span className="tag-sage">{righe.length} voci</span></div>
        {/* Cliente registrata a cui intestare il pagamento */}
        {clienteNome ? (
          <div className="tvend-buono">👤 {clienteNome} <button className="linkbtn" onClick={() => { setClientId(''); setClienteNome(''); }}>togli</button></div>
        ) : (
          <div className="trow" style={{ position: 'relative' }}>
            <input className="tinput" style={{ flex: 1 }} placeholder="👤 Cliente registrata — cerca nome o telefono" value={cercaCli}
              onChange={e => {
                setCercaCli(e.target.value);
                if (!listaCli.length) api.get('/clients').then(r => setListaCli(r.data || [])).catch(() => {});
              }} />
            {cercaCli.trim().length >= 2 && (
              <div className="tcdrop">
                {listaCli.filter((c: any) =>
                  `${c.firstName} ${c.lastName} ${c.phone || ''}`.toLowerCase().includes(cercaCli.toLowerCase())
                ).slice(0, 6).map((c: any) => (
                  <button key={c._id} className="tcdrop-item" onClick={() => {
                    setClientId(c._id); setClienteNome(`${c.firstName} ${c.lastName}`); setCercaCli('');
                  }}>{c.firstName} {c.lastName} <small className="muted">{c.phone || ''}</small></button>
                ))}
                {!listaCli.filter((c: any) => `${c.firstName} ${c.lastName} ${c.phone || ''}`.toLowerCase().includes(cercaCli.toLowerCase())).length &&
                  <div className="muted small" style={{ padding: 10 }}>Nessuna cliente trovata — registrala da Appuntamenti o da Clienti.</div>}
              </div>
            )}
          </div>
        )}
        <div className="tcart-list">
          {righe.map((r, i) => (
            <div key={i} className="tcart-riga">
              <div className="tcart-desc">
                <b>{r.descrizione}</b>
                <small>{euro(r.prezzoCent)} cad.{r.scontoPerc ? ` · −${r.scontoPerc}%` : ''}{r.operatore || vendOp ? ` · ${r.operatore || vendOp}` : ''}</small>
              </div>
              <div className="tcart-qty">
                <button title="Togli 1 dalla quantità" onClick={() => setQty(i, -1)}>−</button>
                <b>{r.quantita}</b>
                <button title="Aggiungi 1 alla quantità" onClick={() => setQty(i, 1)}>＋</button>
              </div>
              <b className="tcart-imp">{euro(r.prezzoCent * r.quantita)}</b>
              <button className="tcart-del" title="Togli questa voce dal carrello" onClick={() => togli(i)}>✕</button>
            </div>
          ))}
          {!righe.length && <div className="muted" style={{ padding: '18px 4px' }}>Tocca un servizio o un articolo per iniziare.</div>}
        </div>

        <div className="trow" style={{ gap: 8 }}>
          <span className="muted small">Sconto % su tutto</span>
          <input className="tnum" inputMode="numeric" value={scPerc} onChange={e => setScPerc(e.target.value.replace(/\D/g, '').slice(0, 2))} onKeyDown={e => e.key === 'Enter' && applicaSconto()} onBlur={applicaSconto} />
          <button className={`tchip ${scAppl ? 'on' : ''}`} onClick={applicaSconto}>{scAppl ? `✓ −${scAppl}%` : 'Applica'}</button>
          <select className="tselect sm" value={vendOp} onChange={e => setVendOp(e.target.value)}>
            {operatori.filter(o => (o.permessi || []).includes('vendita') || (o.permessi || []).includes('master')).map(o => <option key={o._id} value={o.nome}>{o.nome}</option>)}
          </select>
        </div>
        <input className="tinput" id="buono-input" placeholder="🎟 Codice buono LUX-BUONO-…" value={buonoCod}
          onChange={e => setBuonoCod(e.target.value)} onKeyDown={e => e.key === 'Enter' && verificaBuono()} />
        {buonoInfo && <div className="tvend-buono">🎟 {buonoInfo.codice} copre {euro(buonoCopre)} <button className="linkbtn" onClick={() => { setBuonoInfo(null); setBuonoCod(''); }}>togli</button></div>}
        <input className="tinput" placeholder="Nota (facoltativa)" value={nota} onChange={e => setNota(e.target.value)} />

        <div className="ttotal">
          <span>TOTALE DA PAGARE</span>
          <b>{euro(daIncassare)}</b>
          {buonoCopre > 0 && <small>di cui {euro(buonoCopre)} col buono</small>}
        </div>
        {err && <div className="alert err" style={{ margin: '8px 0 0' }}>{err}</div>}

        <div className="tpay">
          <button className="tpay-btn cash" disabled={!righe.length || busy} onClick={() => { setRicevuto(''); setErr(''); setPay('contanti'); }}>CONTANTI</button>
          <button className="tpay-btn pos" disabled={!righe.length || busy} onClick={() => { setErr(''); setPay('pos'); }}>POS</button>
        </div>
        <div className="tpay" style={{ marginTop: 8 }}>
          <button className="tpay-btn mini" disabled={!righe.length || busy} onClick={() => { setErr(''); setPayExtra('solo'); setPayM('contanti'); setPay('extra'); }}>🧾 Registra solo</button>
          <button className="tpay-btn mini" disabled={!righe.length || busy} onClick={() => { setErr(''); setPayExtra('mano'); setPayM('contanti'); setPay('extra'); }}>⌨ Tastierino RT</button>
        </div>
      </aside>

      {/* ── Modale pagamento CONTANTI con resto ── */}
      {pay && (
        <div className="pk-overlay" onClick={() => setPay('')}>
          <div className="tmodal" onClick={e => e.stopPropagation()}>
            <h3>{pay === 'contanti' ? '💶 Incasso contanti' : pay === 'pos' ? '💳 Incasso POS' : payExtra === 'mano' ? '⌨ Tastierino RT — già battuto a mano' : '🧾 Registra solo — niente scontrino'}</h3>
            <div className="ttotal" style={{ margin: '8px 0' }}><span>DA PAGARE</span><b>{euro(daIncassare)}</b></div>
            {pay === 'contanti' ? (
              <>
                <div className="tchips">
                  {[10, 20, 50, 100].map(n => <button key={n} className="tchip" onClick={() => setRicevuto(String(n))}>{n} €</button>)}
                  <button className="tchip" onClick={() => setRicevuto((daIncassare / 100).toFixed(2))}>Esatto</button>
                </div>
                <div className="tpay-display">Ricevuto: <b>{ricevuto ? `€ ${ricevuto}` : '—'}</b></div>
                <div className="pk-pad" style={{ gridTemplateColumns: 'repeat(3,1fr)' }}>
                  {'123456789'.split('').map(d => <button key={d} onClick={() => setRicevuto(r => (r + d).replace(/^0+(?=\d)/, ''))}>{d}</button>)}
                  <button onClick={() => setRicevuto(r => r.includes('.') ? r : r + '.')}>,</button>
                  <button onClick={() => setRicevuto(r => r + '0')}>0</button>
                  <button onClick={() => setRicevuto(r => r.slice(0, -1))}>⌫</button>
                </div>
                <div className="tpay-resto">Resto: <b>{euro(resto)}</b></div>
                <button className="tpay-btn cash wide" disabled={cent(ricevuto) < daIncassare || busy} onClick={() => incassa('contanti')}>
                  ✓ INCASSA {euro(daIncassare)} — scontrino in coda RT
                </button>
              </>
            ) : pay === 'pos' ? (
              <button className="tpay-btn pos wide" disabled={busy} onClick={() => incassa('pos')}>
                ✓ INCASSA {euro(daIncassare)} su POS — scontrino in coda RT
              </button>
            ) : (
              <>
                <div className="seg big" style={{ margin: '10px 0' }}>
                  {['contanti', 'pos', 'mypos', 'bonifico'].map(m => (
                    <button key={m} className={payM === m ? 'on' : ''} onClick={() => setPayM(m)} style={{ textTransform: 'capitalize' }}>{m}</button>
                  ))}
                </div>
                <button className="tpay-btn pos wide" disabled={busy} onClick={() => incassa(payM, payExtra === 'mano', payExtra === 'solo')}>
                  ✓ REGISTRA {euro(daIncassare)}{payExtra === 'mano' ? ' — battuta a mano' : ' — senza scontrino'}
                </button>
              </>
            )}
            <button className="linkbtn" style={{ marginTop: 10 }} onClick={() => setPay('')}>Annulla</button>
          </div>
        </div>
      )}

      {/* ── Usa prodotto: scarico magazzino — pistola o nome, −1 a colpo ── */}
      {usoOpen && (
        <div className="pk-overlay" onClick={() => setUsoOpen(false)}>
          <div className="tmodal" onClick={e => e.stopPropagation()}>
            <h3>🧪 Usa prodotto — scarico magazzino</h3>
            <p className="muted small">Spara il barcode del prodotto usato in salone (o scrivi il nome): −1 giacenza a colpo. Il carico merce si fa solo dal gestionale → Magazzino.</p>
            <input className="tinput" autoFocus inputMode="text"
              placeholder="🔫 Barcode o nome prodotto + Invio"
              value={usoScan} onChange={e => { setUsoScan(e.target.value); if (usoRes.length) setUsoRes([]); }}
              onKeyDown={e => e.key === 'Enter' && usoGo()} />
            {usoMsg && <div className="tvend-scanmsg">{usoMsg}</div>}
            {!!usoRes.length && (
              <div className="ttiles" style={{ marginTop: 8 }}>
                {usoRes.map(p => (
                  <button key={p._id} className={`ttile ${p.giacenza <= 0 ? 'off' : ''}`} onClick={() => usoRegistra(p)}>
                    <span className="ttile-nome">{p.nome}</span>
                    <small className="muted">{p.giacenza > 0 ? `stock ${p.giacenza}` : 'esaurito'}</small>
                  </button>
                ))}
              </div>
            )}
            {!!usoLog.length && (
              <div style={{ marginTop: 10, maxHeight: 200, overflowY: 'auto' }}>
                {usoLog.map((u, i) => (
                  <div key={i} className="row between" style={{ padding: '4px 0', borderBottom: '1px dashed var(--line)' }}>
                    <span>🧪 {u.nome}</span>
                    <small className="muted">{u.ora.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })} · restano {u.giacenza}</small>
                  </div>
                ))}
              </div>
            )}
            <button className="tbtn big" style={{ marginTop: 12 }} onClick={() => setUsoOpen(false)}>Chiudi</button>
          </div>
        </div>
      )}

      {/* ── Esito vendita ── */}
      {esito && (
        <div className="pk-overlay">
          <div className="tmodal" onClick={e => e.stopPropagation()}>
            <h2 style={{ color: 'var(--forest)' }}>✓ Vendita n. {esito.v.numero}</h2>
            <p><b>{euro(esito.v.totaleCent)}</b> · {esito.rtMsg}</p>
            {(esito.cards || []).map((cd: any) => (
              <p key={cd._id} className="tag" style={{ background: '#eef2ea' }}>🎫 {cd.nome} attivata — {cd.totale} utilizzi sulla cliente</p>
            ))}
            {esito.cardNonAss && <p className="muted" style={{ color: '#a33' }}>⚠️ Card venduta senza cliente registrata — non è stata attivata (assegnala da Cartella cliente)</p>}
            {esito.resto > 0 && <div className="tpay-resto big">RESTO: <b>{euro(esito.resto)}</b></div>}
            <div className="tactions">
              {can('vendita') && <button className="tbtn" onClick={() => cortesia(esito.v)}>🎁 Scontrino cortesia</button>}
              <button className="tbtn primary big" onClick={() => setEsito(null)}>Nuova vendita →</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Servizio "da X €" / su consulenza → importo a mano ── */}
      {prezzoDa && (
        <div className="pk-overlay" onClick={() => setPrezzoDa(null)}>
          <div className="tmodal" onClick={e => e.stopPropagation()}>
            <h3>{prezzoDa.nome}</h3>
            <p className="muted">Prezzo {prezzoDa.prezzoDa ? `da ${prezzoDa.prezzo.toFixed(2)} €` : 'su consulenza'} — conferma l'importo:</p>
            <div className="tpay-display"><b>{libPrezzo ? `€ ${libPrezzo}` : '—'}</b></div>
            <div className="pk-pad">
              {'123456789'.split('').map(d => <button key={d} onClick={() => digLib(d)}>{d}</button>)}
              <button onClick={() => digLib('.')}>,</button>
              <button onClick={() => digLib('0')}>0</button>
              <button onClick={() => setLibPrezzo(p => p.slice(0, -1))}>⌫</button>
            </div>
            <button className="tbtn primary big" disabled={cent(libPrezzo) <= 0}
              onClick={() => {
                const c = cent(libPrezzo);
                aggiungi({ tipo: 'servizio', rifId: prezzoDa._id, descrizione: prezzoDa.nome, reparto: prezzoDa.reparto || 'parrucchiere', quantita: 1, prezzoCent: c, prezzoListino: c, scontoPerc: 0 });
                setPrezzoDa(null); setLibPrezzo('');
              }}>Aggiungi {libPrezzo ? `— € ${libPrezzo}` : ''}</button>
          </div>
        </div>
      )}

      {/* ── Tastierino cassa libera ── */}
      {libero && (
        <div className="pk-overlay" onClick={() => setLibero(false)}>
          <div className="tmodal" onClick={e => e.stopPropagation()}>
            <h3>Cassa libera {posTab === 'parrucchiere' ? '· parrucchiere' : '· boutique'}</h3>
            <input className="tinput" placeholder="Descrizione (facoltativa)" value={libDesc} onChange={e => setLibDesc(e.target.value)} />
            <div className="tpay-display">
              {libMode === 'sconto' ? <>Sconto: <b>{libSc}%</b></> : <>Prezzo: <b>{libPrezzo ? `€ ${libPrezzo}` : '—'}</b>{libQty > 1 ? ` × ${libQty}` : ''}</>}
            </div>
            <div className="pk-pad">
              {'123456789'.split('').map(d => <button key={d} onClick={() => digLib(d)}>{d}</button>)}
              <button onClick={() => digLib('.')}>,</button>
              <button onClick={() => digLib('0')}>0</button>
              <button onClick={() => { if (libMode === 'sconto') { setLibSc(Math.floor(libSc / 10)); } else setLibPrezzo(p => p.slice(0, -1)); }}>⌫</button>
            </div>
            <div className="tchips">
              <button className="tchip" onClick={() => { const n = parseInt(libPrezzo, 10); if (n > 0) { setLibQty(Math.min(99, n)); setLibPrezzo(''); } }}>X qtà</button>
              <button className={`tchip ${libMode === 'sconto' ? 'on' : ''}`} onClick={() => setLibMode(m => m === 'sconto' ? 'prezzo' : 'sconto')}>Sconto %</button>
              <button className="tchip" onClick={() => { setLibPrezzo(''); setLibQty(1); setLibSc(0); setLibMode('prezzo'); }}>C</button>
            </div>
            <button className="tbtn primary big" disabled={cent(libPrezzo) <= 0} onClick={aggiungiLibera}>Aggiungi voce</button>
          </div>
        </div>
      )}

      {/* ── Storico vendite / reso / void ── */}
      {storico && (
        <div className="pk-overlay" onClick={chiudiStorico}>
          <div className="tmodal wide" onClick={e => e.stopPropagation()}>
            <h3>🧾 Ultime vendite{' '}
              {dabOk
                ? <button className="tcassa-lock open" style={{ float: 'right' }} onClick={chiudiDab}>🔓 <b>✕</b></button>
                : <button className="tcassa-lock" style={{ float: 'right' }} onClick={() => {
                    if (elev && !dabLocked()) { apriDab(); return; }
                    setDabShowN(v => !v);
                  }}>🔒</button>}
            </h3>
            {dabShowN && !dabOk && (
              <input autoFocus type="text" autoComplete="off" data-lpignore="true" data-form-type="other"
                style={{ opacity: 0, position: 'absolute', width: 1, height: 1, pointerEvents: 'none' }}
                onKeyDown={async e => {
                  if (e.key !== 'Enter') return;
                  const pin = (e.target as HTMLInputElement).value; (e.target as HTMLInputElement).value = '';
                  if (await confermaPin(pin)) { setDabShowN(false); apriDab(); }
                }} />
            )}
            {/* Pistola: articolo venduto / LHX / buono / n. vendita → apre il reso */}
            <div className="trow" style={{ margin: '4px 0 8px' }}>
              <input className="tinput" style={{ flex: 1 }} inputMode="text"
                placeholder="🔫 Spara articolo venduto, LHX, buono o n. vendita + Invio"
                value={trovaQ} onChange={e => setTrovaQ(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') trovaVendita(); }} />
              <button className="tbtn" onClick={trovaVendita} disabled={!trovaQ.trim()}>Trova</button>
            </div>
            {trovaMsg && <div className="muted small" style={{ marginBottom: 6 }}>{trovaMsg}</div>}
            {trovaRes && (
              <div className="tresbox" style={{ marginBottom: 8 }}>
                <b>«{trovaRes.prodotto?.nome}» è in {trovaRes.vendite.length} vendite — scegli quella del cliente:</b>
                {trovaRes.vendite.map((v: any) => (
                  <div key={v._id} className="tresrow">
                    <span><b>#{v.numero}</b> <span className="muted small">{new Date(v.createdAt).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                      <br />{(v.righe || []).map((r: any) => `${r.quantita}× ${r.descrizione}`).join(' · ')}</span>
                    <button className="tbtn" onClick={() => apriResDaVendita(v, trovaRes.prodotto)}>⇄ apri reso</button>
                  </div>
                ))}
              </div>
            )}
            <div className="tstorico">
              {storicoVis.map(v => (
                <div key={v._id} className="tstorico-row">
                  <div>
                    <b>#{v.numero}</b> — {v.righe?.map((r: any) => r.descrizione).join(', ').slice(0, 60)}
                    <div className="muted small">{new Date(v.createdAt).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {v.metodo}{v.cassiere ? ` · ${v.cassiere}` : ''}</div>
                  </div>
                  <b>{euro(v.totaleCent)}</b>
                  <span className={`tag-${v.rifFiscale?.stato === 'emesso' ? 'sage' : v.stornata || v.rifFiscale?.stato === 'senza_fiscale' ? 'off' : 'wait'}`}>{fisc(v)}</span>
                  <div className="trow">
                    {!v.stornata && v.rifFiscale?.stato === 'non_emesso' && (can('vendita') || can('rt_emetti')) && (
                      <button className="tbtn" title="Manda lo scontrino fiscale alla stampante RT" onClick={() => stampaOra(v)}>🖨<span className="tbtn-cap">stampa RT</span></button>)}
                    {can('vendita') && (
                      <button className="tbtn" title="Scontrino di cortesia — NON fiscale, serve al cliente per il cambio merce" onClick={() => cortesia(v)}>🎁<span className="tbtn-cap">cortesia</span></button>)}
                    {can('reso_cambio') && (!v.stornata || v.righe?.some((r: any) => r.stornata)) && (
                      <button className="tbtn" title="Reso o cambio articolo — il cliente riporta la merce e sceglie rimborso o buono" onClick={() => setResV(resV?._id === v._id ? null : v)}>⇄<span className="tbtn-cap">reso/cambio</span></button>)}
                    {can('storno') && !v.stornata && <button className="tbtn warn" title="Storno interno — annulla tutta la vendita e l'incasso" onClick={() => storna(v)}>Storno</button>}
                    {can('void') && v.rifFiscale?.stato === 'emesso' && <button className="tbtn danger" title="VOID fiscale — la RT stampa l'annullamento dello scontrino (solo se il giorno non è chiuso)" onClick={() => voidFiscale(v)}>⛔ VOID</button>}
                  </div>
                  {resV?._id === v._id && !cambio && (
                    <div className="tresbox">
                      <div className="trow" style={{ marginBottom: 8 }}>
                        <input className="tinput" style={{ flex: 1 }} autoFocus inputMode="text"
                          placeholder="🔫 Spara l'articolo reso o scrivi il nome + Invio"
                          value={resoScan} onChange={e => setResoScan(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') resoScanGo(); }} />
                        <button className="tbtn" onClick={resoScanGo} disabled={!resoScan.trim()}>Trova</button>
                      </div>
                      {resoScanMsg && <div className="muted small" style={{ marginBottom: 6 }}>{resoScanMsg}</div>}
                      {v.righe.map((r: any, i: number) => r.stornata ? (
                        <div key={i} className="tresrow" style={{ opacity: 0.65 }}>
                          <span>✗ {r.quantita}× {r.descrizione} — già resa</span>
                          <button className="tbtn" title="Annulla questo reso: la vendita torna com'era e il rimborso/buono viene eliminato" onClick={() => annullaReso(v, i)}>↩ annulla reso</button>
                        </div>
                      ) : v.stornata ? null : (
                        <div key={i} id={`reso-row-${i}`} className="tresrow"
                          style={resoHl === i ? { background: '#f7e8a8', outline: '2px solid #c9a227', borderRadius: 8 } : undefined}>
                          <span>{r.quantita}× {r.descrizione} — {euro(r.prezzoCent * r.quantita)}</span>
                          <button className="tbtn warn" title="Il cliente riceve i soldi indietro dalla cassa" onClick={() => resoRiga(v, i, 'cassa')}>↩ rimborso cassa</button>
                          <button className="tbtn" title="Emette un buono LUX spendibile in negozio" onClick={() => resoRiga(v, i, 'buono')}>🎟 buono cambio</button>
                          <button className="tbtn" title="Il cliente prende un altro articolo — spara il codice del nuovo" onClick={() => resoRiga(v, i, 'cambio')}>⇄ cambio articolo</button>
                        </div>
                      ))}
                    </div>
                  )}
                  {resV?._id === v._id && cambio && (
                    <div className="tresbox">
                      <div className="muted small" style={{ marginBottom: 8 }}>
                        Reso registrato — buono <b>{cambio.buono?.codice}</b> da <b>{euro(cambio.buono?.residuoCent || 0)}</b>. Ora spara l'articolo nuovo:
                      </div>
                      <div className="trow" style={{ marginBottom: 8 }}>
                        <input className="tinput" style={{ flex: 1 }} autoFocus inputMode="text" placeholder="Spara il barcode o scrivi il nome + Invio"
                          value={cambio.scan} onChange={e => setCambio({ ...cambio, scan: e.target.value })}
                          onKeyDown={e => { if (e.key === 'Enter') cambioScan(); }} />
                        <button className="tbtn" onClick={cambioScan}>Cerca</button>
                      </div>
                      {cambio.scanMsg && <div className="muted small" style={{ marginBottom: 6 }}>{cambio.scanMsg}</div>}
                      {cambio.cercaRes?.length > 0 && (
                        <div className="ttiles" style={{ marginBottom: 8 }}>
                          {cambio.cercaRes.map((p: any) => (
                            <button key={p._id} className={`ttile ${p.giacenza <= 0 ? 'off' : ''}`} onClick={() => addCambioRiga(p)}>
                              <span className="ttile-nome">{p.nome}</span>
                              <span className="ttile-prezzo">{euro(p.prezzoCent)}</span>
                              <small className="muted">{p.giacenza > 0 ? `stock ${p.giacenza}` : 'esaurito'}</small>
                            </button>
                          ))}
                        </div>
                      )}
                      {cambio.righe.map((r: any, ri: number) => (
                        <div key={ri} className="tresrow">
                          <span>{r.quantita}× {r.descrizione} — {euro(r.prezzoCent * r.quantita)}</span>
                          <button className="tcart-del" title="Togli articolo" onClick={() => setCambio({ ...cambio, righe: cambio.righe.filter((_: any, j: number) => j !== ri) })}>✕</button>
                        </div>
                      ))}
                      {cambio.righe.length > 0 && (
                        <div style={{ margin: '8px 0', fontWeight: 700 }}>
                          Nuovi articoli {euro(cambioTot)} · buono {euro(cambio.buono?.residuoCent || 0)}
                          {' → '}
                          {cambioDiff > 0
                            ? <span style={{ color: 'var(--forest)' }}>da incassare {euro(cambioDiff)}</span>
                            : <span>resta sul buono {euro(-cambioDiff)}</span>}
                        </div>
                      )}
                      {cambio.righe.length > 0 && cambioDiff > 0 && (
                        <div className="trow" style={{ marginBottom: 8 }}>
                          {(['contanti', 'pos'] as const).map(m => (
                            <button key={m} className={`tbtn ${cambio.metodo === m ? 'primary' : ''}`} onClick={() => setCambio({ ...cambio, metodo: m })}>{m.toUpperCase()}</button>
                          ))}
                        </div>
                      )}
                      <div className="trow">
                        <button className="tbtn primary big" disabled={!cambio.righe.length} onClick={confermaCambio}>
                          ✓ CONFERMA CAMBIO{cambioDiff > 0 ? ` · incassa ${euro(cambioDiff)}` : ''}
                        </button>
                        <button className="tbtn" onClick={() => setCambio(null)}>Indietro</button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {!storicoVis.length && <div className="muted" style={{ padding: 16 }}>Nessuna vendita recente.</div>}
            </div>
            <button className="linkbtn" style={{ marginTop: 10 }} onClick={chiudiStorico}>Chiudi</button>
          </div>
        </div>
      )}

      {/* ── Anteprima scontrino di cortesia (identico alla carta RT) ── */}
      {cortV && (
        <div className="pk-overlay" onClick={() => setCortV(null)}>
          <div className="tmodal" onClick={e => e.stopPropagation()}>
            <h3>🎁 Anteprima — cortesia LHX-{cortV.numero}</h3>
            <p className="muted small">Documento <b>NON FISCALE</b>: la cliente lo porta per il cambio, si spara il codice col lettore.</p>
            <div style={{ background: '#fff', border: '1px solid #ddd', boxShadow: '0 2px 10px rgba(0,0,0,.12)', padding: '16px 14px', fontFamily: "'Courier New', monospace", fontSize: 13, color: '#111', textAlign: 'center', maxWidth: 320, margin: '0 auto' }}>
              <b>SCONTRINO DI CORTESIA</b><br />
              documento NON fiscale<br />
              LUXURY HAIR EXPERIENCE<br />
              ------------------------------<br />
              {(cortV.righe || []).map((r: any, i: number) => (
                <div key={i} style={{ textAlign: 'left' }}>{r.quantita}x {String(r.descrizione || '').slice(0, 34)}</div>
              ))}
              ------------------------------<br />
              Per resi e cambi porta questo<br />
              scontrino - codice LHX-{cortV.numero}<br />
              <svg ref={cortBc} style={{ maxWidth: '100%', marginTop: 6 }} />
            </div>
            <div className="tactions" style={{ marginTop: 12 }}>
              <button className="tbtn primary big" style={{ flex: 1 }} onClick={confermaCortesia}>🖨 Stampa sulla RT</button>
              <button className="tbtn" onClick={() => setCortV(null)}>Annulla</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
