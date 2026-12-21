import { Router } from 'express';
import ClientCard from '../models/ClientCard';
import { requireAuth, requirePower } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

// GET /api/cards?client=<id>&attive=1 — elenco card (tutte o solo attive)
router.get('/', async (req, res) => {
  const q: any = {};
  if (req.query.client) q.client = req.query.client;
  if (req.query.attive) q.attiva = true;
  res.json(await ClientCard.find(q).populate('sale', 'numero').sort({ createdAt: -1 }).limit(200));
});

// POST /api/cards — emissione manuale (card venduta/annegata fuori vendita)
router.post('/', requirePower('vendita'), async (req, res) => {
  const { clientId, nome, trattamento, totale, note } = req.body || {};
  if (!clientId || !nome) return res.status(400).json({ message: 'Cliente e nome card obbligatori' });
  const card = await ClientCard.create({
    client: clientId, nome: String(nome).trim(), trattamento: String(trattamento || '').trim(),
    totale: Math.max(1, Number(totale) || 1), note: String(note || ''),
  });
  res.status(201).json(card);
});

// PATCH /api/cards/:id/scala — consuma o ripristina un utilizzo
router.patch('/:id/scala', requirePower('appuntamenti'), async (req, res) => {
  const card = await ClientCard.findById(req.params.id);
  if (!card) return res.status(404).json({ message: 'Card non trovata' });
  const delta = Math.sign(Number(req.body?.delta) || 1);
  card.usate = Math.min(card.totale, Math.max(0, card.usate + delta));
  card.attiva = card.usate < card.totale;
  card.esauritaIl = card.attiva ? undefined : new Date();
  await card.save();
  res.json(card);
});

// PATCH /api/cards/:id — modifica card (solo master)
router.patch('/:id', requirePower('admin'), async (req, res) => {
  const card = await ClientCard.findById(req.params.id);
  if (!card) return res.status(404).json({ message: 'Card non trovata' });
  const { nome, trattamento, totale, usate, attiva, note } = req.body || {};
  if (nome !== undefined) card.nome = String(nome).trim();
  if (trattamento !== undefined) card.trattamento = String(trattamento).trim();
  if (totale !== undefined) card.totale = Math.max(1, Number(totale) || 1);
  if (usate !== undefined) card.usate = Math.max(0, Math.min(card.totale, Number(usate) || 0));
  if (note !== undefined) card.note = String(note);
  if (attiva !== undefined) card.attiva = !!attiva;
  if (card.usate >= card.totale) { card.attiva = false; card.esauritaIl = card.esauritaIl || new Date(); }
  await card.save();
  res.json(card);
});

// DELETE /api/cards/:id — eliminazione (solo master)
router.delete('/:id', requirePower('admin'), async (req, res) => {
  const card = await ClientCard.findByIdAndDelete(req.params.id);
  if (!card) return res.status(404).json({ message: 'Card non trovata' });
  res.json({ message: 'Card eliminata' });
});

export default router;
