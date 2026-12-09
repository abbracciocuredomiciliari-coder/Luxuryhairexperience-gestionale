import { Router } from 'express';
import crypto from 'crypto';
import Client from '../models/Client';
import Appointment from '../models/Appointment';
import Order from '../models/Order';
import Consultation from '../models/Consultation';
import { requireAuth, requireElevated, isElevated } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

// Senza passkey il personale vede solo i nomi: telefono e email restano coperti
const maskContatti = (c: any, elev: boolean) => {
  if (elev) return c;
  const o = c.toObject ? c.toObject() : { ...c };
  if (o.email) o.email = '•••@•••';
  if (o.phone) o.phone = '••••••';
  return o;
};

// GET /api/clients?q= — ricerca cartelle clienti
router.get('/', async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const filter: any = q
    ? { $or: [
        { firstName: { $regex: q, $options: 'i' } },
        { lastName: { $regex: q, $options: 'i' } },
        { email: { $regex: q, $options: 'i' } },
        { phone: { $regex: q, $options: 'i' } },
      ] }
    : {};
  const elev = await isElevated(req);
  const lista = await Client.find(filter).select('-accessToken').sort({ createdAt: -1 }).limit(200);
  res.json(lista.map(c => maskContatti(c, elev)));
});

// GET /api/clients/:id — cartella completa + storico appuntamenti
router.get('/:id', async (req, res) => {
  const client = await Client.findById(req.params.id).select('-accessToken');
  if (!client) return res.status(404).json({ message: 'Cliente non trovato' });
  const appuntamenti = await Appointment.find({ client: client._id })
    .populate('service', 'nome categoria durataMinuti prezzo')
    .sort({ data: -1 });
  res.json({ client: maskContatti(client, await isElevated(req)), appuntamenti });
});

// POST /api/clients — nuova cartella manuale
router.post('/', async (req, res) => {
  const { firstName, lastName, email, phone, notes, consensoPrivacy } = req.body || {};
  if (!firstName) return res.status(400).json({ message: 'Nome obbligatorio' });
  if (email) {
    const exists = await Client.findOne({ email: String(email).toLowerCase() });
    if (exists) return res.status(409).json({ message: 'Esiste già una cartella con questa email', clientId: exists._id });
  }
  const c = await Client.create({
    firstName, lastName, email: String(email || '').toLowerCase(), phone, notes,
    consensoPrivacy: !!consensoPrivacy, consensoPrivacyIl: consensoPrivacy ? new Date() : undefined,
  });
  res.status(201).json(c);
});

// PATCH /api/clients/:id — aggiorna anagrafica/profilo/note
router.patch('/:id', async (req, res) => {
  const allowed = ['firstName', 'lastName', 'phone', 'birthDate', 'notes', 'tags', 'profilo', 'consensoPrivacy'];
  const update: any = {};
  allowed.forEach(k => { if (req.body[k] !== undefined) update[k] = req.body[k]; });
  if (update.consensoPrivacy === true) update.consensoPrivacyIl = new Date();
  const c = await Client.findByIdAndUpdate(req.params.id, update, { new: true }).select('-accessToken');
  if (!c) return res.status(404).json({ message: 'Cliente non trovato' });
  res.json(c);
});

// POST /api/clients/:id/link-accesso — genera/rigenera il link magico della cartella.
// Quando sarà configurato SMTP, lo stesso token verrà inviato via email.
router.post('/:id/link-accesso', requireElevated, async (req, res) => {
  const c = await Client.findById(req.params.id);
  if (!c) return res.status(404).json({ message: 'Cliente non trovato' });
  c.accessToken = crypto.randomBytes(24).toString('hex');
  c.accessTokenScade = new Date(Date.now() + 30 * 24 * 3600 * 1000);
  await c.save();
  const base = process.env.PUBLIC_SITE_URL || 'http://localhost:5173';
  res.json({ link: `${base}/cartella?t=${c.accessToken}`, scade: c.accessTokenScade });
});

// DELETE /api/clients/:id — elimina la cartella solo se non ha record collegati.
// Con appuntamenti/ordini/consulenze lo storico si perderebbe o resterebbe orfano:
// prima si annullano/eliminano i record, poi la cartella.
router.delete('/:id', async (req, res) => {
  const id = req.params.id;
  const [nApp, nOrd, nCons] = await Promise.all([
    Appointment.countDocuments({ client: id }),
    Order.countDocuments({ client: id }),
    Consultation.countDocuments({ client: id }),
  ]);
  const parti: string[] = [];
  if (nApp) parti.push(`${nApp} appuntamenti`);
  if (nOrd) parti.push(`${nOrd} ordini`);
  if (nCons) parti.push(`${nCons} consulenze armocromia`);
  if (parti.length) {
    return res.status(409).json({ message: `Impossibile eliminare: la cartella ha ${parti.join(' e ')}. Eliminali prima da Agenda/Ordini/Armocromia.` });
  }
  await Client.findByIdAndDelete(id);
  res.json({ message: 'Cartella eliminata' });
});

export default router;
