import { useEffect, useRef, useState } from 'react';
// @ts-ignore — jsbarcode non ha tipi bundled
import JsBarcode from 'jsbarcode';
import api from '../api';
import { usePasskey } from '../context/Passkey';

const euro = (c: number) => `€ ${(c / 100).toFixed(2)}`;
const METODI = ['contanti', 'pos', 'mypos', 'bonifico'];

export default function Vendite() {
  const { elev, chiedi, conferma: confermaPin } = usePasskey();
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
  // Report utile con filtro periodo: oggi / settimana / mese / storico / da-a
  const [utileRep, setUtileRep] = useState<any | null>(null);
  const [utilePer, setUtilePer] = useState('storico');
  const [utileDa, setUtileDa] = useState('');
  const [utileA, setUtileA] = useState('');
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const caricaUtileRep = (per = utilePer, da = utileDa, a = utileA) => {
    const params: any = {};
    const oggi = new Date();
    if (per === 'oggi') params.from = params.to = ymd(oggi);
    else if (per === 'settimana') { const s = new Date(oggi); s.setDate(s.getDate() - ((oggi.getDay() + 6) % 7)); params.from = ymd(s); params.to = ymd(oggi); }
    else if (per === 'mese') { params.from = ymd(new Date(oggi.getFullYear(), oggi.getMonth(), 1)); params.to = ymd(oggi); }
    else if (per === 'custom') { if (da) params.from = da; if (a) params.to = a; }
    api.get('/sales/utile', { params }).then(r => setUtileRep(r.data)).catch(() => setUtileRep(null));
  };
  const apriUtile = () => setShowUtile(v => { if (!v) caricaUtileRep(); return !v; });
  const [scan, setScan] = useState('');
  const [scanMsg, setScanMsg] = useState('');
  const [scontrino, setScontrino] = useState(false);  // RT SPENTA di default: lo scontrino fiscale parte solo da comando mirato
  const [msg, setMsg] = useState('');                  // conferma operazioni (scontrino in coda ecc.)
  const [libDesc, setLibDesc] = useState('');          // vendita libera (tipo tastierino cassa)
  const [libPrezzo, setLibPrezzo] = useState('');
  const [libQty, setLibQty] = useState(1);             // tasto X: quantità prima del prezzo
  const [libSc, setLibSc] = useState(0);               // tasto Sconto %: prossime cifre = %
  const [libMode, setLibMode] = useState<'prezzo' | 'sconto'>('prezzo');
  const [libCli, setLibCli] = useState<any | null>(null); // cliente agganciato (parrucchiere)
  const [cliQ, setCliQ] = useState('');
  const [cliRes, setCliRes] = useState<any[]>([]);
  const [libOp, setLibOp] = useState('');              // operatore che ha eseguito
  const [libProd, setLibProd] = useState(false);       // è un prodotto, non un servizio
  const [operatori, setOperatori] = useState<any[]>([]);
  const [vendOp, setVendOp] = useState('');            // operatore OBBLIGATORIO in vendita parrucchiere
  // Lucchetto "da battere": sblocco invisibile — digiti la passkey (non si vede) + Invio
  const [lockMsg, setLockMsg] = useState('');
  const [showN, setShowN] = useState(false); // secondo click sul 🔒 → mostra il conteggio
  const [stealthPin, setStealthPin] = useState('');
  const stealthRef = useRef<HTMLInputElement>(null);
  const [posTab, setPosTab] = useState<'servizi' | 'prodotti'>('servizi'); // cassa touchscreen
  const [scGlobale, setScGlobale] = useState(false);   // sconto su tutto lo scontrino (opzionale)
  const [scPerc, setScPerc] = useState(10);            // default 10% quando lo attivi
  const [editVoci, setEditVoci] = useState(false);     // modalità modifica tile servizi
  const [servForm, setServForm] = useState<any | null>(null); // form modifica/nuovo servizio
  const [prodForm, setProdForm] = useState<any | null>(null); // form modifica articolo boutique

  const carica = () => {
    api.get('/sales').then(r => setVendite(r.data || []));
    api.get('/printer/jobs').then(r => setJobs(r.data || [])).catch(() => {});
    // Utile = dato riservato: si carica solo se la passkey è sbloccata
    if (localStorage.getItem('lux_elev')) {
      api.get('/sales/utile').then(r => setUtile(r.data)).catch(() => setUtile(null));
    } else setUtile(null);
  };
  useEffect(() => {
    carica();
    // Solo articoli vendibili: i prodotti a consumo (magazzino) non si vendono
    api.get('/products', { params: { attivi: '1' } }).then(r => setProdotti((r.data || []).filter((p: any) => p.tipo !== 'consumo')));
    api.get('/services/all').then(r => setServizi((r.data || []).filter((s: any) => s.attivo)));
    api.get('/operators').then(r => setOperatori(r.data || [])).catch(() => {});
    // La coda RT si aggiorna da sola: l'agente sul PC preleva ogni ~4 secondi
    const t = setInterval(() => api.get('/printer/jobs').then(r => setJobs(r.data || [])).catch(() => {}), 6000);
    return () => clearInterval(t);
  }, []);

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

  // Selezione in attesa: articolo scansionato O servizio toccato → il pannello
  // mostra prezzo, sconto on/off e %, poi AGGIUNGI conferma la riga.
  const [sel, setSel] = useState<{ tipo: 'prodotto' | 'servizio'; item: any } | null>(null);
  const [selOn, setSelOn] = useState(false);
  const [selPerc, setSelPerc] = useState(10);
  const [selLib, setSelLib] = useState('');           // prezzo manuale per "su consulenza"
  const [selMan, setSelMan] = useState('');           // importo adattato a mano (sovrascrive listino+sconto)
  const [posGruppo, setPosGruppo] = useState('donna'); // macro-categoria parrucchiere
  const [padOpen, setPadOpen] = useState(false);       // tastierino cassa libera
  const [scanOpen, setScanOpen] = useState(false);     // campo ricerca/scansione articolo
  const [prodRes, setProdRes] = useState<any[]>([]);   // risultati ricerca articolo per nome
  const [showStorico, setShowStorico] = useState(false); // storico vendite nascosto dietro il menu
  const [jobs, setJobs] = useState<any[]>([]);           // coda scontrini fiscali RT

  const apriSel = (tipo: 'prodotto' | 'servizio', item: any) => {
    setSel({ tipo, item });
    setSelOn(scGlobale);
    setSelPerc(scGlobale ? scPerc : 10);
    setSelLib('');
    setSelMan('');
  };

  const selListino = sel ? (sel.tipo === 'prodotto' ? sel.item.prezzoCent : Math.round((sel.item.prezzo || 0) * 100)) : 0;
  const selBase = selListino || Math.round(parseFloat(selLib.replace(',', '.')) * 100) || 0;
  const selPrezzo = sel ? Math.round(selBase * (100 - (selOn ? selPerc : 0)) / 100) : 0;
  const selManCent = Math.round(parseFloat((selMan || '').replace(',', '.')) * 100);
  const selFinale = selManCent > 0 ? selManCent : selPrezzo;

  // Lettore barcode: mostra il pannello articolo (prezzo + sconto) prima di aggiungere
  const scansione = async () => {
    // Scanner USB su layout IT: il "-" del barcode arriva come "'" — normalizza
    const code = scan.trim().replace(/['’‘`]/g, '-');
    if (!code) return;
    setScanMsg('');
    try {
      const { data: p } = await api.get(`/products/barcode/${code}`);
      if (p.tipo === 'consumo') { setScanMsg(`"${p.nome}" è un prodotto a consumo del magazzino — non vendibile`); setScan(''); return; }
      setForm(true);
      setPosTab('prodotti');
      apriSel('prodotto', p);
      setScan(''); setProdRes([]);
    } catch {
      // Non è un articolo → prova come codice buono negozio (LUX-BUONO-…)
      try {
        const { data: b } = await api.get(`/sales/buono/${encodeURIComponent(code)}`);
        if (b.attivo && b.residuoCent > 0) {
          setForm(true); setBuonoCod(b.codice); setBuonoInfo(b); setScan('');
          setScanMsg(`🎟 Buono ${b.codice} applicato — copre ${euro(b.residuoCent)}`);
          return;
        }
        setScanMsg(`Buono ${code} esaurito o non attivo`);
      } catch {
        // Forse è il barcode dello scontrino di cortesia (LHX-<n>) → reso/cambio
        if (/^lhx-?\d+$/i.test(code)) {
          try {
            const { data: v } = await api.get(`/sales/cortesia/${encodeURIComponent(code)}`);
            chiedi(() => { setResoV(v); setScan(''); });
          } catch { setScanMsg(`Codice cortesia ${code} non trovato`); }
          return;
        }
        // Ultima possibilità: non è un codice ma un nome → ricerca tra gli articoli
        const q = code.toLowerCase();
        const trov = prodotti.filter((p: any) => p.nome.toLowerCase().includes(q) || (p.codiceBarra || '').toLowerCase() === q);
        if (trov.length) {
          setProdRes(trov); setScan('');
          setScanMsg(`${trov.length} articol${trov.length === 1 ? 'o' : 'i'} trovati — tocca quello giusto`);
        } else setScanMsg(`Codice ${code} non trovato in boutique`);
      }
    }
  };

  const confermaSel = () => {
    if (!sel || selBase <= 0) return;
    const perc = selOn ? selPerc : 0;
    const item = sel.item;
    // stesso articolo già in vendita → +1 quantità invece di riga doppia
    const i = righe.findIndex(r => r.rifId === item._id);
    if (i >= 0) setRighe(righe.map((x, j) => j === i ? { ...x, quantita: x.quantita + 1 } : x));
    else setRighe([...righe, {
      tipo: sel.tipo, rifId: item._id, descrizione: item.nome,
      reparto: sel.tipo === 'prodotto' ? 'abbigliamento' : (item.reparto || 'parrucchiere'),
      quantita: 1, prezzoCent: selFinale, prezzoListino: selManCent > 0 ? selManCent : selBase, scontoPerc: selManCent > 0 ? 0 : perc,
      prezzoAcquistoCent: sel.tipo === 'prodotto' ? (item.prezzoAcquistoCent || 0) : 0,
    }]);
    setScanMsg(`${item.nome} — ${euro(selPrezzo)}`);
    setSel(null);
  };

  // ── Tastierino stile RT (Epson): cifre = importo, X = quantità, Sconto % = %,
  // Rep.1/Sub Totale = batti la riga, Contante = chiudi e incassa, Void/Storno.
  const digLib = (d: string) => {
    if (libMode === 'sconto') { setLibSc(p => Math.min(90, p * 10 + Number(d))); return; }
    setLibPrezzo(p => d === '.' ? (p.includes('.') ? p : p + '.') : (p + d).slice(0, 9));
  };
  const pressX = () => {
    const n = parseInt(libPrezzo, 10);
    if (n > 0) { setLibQty(Math.min(99, n)); setLibPrezzo(''); }
  };
  const voidKey = () => {
    if (libMode === 'sconto') { setLibSc(0); setLibMode('prezzo'); return; }
    if (libPrezzo) setLibPrezzo(p => p.slice(0, -1));
    else if (righe.length) setRighe(righe.slice(0, -1));   // Void senza importo = storna ultima riga
  };
  const resetLib = () => {
    setLibDesc(''); setLibPrezzo(''); setLibQty(1); setLibSc(0); setLibMode('prezzo');
    setLibCli(null); setCliQ(''); setCliRes([]); setLibOp(''); setLibProd(false);
  };
  const aggiungiLibera = () => {
    const base = Math.round(parseFloat(libPrezzo.replace(',', '.')) * 100);
    if (!(base > 0)) return;
    const reparto = posTab === 'servizi' ? 'parrucchiere' : 'abbigliamento';
    const descrizione = libDesc.trim() || (posTab === 'servizi' ? 'Servizio parrucchiere' : 'Voce libera');
    setRighe([...righe, {
      tipo: 'libera', rifId: null, descrizione, reparto,
      quantita: libQty, prezzoCent: Math.round(base * (100 - libSc) / 100),
      prezzoListino: base, scontoPerc: libSc, prezzoAcquistoCent: 0,
      cliente: libCli?._id, clienteNome: libCli ? `${libCli.firstName || ''} ${libCli.lastName || ''}`.trim() : '',
      operatore: libOp, prodottoParrucchiere: posTab === 'servizi' && libProd,
    }]);
    resetLib();
  };
  // Ricerca cliente per la riga libera parrucchiere (facoltativa)
  useEffect(() => {
    if (!padOpen || posTab !== 'servizi' || libCli) { setCliRes([]); return; }
    const q = cliQ.trim();
    if (q.length < 2) { setCliRes([]); return; }
    const t = setTimeout(() => api.get('/clients', { params: { q } })
      .then(r => setCliRes((r.data || []).slice(0, 6))).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [cliQ, padOpen, posTab, libCli]); // eslint-disable-line react-hooks/exhaustive-deps

  // Macro-gruppi parrucchiere: menu principale invece di tante tile sparse
  const GRUPPI = [
    { key: 'donna', label: '👩 DONNA', re: /donna|colore|schiar|trattament|extension|estetic/i },
    { key: 'uomo', label: '👨 UOMO & BARBA', re: /uomo|barba/i },
    { key: 'bambini', label: '🧒 BAMBINI', re: /bambin/i },
    { key: 'offerte', label: '🎁 PACCHETTI OFFERTE', re: /promo|offerta|natale|pacchett/i },
  ];
  const gruppoDi = (s: any) => GRUPPI.find(g => g.re.test(s.categoria || ''))?.key || 'altri';
  const gruppiConServizi = [...GRUPPI, { key: 'altri', label: '➕ ALTRI SERVIZI', re: /$/ }]
    .filter(g => servizi.some(s => gruppoDi(s) === g.key));
  const serviziGruppo = servizi.filter(s => gruppoDi(s) === posGruppo);

  // Sconto % sulla riga: ricalcola il prezzo dal listino
  const setSconto = (i: number, perc: number) => {
    const p = Math.min(90, Math.max(0, perc));
    setRighe(righe.map((x, j) => j === i ? { ...x, scontoPerc: p, prezzoCent: Math.round(x.prezzoListino * (100 - p) / 100) } : x));
  };

  // Modifica diretta delle voci di cassa (passkey): si riflette su listino e sito
  const apriServForm = (s: any | null) => chiedi(() => setServForm(
    s ? { id: s._id, nome: s.nome, categoria: s.categoria || 'Capelli', reparto: s.reparto || 'parrucchiere', durataMinuti: s.durataMinuti || 60, prezzo: s.prezzo, prezzoDa: !!s.prezzoDa }
      : { id: null, nome: '', categoria: 'Capelli', reparto: 'parrucchiere', durataMinuti: 60, prezzo: 0, prezzoDa: false }));
  const salvaServizio = async () => {
    setErr('');
    const body = { nome: (servForm.nome || '').trim(), categoria: servForm.categoria, reparto: servForm.reparto, durataMinuti: Number(servForm.durataMinuti) || 60, prezzo: Number(servForm.prezzo) || 0, prezzoDa: !!servForm.prezzoDa };
    try {
      if (servForm.id) await api.put(`/services/${servForm.id}`, body);
      else await api.post('/services', body);
      setServForm(null);
      api.get('/services/all').then(r => setServizi((r.data || []).filter((s: any) => s.attivo)));
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore salvataggio voce'); }
  };
  const apriProdForm = (p: any) => chiedi(() => setProdForm({ id: p._id, nome: p.nome, prezzo: (p.prezzoCent / 100).toFixed(2), prezzoAcquisto: ((p.prezzoAcquistoCent || 0) / 100).toFixed(2) }));
  const salvaProdotto = async () => {
    setErr('');
    try {
      await api.put(`/products/${prodForm.id}`, {
        nome: (prodForm.nome || '').trim(),
        prezzoCent: Math.round(parseFloat(prodForm.prezzo.replace(',', '.')) * 100),
        prezzoAcquistoCent: Math.round(parseFloat(prodForm.prezzoAcquisto.replace(',', '.')) * 100),
      });
      const id = prodForm.id;
      setProdForm(null);
      const { data: lista } = await api.get('/products', { params: { attivi: '1' } });
      setProdotti((lista || []).filter((p: any) => p.tipo !== 'consumo'));
      if (sel?.tipo === 'prodotto' && sel.item._id === id) setSel({ tipo: 'prodotto', item: (lista || []).find((p: any) => p._id === id) || sel.item });
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore salvataggio articolo'); }
  };
  const categorieServizi = [...new Set(servizi.map((s: any) => s.categoria).filter(Boolean))] as string[];

  const totale = righe.reduce((s, r) => s + r.prezzoCent * r.quantita, 0);
  const ivaTotale = totale - Math.round(totale / 1.22);

  // Buono negozio in pagamento: copre fino al residuo, il resto col metodo scelto
  const [buonoCod, setBuonoCod] = useState('');
  const [buonoInfo, setBuonoInfo] = useState<any | null>(null);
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

  const conferma = async (metOverride?: string) => {
    setErr('');
    // Parrucchiere: l'operatore è OBBLIGATORIO (serve per il report per-operatore)
    if (posTab === 'servizi' && !vendOp)
      return setErr('👩‍💼 Scegli chi ha eseguito la prestazione — l\'operatore è obbligatorio in parrucchiere');
    const righeFin = righe.map(r => ({ ...r, operatore: r.operatore || vendOp }));
    try {
      const { data: v } = await api.post('/sales', { righe: righeFin, metodo: metOverride || metodo, note: nota, codiceBuono: buonoInfo ? buonoCod.trim() : undefined });
      const residuoMsg = v?.buonoResiduoCent > 0 ? ` · sul buono restano ${euro(v.buonoResiduoCent)}` : '';
      if (scontrino && v?._id) {
        try {
          await api.post('/printer/enqueue', { saleId: v._id });
          setMsg(`Vendita n. ${v.numero} — scontrino fiscale in coda alla RT 🧾${residuoMsg}`);
        } catch { setMsg(`Vendita n. ${v.numero} registrata — scontrino NON accodato: verifica il ponte stampante${residuoMsg}`); }
      } else setMsg(`Vendita n. ${v.numero} registrata${residuoMsg}`);
      setRighe([]); setNota(''); setBuonoCod(''); setBuonoInfo(null); setVendOp(''); setForm(false); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore vendita'); }
  };

  // Dopo lo sblocco con passkey ricarica anche il pannello utile
  useEffect(() => { if (elev) carica(); }, [elev]); // eslint-disable-line react-hooks/exhaustive-deps

  // VOID fiscale: la RT stampa l'annullamento totale di uno scontrino emesso.
  // Serve numero scontrino + numero della chiusura Z di quel giorno
  // (salvato da solo sulle stampe nuove, altrimenti lo chiede).
  const annullaRT = (v: any) => chiedi(async () => {
    let docNum = String(v.rifFiscale?.numero || '').trim();
    if (!/^\d+$/.test(docNum)) {
      docNum = (window.prompt(`Annullamento fiscale — il numero dello scontrino non è registrato.\n\nLeggilo sullo SCONTRINO CARTACEO (riga "DOCUMENTO N." in fondo) e scrivilo qui:`, '') || '').trim();
      if (!/^\d+$/.test(docNum)) { setErr('Serve il numero dello scontrino — lo leggi in fondo al cartaceo'); return; }
    }
    let zNum = String(v.rifFiscale?.zNum || '').trim();
    if (!zNum) {
      zNum = (window.prompt(`Annullamento fiscale scontrino n. ${docNum}.\n\nServe il numero della CHIUSURA Z di quel giorno — lo leggi in fondo allo scontrino stesso (riga "Z" / "Rif. Z") o sul rapporto Z:`, '') || '').trim();
      if (!zNum) return;
    }
    if (!window.confirm(`La RT stamperà il VOID dello scontrino n. ${docNum} — annullo TOTALE del documento fiscale.\n\nATTENZIONE: funziona solo se la giornata di quello scontrino NON è ancora stata chiusa (Z). Se era già chiusa, il reso va fatto dal tastierino della RT.\n\nProcedere?`)) return;
    try {
      await api.post('/printer/annullo', { saleId: v._id, zNum, docNum });
      setMsg(`VOID dello scontrino n. ${docNum} in coda — la RT stampa l'annullo fra pochi secondi`);
      ricaricaJobs(); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore annullo fiscale'); }
  });

  const storna = async (v: any) => {
    const motivo = window.prompt(`Motivo storno vendita n. ${v.numero}:`);
    if (motivo === null) return;
    try {
      await api.post(`/sales/${v._id}/storno`, { motivo });
      carica();
      // Storno interno fatto — se lo scontrino fiscale era uscito, offri subito il VOID sulla RT
      if (v.rifFiscale?.numero && v.rifFiscale?.stato === 'emesso')
        annullaRT(v);
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore storno'); }
  };

  // Corregge il metodo di incasso (contanti ↔ pos) prima della chiusura cassa.
  const cambiaMetodo = async (v: any) => {
    const altro = v.metodo === 'contanti' ? 'pos' : 'contanti';
    if (!window.confirm(`Vendita n. ${v.numero}: cambiare il metodo da ${v.metodo} a ${altro}?\nIl movimento di cassa viene corretto di conseguenza. Si può fare solo prima della chiusura del giorno.`)) return;
    try { await api.patch(`/sales/${v._id}/metodo`, { metodo: altro }); carica(); }
    catch (e: any) { setErr(e?.response?.data?.message || 'Errore cambio metodo'); }
  };

  // Reso/cambio di una sola riga: rientra in giacenza e poi si sceglie
  // tra rimborso in cassa, buono spendibile in negozio o cambio articolo.
  // Il cambio usa il credito-buono interno per chiudere la differenza.
  const [resoV, setResoV] = useState<any | null>(null);
  const [resoQ, setResoQ] = useState<Record<number, number>>({});
  const [buonoEmesso, setBuonoEmesso] = useState<any | null>(null);
  const [buonoMail, setBuonoMail] = useState('');
  const [buonoMailInvio, setBuonoMailInvio] = useState(false);
  const [cambio, setCambio] = useState<any | null>(null); // step 2: articoli nuovi da sparare
  const [resoScan, setResoScan] = useState('');       // scansione articolo reso → evidenzia la riga
  const [resoHl, setResoHl] = useState(-1);           // indice riga evidenziata
  const [resoScanMsg, setResoScanMsg] = useState('');
  const chiudiReso = () => { setResoV(null); setResoQ({}); setCambio(null); setResoScan(''); setResoHl(-1); setResoScanMsg(''); };

  // Nella finestra reso la pistola trova la riga venduta: barcode di boutique
  // oppure pezzo di nome — la riga si evidenzia e si scrolla a vista.
  const resoScanGo = async () => {
    const code = resoScan.trim().replace(/['’‘`]/g, '-');
    if (!code || !resoV) return;
    setResoScanMsg('');
    let idx = -1;
    try {
      const { data: p } = await api.get(`/products/barcode/${code}`);
      idx = resoV.righe.findIndex((r: any) => r.rifId === p._id && !r.stornata);
      if (idx < 0) setResoScanMsg(`"${p.nome}" non è in questa vendita`);
    } catch {
      const q = code.toLowerCase();
      idx = resoV.righe.findIndex((r: any) => !r.stornata && String(r.descrizione || '').toLowerCase().includes(q));
      if (idx < 0) setResoScanMsg(`Nessuna riga venduta corrisponde a "${code}"`);
    }
    if (idx >= 0) {
      setResoHl(idx); setResoScan('');
      setResoScanMsg(`→ ${resoV.righe[idx].descrizione} — scegli Rimborso, Buono o Cambio`);
      requestAnimationFrame(() => document.getElementById(`reso-row-${idx}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      setTimeout(() => setResoHl(-1), 6000);
    }
  };

  // Pistola: spari l'articolo reso → trova la vendita che lo contiene →
  // si apre direttamente la finestra reso/cambio (o la lista se è in più vendite)
  const [trovaArt, setTrovaArt] = useState('');
  const [trovaRes, setTrovaRes] = useState<{ prodotto: any; vendite: any[] } | null>(null);
  const trovaVendita = async () => {
    const code = trovaArt.trim().replace(/['’‘`]/g, '-');
    if (!code) return;
    setErr('');
    const apriReso = (v: any) => chiedi(() => { setResoV(v); setTrovaArt(''); setTrovaRes(null); });
    // Codice buono cambio (LUX-BUONO-x) → mostra la scheda buono (residuo, scadenza)
    if (/^lux-buono-/i.test(code)) {
      try {
        const { data } = await api.get(`/sales/buono/${encodeURIComponent(code)}`);
        setBuonoEmesso(data); setTrovaArt(''); setTrovaRes(null); return;
      } catch (e: any) { return setErr(e?.response?.data?.message || 'Buono non trovato'); }
    }
    // Barcode dello scontrino di cortesia (LHX-<n>) → vendita diretta
    if (/^lhx-?\d+$/i.test(code)) {
      try { return apriReso((await api.get(`/sales/cortesia/${encodeURIComponent(code)}`)).data); }
      catch (e: any) { return setErr(e?.response?.data?.message || 'Codice cortesia non trovato'); }
    }
    try {
      const { data } = await api.get(`/sales/cerca-articolo/${encodeURIComponent(code)}`);
      setTrovaRes(data);
      setTrovaArt('');
      if (data.vendite.length === 0) setErr(`"${data.prodotto.nome}" non compare in nessuna vendita attiva`);
      else if (data.vendite.length === 1) chiedi(() => setResoV(data.vendite[0]));
    } catch (e: any) {
      // Codice numerico che non è un articolo: forse è il numero della vendita
      if (/^\d{1,6}$/.test(code)) {
        try { return apriReso((await api.get(`/sales/cortesia/${code}`)).data); } catch { /* non è nemmeno una vendita */ }
      }
      setTrovaRes(null); setErr(e?.response?.data?.message || 'Errore ricerca');
    }
  };
  // Scontrino di cortesia (non fiscale) per il cambio: ANTEPRIMA prima della stampa
  const [cortV, setCortV] = useState<any | null>(null);
  const cortBc = useRef<SVGSVGElement | null>(null);
  useEffect(() => {
    if (cortV && cortBc.current) {
      try { JsBarcode(cortBc.current, `LHX-${cortV.numero}`, { format: 'CODE128', height: 44, width: 1.6, fontSize: 14, margin: 4 }); }
      catch { /* barcode di sola anteprima */ }
    }
  }, [cortV]);
  // Elenco buoni emessi (passkey) + stampa del buono sulla RT come doc non fiscale
  const [showBuoni, setShowBuoni] = useState(false);
  const [buoni, setBuoni] = useState<any[]>([]);
  const caricaBuoni = () => api.get('/sales/buoni').then(r => setBuoni(r.data || [])).catch(() => setBuoni([]));
  const apriBuoni = () => { setShowBuoni(true); caricaBuoni(); };
  const stampaBuonoRT = async (codice: string) => {
    try {
      await api.post('/printer/buono', { codice });
      setMsg(`Buono ${codice} in coda alla RT — esce come documento NON fiscale col barcode`);
      ricaricaJobs();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore stampa buono'); }
  };
  const confermaCortesia = async () => {
    if (!cortV) return;
    try {
      await api.post('/printer/cortesia', { saleId: cortV._id });
      setMsg(`Cortesia LHX-${cortV.numero} in coda — esce dalla RT entro pochi secondi (ponte aperto sul PC)`);
      setCortV(null);
      ricaricaJobs();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore cortesia'); }
  };
  const stornaRiga = async (v: any, i: number, r: any, modalita: 'cassa' | 'buono' | 'cambio') => {
    const q = Math.min(Math.max(1, resoQ[i] || r.quantita), r.quantita);
    const motivo = window.prompt(`Reso ${q}× ${r.descrizione} da vendita n. ${v.numero} — motivo (es. cambio taglia):`);
    if (motivo === null) return;
    try {
      const { data } = await api.post(`/sales/${v._id}/storno-riga`, { indice: i, quantita: q, motivo, modalita: modalita === 'cambio' ? 'buono' : modalita });
      if (modalita === 'cambio') {
        setResoV(data.sale || v);
        setCambio({ buono: data.buono, righe: [], scan: '', scanMsg: '', metodo: 'contanti' });
      } else {
        if (data?.buono) setBuonoEmesso(data.buono);
        chiudiReso();
      }
      carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore reso'); }
  };

  // Cambio: sparo del nuovo articolo che prende il posto del reso —
  // barcode esatto oppure ricerca per nome con lista risultati da toccare
  const addCambioRiga = (p: any) => {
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
      if (p.tipo === 'consumo') { setCambio({ ...cambio, scanMsg: `"${p.nome}" è a consumo — non si può dare in cambio` }); return; }
      addCambioRiga(p);
    } catch {
      const q = code.toLowerCase();
      const trov = prodotti.filter((p: any) => p.nome.toLowerCase().includes(q) || (p.codiceBarra || '').toLowerCase() === q);
      if (trov.length) setCambio({ ...cambio, cercaRes: trov, scanMsg: `${trov.length} articol${trov.length === 1 ? 'o' : 'i'} trovati — tocca quello giusto` });
      else setCambio({ ...cambio, cercaRes: [], scanMsg: `Codice ${code} non trovato in boutique` });
    }
  };
  const cambioTot = cambio?.righe.reduce((s: number, r: any) => s + r.prezzoCent * r.quantita, 0) || 0;
  const cambioDiff = cambioTot - (cambio?.buono?.residuoCent || 0);
  const confermaCambio = async () => {
    if (!cambio?.righe.length) return;
    setErr('');
    try {
      const { data: v } = await api.post('/sales', {
        righe: cambio.righe, metodo: cambio.metodo,
        codiceBuono: cambio.buono.codice,
        note: `Cambio su reso vendita n. ${resoV?.numero || ''}`,
      });
      if (scontrino && v?._id) { try { await api.post('/printer/enqueue', { saleId: v._id }); } catch { /* coda RT opzionale */ } }
      const resto = v?.buonoResiduoCent > 0 ? ` — restano ${euro(v.buonoResiduoCent)} sul buono ${cambio.buono.codice}` : '';
      setMsg(`Cambio registrato — vendita n. ${v.numero}${resto}`);
      chiudiReso(); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore cambio'); }
  };

  // Tasto "Contante" del tastierino = chiudi la vendita incassando in contanti
  const pagaContante = () => { if (righe.length) conferma('contanti'); };

  // Pannello cassa libera con tastierino in stile tastierino Epson RT:
  // stesse cifre/funzioni usate sul registratore per battere lo scontrino.
  const renderPad = () => {
    const parr = posTab === 'servizi';
    return (
      <div className="mb" style={{ background: '#262b20', border: '1px solid #3c4434', borderRadius: 14, padding: 14, maxWidth: 400, color: '#e8e4d8' }}>
        <input placeholder={parr ? 'Di cosa si tratta? (es. piega extra, acconto…)' : 'Cosa è? (es. accessorio, acconto…)'}
          value={libDesc} onChange={e => setLibDesc(e.target.value)} style={{ width: '100%', marginBottom: 8 }} />
        {parr && <>
          <div style={{ position: 'relative', marginBottom: 8 }}>
            {libCli
              ? <div className="row" style={{ gap: 6, margin: '4px 0' }}><span className="tag">👤 {libCli.firstName} {libCli.lastName}</span>
                  <button className="linkbtn" style={{ color: '#e8e4d8' }} onClick={() => setLibCli(null)}>✕ togli</button></div>
              : <input placeholder="👤 Cliente (facoltativo) — nome o telefono" value={cliQ}
                  onChange={e => setCliQ(e.target.value)} style={{ width: '100%' }} />}
            {cliRes.length > 0 && !libCli && (
              <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#fff', border: '1px solid #d8d2c4', borderRadius: 8, zIndex: 5, maxHeight: 190, overflow: 'auto', color: '#294935' }}>
                {cliRes.map(c => (
                  <button key={c._id} type="button" onClick={() => { setLibCli(c); setCliQ(''); setCliRes([]); }}
                    style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', background: 'none', border: 0, borderBottom: '1px solid #edf1eb' }}>
                    {c.firstName} {c.lastName} <small className="muted">{c.phone || ''}</small>
                  </button>
                ))}
              </div>)}
          </div>
          <div className="row" style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
            <select value={libOp} onChange={e => setLibOp(e.target.value)} style={{ flex: 1, minWidth: 160 }}>
              <option value="">👩‍💼 Chi l'ha eseguito? (facoltativo)</option>
              {operatori.filter((o: any) => !(o.permessi || []).includes('master')).map((o: any) => <option key={o._id} value={o.nome}>{o.nome}</option>)}
            </select>
            <label className="checkrow" style={{ color: '#e8e4d8' }}>
              <input type="checkbox" checked={libProd} onChange={e => setLibProd(e.target.checked)} /> È un prodotto
            </label>
          </div>
        </>}
        <div style={{ fontSize: '1.7rem', fontWeight: 700, textAlign: 'right', background: '#10140e', color: '#d6f0c2', fontFamily: 'monospace', borderRadius: 8, padding: '6px 12px', marginBottom: 10 }}>
          {libQty > 1 ? `${libQty} × ` : ''}€ {libPrezzo || '0'}{libSc > 0 ? `  −${libSc}%` : ''}
        </div>
        <div className="rt-pad">
          <button className="rt-f dim" disabled>TG</button>
          <button className="rt-f" onClick={() => setPadOpen(false)}>Chiave</button>
          <button className="rt-f" onClick={() => setRighe(righe.slice(0, -1))}>Storno</button>
          <button className="rt-f neg" onClick={() => { if (!righe.length || window.confirm('Annullare TUTTO lo scontrino in preparazione?')) setRighe([]); }}>All Void</button>
          <button className="rt-f" onClick={() => { setLibPrezzo(''); setLibSc(0); setLibQty(1); setLibMode('prezzo'); }}>CL<br />Clear</button>
          <button className="rt-f" onClick={pressX}>X</button>
          <button className={`rt-f ${libMode === 'sconto' ? 'on' : ''}`} onClick={() => setLibMode(m => m === 'sconto' ? 'prezzo' : 'sconto')}>Sconto %</button>
          <button className="rt-f" onClick={voidKey}>Void</button>
          {['7', '8', '9'].map(d => <button key={d} className="rt-n" onClick={() => digLib(d)}>{d}</button>)}
          <button className="rt-f" onClick={aggiungiLibera}>Rep.1</button>
          {['4', '5', '6'].map(d => <button key={d} className="rt-n" onClick={() => digLib(d)}>{d}</button>)}
          <button className="rt-f" onClick={() => libPrezzo ? aggiungiLibera() : setMsg(`Subtotale scontrino: ${euro(totale)}`)}>Sub<br />Totale</button>
          {['1', '2', '3'].map(d => <button key={d} className="rt-n" onClick={() => digLib(d)}>{d}</button>)}
          <button className="rt-f rt-cont" onClick={pagaContante} disabled={!righe.length}>Contante</button>
          <button className="rt-n" onClick={() => digLib('0')}>0</button>
          <button className="rt-n" onClick={() => digLib('00')}>000</button>
          <button className="rt-n" onClick={() => digLib('.')}>,</button>
        </div>
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          <button className="btn" style={{ flex: 1 }} onClick={aggiungiLibera} disabled={!libPrezzo.trim()}>➕ AGGIUNGI RIGA</button>
          <button className="linkbtn" style={{ color: '#e8e4d8' }} onClick={() => setPadOpen(false)}>Chiudi</button>
        </div>
      </div>
    );
  };

  const rifFiscale = async (v: any) => {
    const numero = window.prompt('Numero documento fiscale (RT) emesso:');
    if (numero === null) return;
    await api.patch(`/sales/${v._id}/fiscale`, { numero, data: new Date().toISOString().slice(0, 10), stato: 'emesso' });
    carica();
  };
  // Scontrino battuto a mano sul tastierino: segna la vendita come fiscale
  // senza chiedere il numero — sparisce da "da battere" e niente più avvisi
  const battutoMano = async (v: any) => {
    await api.patch(`/sales/${v._id}/fiscale`, { stato: 'manuale', data: new Date().toISOString().slice(0, 10) });
    carica();
  };

  // Filtro storico: nasconde le vendite "non battute" o mostra solo quelle.
  // "Da battere" ha una finestra PROPRIA di 30 minuti (più stretta dello
  // sblocco passkey da 2h): scaduta, la voce si richiude da sola.
  const [fFisc, setFFisc] = useState<'tutte' | 'emesse' | 'pendenti'>('tutte');
  const fiscOk = (v: any) => !!v.rifFiscale?.numero || v.rifFiscale?.stato === 'manuale';
  const dabValid = () => Date.now() - Number(localStorage.getItem('lux_dab_ts') || 0) < 30 * 60 * 1000;
  // lux_dab_lock=1: chiuso a mano con la ✕ → anche con passkey attiva serve il PIN
  const dabLocked = () => localStorage.getItem('lux_dab_lock') === '1';
  const [dabTick, setDabTick] = useState(0); // ri-render ogni 15s → scade in diretta
  useEffect(() => { const t = setInterval(() => setDabTick(Date.now()), 15000); return () => clearInterval(t); }, []);
  const dabOk = dabTick >= 0 && dabValid() && !dabLocked();
  const apriDab = () => {
    localStorage.setItem('lux_dab_ts', String(Date.now()));
    localStorage.removeItem('lux_dab_lock');
    setDabTick(Date.now()); setFFisc('pendenti');
  };
  const chiudiDab = () => {
    localStorage.removeItem('lux_dab_ts');
    localStorage.setItem('lux_dab_lock', '1');
    setDabTick(Date.now());
    if (fFisc === 'pendenti') setFFisc('tutte');
  };
  const fFiscEff = !dabOk && fFisc === 'pendenti' ? 'tutte' : fFisc;
  // Lucchetto chiuso (dabOk=false): lo storico nasconde le vendite non battute —
  // si vedono solo scontrini emessi/annotati a mano. PIN (30 min) → storico completo.
  // "Da battere" = senza documento e non archiviata "solo registro" (senza_fiscale)
  const pendente = (v: any) => !fiscOk(v) && !v.stornata && v.rifFiscale?.stato !== 'senza_fiscale';
  const venditeFiltrate = vendite.filter((v: any) =>
      !dabOk ? fiscOk(v) || v.stornata
      : fFiscEff === 'tutte' ? true
      : fFiscEff === 'emesse' ? fiscOk(v) || v.stornata
      : pendente(v));
  const nPendenti = vendite.filter(pendente).length;

  // Coda scontrini RT: ultimo job della vendita (coda / inviato / errore / annullato)
  const jobDi = (v: any) => jobs.find((j: any) => String(j.sale) === String(v._id));
  const ricaricaJobs = () => api.get('/printer/jobs').then(r => setJobs(r.data || [])).catch(() => {});
  const stampaOra = async (j: any) => {
    try {
      await api.post(`/printer/${j._id}/stampa`);
      setMsg(`Scontrino vendita n. ${j.numeroVendita} rimesso in coda — la RT stampa entro pochi secondi (ponte aperto sul PC)`);
      ricaricaJobs();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore'); }
  };
  const togliCoda = async (j: any) => {
    if (!window.confirm(`Togliere dalla coda lo scontrino della vendita n. ${j.numeroVendita}?\nPoi lo battete a mano sul tastierino della RT e annotate il numero con "annota RT".`)) return;
    try {
      await api.post(`/printer/${j._id}/annulla`);
      setMsg('Scontrino tolto dalla coda — battelo sul tastierino della RT e poi usa "annota RT" sulla vendita');
      ricaricaJobs();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore'); }
  };
  const codaJobs = (jobs || []).filter((j: any) => ['coda', 'inviato'].includes(j.stato));
  // Svuota la coda in un colpo solo: cancella TUTTI gli scontrini in attesa
  const svuotaCoda = () => chiedi(async () => {
    if (!codaJobs.length) return setMsg('La coda RT è già vuota');
    if (!window.confirm(`Annullare TUTTI i ${codaJobs.length} scontrini in coda? Nessuno verrà stampato.`)) return;
    try {
      const { data } = await api.post('/printer/svuota');
      setMsg(`Coda svuotata: ${data.annullati} scontrini annullati — niente partirà più in stampa`);
      ricaricaJobs();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore'); }
  });

  return (
    <div className="fade-in">
      <div className="row between mb">
        <h3>Vendite e promemoria interni</h3>
        <div className="row">
          {elev
            ? (utile && <button className="btn alt sm" onClick={apriUtile}>Utile articoli: {euro(utile.utileCent)}</button>)
            : <button className="btn alt sm" onClick={() => chiedi(() => { setShowUtile(true); caricaUtileRep(); })}>🔒 Utile</button>}
          {elev
            ? <button className="btn alt" onClick={apriBuoni}>🎟 Buoni cambio</button>
            : <button className="btn alt" onClick={() => chiedi(apriBuoni)}>🔒 Buoni</button>}
          {codaJobs.length > 0 &&
            <button className="pbtn red" style={{ padding: '9px 13px', fontSize: '13px' }} onClick={svuotaCoda}
              title="Annulla TUTTI gli scontrini in attesa — nessuno verrà stampato">🧹 Svuota coda ({codaJobs.length})</button>}
          <button className="btn alt" onClick={() => setShowStorico(v => !v)}>{showStorico ? '▾ Chiudi storico' : '☰ Storico vendite'}</button>
          <button className="btn" onClick={() => setForm(v => !v)}>＋ Nuova vendita</button>
        </div>
      </div>
      <p className="muted small">I promemoria sono documenti interni <b>NON FISCALI</b>: il documento fiscale va emesso sul registratore telematico e il riferimento va annotato sulla vendita.</p>
      {/* Pistola: trova la vendita dall'articolo e apri il reso/cambio */}
      <div className="row mb wrap" style={{ gap: 8, alignItems: 'center' }}>
        <span style={{ fontSize: '1.3rem' }}>🔫</span>
        <input value={trovaArt} onChange={e => setTrovaArt(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') trovaVendita(); }}
          name={`scan-${Date.now()}`} type="text" autoComplete="new-password" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          readOnly
          onFocus={e => { e.currentTarget.removeAttribute('readOnly'); }}
          placeholder="Spara qui: articolo, codice buono LUX-BUONO o scontrino cortesia LHX + Invio"
          style={{ flex: 1, minWidth: 240, fontSize: '1.1rem', padding: '11px 13px', borderRadius: 10, border: '1.5px solid var(--line)' }} />
        <button className="btn alt" onClick={trovaVendita}>Vai al reso</button>
      </div>
      {trovaRes && trovaRes.vendite.length > 1 && (
        <div className="mPanel" style={{ marginBottom: 14 }}>
          <b>«{trovaRes.prodotto.nome}» è in {trovaRes.vendite.length} vendite</b>
          <span className="muted small"> — scegli quella del cliente:</span>
          {trovaRes.vendite.map((v: any) => (
            <div key={v._id} className="row between wrap" style={{ gap: 8, padding: '9px 0', borderTop: '1px solid var(--line)' }}>
              <div>
                <b>n. {v.numero}</b> <span className="muted small">{new Date(v.createdAt).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                <div className="muted small">{(v.righe || []).map((r: any) => `${r.quantita}× ${r.descrizione}`).join(' · ')}</div>
              </div>
              <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                <b>{euro(v.totaleCent)}</b>
                <button className="btn sm" onClick={() => chiedi(() => setResoV(v))}>⇄ reso/cambio</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {err && <div className="err mb">{err}</div>}
      {msg && <div className="mb" style={{ background: '#eef7e9', border: '1px solid #bcd9a8', borderRadius: 8, padding: '10px 14px' }}>{msg}</div>}

      {/* Solo l'ultima operazione resta a vista; il resto è nel menu Storico */}
      {vendite.length > 0 && (
        <div className="mPanel" style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ flex: 1 }}>
            <b>Ultima operazione — vendita n. {vendite[0].numero}</b>
            <div className="muted small">
              {new Date(vendite[0].createdAt).toLocaleDateString('it-IT')} {new Date(vendite[0].createdAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}
              {' · '}{vendite[0].righe.map((r: any) => `${r.quantita}× ${r.descrizione}`).join(', ')}
              {' · '}{vendite[0].metodo}
              {' · '}{vendite[0].stornata ? 'stornata' : vendite[0].rifFiscale?.numero ? `RT ${vendite[0].rifFiscale.numero}`
                : vendite[0].rifFiscale?.stato === 'manuale' ? '⌨ a mano'
                : vendite[0].rifFiscale?.stato === 'senza_fiscale' ? 'senza scontrino'
                : (() => { const j = jobDi(vendite[0]);
                    return !j ? 'RT da annotare'
                      : j.stato === 'annullato' ? 'RT tolto dalla coda — da battere a mano'
                      : j.stato === 'errore' ? '⚠ RT in errore — vedi storico'
                      : '⏳ scontrino in coda alla RT'; })()}
            </div>
          </div>
          <b style={{ fontSize: '1.3rem' }}>{euro(vendite[0].totaleCent)}</b>
        </div>
      )}

      {showUtile && (
        <div className="mPanel">
          <h3>Utile sugli articoli venduti (vendite + ordini sito)</h3>
          <div className="pos-tabs" style={{ marginBottom: 10 }}>
            {([['oggi', '📅 Oggi'], ['settimana', '🗓 Questa settimana'], ['mese', '📆 Questo mese'], ['storico', '📚 Tutto lo storico'], ['custom', '🔎 Periodo a scelta']]).map(([k, l]) => (
              <button key={k} className={utilePer === k ? 'on' : ''}
                onClick={() => { setUtilePer(k); caricaUtileRep(k); }}>{l}</button>
            ))}
            {utilePer === 'custom' && (
              <>
                <input type="date" value={utileDa} onChange={e => setUtileDa(e.target.value)} />
                <input type="date" value={utileA} onChange={e => setUtileA(e.target.value)} />
                <button className="btn sm" onClick={() => caricaUtileRep('custom')}>Applica</button>
              </>
            )}
          </div>
          <p className="muted small">Margine = prezzo vendita − prezzo acquisto, sulle quantità vendute. Servizi esclusi (nessun costo registrato); resi già tolti.</p>
          {!utileRep && <p className="muted">Caricamento…</p>}
          {utileRep && (
            <>
              <div className="row mb wrap" style={{ gap: 8 }}>
                <span className="tag">Pezzi venduti: <b>{utileRep.articoli.reduce((s: number, a: any) => s + a.quantita, 0)}</b></span>
                <span className="tag">Ricavo: <b>{euro(utileRep.ricavoCent)}</b></span>
                <span className="tag" style={{ background: 'rgba(90,130,60,.15)', borderColor: 'rgba(90,130,60,.4)' }}>Utile: <b>{euro(utileRep.utileCent)}</b></span>
                <span className="tag">Margine: <b>{utileRep.ricavoCent ? Math.round(utileRep.utileCent / utileRep.ricavoCent * 100) : 0}%</b></span>
              </div>
              {utileRep.articoli.length === 0 && <p className="muted">Nessun articolo venduto in questo periodo.</p>}
              {utileRep.articoli.length > 0 && (
                <table className="tbl">
                  <thead><tr><th>Articolo</th><th className="r">Qtà venduta</th><th className="r">Ricavo</th><th className="r">Utile</th><th className="r">Utile/pezzo</th></tr></thead>
                  <tbody>
                    {utileRep.articoli.map((a: any) => (
                      <tr key={a.descrizione}>
                        <td>{a.descrizione}</td><td className="r">{a.quantita}</td>
                        <td className="r">{euro(a.ricavoCent)}</td><td className="r"><b>{euro(a.utileCent)}</b></td>
                        <td className="r muted small">{a.quantita ? euro(Math.round(a.utileCent / a.quantita)) : '—'}</td>
                      </tr>
                    ))}
                    <tr><td><b>Totale</b></td><td className="r">{utileRep.articoli.reduce((s: number, a: any) => s + a.quantita, 0)}</td>
                      <td className="r"><b>{euro(utileRep.ricavoCent)}</b></td><td className="r"><b>{euro(utileRep.utileCent)}</b></td><td /></tr>
                  </tbody>
                </table>
              )}
            </>
          )}
        </div>
      )}

      {form && (
        <div className="mPanel">
          <h3>Nuova vendita</h3>
          {/* Cassa touchscreen: tocco → pannello prezzo/sconto → in scontrino → paga → RT */}
          <div className="pos-tabs">
            <button className={posTab === 'servizi' ? 'on' : ''} onClick={() => setPosTab('servizi')}>💇 Parrucchiere</button>
            <button className={posTab === 'prodotti' ? 'on' : ''} onClick={() => setPosTab('prodotti')}>🛍 Boutique</button>
          </div>
          <div className="row mb" style={{ gap: 8 }}>
            <label className="checkrow"><input type="checkbox" checked={scGlobale} onChange={e => applicaSconto(e.target.checked)} /> <b>Sconto su tutto</b></label>
            <input type="number" min={0} max={90} value={scPerc} onChange={e => cambiaPerc(Number(e.target.value) || 0)} style={{ width: 64, textAlign: 'right' }} disabled={!scGlobale} /> <span className="muted">%</span>
          </div>

          {posTab === 'servizi' && (
            <>
              {/* Menu principale: solo le 4-5 categorie, poi le voci del gruppo */}
              <div className="pos-tabs">
                {gruppiConServizi.map(g => (
                  <button key={g.key} className={posGruppo === g.key ? 'on' : ''} onClick={() => setPosGruppo(g.key)}>{g.label}</button>
                ))}
                <button className={editVoci ? 'on' : ''} style={{ flex: '0 0 auto' }} title="Modifica/aggiungi voci (passkey)"
                  onClick={() => setEditVoci(v => !v)}>✏️</button>
              </div>
              <div className="pos-scroll"><div className="pos-grid">
                {serviziGruppo.map((s: any) => (
                  <button key={s._id} className="pos-tile" onClick={() => editVoci ? apriServForm(s) : apriSel('servizio', s)}
                    style={editVoci ? { borderColor: '#a02868', borderStyle: 'dashed' } : undefined}>
                    <b>{s.nome}</b>
                    <span>{s.prezzo > 0 ? `${s.prezzoDa ? 'da ' : ''}€ ${Number(s.prezzo).toFixed(2)}` : 'su consulenza'}</span>
                    {editVoci && <small style={{ color: '#a02868', fontSize: 10 }}>✏️ modifica</small>}
                  </button>
                ))}
                {editVoci && (
                  <button className="pos-tile" style={{ borderColor: '#2c5e46', borderStyle: 'dashed', background: '#f2f7ee' }}
                    onClick={() => apriServForm(null)}>
                    <b>＋ Nuova voce</b>
                    <span>servizio</span>
                  </button>
                )}
              </div></div>
              {!padOpen && <button className="btn alt" style={{ marginBottom: 10 }} onClick={() => setPadOpen(true)}>⌨ CASSA LIBERA — tastierino RT</button>}
              {padOpen && renderPad()}
            </>
          )}

          {posTab === 'prodotti' && (
            <>
              {!scanOpen && <button className="btn alt" style={{ marginBottom: 10 }} onClick={() => setScanOpen(true)}>🔫 SCANSIONA / CERCA ARTICOLO</button>}
              {scanOpen && (
                <>
                <div className="row mb wrap" style={{ gap: 10, alignItems: 'center' }}>
                  <input placeholder="Spara il codice o scrivi il nome + Invio" value={scan}
                    onChange={e => { setScan(e.target.value); if (prodRes.length) setProdRes([]); }}
                    onKeyDown={e => e.key === 'Enter' && scansione()}
                    autoFocus style={{ flex: 1, minWidth: 260, fontSize: '1.3rem', padding: '14px 16px', borderRadius: 12 }} />
                  <button className="btn" style={{ fontSize: '1.15rem', padding: '14px 24px', borderRadius: 12 }} onClick={scansione} disabled={!scan.trim()}>Cerca articolo</button>
                  <button className="linkbtn" style={{ fontSize: '1.1rem' }} onClick={() => { setScanOpen(false); setScan(''); setProdRes([]); }}>Chiudi</button>
                  {scanMsg && <span className="muted small">{scanMsg}</span>}
                </div>
                {prodRes.length > 0 && (
                  <div className="mb" style={{ border: '1px solid var(--line)', borderRadius: 12, overflow: 'hidden', maxWidth: 640 }}>
                    {prodRes.map((p: any) => (
                      <div key={p._id} className="row between" style={{ padding: '11px 16px', borderBottom: '1px solid var(--line)', cursor: 'pointer' }}
                        onClick={() => { apriSel('prodotto', p); setProdRes([]); }}>
                        <div><b>{p.nome}</b>
                          <div className="muted small">{p.codiceBarra || 'senza codice'} · disp. {p.giacenza}{p.giacenza <= 0 ? ' ⚠' : ''}</div></div>
                        <b>{euro(p.prezzoCent)}</b>
                      </div>
                    ))}
                  </div>
                )}
                </>
              )}
              {!padOpen && <button className="btn alt" style={{ marginBottom: 10 }} onClick={() => setPadOpen(true)}>⌨ CASSA LIBERA — tastierino RT</button>}
              {padOpen && renderPad()}
            </>
          )}

          {/* Voce selezionata: prezzo, sconto on/off e % prima di aggiungere */}
          {sel && (
            <div className="row mb wrap" style={{ gap: 12, alignItems: 'center', background: 'rgba(120,80,200,.10)', border: '1px solid rgba(120,80,200,.35)', borderRadius: 12, padding: '10px 14px' }}>
              <div style={{ flex: 2, minWidth: 180 }}>
                <b style={{ fontSize: '1.1rem' }}>{sel.item.nome}</b>
                {sel.tipo === 'prodotto' && <button className="linkbtn" onClick={() => apriProdForm(sel.item)} title="Modifica articolo (passkey)">✏️</button>}
                {sel.tipo === 'servizio' && <button className="linkbtn" onClick={() => apriServForm(sel.item)} title="Modifica voce (passkey)">✏️</button>}
                <div className="muted small">
                  {selListino > 0 ? `listino ${sel.item.prezzoDa ? 'da ' : ''}${euro(selListino)}` : 'prezzo da definire'}
                  {sel.tipo === 'prodotto' && ` · disp. ${sel.item.giacenza}`}
                </div>
              </div>
              {selListino <= 0 && (
                <span className="row" style={{ gap: 6 }}>
                  <input placeholder="Importo €" inputMode="decimal" value={selLib}
                    onChange={e => setSelLib(e.target.value)} style={{ width: 110 }} />
                </span>
              )}
              <label className="checkrow" style={{ fontSize: '1.05rem' }}>
                <input type="checkbox" checked={selOn} onChange={e => setSelOn(e.target.checked)} /> <b>Sconto</b>
              </label>
              <span className="row" style={{ gap: 6 }}>
                <input type="number" min={0} max={90} value={selPerc} disabled={!selOn}
                  onChange={e => setSelPerc(Math.min(90, Math.max(0, Number(e.target.value) || 0)))}
                  style={{ width: 64, textAlign: 'right' }} /> <b>%</b>
              </span>
              <span className="row" style={{ gap: 4 }} title="Prezzo adattato a mano: se lo scrivi, vince su listino e sconto">
                <b>€</b>
                <input placeholder={euro(selPrezzo).replace('€ ', '')} inputMode="decimal" value={selMan}
                  onChange={e => setSelMan(e.target.value)}
                  style={{ width: 88, textAlign: 'right', border: selMan ? '2px solid #6f1146' : undefined, fontWeight: selMan ? 700 : 400 }} />
                {selMan && <button className="linkbtn" onClick={() => setSelMan('')} title="Torna al prezzo calcolato">✕</button>}
              </span>
              <button className="btn paga" style={{ fontSize: '1.1rem', padding: '10px 22px' }} onClick={confermaSel} disabled={selBase <= 0 && selManCent <= 0}>
                ➕ AGGIUNGI · {selManCent > 0
                  ? <><s style={{ opacity: .7 }}>{euro(selPrezzo)}</s> {euro(selFinale)}</>
                  : selOn && selPerc > 0 ? <><s style={{ opacity: .7 }}>{euro(selBase)}</s> {euro(selPrezzo)}</> : euro(selPrezzo)}
              </button>
              <button className="linkbtn" style={{ fontSize: '1.2rem' }} onClick={() => setSel(null)} title="Annulla">✕</button>
            </div>
          )}
          {righe.length > 0 && (
            <>
              <table className="tbl mt">
                <thead><tr><th>Voce</th><th>Reparto</th><th className="r">Qtà</th><th className="r">Sc. %</th><th className="r">Prezzo</th><th className="r">Totale</th><th /></tr></thead>
                <tbody>{righe.map((r, i) => (
                  <tr key={i}><td>{r.descrizione}{r.prodottoParrucchiere ? ' 📦' : ''}
                    {(r.operatore || r.clienteNome) && <small className="muted" style={{ display: 'block' }}>{[r.operatore && `op. ${r.operatore}`, r.clienteNome].filter(Boolean).join(' · ')}</small>}</td>
                    <td>{r.reparto}</td>
                    <td className="r"><input type="number" min={1} style={{ width: 60, textAlign: 'right' }} value={r.quantita}
                      onChange={e => { const q = Math.max(1, Number(e.target.value)); setRighe(righe.map((x, j) => j === i ? { ...x, quantita: q } : x)); }} /></td>
                    <td className="r"><input type="number" min={0} max={90} style={{ width: 56, textAlign: 'right' }} value={r.scontoPerc || ''} placeholder="0"
                      onChange={e => setSconto(i, Number(e.target.value) || 0)} /></td>
                    <td className="r" title="Modificabile: scrivi il prezzo e clicca fuori per adattarlo">
                      {r.scontoPerc > 0 && <s className="muted" style={{ marginRight: 4 }}>{euro(r.prezzoListino)}</s>}
                      <input key={r.prezzoCent} defaultValue={(r.prezzoCent / 100).toFixed(2)} inputMode="decimal"
                        style={{ width: 74, textAlign: 'right' }}
                        onBlur={e => {
                          const v = Math.round(parseFloat(e.target.value.replace(',', '.')) * 100);
                          if (v > 0 && v !== r.prezzoCent) setRighe(righe.map((x, j) => j === i ? { ...x, prezzoCent: v, scontoPerc: 0 } : x));
                        }} />
                    </td>
                    <td className="r">{euro(r.prezzoCent * r.quantita)}</td>
                    <td><button className="linkbtn" onClick={() => setRighe(righe.filter((_, j) => j !== i))}>✕</button></td>
                  </tr>
                ))}</tbody>
              </table>
              <div className="row between mt wrap">
                <div className="row">
                  {posTab === 'servizi' && (
                    <select value={vendOp} onChange={e => setVendOp(e.target.value)}
                      style={!vendOp ? { borderColor: '#c0392b', outline: '2px solid #c0392b66' } : undefined}
                      title="Obbligatorio: chi ha eseguito la prestazione (va nel report operatori)">
                      <option value="">👩‍💼 Operatore *</option>
                      {operatori.filter((o: any) => !(o.permessi || []).includes('master')).map((o: any) => <option key={o._id} value={o.nome}>{o.nome}</option>)}
                    </select>
                  )}
                  <select value={metodo} onChange={e => setMetodo(e.target.value)}>{METODI.map(m => <option key={m}>{m}</option>)}</select>
                  <input placeholder="🎟 Codice buono (LUX-…)" style={{ width: 190 }} value={buonoCod}
                    onChange={e => { setBuonoCod(e.target.value.toUpperCase()); setBuonoInfo(null); }}
                    onKeyDown={e => { if (e.key === 'Enter' && buonoCod.trim()) verificaBuono(); }} />
                  {buonoCod.trim() && !buonoInfo && <button className="btn alt sm" onClick={verificaBuono}>Applica buono</button>}
                  {buonoInfo && <button className="linkbtn" onClick={() => { setBuonoCod(''); setBuonoInfo(null); }}>✕ togli buono</button>}
                  <input placeholder="Nota" value={nota} onChange={e => setNota(e.target.value)} />
                </div>
                <div className="row"><span className="muted small">di cui IVA {euro(ivaTotale)}</span>
                  <label className="checkrow"><input type="checkbox" checked={scontrino} onChange={e => setScontrino(e.target.checked)} /> 🧾 Scontrino fiscale RT</label>
                  {buonoInfo
                    ? <><b style={{ fontSize: 20 }}>Totale {euro(totale)}</b>
                        <span className="tag">🎟 −{euro(buonoCopre)} da buono</span>
                        <b style={{ fontSize: 20 }}>{daIncassare > 0 ? `Da incassare ${euro(daIncassare)}` : 'Coperto dal buono ✓'}</b></>
                    : <b style={{ fontSize: 20 }}>Totale {euro(totale)}</b>}
                  <button className="btn paga" onClick={() => conferma()}>💶 PAGA · Incassa e registra</button></div>
              </div>
            </>
          )}
        </div>
      )}

      {showStorico && <>
      <div className="row wrap mb" style={{ gap: 6, alignItems: 'center' }}>
        <span className="muted small">Scontrino fiscale:</span>
        {([['tutte', 'Tutte'], ['emesse', '✅ battute / a mano']] as const).map(([k, lbl]) => (
          <button key={k} className={`pbtn ${fFisc === k ? 'blue' : 'grey'}`} onClick={() => setFFisc(k)}>{lbl}</button>
        ))}
        {dabOk
          ? <>
              <button className={`pbtn ${fFisc === 'pendenti' ? 'blue' : 'grey'}`} onClick={() => setFFisc('pendenti')}>⏳ da battere{nPendenti ? ` (${nPendenti})` : ''}</button>
              <button className="pbtn red sm" onClick={chiudiDab}>✕</button>
            </>
          : <>
              <button className="pbtn grey sm" onClick={() => {
                if (elev && !dabLocked()) { apriDab(); return; } // mai chiuso a mano: la sessione riapre i 30min
                if (lockMsg) { setShowN(v => !v); return; } // secondo click → mostra/nasconde il conteggio
                setLockMsg(' '); setStealthPin('');
                stealthRef.current?.focus(); // input già nel DOM: il primo tasto si perde mai
              }}>🔒{lockMsg && showN && nPendenti ? ` (${nPendenti})` : ''}</button>
              {/* Input PIN invisibile SEMPRE nel DOM: al primo click del lucchetto
                  prende il focus subito — nessun carattere digitato va perso */}
              <input ref={stealthRef} type="text" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                value={stealthPin}
                onChange={e => setStealthPin(e.target.value)}
                onKeyDown={async e => {
                  if (e.key !== 'Enter' || !stealthPin) return;
                  const pin = stealthPin; setStealthPin('');
                  if (await confermaPin(pin)) { setLockMsg(''); setShowN(false); apriDab(); }
                }}
                onBlur={() => { setLockMsg(''); setShowN(false); setStealthPin(''); }}
                style={{ width: 1, height: 1, opacity: 0.02, border: 'none', padding: 0, position: 'absolute' }} />
            </>}
      </div>
      <table className="tbl">
        <thead><tr><th>N.</th><th>Data</th><th>Voci</th><th>Metodo</th><th>Rif. fiscale</th><th className="r">Totale</th>{elev && <th className="r">Utile</th>}<th /></tr></thead>
        <tbody>
          {venditeFiltrate.map(v => (
            <tr key={v._id} className={v.stornata ? 'stornata' : ''}>
              <td>{v.numero}</td>
              <td>{new Date(v.createdAt).toLocaleDateString('it-IT')} {new Date(v.createdAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</td>
              <td>{v.righe.map((r: any, i: number) => (
                <span key={i} style={r.stornata ? { textDecoration: 'line-through', opacity: .55 } : undefined}>
                  {r.quantita}× {r.descrizione}{r.stornata ? ' (resi)' : ''}{r.prodottoParrucchiere ? ' 📦' : ''}
                  {(r.operatore || r.clienteNome) && <small className="muted"> ({[r.operatore && `op. ${r.operatore}`, r.clienteNome].filter(Boolean).join(' · ')})</small>}</span>
              )).reduce((p: any[], c: any, i: number) => i ? [...p, ', ', c] : [c], [])}</td>
              <td>{v.metodo}{v.buonoUsato?.importoCent ? ` + buono` : ''}</td>
              <td>{v.stornata ? <span className="tag off">stornata</span>
                : v.rifFiscale?.numero ? <span className="tag" style={v.rifFiscale.stato === 'annullato' ? { background: '#fde8e8', color: '#c0392b' } : undefined}>
                    RT {v.rifFiscale.numero}{v.rifFiscale.stato === 'annullato' ? ' ⛔ annullato' : ''}</span>
                : v.rifFiscale?.stato === 'manuale' ? <span className="tag alt">⌨ a mano</span>
                : v.rifFiscale?.stato === 'senza_fiscale' ? <>
                    <span className="tag off">senza scontrino</span>{' '}
                    <button className="pbtn grey" onClick={() => rifFiscale(v)}>annota RT</button>
                    <button className="pbtn grey" onClick={() => battutoMano(v)} title="Scontrino già battuto sul tastierino — segna senza numero">⌨ a mano</button>
                  </>
                : (() => {
                  const j = jobDi(v);
                  if (!j) return <>
                    <button className="pbtn grey" onClick={() => rifFiscale(v)}>annota RT</button>
                    <button className="pbtn grey" onClick={() => battutoMano(v)} title="Scontrino già battuto sul tastierino — segna senza numero">⌨ a mano</button>
                  </>;
                  if (j.stato === 'annullato') return <>
                    <span className="tag off">RT tolto</span>{' '}
                    <button className="pbtn grey" onClick={() => rifFiscale(v)}>annota RT</button>
                    <button className="pbtn grey" onClick={() => battutoMano(v)} title="Scontrino già battuto sul tastierino — segna senza numero">⌨ a mano</button>
                    <button className="pbtn green" onClick={() => stampaOra(j)} title="Rimetti in coda alla stampante">↺ stampa</button>
                  </>;
                  return <>
                    <span className="tag" style={{ background: '#fdf3d7', color: '#8a6d1a' }}>
                      {j.stato === 'errore' ? '⚠ errore RT' : j.stato === 'inviato' ? '🖨 in stampa…' : '⏳ in coda RT'}</span>
                    <button className="pbtn green" onClick={() => stampaOra(j)}>{j.stato === 'errore' ? '🖨 riprova' : '🖨 stampa ora'}</button>
                    <button className="pbtn red" onClick={() => togliCoda(j)} title="Togli dalla coda — battilo sul tastierino della RT">✕ togli</button>
                    {j.stato === 'errore' && j.errore && <div className="muted" style={{ fontSize: 10, maxWidth: 220 }}>{j.errore.slice(0, 80)}</div>}
                  </>;
                })()}</td>
              <td className="r">{euro(v.totaleCent)}</td>
              {elev && <td className="r">{v.utileCent ? euro(v.utileCent) : '—'}</td>}
              <td className="nowrap">{!v.stornata && <>
                {(v.metodo === 'contanti' || v.metodo === 'pos') &&
                  <button className="pbtn grey" onClick={() => cambiaMetodo(v)}
                    title="Correggi il metodo di incasso (contanti ↔ pos) — solo prima della chiusura cassa">⇄ metodo</button>}
                <button className="pbtn gold" onClick={() => setCortV(v)} title="Anteprima e stampa dello scontrino di cortesia NON fiscale (codice LHX per il cambio)">🎁 cortesia</button>
                <button className="pbtn blue" onClick={() => chiedi(() => setResoV(v))}>{elev ? '⇄ reso/cambio' : '🔒 reso/cambio'}</button>
                <button className="pbtn red" onClick={() => chiedi(() => storna(v))}>{elev ? '✕ storno' : '🔒 storno'}</button>
                {v.rifFiscale?.stato === 'emesso' &&
                  <button className="pbtn red" style={{ outline: '2px solid #7b241c' }} onClick={() => annullaRT(v)}
                    title="VOID fiscale: la RT stampa l'annullamento totale di questo scontrino (solo se il giorno non è chiuso)">⛔ VOID</button>}
              </>}</td>
            </tr>
          ))}
          {!venditeFiltrate.length && <tr><td colSpan={8} className="muted">{fFisc === 'pendenti' ? 'Nessuna vendita in attesa di scontrino — tutto battuto ✓' : 'Nessuna vendita in questo filtro.'}</td></tr>}
        </tbody>
      </table></>}

      {resoV && (
        <div className="notif-overlay" onClick={chiudiReso}>
        <div className="mPanel bmodal-box" onClick={e => e.stopPropagation()}>
          <div className="row between">
            <h3>⇄ Reso / cambio — vendita n. {resoV.numero}</h3>
            <button className="btn alt sm" onClick={chiudiReso}>✕ Chiudi</button>
          </div>

          {!cambio ? (<>
            <p className="muted small">Scegli quale articolo torna indietro: <b>rientra in giacenza</b> subito, poi decidi come rimborsare il cliente. Le altre righe dello scontrino restano valide.</p>
            <div className="row mb wrap" style={{ gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: '1.2rem' }}>🔫</span>
              <input autoFocus placeholder="Spara l'articolo reso o scrivi il nome + Invio"
                value={resoScan} onChange={e => setResoScan(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && resoScanGo()}
                style={{ flex: 1, minWidth: 230, fontSize: '1.05rem', padding: '10px 12px', borderRadius: 10 }} />
              <button className="btn alt sm" onClick={resoScanGo} disabled={!resoScan.trim()}>Trova riga</button>
              {resoScanMsg && <span className="muted small">{resoScanMsg}</span>}
            </div>
            <table className="tbl">
              <thead><tr><th>Articolo</th><th className="r">Qtà venduta</th><th className="r">Prezzo</th><th className="r">Da rendere</th><th className="r" colSpan={3}>Il cliente sceglie…</th></tr></thead>
              <tbody>{resoV.righe.map((r: any, i: number) => (
                <tr key={i} id={`reso-row-${i}`}
                  style={{ ...(r.stornata ? { opacity: .5 } : {}), ...(resoHl === i ? { background: '#f7e8a8', outline: '2px solid #c9a227', outlineOffset: -2 } : {}) }}>
                  <td>{r.descrizione} {r.tipo !== 'prodotto' && <small className="muted">({r.tipo} — niente magazzino)</small>}</td>
                  <td className="r">{r.quantita}</td>
                  <td className="r">{euro(r.prezzoCent * r.quantita)}</td>
                  <td className="r">{!r.stornata && (r.quantita > 1
                    ? <input type="number" min={1} max={r.quantita} style={{ width: 60, textAlign: 'right' }}
                        value={resoQ[i] ?? r.quantita} onChange={e => setResoQ({ ...resoQ, [i]: Number(e.target.value) })} />
                    : r.quantita)}</td>
                  {r.stornata
                    ? <td colSpan={3}><span className="tag off">già resa</span></td>
                    : <>
                      <td><button className="btn alt sm" onClick={() => stornaRiga(resoV, i, r, 'cassa')}>💶 Rimborso</button></td>
                      <td><button className="btn sm" onClick={() => stornaRiga(resoV, i, r, 'buono')}>🎟 Buono</button></td>
                      <td><button className="btn sm" style={{ background: '#4a3d7a' }} onClick={() => stornaRiga(resoV, i, r, 'cambio')}>⇄ Cambio</button></td>
                    </>}
                </tr>
              ))}</tbody>
            </table>
            <p className="muted small">
              <b>💶 Rimborso</b> = escono i soldi dalla cassa · <b>🎟 Buono</b> = credito con codice scansionabile da spendere in negozio · <b>⇄ Cambio</b> = spara l'articolo nuovo, il gestionale chiude la differenza.
            </p>
            <div className="row between mt">
              <span className="muted small">Per annullare TUTTO lo scontrino usa "storno totale".</span>
              <button className="btn danger sm" onClick={() => { chiudiReso(); storna(resoV); }}>Storna tutta la vendita</button>
            </div>
          </>) : (<>
            {/* STEP 2 — CAMBIO: articolo reso rientrato, spara il nuovo */}
            <div style={{ background: 'linear-gradient(135deg,#6f1146,#a02868)', borderRadius: 12, padding: '12px 18px', color: '#fdf6e7', display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
              <div><div style={{ fontSize: 10, letterSpacing: 2, color: '#f0c75e' }}>CREDITO DAL RESO</div>
                <b style={{ fontSize: 22 }}>{euro(cambio.buono.residuoCent)}</b></div>
              <div style={{ fontSize: 12, opacity: .85 }}>codice {cambio.buono.codice}<br />{cambio.buono.origine?.descrizione}</div>
            </div>
            <p className="muted small mt">🔫 <b>Spara il nuovo articolo</b> o scrivi il nome + Invio. Puoi aggiungere anche più articoli in cambio.</p>
            <div className="row mb wrap" style={{ gap: 10 }}>
              <input autoFocus placeholder="Codice o nome articolo…" value={cambio.scan}
                onChange={e => setCambio({ ...cambio, scan: e.target.value, cercaRes: e.target.value ? cambio.cercaRes : [] })}
                onKeyDown={e => e.key === 'Enter' && cambioScan()}
                style={{ flex: 1, minWidth: 240, fontSize: '1.2rem', padding: '12px 14px', borderRadius: 10 }} />
              <button className="btn" onClick={cambioScan}>Aggiungi</button>
            </div>
            {cambio.scanMsg && <p className="muted small">{cambio.scanMsg}</p>}
            {cambio.cercaRes?.length > 0 && (
              <div className="mb" style={{ border: '1px solid var(--line)', borderRadius: 12, overflow: 'hidden' }}>
                {cambio.cercaRes.map((p: any) => (
                  <div key={p._id} className="row between" style={{ padding: '11px 16px', borderBottom: '1px solid var(--line)', cursor: 'pointer' }}
                    onClick={() => addCambioRiga(p)}>
                    <div><b>{p.nome}</b>
                      <div className="muted small">{p.codiceBarra || 'senza codice'} · disp. {p.giacenza}{p.giacenza <= 0 ? ' ⚠' : ''}</div></div>
                    <b>{euro(p.prezzoCent)}</b>
                  </div>
                ))}
              </div>
            )}
            {cambio.righe.length > 0 && (
              <table className="tbl mb">
                <thead><tr><th>Nuovo articolo</th><th className="r">Qtà</th><th className="r">Prezzo</th><th className="r">Totale</th><th /></tr></thead>
                <tbody>{cambio.righe.map((r: any, i: number) => (
                  <tr key={i}><td>{r.descrizione}</td><td className="r">{r.quantita}</td>
                    <td className="r">{euro(r.prezzoCent)}</td><td className="r">{euro(r.prezzoCent * r.quantita)}</td>
                    <td><button className="linkbtn" onClick={() => setCambio({ ...cambio, righe: cambio.righe.filter((_: any, j: number) => j !== i) })}>✕</button></td>
                  </tr>))}
                </tbody>
              </table>
            )}
            <div className="row between mt wrap" style={{ gap: 10 }}>
              <div>
                <div className="small">Credito reso −{euro(cambio.buono.residuoCent)} · articoli nuovi {euro(cambioTot)}</div>
                {cambioDiff > 0 && <b style={{ fontSize: 19, color: '#8a5a1a' }}>DA INCASSARE {euro(cambioDiff)}</b>}
                {cambioDiff < 0 && <b style={{ fontSize: 19, color: '#2c5e46' }}>Resta buono {euro(-cambioDiff)} sullo stesso codice</b>}
                {cambioDiff === 0 && cambio.righe.length > 0 && <b style={{ fontSize: 19, color: '#2c5e46' }}>Parità — niente da incassare ✓</b>}
                {cambioDiff < 0 && <div className="muted small">oppure aggiungi un altro articolo in cambio</div>}
              </div>
              <div className="row">
                <select value={cambio.metodo} onChange={e => setCambio({ ...cambio, metodo: e.target.value })}>{METODI.map(m => <option key={m}>{m}</option>)}</select>
                <button className="btn paga" onClick={confermaCambio} disabled={!cambio.righe.length}>
                  ✅ Chiudi cambio{cambioDiff > 0 ? ` · incassa ${euro(cambioDiff)}` : ''}</button>
              </div>
            </div>
            <p className="muted small mt">Se chiudi la finestra senza confermare, il buono {cambio.buono.codice} resta comunque valido e spendibile in cassa.</p>
          </>)}
        </div>
        </div>
      )}

      {buonoEmesso && (
        <div className="notif-overlay" onClick={() => setBuonoEmesso(null)}>
        <div className="mPanel" style={{ border: '2px solid #d4af37', background: '#fdf9f0', width: '100%', maxWidth: 480 }} onClick={e => e.stopPropagation()}>
          <div className="row between">
            <h3 style={{ marginTop: 0 }}>🎟 Buono negozio emesso</h3>
            <button className="btn alt sm" onClick={() => setBuonoEmesso(null)}>✕ Chiudi</button>
          </div>
          <div style={{ background: 'linear-gradient(135deg,#6f1146,#a02868)', borderRadius: 12, padding: '16px 22px', textAlign: 'center', color: '#fdf6e7' }}>
            <div style={{ fontSize: 11, letterSpacing: 2, color: '#f0c75e' }}>BUONO SPESA · {euro(buonoEmesso.residuoCent)}</div>
            <div style={{ fontSize: 24, fontWeight: 'bold', letterSpacing: 1, margin: '6px 0' }}>{buonoEmesso.codice}</div>
            <div style={{ fontSize: 12, opacity: .85 }}>{buonoEmesso.origine?.descrizione || buonoEmesso.descrizione}{buonoEmesso.attivo === false && ' · ⚠ ESAURITO'}</div>
          </div>
          <p className="small">Si spende in cassa: scrivi il codice nel campo "🎟 Buono" oppure <b>sparalo con la pistola</b> nella scansione articolo — il gestionale riconosce l'importo da solo.</p>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn alt sm" onClick={() => { navigator.clipboard?.writeText(buonoEmesso.codice); alert('Codice copiato'); }}>📋 Copia codice</button>
            <button className="btn sm" onClick={() => stampaBuonoRT(buonoEmesso.codice)} title="Stampa il buono sulla RT come documento non fiscale col barcode">🖨 Stampa su RT</button>
            <input type="email" placeholder="✉️ email cliente (se non puoi stampare)" style={{ minWidth: 210 }} value={buonoMail} onChange={e => setBuonoMail(e.target.value)} />
            <button className="btn sm" disabled={!buonoMail.includes('@') || buonoMailInvio}
              onClick={async () => {
                setBuonoMailInvio(true); setErr('');
                try {
                  await api.post(`/sales/buono/${buonoEmesso.codice}/email`, { email: buonoMail.trim(), nome: resoV?.client?.firstName || '' });
                  setMsg(`Buono ${buonoEmesso.codice} inviato a ${buonoMail.trim()} ✉️`);
                  setBuonoMail('');
                } catch (e: any) { setErr(e?.response?.data?.message || 'Errore invio email'); }
                setBuonoMailInvio(false);
              }}>{buonoMailInvio ? 'Invio…' : '✉️ Invia buono'}</button>
          </div>
        </div>
        </div>
      )}

      {/* Anteprima scontrino di cortesia: identico alla carta che esce dalla RT */}
      {cortV && (
        <div className="notif-overlay" onClick={() => setCortV(null)}>
        <div className="mPanel" style={{ width: '100%', maxWidth: 400 }} onClick={e => e.stopPropagation()}>
          <div className="row between">
            <h3 style={{ marginTop: 0 }}>🎁 Anteprima — cortesia LHX-{cortV.numero}</h3>
            <button className="btn alt sm" onClick={() => setCortV(null)}>✕ Chiudi</button>
          </div>
          <p className="muted small">Documento <b>NON FISCALE</b> (nessun valore fiscale): la cliente lo porta per il cambio, si spara il codice col lettore.</p>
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
          <div className="row mt" style={{ gap: 10 }}>
            <button className="btn" style={{ flex: 1 }} onClick={confermaCortesia}>🖨 Stampa sulla RT</button>
            <button className="btn alt" onClick={() => setCortV(null)}>Annulla</button>
          </div>
        </div>
        </div>
      )}

      {/* Elenco buoni cambio emessi: vedi residuo, stampa su RT o manda email */}
      {showBuoni && (
        <div className="notif-overlay" onClick={() => setShowBuoni(false)}>
        <div className="mPanel bmodal-box" style={{ maxWidth: 640 }} onClick={e => e.stopPropagation()}>
          <div className="row between">
            <h3 style={{ marginTop: 0 }}>🎟 Buoni cambio emessi</h3>
            <button className="btn alt sm" onClick={() => setShowBuoni(false)}>✕ Chiudi</button>
          </div>
          <p className="muted small">Il cliente porta il codice: lo spari nel campo 🔫 in alto per vedere il buono, o nel campo "🎟 Codice buono" al pagamento per spenderlo.</p>
          <table className="tbl">
            <thead><tr><th>Codice</th><th className="r">Residuo</th><th>Stato</th><th>Da reso</th><th>Emesso</th><th /></tr></thead>
            <tbody>
              {buoni.map((b: any) => (
                <tr key={b._id}>
                  <td><b>{b.codice}</b></td>
                  <td className="r">{euro(b.residuoCent)}</td>
                  <td>{b.attivo ? <span className="tag">attivo</span> : <span className="tag off">esaurito</span>}</td>
                  <td className="muted small">{b.origine?.descrizione || '—'}</td>
                  <td className="muted small">{b.emessoIl ? new Date(b.emessoIl).toLocaleDateString('it-IT') : ''}</td>
                  <td className="nowrap">
                    <button className="linkbtn" onClick={() => stampaBuonoRT(b.codice)} title="Stampa sulla RT come documento non fiscale">🖨</button>
                    <button className="linkbtn" onClick={async () => {
                      const email = window.prompt(`Email per il buono ${b.codice}:`, b.client?.email || '');
                      if (!email) return;
                      try { await api.post(`/sales/buono/${b.codice}/email`, { email }); setMsg(`Buono ${b.codice} inviato a ${email} ✉️`); }
                      catch (e: any) { setErr(e?.response?.data?.message || 'Errore invio email'); }
                    }} title="Manda il buono via email">✉️</button>
                  </td>
                </tr>
              ))}
              {!buoni.length && <tr><td colSpan={6} className="muted">Nessun buono emesso.</td></tr>}
            </tbody>
          </table>
        </div>
        </div>
      )}

      {servForm && (
        <div className="notif-overlay" onClick={() => setServForm(null)}>
        <div className="mPanel" style={{ width: '100%', maxWidth: 460 }} onClick={e => e.stopPropagation()}>
          <div className="row between">
            <h3>{servForm.id ? `Modifica — ${servForm.nome}` : 'Nuova voce servizio'}</h3>
            <button className="btn alt sm" onClick={() => setServForm(null)}>✕</button>
          </div>
          <p className="muted small">Le modifiche valgono subito per cassa, listino e prenotazioni sul sito.</p>
          <div className="formgrid">
            <div className="field wide"><span>Nome</span><input value={servForm.nome} onChange={e => setServForm({ ...servForm, nome: e.target.value })} autoFocus /></div>
            <div className="field"><span>Categoria</span>
              <input list="catserv" value={servForm.categoria} onChange={e => setServForm({ ...servForm, categoria: e.target.value })} />
              <datalist id="catserv">{categorieServizi.map(c => <option key={c} value={c} />)}</datalist>
            </div>
            <div className="field"><span>Reparto</span>
              <select value={servForm.reparto} onChange={e => setServForm({ ...servForm, reparto: e.target.value })}>
                {['parrucchiere', 'estetica', 'unghie', 'abbigliamento', 'altro'].map(r => <option key={r}>{r}</option>)}
              </select>
            </div>
            <div className="field"><span>Prezzo €</span><input inputMode="decimal" value={servForm.prezzo} onChange={e => setServForm({ ...servForm, prezzo: e.target.value })} /></div>
            <div className="field"><span>Durata (minuti)</span><input type="number" min={5} step={5} value={servForm.durataMinuti} onChange={e => setServForm({ ...servForm, durataMinuti: e.target.value })} /></div>
            <div className="field wide"><label className="checkrow"><input type="checkbox" checked={servForm.prezzoDa} onChange={e => setServForm({ ...servForm, prezzoDa: e.target.checked })} /> Prezzo "da" (indicativo, si valuta in salone)</label></div>
          </div>
          <div className="row mt" style={{ gap: 8 }}>
            <button className="btn" style={{ flex: 1 }} disabled={!servForm.nome.trim()} onClick={salvaServizio}>💾 Salva</button>
            <button className="linkbtn" onClick={() => setServForm(null)}>Annulla</button>
          </div>
        </div>
        </div>
      )}

      {prodForm && (
        <div className="notif-overlay" onClick={() => setProdForm(null)}>
        <div className="mPanel" style={{ width: '100%', maxWidth: 380 }} onClick={e => e.stopPropagation()}>
          <div className="row between">
            <h3>Modifica articolo</h3>
            <button className="btn alt sm" onClick={() => setProdForm(null)}>✕</button>
          </div>
          <div className="formgrid">
            <div className="field wide"><span>Nome</span><input value={prodForm.nome} onChange={e => setProdForm({ ...prodForm, nome: e.target.value })} autoFocus /></div>
            <div className="field"><span>Prezzo vendita €</span><input inputMode="decimal" value={prodForm.prezzo} onChange={e => setProdForm({ ...prodForm, prezzo: e.target.value })} /></div>
            <div className="field"><span>Costo acquisto €</span><input inputMode="decimal" value={prodForm.prezzoAcquisto} onChange={e => setProdForm({ ...prodForm, prezzoAcquisto: e.target.value })} /></div>
          </div>
          <div className="row mt" style={{ gap: 8 }}>
            <button className="btn" style={{ flex: 1 }} disabled={!prodForm.nome.trim()} onClick={salvaProdotto}>💾 Salva</button>
            <button className="linkbtn" onClick={() => setProdForm(null)}>Annulla</button>
          </div>
        </div>
        </div>
      )}
    </div>
  );
}
