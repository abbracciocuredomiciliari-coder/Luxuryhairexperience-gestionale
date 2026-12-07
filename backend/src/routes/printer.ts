import { Router } from 'express';
import Sale from '../models/Sale';
import PrintJob from '../models/PrintJob';
import { requireAuth } from '../middleware/auth';

const router = Router();
const TOKEN = process.env.PRINTER_TOKEN || '';

// L'agente sul PC del salone si autentica con un token dedicato (non JWT scaduto)
const agente = (req: any, res: any, next: any) =>
  TOKEN && req.headers['x-printer-token'] === TOKEN
    ? next()
    : res.status(401).json({ message: 'Token agente stampante non valido o mancante' });

// POST /api/printer/enqueue — staff: accoda lo scontrino fiscale di una vendita
router.post('/enqueue', requireAuth, async (req, res) => {
  const sale = await Sale.findById(req.body?.saleId);
  if (!sale) return res.status(404).json({ message: 'Vendita non trovata' });
  if (sale.stornata) return res.status(400).json({ message: 'Vendita stornata' });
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

// GET /api/printer/jobs — staff: stato ultimi scontrini in coda/stampati
router.get('/jobs', requireAuth, async (_req, res) => {
  res.json(await PrintJob.find().sort({ createdAt: -1 }).limit(20).lean());
});

// POST /api/printer/:id/retry — staff: rimetti in coda un job in errore
router.post('/:id/retry', requireAuth, async (req, res) => {
  const j = await PrintJob.findByIdAndUpdate(req.params.id, { stato: 'coda', errore: '' }, { new: true });
  res.json(j || { message: 'Job non trovato' });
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
  const { ok, numero, errore } = req.body || {};
  const j = await PrintJob.findById(req.params.id);
  if (!j) return res.status(404).json({ message: 'Job non trovato' });
  if (ok) {
    j.stato = 'stampato';
    j.numeroScontrino = numero || '';
    await Sale.findByIdAndUpdate(j.sale, {
      rifFiscale: { numero: numero || 'auto', data: new Date().toISOString().slice(0, 10), matricola: 'FP-81 II RT', stato: 'emesso' },
    }).catch(() => {});
  } else {
    j.stato = (j.tentativi || 0) >= 5 ? 'errore' : 'coda';
    j.errore = String(errore || 'errore stampa').slice(0, 300);
  }
  await j.save();
  res.json(j);
});

export default router;
