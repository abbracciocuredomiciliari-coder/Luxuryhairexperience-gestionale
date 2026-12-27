import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import Sale from '../models/Sale';
import PrintJob from '../models/PrintJob';
import Buono from '../models/Buono';
import Product from '../models/Product';
import CashMovement from '../models/CashMovement';
import ClientCard from '../models/ClientCard';
import { requireAuth, requirePower, requireAnyPower } from '../middleware/auth';

const router = Router();
const TOKEN = process.env.PRINTER_TOKEN || '';

// L'agente sul PC del salone si autentica con un token dedicato (non JWT scaduto)
const agente = (req: any, res: any, next: any) =>
  TOKEN && req.headers['x-printer-token'] === TOKEN
    ? next()
    : res.status(401).json({ message: 'Token agente stampante non valido o mancante' });

// POST /api/printer/enqueue — staff: accoda lo scontrino fiscale di una vendita.
// Basta vendita (chi incassa emette) oppure la spunta "Emette documento RT".
router.post('/enqueue', requireAuth, requireAnyPower('vendita', 'rt_emetti'), async (req, res) => {
  const sale = await Sale.findById(req.body?.saleId);
  if (!sale) return res.status(404).json({ message: 'Vendita non trovata' });
  if (sale.stornata) return res.status(400).json({ message: 'Vendita stornata' });
  if (sale.rifFiscale?.stato === 'emesso')
    return res.status(400).json({ message: `Scontrino già emesso (n. ${sale.rifFiscale.numero || '?'}) — niente duplicati` });
  // Un solo job attivo per vendita: niente doppi scontrini
  const esiste = await PrintJob.findOne({ sale: sale._id, stato: { $in: ['coda', 'inviato', 'stampato'] } });
  if (esiste) return res.json(esiste);
  const job = await PrintJob.create({
    sale: sale._id,
    numeroVendita: sale.numero,
    righe: sale.righe.map((r: any) => ({ descrizione: r.descrizione, quantita: r.quantita, prezzoCent: r.prezzoCent })),
    totaleCent: sale.totaleCent,
    metodo: sale.metodo || 'contanti',
  });
  res.status(201).json(job);
});

// POST /api/printer/cortesia — scontrino di CORTESIA (non fiscale): esce dalla
// RT con l'elenco articoli + codice LHX-<n>; la cliente lo porta per il cambio
// e la pistola lo legge per aprire direttamente il reso.
router.post('/cortesia', requireAuth, requirePower('vendita'), async (req, res) => {
  const sale = await Sale.findById(req.body?.saleId);
  if (!sale) return res.status(404).json({ message: 'Vendita non trovata' });
  if (sale.stornata) return res.status(400).json({ message: 'Vendita stornata' });
  const esiste = await PrintJob.findOne({ sale: sale._id, tipo: 'cortesia', stato: { $in: ['coda', 'inviato'] } });
  if (esiste) return res.json(esiste);
  const job = await PrintJob.create({
    tipo: 'cortesia', sale: sale._id, numeroVendita: sale.numero,
    righe: sale.righe.map((r: any) => ({ descrizione: r.descrizione, quantita: r.quantita, prezzoCent: 0 })),
    totaleCent: 0, metodo: sale.metodo || 'contanti',
  });
  res.status(201).json(job);
});

// POST /api/printer/buono — il buono spesa esce dalla RT come documento NON
// fiscale col barcode del codice: la cliente lo presenta e la pistola lo legge.
router.post('/buono', requireAuth, requirePower('vendita'), async (req, res) => {
  const b = await Buono.findOne({ codice: String(req.body?.codice || '').toUpperCase().trim() });
  if (!b) return res.status(404).json({ message: 'Buono non trovato' });
  const esiste = await PrintJob.findOne({ tipo: 'buono', codice: b.codice, stato: { $in: ['coda', 'inviato'] } });
  if (esiste) return res.json(esiste);
  const eur = (c: number) => `EUR ${(c / 100).toFixed(2)}`;
  const linee = [
    'BUONO SPESA - documento NON fiscale',
    'LUXURY HAIR EXPERIENCE',
    '------------------------------',
    `Valore: ${eur(b.residuoCent)}${b.residuoCent !== b.importoCent ? ` (di ${eur(b.importoCent)})` : ''}`,
    b.origine?.descrizione ? `Da: ${b.origine.descrizione}` : '',
    `Emesso il ${new Date(b.emessoIl).toLocaleDateString('it-IT')}`,
    b.attivo ? '' : '*** BUONO ESAURITO ***',
    '------------------------------',
    `Codice: ${b.codice}`,
    'Presenta questo buono in cassa',
  ].filter(Boolean);
  const job = await PrintJob.create({ tipo: 'buono', numeroVendita: 0, righe: [], totaleCent: 0, metodo: 'contanti', linee, codice: b.codice });
  res.status(201).json(job);
});

