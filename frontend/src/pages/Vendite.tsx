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
  const [posGruppo, setPosGruppo] = useState('donna'); // macro-categoria parrucchiere
  const [padOpen, setPadOpen] = useState(false);       // tastierino cassa libera
  const [scanOpen, setScanOpen] = useState(false);     // campo ricerca/scansione articolo
  const [showStorico, setShowStorico] = useState(false); // storico vendite nascosto dietro il menu

  const apriSel = (tipo: 'prodotto' | 'servizio', item: any) => {
    setSel({ tipo, item });
    setSelOn(scGlobale);
    setSelPerc(scGlobale ? scPerc : 10);
    setSelLib('');
  };

  const selListino = sel ? (sel.tipo === 'prodotto' ? sel.item.prezzoCent : Math.round((sel.item.prezzo || 0) * 100)) : 0;
  const selBase = selListino || Math.round(parseFloat(selLib.replace(',', '.')) * 100) || 0;
  const selPrezzo = sel ? Math.round(selBase * (100 - (selOn ? selPerc : 0)) / 100) : 0;

  // Lettore barcode: mostra il pannello articolo (prezzo + sconto) prima di aggiungere
  const scansione = async () => {
    const code = scan.trim();
    if (!code) return;
    setScanMsg('');
    try {
      const { data: p } = await api.get(`/products/barcode/${code}`);
      setForm(true);
      setPosTab('prodotti');
      apriSel('prodotto', p);
      setScan('');
    } catch { setScanMsg(`Codice ${code} non trovato in boutique`); }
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
      quantita: 1, prezzoCent: selPrezzo, prezzoListino: selBase, scontoPerc: perc,
      prezzoAcquistoCent: sel.tipo === 'prodotto' ? (item.prezzoAcquistoCent || 0) : 0,
    }]);
    setScanMsg(`${item.nome} — ${euro(selPrezzo)}`);
    setSel(null);
  };

  // Voce libera con tastierino: descrizione + importo per merce non in catalogo.
  // Finisce nello scontrino RT e in cassa, senza scarico giacenza.
  const digLib = (d: string) => setLibPrezzo(p => d === '.' ? (p.includes('.') ? p : p + '.') : (p + d).slice(0, 9));
  const aggiungiLibera = () => {
    const p = Math.round(parseFloat(libPrezzo.replace(',', '.')) * 100);
    if (!libDesc.trim() || !(p > 0)) return;
    setRighe([...righe, { tipo: 'libera', rifId: null, descrizione: libDesc.trim(), reparto: 'generico', quantita: 1, prezzoCent: p, prezzoListino: p, scontoPerc: 0, prezzoAcquistoCent: 0 }]);
    setLibDesc(''); setLibPrezzo(''); setPadOpen(false);
  };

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

  // Reso/cambio di una sola riga: rientra in giacenza e crea uscita solo per quella
  const [resoV, setResoV] = useState<any | null>(null);
  const [resoQ, setResoQ] = useState<Record<number, number>>({});
  const stornaRiga = async (v: any, i: number, r: any) => {
    const q = Math.min(Math.max(1, resoQ[i] || r.quantita), r.quantita);
    const motivo = window.prompt(`Reso ${q}× ${r.descrizione} da vendita n. ${v.numero} — motivo (es. cambio taglia):`);
    if (motivo === null) return;
    try {
      await api.post(`/sales/${v._id}/storno-riga`, { indice: i, quantita: q, motivo });
      setResoV(null); setResoQ({}); carica();
    } catch (e: any) { setErr(e?.response?.data?.message || 'Errore reso'); }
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
          <button className="btn alt" onClick={() => setShowStorico(v => !v)}>{showStorico ? '▾ Chiudi storico' : '☰ Storico vendite'}</button>
          <button className="btn" onClick={() => setForm(v => !v)}>＋ Nuova vendita</button>
        </div>
      </div>
      <p className="muted small">I promemoria sono documenti interni <b>NON FISCALI</b>: il documento fiscale va emesso sul registratore telematico e il riferimento va annotato sulla vendita.</p>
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
              {' · '}{vendite[0].stornata ? 'stornata' : vendite[0].rifFiscale?.numero ? `RT ${vendite[0].rifFiscale.numero}` : 'RT da annotare'}
            </div>
          </div>
          <b style={{ fontSize: '1.3rem' }}>{euro(vendite[0].totaleCent)}</b>
        </div>
      )}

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
              </div>
              <div className="pos-scroll"><div className="pos-grid">
                {serviziGruppo.map((s: any) => (
                  <button key={s._id} className="pos-tile" onClick={() => apriSel('servizio', s)}>
                    <b>{s.nome}</b>
                    <span>{s.prezzo > 0 ? `${s.prezzoDa ? 'da ' : ''}€ ${Number(s.prezzo).toFixed(2)}` : 'su consulenza'}</span>
                  </button>
                ))}
              </div></div>
            </>
          )}

          {posTab === 'prodotti' && (
            <>
              {!scanOpen && <button className="btn alt" style={{ marginBottom: 10 }} onClick={() => setScanOpen(true)}>🔫 SCANSIONA / DIGITA CODICE ARTICOLO</button>}
              {scanOpen && (
                <div className="row mb wrap" style={{ gap: 10, alignItems: 'center' }}>
                  <input placeholder="Scrivi il codice o spara con la pistola + Invio" value={scan}
                    onChange={e => setScan(e.target.value)} onKeyDown={e => e.key === 'Enter' && scansione()}
                    autoFocus style={{ flex: 1, minWidth: 260, fontSize: '1.3rem', padding: '14px 16px', borderRadius: 12 }} />
                  <button className="btn" style={{ fontSize: '1.15rem', padding: '14px 24px', borderRadius: 12 }} onClick={scansione} disabled={!scan.trim()}>Cerca articolo</button>
                  <button className="linkbtn" style={{ fontSize: '1.1rem' }} onClick={() => { setScanOpen(false); setScan(''); }}>Chiudi</button>
                  {scanMsg && <span className="muted small">{scanMsg}</span>}
                </div>
              )}
              {!padOpen && <button className="btn alt" style={{ marginBottom: 10 }} onClick={() => setPadOpen(true)}>💶 CASSA LIBERA — importo manuale</button>}
              {padOpen && (
                <div className="mb" style={{ background: 'rgba(38,56,47,.06)', border: '1px solid #d8d2c4', borderRadius: 14, padding: 14, maxWidth: 340 }}>
                  <input placeholder="Cosa è? (es. Servizio extra, Acconto…)" value={libDesc}
                    onChange={e => setLibDesc(e.target.value)} style={{ width: '100%', marginBottom: 10 }} />
                  <div style={{ fontSize: '1.8rem', fontWeight: 700, textAlign: 'right', background: '#fff', border: '2px solid #d8d2c4', borderRadius: 10, padding: '6px 12px', marginBottom: 10 }}>
                    € {libPrezzo || '0'}
                  </div>
                  <div className="pk-pad">
                    {'123456789'.split('').map(d => <button key={d} onClick={() => digLib(d)}>{d}</button>)}
                    <button className="pk-fn" onClick={() => setLibPrezzo(p => p.slice(0, -1))}>⌫</button>
                    <button onClick={() => digLib('0')}>0</button>
                    <button onClick={() => digLib('.')}>,</button>
                  </div>
                  <div className="row" style={{ gap: 8, marginTop: 8 }}>
                    <button className="btn" style={{ flex: 1 }} onClick={aggiungiLibera} disabled={!libDesc.trim() || !libPrezzo.trim()}>➕ AGGIUNGI</button>
                    <button className="linkbtn" onClick={() => setPadOpen(false)}>Chiudi</button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Voce selezionata: prezzo, sconto on/off e % prima di aggiungere */}
          {sel && (
            <div className="row mb wrap" style={{ gap: 12, alignItems: 'center', background: 'rgba(120,80,200,.10)', border: '1px solid rgba(120,80,200,.35)', borderRadius: 12, padding: '10px 14px' }}>
              <div style={{ flex: 2, minWidth: 180 }}>
                <b style={{ fontSize: '1.1rem' }}>{sel.item.nome}</b>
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
              <button className="btn paga" style={{ fontSize: '1.1rem', padding: '10px 22px' }} onClick={confermaSel} disabled={selBase <= 0}>
                ➕ AGGIUNGI · {selOn && selPerc > 0 ? <><s style={{ opacity: .7 }}>{euro(selBase)}</s> {euro(selPrezzo)}</> : euro(selPrezzo)}
              </button>
              <button className="linkbtn" style={{ fontSize: '1.2rem' }} onClick={() => setSel(null)} title="Annulla">✕</button>
            </div>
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

      {showStorico && <table className="tbl">
        <thead><tr><th>N.</th><th>Data</th><th>Voci</th><th>Metodo</th><th>Rif. fiscale</th><th className="r">Totale</th>{elev && <th className="r">Utile</th>}<th /></tr></thead>
        <tbody>
          {vendite.map(v => (
            <tr key={v._id} className={v.stornata ? 'stornata' : ''}>
              <td>{v.numero}</td>
              <td>{new Date(v.createdAt).toLocaleDateString('it-IT')} {new Date(v.createdAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</td>
              <td>{v.righe.map((r: any, i: number) => (
                <span key={i} style={r.stornata ? { textDecoration: 'line-through', opacity: .55 } : undefined}>
                  {r.quantita}× {r.descrizione}{r.stornata ? ' (resi)' : ''}</span>
              )).reduce((p: any[], c: any, i: number) => i ? [...p, ', ', c] : [c], [])}</td>
              <td>{v.metodo}</td>
              <td>{v.stornata ? <span className="tag off">stornata</span>
                : v.rifFiscale?.numero ? <span className="tag">RT {v.rifFiscale.numero}</span>
                : <button className="linkbtn" onClick={() => rifFiscale(v)}>annota RT</button>}</td>
              <td className="r">{euro(v.totaleCent)}</td>
              {elev && <td className="r">{v.utileCent ? euro(v.utileCent) : '—'}</td>}
              <td className="nowrap">{!v.stornata && <>
                <button className="linkbtn" onClick={() => chiedi(() => setResoV(v))}>{elev ? '↩ reso' : '🔒 reso'}</button>
                <button className="linkbtn neg" onClick={() => chiedi(() => storna(v))}>{elev ? 'storno' : '🔒 storno'}</button>
              </>}</td>
            </tr>
          ))}
          {!vendite.length && <tr><td colSpan={8} className="muted">Nessuna vendita registrata.</td></tr>}
        </tbody>
      </table>}

      {resoV && (
        <div className="mPanel">
          <div className="row between">
            <h3>↩ Reso / cambio — vendita n. {resoV.numero}</h3>
            <button className="btn alt sm" onClick={() => { setResoV(null); setResoQ({}); }}>✕ Chiudi</button>
          </div>
          <p className="muted small">Scegli quale articolo torna indietro: <b>rientra in giacenza</b> e in cassa esce solo l'importo di quella riga. Le altre righe dello scontrino restano valide.</p>
          <table className="tbl">
            <thead><tr><th>Articolo</th><th className="r">Qtà venduta</th><th className="r">Prezzo</th><th className="r">Da rendere</th><th /></tr></thead>
            <tbody>{resoV.righe.map((r: any, i: number) => (
              <tr key={i} style={r.stornata ? { opacity: .5 } : undefined}>
                <td>{r.descrizione} {r.tipo !== 'prodotto' && <small className="muted">({r.tipo} — niente magazzino)</small>}</td>
                <td className="r">{r.quantita}</td>
                <td className="r">{euro(r.prezzoCent * r.quantita)}</td>
                <td className="r">{!r.stornata && (r.quantita > 1
                  ? <input type="number" min={1} max={r.quantita} style={{ width: 60, textAlign: 'right' }}
                      value={resoQ[i] ?? r.quantita} onChange={e => setResoQ({ ...resoQ, [i]: Number(e.target.value) })} />
                  : r.quantita)}</td>
                <td>{r.stornata
                  ? <span className="tag off">già resa</span>
                  : <button className="btn alt sm" onClick={() => stornaRiga(resoV, i, r)}>↩ Reso — rientra in giacenza</button>}</td>
              </tr>
            ))}</tbody>
          </table>
          <div className="row between mt">
            <span className="muted small">Per annullare TUTTO lo scontrino usa "storno".</span>
            <button className="btn danger sm" onClick={() => { setResoV(null); storna(resoV); }}>Storna tutta la vendita</button>
          </div>
        </div>
      )}
    </div>
  );
}
