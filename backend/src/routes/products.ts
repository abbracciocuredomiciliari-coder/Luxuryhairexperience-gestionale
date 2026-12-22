import { Router } from 'express';
import Product from '../models/Product';
import Order from '../models/Order';
import { requireAuth, requirePower } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

// POST /api/products/:id/uso — scarico "uso in salone" dei prodotti consumo
// (tintura, decolorante, monouso…): -N giacenza, niente vendita. Aperto a
// TUTTI gli operatori: basta la sessione staff. Il carico invece richiede
// il permesso 'magazzino' (guard sotto) — solo gestionale interno.
router.post('/:id/uso', async (req, res) => {
  const qty = Math.max(1, Math.round(Number(req.body?.qty) || 1));
  const p = await Product.findById(req.params.id);
  if (!p) return res.status(404).json({ message: 'Articolo non trovato' });
  if ((p as any).tipo !== 'consumo')
    return res.status(400).json({ message: 'Lo scarico uso vale solo per prodotti a consumo (magazzino parrucchiere)' });
  if (p.giacenza < qty)
    return res.status(409).json({ message: `Scorte insufficienti: ${p.nome} (disponibili ${p.giacenza})` });
  p.giacenza -= qty;
  await p.save();
  console.log(`[scorte] USO ${p.nome}: -${qty} → ${p.giacenza}${req.body?.nota ? ` (${req.body.nota})` : ''}`);
  res.json(p);
});

// Consultazione articoli libera (serve per vendere); modifiche/scarichi solo con passkey
router.use(['/:id', '/'], (req, res, next) => {
  if (req.method === 'GET') return next();
  return requirePower('magazzino')(req, res, next);
});

router.get('/', async (req, res) => {
  const solo = req.query.attivi === '1' ? { attivo: true } : {};
  res.json(await Product.find(solo).sort({ categoria: 1, nome: 1 }));
});

// GET /api/products/barcode/:code — ricerca per scansione lettore
// (codice principale o uno degli alias, es. EAN dell'etichetta fornitore)
router.get('/barcode/:code', async (req, res) => {
  const code = req.params.code.trim();
  const p = await Product.findOne({ $or: [{ codiceBarra: code }, { barcodes: code }] });
  if (!p) return res.status(404).json({ message: 'Codice non associato a nessun articolo' });
  res.json(p);
});

// POST /api/products/:id/barcode — associa un codice alternativo all'articolo
router.post('/:id/barcode', async (req, res) => {
  const code = String(req.body?.code || '').trim();
  if (!code) return res.status(400).json({ message: 'Codice obbligatorio' });
  const altro = await Product.findOne({ $or: [{ codiceBarra: code }, { barcodes: code }], _id: { $ne: req.params.id } });
  if (altro) return res.status(409).json({ message: `Codice già assegnato a "${altro.nome}"` });
  const p = await Product.findByIdAndUpdate(req.params.id, { $addToSet: { barcodes: code } }, { new: true });
  if (!p) return res.status(404).json({ message: 'Articolo non trovato' });
  res.json(p);
});

// DELETE /api/products/:id/barcode/:code — rimuove un codice alternativo
router.delete('/:id/barcode/:code', async (req, res) => {
  const p = await Product.findByIdAndUpdate(req.params.id, { $pull: { barcodes: req.params.code } }, { new: true });
  if (!p) return res.status(404).json({ message: 'Articolo non trovato' });
  res.json(p);
});

router.post('/', async (req, res) => {
  const { nome, tipo, categoria, codice, fornitore, descrizione, prezzoCent, prezzoAcquistoCent, giacenza, giacenzaMinima, vendibileOnline, immagine, note } = req.body || {};
  if (!nome) return res.status(400).json({ message: 'Nome obbligatorio' });
  const codiceBarra = String(req.body.codiceBarra || '').trim();
  if (codiceBarra && await Product.findOne({ $or: [{ codiceBarra }, { barcodes: codiceBarra }] })) {
    return res.status(409).json({ message: 'Codice a barre già assegnato a un altro articolo' });
  }
  if (immagine?.dati && Buffer.from(immagine.dati, 'base64').length > 300 * 1024) {
    return res.status(400).json({ message: 'Immagine troppo grande (max 300 KB)' });
  }
  const p = await Product.create({ nome, tipo: tipo === 'consumo' ? 'consumo' : 'vendita', categoria, codice, fornitore: fornitore || undefined, descrizione, codiceBarra: codiceBarra || undefined, prezzoCent, prezzoAcquistoCent, giacenza, giacenzaMinima, vendibileOnline, immagine, note });
  res.status(201).json(p);
});

router.put('/:id', async (req, res) => {
  const allowed = ['nome', 'tipo', 'categoria', 'codice', 'descrizione', 'prezzoCent', 'prezzoAcquistoCent', 'giacenzaMinima', 'attivo', 'vendibileOnline', 'note'];
  const update: any = {};
  allowed.forEach(k => { if (req.body[k] !== undefined) update[k] = req.body[k]; });
  if (req.body.fornitore !== undefined) {
    if (req.body.fornitore) update.fornitore = req.body.fornitore;
    else update.$unset = { ...(update.$unset || {}), fornitore: 1 };
  }
  if (req.body.codiceBarra !== undefined) {
    const cb = String(req.body.codiceBarra || '').trim();
    if (cb && await Product.findOne({ $or: [{ codiceBarra: cb }, { barcodes: cb }], _id: { $ne: req.params.id } })) {
      return res.status(409).json({ message: 'Codice a barre già assegnato a un altro articolo' });
    }
    if (cb) update.codiceBarra = cb;
    else update.$unset = { codiceBarra: 1 };
  }
  if (req.body.immagine !== undefined) {
    if (req.body.immagine?.dati && Buffer.from(req.body.immagine.dati, 'base64').length > 300 * 1024) {
      return res.status(400).json({ message: 'Immagine troppo grande (max 300 KB)' });
    }
    update.immagine = req.body.immagine;
  }
  const p = await Product.findByIdAndUpdate(req.params.id, update, { new: true });
  if (!p) return res.status(404).json({ message: 'Articolo non trovato' });
  res.json(p);
});

// Rettifica giacenza: delta positivo/negativo con motivo nel log
router.post('/:id/rettifica', async (req, res) => {
  const { delta, nota } = req.body || {};
  if (typeof delta !== 'number' || delta === 0) return res.status(400).json({ message: 'Delta obbligatorio' });
  const p = await Product.findById(req.params.id);
  if (!p) return res.status(404).json({ message: 'Articolo non trovato' });
  p.giacenza = Math.max(0, p.giacenza + delta);
  await p.save();
  console.log(`[scorte] ${p.nome}: ${delta > 0 ? '+' : ''}${delta} → ${p.giacenza}${nota ? ` (${nota})` : ''}`);
  res.json(p);
});

router.delete('/:id', async (req, res) => {
  const n = await Order.countDocuments({ 'righe.product': req.params.id });
  if (n) return res.status(400).json({ message: `Impossibile eliminare: presente in ${n} ordini. Disattivalo.` });
  await Product.findByIdAndDelete(req.params.id);
  res.json({ message: 'Eliminato' });
});

export default router;