// POST /api/printer/annullo — staff (passkey): accoda il VOID fiscale sulla RT:
// annulla uno scontrino emesso per errore (reso totale del documento).
// Serve numero scontrino + numero chiusura Z dello stesso giorno: li leggiamo
// da rifFiscale (zNum salvato dall'agente) o li passa l'utente a mano.
router.post('/annullo', requireAuth, requirePower('void'), async (req, res) => {
  const sale = await Sale.findById(req.body?.saleId);
  if (!sale) return res.status(404).json({ message: 'Vendita non trovata' });
  if (sale.rifFiscale?.stato !== 'emesso')
    return res.status(400).json({ message: 'Nessuno scontrino fiscale emesso da annullare' });
  // Numero scontrino: da rifFiscale, o inserito a mano dall'utente (i rif
  // salvati come 'auto' sono vendite stampate prima del fix di parsing —
  // l'operatore legge il numero sullo scontrino cartaceo).
  let docNum = String(sale.rifFiscale?.numero || '').trim();
  if (!/^\d+$/.test(docNum) && /^\d+$/.test(String(req.body?.docNum || '').trim()))
    docNum = String(req.body.docNum).trim();
  if (!/^\d+$/.test(docNum))
    return res.status(400).json({ message: `Numero scontrino "${docNum}" non valido — il VOID va battuto a mano sul tastierino della RT` });
  const zNum = String(req.body?.zNum || sale.rifFiscale?.zNum || '').trim();
  if (!zNum) return res.status(400).json({ message: 'Serve il numero della chiusura Z di quel giorno (lo leggi sullo scontrino o sul rapporto Z)' });
  const iso = sale.rifFiscale?.data || new Date().toISOString().slice(0, 10);
  const docDate = iso.slice(8, 10) + iso.slice(5, 7) + iso.slice(0, 4); // ggmmyyyy
  if (docNum !== sale.rifFiscale?.numero || (zNum && zNum !== sale.rifFiscale?.zNum)) {
    sale.rifFiscale = { ...sale.rifFiscale, numero: docNum, zNum } as any;
    await sale.save().catch(() => {});
  }
  const esiste = await PrintJob.findOne({ tipo: 'annullo', 'void.docNum': docNum, 'void.docDate': docDate, stato: { $in: ['coda', 'inviato'] } });
  if (esiste) return res.json(esiste);
  const job = await PrintJob.create({
    tipo: 'annullo', sale: sale._id, numeroVendita: sale.numero, righe: [], totaleCent: 0, metodo: 'contanti',
    void: { docNum, zNum, docDate, matricola: '99IEB002430' },
  });
  res.status(201).json(job);
});

// POST /api/printer/svuota — staff (passkey): cancella TUTTI i job in coda/inviato
// in un colpo solo (es. raffica di scontrini vecchi accodati per errore).
router.post('/svuota', requireAuth, requirePower('void'), async (_req, res) => {
  const r = await PrintJob.updateMany({ stato: { $in: ['coda', 'inviato'] } }, { $set: { stato: 'annullato', errore: 'coda svuotata a mano' } });
  res.json({ annullati: r.modifiedCount });
});

