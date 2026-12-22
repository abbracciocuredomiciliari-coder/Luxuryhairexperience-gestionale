import { Router } from 'express';
import crypto from 'crypto';
import Sale from '../models/Sale';
import Product from '../models/Product';
import Order from '../models/Order';
import CashMovement from '../models/CashMovement';
import CashClosure from '../models/CashClosure';
import Buono from '../models/Buono';
import Appointment from '../models/Appointment';
import Client from '../models/Client';
import Operator from '../models/Operator';
import Service from '../models/Service';
import ClientCard from '../models/ClientCard';
import { requireAuth, requirePower, opAttivo } from '../middleware/auth';

const nuovoCodiceBuono = () => `LUX-BUONO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

const router = Router();
router.use(requireAuth);

// GET /api/sales?from=&to=&fiscali=1
// fiscali=1 → solo vendite con documento fiscale emesso o battuto a mano
// (vista "riservata": stesso filtro dei movimenti di cassa).
router.get('/', async (req, res) => {
  const { from, to } = req.query;
  const q: any = {};
  if (from || to) {
    q.createdAt = {};
    if (from) q.createdAt.$gte = new Date(`${from}T00:00:00`);
    if (to) q.createdAt.$lte = new Date(`${to}T23:59:59.999`);
  }
  if (req.query.fiscali) q['rifFiscale.stato'] = { $in: ['emesso', 'manuale'] };
  res.json(await Sale.find(q).populate('client', 'firstName lastName').sort({ numero: -1 }).limit(300));
});

// GET /api/sales/cerca-articolo/:codice — pistola: trova le vendite attive che
// contengono l'articolo (codiceBarra o alias) → apertura diretta reso/cambio
router.get('/cerca-articolo/:codice', async (req, res) => {
  const code = String(req.params.codice || '').trim();
  const p = await Product.findOne({ $or: [{ codiceBarra: code }, { barcodes: code }] }).select('nome').lean();
  if (!p) return res.status(404).json({ message: `Articolo ${code} non trovato in boutique` });
  const vendite = await Sale.find({ stornata: false, 'righe.rifId': p._id })
    .populate('client', 'firstName lastName').sort({ numero: -1 }).limit(20).lean();
  res.json({ prodotto: p, vendite });
});

// GET /api/sales/cortesia/:codice — lo scontrino di cortesia ha il barcode
// LHX-<numero>: la pistola lo legge e si apre direttamente il reso/cambio.
// Accetta "LHX-65", "LHX65" o il numero vendita digitato a mano.
router.get('/cortesia/:codice', async (req, res) => {
  const m = String(req.params.codice || '').trim().match(/^(?:lhx-?)?(\d{1,6})$/i);
  if (!m) return res.status(404).json({ message: 'Codice cortesia non valido' });
  const v = await Sale.findOne({ numero: Number(m[1]) }).populate('client', 'firstName lastName').lean();
  if (!v) return res.status(404).json({ message: `Vendita n. ${m[1]} non trovata` });
  res.json(v);
});

// GET /api/sales/utile?from=&to= — margine articoli: vendite non stornate
// + ordini sito non annullati, raggruppato per articolo.
router.get('/utile', requirePower('storico'), async (req, res) => {
  const { from, to } = req.query;
  const range: any = {};
  if (from) range.$gte = new Date(`${from}T00:00:00`);
  if (to) range.$lte = new Date(`${to}T23:59:59.999`);

  const perArticolo = new Map<string, { descrizione: string; quantita: number; ricavoCent: number; utileCent: number }>();
  const acc = (desc: string, q: number, pv: number, pa: number) => {
    const a = perArticolo.get(desc) || { descrizione: desc, quantita: 0, ricavoCent: 0, utileCent: 0 };
    a.quantita += q; a.ricavoCent += pv * q; a.utileCent += (pv - (pa || 0)) * q;
    perArticolo.set(desc, a);
  };

  const qV: any = { stornata: false };
  const qO: any = { stato: { $ne: 'annullato' } };
  if (from || to) { qV.createdAt = range; qO.createdAt = range; }

  const [vendite, ordini] = await Promise.all([
    Sale.find(qV).select('righe').lean(),
    Order.find(qO).select('righe').lean(),
  ]);
  for (const v of vendite) for (const r of v.righe) {
    if (r.tipo === 'prodotto' && !(r as any).stornata) acc(r.descrizione, r.quantita, r.prezzoCent, r.prezzoAcquistoCent || 0);
  }
  for (const o of ordini) for (const r of o.righe) acc(r.descrizione, r.quantita, r.prezzoCent, r.prezzoAcquistoCent || 0);

  const articoli = [...perArticolo.values()].sort((a, b) => b.utileCent - a.utileCent);
  res.json({
    utileCent: articoli.reduce((s, a) => s + a.utileCent, 0),
    ricavoCent: articoli.reduce((s, a) => s + a.ricavoCent, 0),
    articoli,
  });
});

// Scarico scorte atomico: ogni riga usa findOneAndUpdate con guard sulla
// giacenza (mai sotto zero, mai doppio scarico). In caso di errore si
// compensano le righe già scaricate.
async function scaricaRighe(righe: any[]) {
  const scaricate: any[] = [];
  try {
    for (const r of righe) {
      if (r.tipo !== 'prodotto' || !r.rifId) continue;
      const p = await Product.findOneAndUpdate(
        { _id: r.rifId, giacenza: { $gte: r.quantita } },
        { $inc: { giacenza: -r.quantita } },
        { new: true },
      );
      if (!p) {
        const esiste = await Product.findById(r.rifId);
        throw Object.assign(new Error(
          esiste ? `Scorte insufficienti: ${esiste.nome} (disponibili ${esiste.giacenza})` : 'Articolo non trovato',
        ), { status: 409 });
      }
      if ((p as any).tipo === 'consumo') {
        await Product.findByIdAndUpdate(r.rifId, { $inc: { giacenza: r.quantita } }).catch(() => {});
        throw Object.assign(new Error(
          `"${p.nome}" è un prodotto a consumo (magazzino parrucchiere) — non vendibile, scaricalo come uso`,
        ), { status: 400 });
      }
      scaricate.push(r);
    }
  } catch (e) {
    for (const r of scaricate) {
      await Product.findByIdAndUpdate(r.rifId, { $inc: { giacenza: r.quantita } }).catch(() => {});
    }
    throw e;
  }
}

// GET /api/sales/buono/:codice — quanto resta su un buono (cassa, serve a tutti)
// GET /api/sales/report/periodo?from&to — ripartizione del venduto:
// parrucchiere (servizi/prestazioni) vs abbigliamento (articoli boutique)
// + incassato per operatore (righe libere e appuntamenti). Passkey.
router.get('/report/periodo', requirePower('storico'), async (req, res) => {
  const { from, to } = req.query;
  const q: any = { stornata: false };
  if (from || to) {
    q.createdAt = {};
    if (from) q.createdAt.$gte = new Date(`${from}T00:00:00`);
    if (to) q.createdAt.$lte = new Date(`${to}T23:59:59.999`);
  }
  const sales = await Sale.find(q).lean();
  // Nome operatore delle righe legate a un appuntamento
  const appIds = sales.flatMap((s: any) =>
    s.righe.filter((r: any) => r.tipo === 'appuntamento' && r.rifId).map((r: any) => r.rifId));
  const apps = await Appointment.find({ _id: { $in: appIds } })
    .populate('operator', 'nome').populate('client', 'operatoreOrigine acquisitaDa').lean();
  const appMap = new Map(apps.map((a: any) => [String(a._id), a]));

  // "Cliente proprio" = origine/acquisitaDa dell'operatore che ha eseguito.
  // Servono la mappa operatore (nome→id) e le schede clienti coinvolte.
  const opsList = await Operator.find({}).lean();
  const opIdByNome = new Map(opsList.map((o: any) => [o.nome.trim().toLowerCase(), String(o._id)]));
  const cliIds = new Set<string>();
  for (const s of sales as any[]) {
    if (s.client) cliIds.add(String(s.client));
    for (const r of s.righe) if (r.cliente) cliIds.add(String(r.cliente));
  }
  for (const a of apps as any[]) if (a.client?._id) cliIds.add(String(a.client._id));
  // anche gli appuntamenti completati del periodo possono portare clienti
  const appsQ: any = { stato: 'completato' };
  if (from || to) { appsQ.data = {}; if (from) appsQ.data.$gte = new Date(`${from}T00:00:00`); if (to) appsQ.data.$lte = new Date(`${to}T23:59:59.999`); }
  const appsPeriodo = await Appointment.find(appsQ)
    .populate('operator', 'nome').populate('client', 'operatoreOrigine acquisitaDa').lean();
  for (const a of appsPeriodo as any[]) if (a.client?._id) cliIds.add(String(a.client._id));
  const cliMap = new Map((await Client.find({ _id: { $in: [...cliIds] } })
    .select('operatoreOrigine acquisitaDa').lean()).map((c: any) => [String(c._id), c]));

  let parrucchiereCent = 0, abbigliamentoCent = 0;
  const perOp: Record<string, { nome: string; totaleCent: number; saloneCent: number; proprioCent: number; prestazioni: number; daAgendaCent: number }> = {};
  const addOp = (nome: string, cent: number, propria: boolean, daAgenda = false) => {
    const key = nome.trim().toLowerCase();
    if (!key) return;
    if (!perOp[key]) perOp[key] = { nome: nome.trim(), totaleCent: 0, saloneCent: 0, proprioCent: 0, prestazioni: 0, daAgendaCent: 0 };
    perOp[key].totaleCent += cent;
    perOp[key].prestazioni += 1;
    if (propria) perOp[key].proprioCent += cent; else perOp[key].saloneCent += cent;
    if (daAgenda) perOp[key].daAgendaCent += cent;
  };
  const propria = (cli: any, opId: string | undefined) =>
    !!(cli && opId && (String(cli.operatoreOrigine) === opId || String(cli.acquisitaDa) === opId));
  // giorni in cui l'operatore ha già prestazioni battute in cassa (no doppio conteggio agenda)
  const giornoConVendita = new Set<string>();
  for (const s of sales as any[]) {
    for (const r of s.righe as any[]) {
      if (r.stornata || r.tipo === 'prodotto') continue;
      const k = (r.operatore || '').trim().toLowerCase();
      if (k) giornoConVendita.add(`${new Date(s.createdAt).toISOString().slice(0, 10)}|${k}`);
    }
  }
  for (const s of sales as any[]) {
    for (const r of s.righe as any[]) {
      if (r.stornata) continue;
      const lordo = r.prezzoCent * r.quantita;
      const isArticolo = r.tipo === 'prodotto' || (r.tipo === 'libera' && r.prodottoParrucchiere);
      if (isArticolo) abbigliamentoCent += lordo; else parrucchiereCent += lordo;
      const app = r.tipo === 'appuntamento' && r.rifId ? appMap.get(String(r.rifId)) as any : null;
      const op = r.operatore || app?.operator?.nome || app?.operatore || '';
      if (!op) continue;
      const cliRef = r.cliente || app?.client?._id || s.client;
      addOp(op, lordo, propria(cliRef ? cliMap.get(String(cliRef)) : null, opIdByNome.get(op.trim().toLowerCase())));
    }
  }
  // Appuntamenti completati mai passati in cassa: contano come lavoro fatto,
  // ma solo se quel giorno l'operatore non aveva altre prestazioni a vendita
  // (altrimenti l'appuntamento era già dentro quello scontrino).
  const appLinked = new Set(appIds.map(String));
  for (const a of appsPeriodo as any[]) {
    if (a.sale || appLinked.has(String(a._id))) continue;
    const opNome = a.operator?.nome || a.operatore || '';
    if (!opNome) continue;
    const day = new Date(a.data).toISOString().slice(0, 10);
    if (giornoConVendita.has(`${day}|${opNome.trim().toLowerCase()}`)) continue;
    const cent = Math.round((a.prezzo || 0) * 100);
    if (!(cent > 0)) continue;
    addOp(opNome, cent, propria(a.client, String(a.operator?._id || a.operator || '')), true);
  }
  res.json({
    parrucchiereCent, abbigliamentoCent, totaleCent: parrucchiereCent + abbigliamentoCent,
    operatori: Object.values(perOp).sort((a, b) => b.totaleCent - a.totaleCent),
  });
});

router.get('/buono/:codice', async (req, res) => {
  const b = await Buono.findOne({ codice: String(req.params.codice).toUpperCase().trim() });
  if (!b) return res.status(404).json({ message: 'Buono non trovato' });
  res.json({ codice: b.codice, residuoCent: b.residuoCent, attivo: b.attivo, emessoIl: b.emessoIl, descrizione: b.origine?.descrizione });
});

// POST /api/sales/buono/:codice/email — manda il buono via email alla cliente
// (per quando non si può stampare). {email, nome?}
router.post('/buono/:codice/email', requirePower('reso_cambio'), async (req, res) => {
  const email = String(req.body?.email || '').toLowerCase().trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ message: 'Email non valida' });
  const b = await Buono.findOne({ codice: String(req.params.codice).toUpperCase().trim() });
  if (!b) return res.status(404).json({ message: 'Buono non trovato' });
  const { mailBuonoNegozio, mailAttiva } = await import('../utils/mailer');
  if (!mailAttiva()) return res.status(503).json({ message: 'SMTP non configurato — email disabilitate' });
  await mailBuonoNegozio({ to: email, nome: String(req.body?.nome || ''), codice: b.codice, importoCent: b.residuoCent, descrizione: b.origine?.descrizione });
  b.inviataA = email; b.inviataIl = new Date();
  await b.save();
  res.json({ ok: true, inviataA: email });
});

// GET /api/sales/buoni — elenco buoni emessi (passkey)
router.get('/buoni', requirePower('reso_cambio'), async (_req, res) => {
  res.json(await Buono.find().populate('client', 'firstName lastName').sort({ emessoIl: -1 }).limit(100));
});

// POST /api/sales — vendita: scarico scorte + incasso automatico in cassa.
// codiceBuono opzionale: il buono copre fino al suo residuo, la differenza
// entra in cassa col metodo scelto (se il buono copre tutto, cassa = 0).
router.post('/', requirePower('vendita'), async (req, res) => {
  const { righe, metodo, clientId, note, codiceBuono, cassiere } = req.body || {};
  // Sulla cassa touch il cassiere è l'operatore identificato (token verificato)
  const cass = opAttivo(req)?.nome || String(cassiere || '');
  if (!Array.isArray(righe) || !righe.length) return res.status(400).json({ message: 'Righe vendita obbligatorie' });
  try {
    // Validazione buono prima di toccare scorte/cassa
    let buono: any = null, buonoCent = 0;
    if (codiceBuono) {
      buono = await Buono.findOne({ codice: String(codiceBuono).toUpperCase().trim(), attivo: true });
      if (!buono) return res.status(404).json({ message: 'Buono non trovato o già esaurito' });
    }
    // Snapshot costo acquisto sulle righe prodotto (utile storico stabile)
    for (const r of righe) {
      if (r.tipo === 'prodotto' && r.rifId && r.prezzoAcquistoCent === undefined) {
        const p = await Product.findById(r.rifId).select('prezzoAcquistoCent').lean();
        r.prezzoAcquistoCent = p?.prezzoAcquistoCent || 0;
      }
    }
    await scaricaRighe(righe);
    const totaleCent = righe.reduce((s: number, r: any) => s + r.prezzoCent * r.quantita, 0);
    // IVA 22% inclusa nei prezzi → scorporo: quota = tot − tot/1.22
    const ivaCent = righe.reduce((s: number, r: any) => {
      const t = r.prezzoCent * r.quantita;
      return s + (t - Math.round(t / 1.22));
    }, 0);
    const utileCent = righe.reduce((s: number, r: any) => s + (r.tipo === 'prodotto' ? (r.prezzoCent - (r.prezzoAcquistoCent || 0)) * r.quantita : 0), 0);
    const reparto = righe.find((r: any) => r.reparto)?.reparto || 'altro';

    // Quanto copre il buono (mai più del totale; il residuo resta sul buono)
    if (buono) buonoCent = Math.min(buono.residuoCent, totaleCent);
    const daIncassareCent = totaleCent - buonoCent;

    // Progressivo con retry su collisione dell'indice univoco
    let sale: any = null, lastErr: any = null;
    for (let tent = 0; tent < 3 && !sale; tent++) {
      const ultima = await Sale.findOne().sort({ numero: -1 });
      const numero = (ultima?.numero || 0) + 1;
      let mov: any = null;
      if (daIncassareCent > 0) {
        mov = await CashMovement.create({
          tipo: 'entrata', reparto, metodo: metodo || 'contanti',
          importoCent: daIncassareCent,
          nota: `Vendita n. ${numero}${buono ? ` (buono ${buono.codice}: -€${(buonoCent / 100).toFixed(2)})` : ''}`,
          operatore: cass,
          automatico: true, collegamento: { tipo: 'sale' },
        });
      }
      try {
        sale = await Sale.create({
          numero, righe, totaleCent, ivaCent, utileCent, metodo: metodo || 'contanti',
          client: clientId || undefined, note: note || '', cashMovement: mov?._id,
          cassiere: cass,
          buonoUsato: buono ? { buono: buono._id, codice: buono.codice, importoCent: buonoCent } : undefined,
        });
        if (mov) { mov.collegamento!.rifId = sale._id; await mov.save(); }
      } catch (e: any) {
        if (mov) await mov.deleteOne().catch(() => {});
        if (e?.code !== 11000) throw e;
        lastErr = e;
      }
    }
    if (!sale) throw lastErr || new Error('Errore creazione vendita');

    // Consumo del buono (solo a vendita riuscita)
    if (buono) {
      buono.residuoCent -= buonoCent;
      if (buono.residuoCent <= 0) { buono.residuoCent = 0; buono.attivo = false; buono.esauritoIl = new Date(); }
      await buono.save();
    }

    // Card/pacchetti: servizio "CARD…"/"pacchetto" su cliente registrata → card attiva.
    // Gli utilizzi compresi si ricavano dal nome/note ("CARD 8 PIEGHE MESE" → 8).
    const cardsEmesse: any[] = [];
    if (sale.client) {
      for (const r of sale.righe) {
        if (r.tipo !== 'servizio' || !r.rifId) continue;
        const s = await Service.findById(r.rifId).lean();
        if (!s || !/card|pacchett/i.test(s.nome)) continue;
        const m = `${s.nome} ${s.descrizione || ''}`.match(/(\d+)\s*(pieghe|trattamenti|sedute|ingressi|utilizzi|volte)/i);
        for (let n = 0; n < (r.quantita || 1); n++) {
          cardsEmesse.push(await ClientCard.create({
            client: sale.client, sale: sale._id, service: s._id,
            nome: s.nome, trattamento: s.descrizione || s.nome,
            totale: m ? Number(m[1]) : 1,
          }));
        }
      }
    }
    res.status(201).json({ ...sale.toObject(), buonoResiduoCent: buono ? buono.residuoCent : null, cardsEmesse });
  } catch (e: any) {
    res.status(e.status || 500).json({ message: e.message });
  }
});

// POST /api/sales/:id/storno — storno interno: ripristina scorte e crea
// movimento compensativo in cassa. NON annulla documenti fiscali emessi.
// Idempotente: il flag stornata si imposta atomicamente una sola volta.
router.post('/:id/storno', requirePower('storno'), async (req, res) => {
  const { motivo } = req.body || {};
  try {
    const sale = await Sale.findOneAndUpdate(
      { _id: req.params.id, stornata: false },
      { $set: { stornata: true, stornataIl: new Date(), motivoStorno: motivo || '' } },
      { new: true },
    );
    if (!sale) {
      const esiste = await Sale.findById(req.params.id);
      return res.status(esiste ? 409 : 404).json({ message: esiste ? 'Vendita già stornata' : 'Vendita non trovata' });
    }
    // Ripristino scorte (le righe già rese sono già rientrate dal reso)
    for (const r of sale.righe) {
      if (r.tipo === 'prodotto' && r.rifId && !r.stornata) {
        await Product.findByIdAndUpdate(r.rifId, { $inc: { giacenza: r.quantita } });
      }
    }
    // Card emesse da questa vendita → disattivate
    await ClientCard.updateMany({ sale: sale._id }, { $set: { attiva: false } });
    // Compensazione cassa dell'importo ancora attivo: i resi hanno già le loro
    // uscite ("Reso riga vendita"), quindi il dedup è solo sullo storno totale.
    if (sale.totaleCent > 0) {
      const esiste = await CashMovement.findOne({
        'collegamento.tipo': 'storno', 'collegamento.rifId': sale._id,
        nota: new RegExp(`^Storno vendita n\\. ${sale.numero}\\b`),
      });
      if (!esiste) {
        await CashMovement.create({
          tipo: 'uscita', reparto: sale.righe[0]?.reparto || 'altro', metodo: sale.metodo,
          importoCent: sale.totaleCent,
          nota: `Storno vendita n. ${sale.numero}${motivo ? `: ${motivo}` : ''}`,
          automatico: true, collegamento: { tipo: 'storno', rifId: sale._id },
        });
      }
    }
    res.json(sale);
  } catch (e: any) {
    res.status(e.status || 500).json({ message: e.message });
  }
});

// POST /api/sales/:id/storno-riga — reso/cambio di UNA riga dello scontrino:
// rientra in giacenza (se articolo) e crea uscita cassa solo per quella riga.
// quantita opzionale: di default storna tutta la riga; se minore, riduce la
// quantità venduta. Se stornate tutte le righe, la vendita diventa 'stornata'.
// POST /api/sales/:id/storno-riga — reso/cambio di UNA riga dello scontrino:
// rientra in giacenza (se articolo) e poi due strade:
//  · modalita 'cassa' (default) → esce l'importo dalla cassa
//  · modalita 'buono'          → niente uscita cassa, si emette un buono
//    spendibile in negozio (anche solo in parte: il residuo resta sul buono)
router.post('/:id/storno-riga', requirePower('reso_cambio'), async (req, res) => {
  const { indice, quantita, motivo, modalita } = req.body || {};
  try {
    const sale = await Sale.findById(req.params.id);
    if (!sale) return res.status(404).json({ message: 'Vendita non trovata' });
    if (sale.stornata) return res.status(409).json({ message: 'Vendita già stornata' });
    const i = Number(indice);
    const riga = sale.righe[i] as any;
    if (!(i >= 0) || !riga) return res.status(400).json({ message: 'Riga non valida' });
    if (riga.stornata) return res.status(409).json({ message: 'Riga già resa' });
    const qReso = Math.min(Math.max(1, Number(quantita) || riga.quantita), riga.quantita);

    // Rientro in giacenza dell'articolo reso
    if (riga.tipo === 'prodotto' && riga.rifId) {
      await Product.findByIdAndUpdate(riga.rifId, { $inc: { giacenza: qReso } });
    }
    if (qReso === riga.quantita) riga.stornata = true;
    else riga.quantita -= qReso;

    // Ricalcolo totali sulle righe non rese
    const attive = sale.righe.filter((r: any) => !r.stornata);
    sale.totaleCent = attive.reduce((s: number, r: any) => s + r.prezzoCent * r.quantita, 0);
    sale.ivaCent = attive.reduce((s: number, r: any) => { const t = r.prezzoCent * r.quantita; return s + (t - Math.round(t / 1.22)); }, 0);
    sale.utileCent = attive.reduce((s: number, r: any) => s + (r.tipo === 'prodotto' ? (r.prezzoCent - (r.prezzoAcquistoCent || 0)) * r.quantita : 0), 0);
    if (!attive.length) { sale.stornata = true; sale.stornataIl = new Date(); sale.motivoStorno = motivo || 'Reso di tutte le righe'; }
    await sale.save();

    let buonoEmesso: any = null;
    if (modalita === 'buono') {
      // Il cliente non prende i soldi: tiene un credito da spendere in negozio
      buonoEmesso = await Buono.create({
        codice: nuovoCodiceBuono(),
        importoCent: riga.prezzoCent * qReso,
        residuoCent: riga.prezzoCent * qReso,
        origine: { sale: sale._id, descrizione: `${qReso}× ${riga.descrizione}`, motivo: motivo || '' },
        client: sale.client || undefined,
      });
    } else {
      await CashMovement.create({
        tipo: 'uscita', reparto: riga.reparto || 'altro', metodo: sale.metodo,
        importoCent: riga.prezzoCent * qReso,
        nota: `Reso riga vendita n. ${sale.numero} — ${qReso}× ${riga.descrizione}${motivo ? `: ${motivo}` : ''}`,
        automatico: true, collegamento: { tipo: 'storno', rifId: sale._id },
      });
    }
    res.json({ sale, buono: buonoEmesso });
  } catch (e: any) {
    res.status(e.status || 500).json({ message: e.message });
  }
});

// POST /api/sales/:id/reso-annulla — annulla il reso di UNA riga resa per
// errore: la riga torna venduta, l'articolo esce di nuovo dalla giacenza e
// spariscono l'uscita di cassa o il buono emesso dal reso.
router.post('/:id/reso-annulla', requirePower('reso_cambio'), async (req, res) => {
  const { indice } = req.body || {};
  try {
    const sale = await Sale.findById(req.params.id);
    if (!sale) return res.status(404).json({ message: 'Vendita non trovata' });
    const i = Number(indice);
    const riga = sale.righe[i] as any;
    if (!(i >= 0) || !riga) return res.status(400).json({ message: 'Riga non valida' });
    if (!riga.stornata) return res.status(400).json({ message: 'La riga non risulta resa (reso parziale: correggere a mano)' });

    const importoCent = riga.prezzoCent * riga.quantita;
    // Prima i controlli che possono bloccare, poi le modifiche
    const mov = await CashMovement.findOne({
      'collegamento.tipo': 'storno', 'collegamento.rifId': sale._id,
      tipo: 'uscita', automatico: true, importoCent,
    }).sort({ data: -1 });
    if (mov) {
      const giornoMov = new Date(mov.data).toISOString().slice(0, 10);
      if (await CashClosure.findOne({ giorno: giornoMov })) {
        return res.status(409).json({ message: `La giornata ${giornoMov} del rimborso è già chiusa — riaprila (solo master) prima di annullare il reso` });
      }
    }
    const buono = await Buono.findOne({ 'origine.sale': sale._id, importoCent });
    if (buono && buono.residuoCent < buono.importoCent) {
      return res.status(409).json({ message: `Il buono ${buono.codice} è già stato usato in parte — annullalo a mano` });
    }

    // Il rientro a stock del reso va tolto
    if (riga.tipo === 'prodotto' && riga.rifId) {
      await Product.findByIdAndUpdate(riga.rifId, { $inc: { giacenza: -riga.quantita } });
    }
    riga.stornata = false;

    const attive = sale.righe.filter((r: any) => !r.stornata);
    sale.totaleCent = attive.reduce((s: number, r: any) => s + r.prezzoCent * r.quantita, 0);
    sale.ivaCent = attive.reduce((s: number, r: any) => { const t = r.prezzoCent * r.quantita; return s + (t - Math.round(t / 1.22)); }, 0);
    sale.utileCent = attive.reduce((s: number, r: any) => s + (r.tipo === 'prodotto' ? (r.prezzoCent - (r.prezzoAcquistoCent || 0)) * r.quantita : 0), 0);
    if (sale.stornata) { sale.stornata = false; sale.stornataIl = undefined; sale.motivoStorno = ''; }
    await sale.save();

    if (mov) await CashMovement.findByIdAndDelete(mov._id);
    if (buono) await Buono.findByIdAndDelete(buono._id);
    res.json(sale);
  } catch (e: any) {
    res.status(e.status || 500).json({ message: e.message });
  }
});

// PATCH /api/sales/:id/metodo — corregge il metodo di incasso (es. contanti→pos).
// Permesso "movimenti cassa"; vietato se la giornata della vendita è già chiusa.
router.patch('/:id/metodo', requirePower('cassa_mov'), async (req, res) => {
  const { metodo } = req.body || {};
  if (!['contanti', 'pos', 'mypos', 'bonifico'].includes(metodo)) return res.status(400).json({ message: 'Metodo non valido' });
  const sale = await Sale.findById(req.params.id);
  if (!sale) return res.status(404).json({ message: 'Vendita non trovata' });
  if (sale.stornata) return res.status(400).json({ message: 'Vendita stornata: metodo non modificabile' });
  if (sale.metodo === metodo) return res.status(400).json({ message: 'Metodo già impostato' });
  const giorno = new Date(sale.createdAt).toISOString().slice(0, 10);
  if (await CashClosure.findOne({ giorno })) {
    return res.status(409).json({ message: `La giornata del ${giorno} è già chiusa — riaprila (solo master) o correggi a mano` });
  }
  sale.metodo = metodo;
  await sale.save();
  // Il movimento automatico di incasso segue il metodo corretto
  await CashMovement.updateMany(
    { 'collegamento.rifId': sale._id, 'collegamento.tipo': { $in: ['sale', 'storno'] } },
    { $set: { metodo } });
  res.json(sale);
});

// PATCH /api/sales/:id/fiscale — associa riferimento documento RT emesso esternamente
router.patch('/:id/fiscale', async (req, res) => {
  const { numero, data, matricola, stato, zNum } = req.body || {};
  const sale = await Sale.findById(req.params.id);
  if (!sale) return res.status(404).json({ message: 'Vendita non trovata' });
  sale.rifFiscale = {
    numero: numero ?? sale.rifFiscale?.numero ?? '',
    data: data ?? sale.rifFiscale?.data ?? '',
    matricola: matricola ?? sale.rifFiscale?.matricola ?? '',
    zNum: zNum ?? sale.rifFiscale?.zNum ?? '',
    stato: stato ?? sale.rifFiscale?.stato ?? 'emesso',
  } as any;
  await sale.save();
  res.json(sale);
});

export default router;