// GET /api/printer/jobs — staff: job attivi (sempre, di qualsiasi data) +
// ultimi chiusi — così un job in coda/errore di ieri non sparisce dalla vista.
router.get('/jobs', requireAuth, requirePower('vendita'), async (_req, res) => {
  const [attivi, recenti] = await Promise.all([
    PrintJob.find({ stato: { $in: ['coda', 'inviato', 'errore'] } }).sort({ createdAt: -1 }).lean(),
    PrintJob.find({ stato: { $in: ['stampato', 'annullato'] } }).sort({ createdAt: -1 }).limit(20).lean(),
  ]);
  res.json([...attivi, ...recenti].sort((a: any, b: any) => +new Date(b.createdAt) - +new Date(a.createdAt)));
});

// POST /api/printer/:id/retry — staff: rimetti in coda un job in errore
router.post('/:id/retry', requireAuth, requirePower('vendita'), async (req, res) => {
  const j = await PrintJob.findByIdAndUpdate(req.params.id, { stato: 'coda', errore: '' }, { new: true });
  res.json(j || { message: 'Job non trovato' });
});

// POST /api/printer/:id/stampa — staff: "stampa subito". Rimette in coda con
// priorità un job in errore / bloccato "inviato" / annullato per errore.
// (L'agente sul PC preleva ogni ~4s, quindi "in coda" ≈ subito.)
router.post('/:id/stampa', requireAuth, requirePower('vendita'), async (req, res) => {
  const j = await PrintJob.findById(req.params.id);
  if (!j) return res.status(404).json({ message: 'Job non trovato' });
  if (j.stato === 'stampato') return res.status(400).json({ message: 'Scontrino già stampato' });
  if (j.stato !== 'coda') { j.stato = 'coda'; j.errore = ''; await j.save(); }
  res.json(j);
});

// POST /api/printer/:id/annulla — staff: toglie lo scontrino dalla coda per
// batterlo a mano sul tastierino della RT. La vendita resta "RT da annotare".
router.post('/:id/annulla', requireAuth, requirePower('vendita'), async (req, res) => {
  const j = await PrintJob.findById(req.params.id);
  if (!j) return res.status(404).json({ message: 'Job non trovato' });
  if (j.stato === 'stampato') return res.status(400).json({ message: 'Già stampato — non puoi annullarlo' });
  // Se l'agente lo ha appena preso (< 60s) potrebbe star stampando adesso
  if (j.stato === 'inviato' && j.claimedAt && Date.now() - new Date(j.claimedAt).getTime() < 60e3)
    return res.status(400).json({ message: 'È in stampa proprio ora — controlla la RT prima di annullare' });
  j.stato = 'annullato';
  await j.save();
  res.json(j);
});

// POST /api/printer/chiusura — staff (passkey): accoda sulla RT il comando
// fiscale 'lettura' = rapporto X (non chiude) o 'chiusura' = rapporto Z
// (chiusura fiscale giornaliera — quello che si batte da tastierino la sera).
router.post('/chiusura', requireAuth, requirePower('cassa_chiusura'), async (req, res) => {
  const tipo = req.body?.tipo === 'lettura' ? 'lettura' : 'chiusura';
  const esiste = await PrintJob.findOne({ tipo: { $in: ['lettura', 'chiusura'] }, stato: { $in: ['coda', 'inviato'] } });
  if (esiste) return res.json(esiste);
  const job = await PrintJob.create({ tipo, numeroVendita: 0, righe: [], totaleCent: 0, metodo: 'contanti' });
  res.status(201).json(job);
});

// GET /api/printer/next — agente: prossimo scontrino da stampare (presa atomica;
// i job "inviati" da oltre 60s tornano in coda: agente caduto a metà stampa)
router.get('/next', agente, async (_req, res) => {
  await PrintJob.updateMany(
    { stato: 'inviato', claimedAt: { $lt: new Date(Date.now() - 60e3) } },
    { $set: { stato: 'coda' } },
  );
  const job = await PrintJob.findOneAndUpdate(
    { stato: 'coda' },
    { $set: { stato: 'inviato', claimedAt: new Date() }, $inc: { tentativi: 1 } },
    { new: true, sort: { createdAt: 1 } },
  ).lean();
  res.json({ job: job || null });
});

// POST /api/printer/:id/report — agente: esito stampa.
// ok → marca "stampato" e annota automaticamente il riferimento fiscale sulla vendita.
router.post('/:id/report', agente, async (req, res) => {
  const { ok, numero, z, errore } = req.body || {};
  const j = await PrintJob.findById(req.params.id);
  if (!j) return res.status(404).json({ message: 'Job non trovato' });
  if (ok) {
    j.stato = 'stampato';
    j.numeroScontrino = numero || '';
    if (j.sale && j.tipo === 'scontrino') await Sale.findByIdAndUpdate(j.sale, {
      rifFiscale: { numero: numero || 'auto', data: new Date().toISOString().slice(0, 10), matricola: '99IEB002430', zNum: String(z || ''), stato: 'emesso' },
    }).catch(() => {});
    // VOID riuscito: lo scontrino è annullato in RT → la vendita vale come
    // stornata IN TUTTO. Se lo storno interno non era già stato fatto,
    // compensa qui (scorte, card, cassa) per le righe non già rese — il reso
    // precedente ha già coperto le sue. Idempotente su rifFiscale.stato.
    if (j.sale && j.tipo === 'annullo') {
      const sale = await Sale.findById(j.sale).catch(() => null);
      if (sale && sale.rifFiscale?.stato !== 'annullato') {
        if (!sale.stornata) {
          for (const r of sale.righe) {
            if (!r.stornata && r.tipo === 'prodotto' && r.rifId) {
              await Product.findByIdAndUpdate(r.rifId, { $inc: { giacenza: r.quantita } }).catch(() => {});
            }
          }
          await ClientCard.updateMany({ sale: sale._id }, { $set: { attiva: false } }).catch(() => {});
          if (sale.totaleCent > 0) await CashMovement.create({
            tipo: 'uscita', reparto: sale.righe[0]?.reparto || 'altro', metodo: sale.metodo,
            importoCent: sale.totaleCent,
            nota: `VOID scontrino RT n. ${j.void?.docNum || '?'} — storno vendita n. ${sale.numero}`,
            automatico: true, collegamento: { tipo: 'storno', rifId: sale._id },
          }).catch(() => {});
          sale.stornata = true; sale.stornataIl = new Date(); sale.motivoStorno = 'VOID fiscale su RT';
        }
        sale.rifFiscale = { ...sale.rifFiscale, stato: 'annullato' } as any;
        await sale.save().catch(() => {});
      }
    }
  } else {
    j.stato = (j.tentativi || 0) >= 5 ? 'errore' : 'coda';
    j.errore = String(errore || 'errore stampa').slice(0, 300);
  }
  await j.save();
  res.json(j);
});

// GET /api/printer/agent?key=TOKEN — scarica stampante-rt.zip (agente per il PC del
// negozio). Il config dentro lo zip è già compilato con server + token: resta solo l'IP.
router.get('/agent', (req, res) => {
  if (!TOKEN || req.query.key !== TOKEN) return res.status(401).send('Link non valido');
  const dir = [path.join(__dirname, 'agent'), path.join(__dirname, '..', '..', 'src', 'agent')]
    .find(d => fs.existsSync(path.join(d, 'stampante.ps1')));
  if (!dir) return res.status(500).send('File agente mancanti sul server');
  const site = (process.env.PUBLIC_SITE_URL || 'https://www.luxuryhairexperience.it').replace(/\/$/, '');
  const config = [
    '# Configurazione ponte stampante fiscale — compila PRINTER e salva',
    '# IP della Epson FP-81 II RT (lo stampi con: spegni, tieni premuto avanzamento carta, riaccendi)',
    'PRINTER=http://192.168.1.???',
    '# Server del gestionale (non toccare)',
    `SERVER=${site}`,
    '# Token ponte (già compilato, non toccare)',
    `TOKEN=${TOKEN}`,
  ].join('\r\n');
  const zip = new AdmZip();
  zip.addLocalFile(path.join(dir, 'stampante.ps1'), 'stampante-rt');
  zip.addLocalFile(path.join(dir, 'AVVIA-STAMPANTE.bat'), 'stampante-rt');
  zip.addFile('stampante-rt/config.txt', Buffer.from(config, 'utf8'));
  res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="stampante-rt.zip"' });
  res.send(zip.toBuffer());
});

export default router;
