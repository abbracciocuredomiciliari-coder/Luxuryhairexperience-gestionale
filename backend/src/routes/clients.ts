import { Router } from 'express';
import crypto from 'crypto';
import Client from '../models/Client';
import Appointment from '../models/Appointment';
import Order from '../models/Order';
import Consultation from '../models/Consultation';
import { requireAuth, requirePower, isElevated, opAttivo } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

// Cliente PROPRIA dell'operatore identificato: acquisita da lui o cliente
// originaria sua → i suoi contatti li vede sempre, anche senza 'rubrica'.
export const propria = (c: any, op: any) => {
  if (!op?.id || !c) return false;
  const oo = String(c.operatoreOrigine?._id || c.operatoreOrigine || '');
  const ad = String(c.acquisitaDa?._id || c.acquisitaDa || '');
  const cc = op.cc || [];
  return oo === op.id || ad === op.id || cc.includes(oo) || cc.includes(ad);
};

// Contatti coperti di default. Visibili con: passkey stealth, operatore
// master o con permesso 'rubrica', oppure cliente propria dell'operatore.
const maskContatti = (c: any, vede: boolean) => {
  if (vede) return c.toObject ? c.toObject() : c;
  const o = c.toObject ? c.toObject() : { ...c };
  if (o.email) o.email = '•••@•••';
  if (o.phone) o.phone = '••••••';
  return o;
};
export const contattiOk = async (req: any, c?: any) => {
  const op = opAttivo(req);
  if (op) {
    // Operatore identificato: valgono i SUOI permessi — la passkey sbloccata
    // sulla postazione non scavalca mai rubrica/master.
    if (op.permessi.includes('master') || op.permessi.includes('rubrica')) return true;
    return propria(c, op);
  }
  // Token operatore presente ma scaduto/non valido → contatti coperti,
  // niente ricaduta sull'elevazione passkey.
  if (req.headers['x-operator']) return false;
  return isElevated(req);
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
  const lista = await Client.find(filter).select('-accessToken')
    .populate('operatoreOrigine', 'nome').populate('acquisitaDa', 'nome')
    .sort({ createdAt: -1 }).limit(200);
  res.json(await Promise.all(lista.map(async c => maskContatti(c, await contattiOk(req, c)))));
});

// GET /api/clients/compleanni/oggi — le festeggiate di oggi (per auguri e controllo buoni)
router.get('/compleanni/oggi', async (req, res) => {
  const oggi = new Date();
  const m = oggi.getMonth() + 1, g = oggi.getDate();
  const lista = await Client.find({ birthDate: { $exists: true, $ne: null } })
    .select('firstName lastName phone email birthDate buonoCompleanno');
  const delGiorno = lista.filter(c => {
    const d = new Date(c.birthDate!);
    return d.getMonth() + 1 === m && d.getDate() === g;
  });
  res.json(await Promise.all(delGiorno.map(async c => maskContatti(c, await contattiOk(req, c)))));
});

// POST /api/clients/auguri/ora — rilancia subito il controllo compleanni (test o
// dopo aver attivato SMTP). Protetto: non deve essere alla portata del personale.
router.post('/auguri/ora', requirePower('admin'), async (_req, res) => {
  const { inviaAuguriOggi } = await import('../jobs/compleanni');
  res.json(await inviaAuguriOggi());
});

// PATCH /api/clients/:id/buono — spunta il buono piega gratuita come utilizzato
// in cassa (o annulla la spunta con {utilizzato:false})
router.patch('/:id/buono', async (req, res) => {
  const c = await Client.findById(req.params.id);
  if (!c) return res.status(404).json({ message: 'Cliente non trovato' });
  if (!c.buonoCompleanno?.codice) return res.status(400).json({ message: 'Nessun buono compleanno emesso' });
  const usato = req.body?.utilizzato !== false;
  c.buonoCompleanno.utilizzato = usato;
  c.buonoCompleanno.utilizzatoIl = usato ? new Date() : undefined;
  await c.save();
  res.json({ ok: true, buono: c.buonoCompleanno });
});

// GET /api/clients/:id — cartella completa + storico appuntamenti
router.get('/:id', async (req, res) => {
  const client = await Client.findById(req.params.id).select('-accessToken')
    .populate('operatoreOrigine', 'nome').populate('acquisitaDa', 'nome');
  if (!client) return res.status(404).json({ message: 'Cliente non trovato' });
  const appuntamenti = await Appointment.find({ client: client._id })
    .populate('service', 'nome categoria durataMinuti prezzo')
    .sort({ data: -1 });
  res.json({ client: maskContatti(client, await contattiOk(req, client)), appuntamenti });
});

// POST /api/clients — nuova cartella manuale
router.post('/', async (req, res) => {
  const { firstName, lastName, email, phone, notes, consensoPrivacy, origine, operatoreOrigine } = req.body || {};
  if (!firstName) return res.status(400).json({ message: 'Nome obbligatorio' });
  if (email) {
    const exists = await Client.findOne({ email: String(email).toLowerCase() });
    if (exists) return res.status(409).json({ message: 'Esiste già una cartella con questa email', clientId: exists._id });
  }
  const c = await Client.create({
    firstName, lastName, email: String(email || '').toLowerCase(), phone, notes,
    consensoPrivacy: !!consensoPrivacy, consensoPrivacyIl: consensoPrivacy ? new Date() : undefined,
    origine: origine === 'operatore' && operatoreOrigine ? 'operatore' : 'salone',
    operatoreOrigine: origine === 'operatore' && operatoreOrigine ? operatoreOrigine : null,
  });
  res.status(201).json(c);
});

// PATCH /api/clients/:id/acquisizione — l'operatore ha fatto diventare sua una
// cliente del salone: si segna acquisitaDa ma l'origine resta 'salone'.
// { rimuovi: true } annulla l'acquisizione.
router.patch('/:id/acquisizione', async (req, res) => {
  const c = await Client.findById(req.params.id);
  if (!c) return res.status(404).json({ message: 'Cliente non trovato' });
  if (req.body?.rimuovi) {
    c.acquisitaDa = null as any; c.acquisitaIl = undefined as any;
  } else {
    const { operatoreId } = req.body || {};
    if (!operatoreId) return res.status(400).json({ message: 'Operatore obbligatorio' });
    if (c.origine === 'operatore') {
      return res.status(400).json({ message: 'La cliente è già originaria di un operatore' });
    }
    c.acquisitaDa = operatoreId;
    c.acquisitaIl = new Date();
  }
  await c.save();
  res.json(await c.populate([{ path: 'operatoreOrigine', select: 'nome' }, { path: 'acquisitaDa', select: 'nome' }]));
});

// PATCH /api/clients/:id/proprietario — riassegna la cliente a un operatore
// (o al salone): unico proprietario coerente per il conteggio "clienti propri".
// { operatoreId: id } = cliente di quell'operatore; { operatoreId: null } = salone.
router.patch('/:id/proprietario', async (req, res) => {
  const c = await Client.findById(req.params.id);
  if (!c) return res.status(404).json({ message: 'Cliente non trovato' });
  const operatoreId = req.body?.operatoreId || null;
  if (operatoreId) {
    const op = await import('../models/Operator').then(m => m.default.findById(operatoreId));
    if (!op) return res.status(404).json({ message: 'Operatore non trovato' });
    if (c.origine === 'operatore') {
      c.operatoreOrigine = operatoreId;
      c.acquisitaDa = null as any; c.acquisitaIl = undefined as any;
    } else {
      c.acquisitaDa = operatoreId; c.acquisitaIl = new Date();
      c.operatoreOrigine = null as any;
    }
  } else {
    // Rilasciata al salone: nessun proprietario
    c.operatoreOrigine = null as any;
    c.acquisitaDa = null as any; c.acquisitaIl = undefined as any;
    c.origine = 'salone';
  }
  await c.save();
  res.json(await c.populate([{ path: 'operatoreOrigine', select: 'nome' }, { path: 'acquisitaDa', select: 'nome' }]));
});

// PATCH /api/clients/:id — aggiorna anagrafica/profilo/note
router.patch('/:id', async (req, res) => {
  const allowed = ['firstName', 'lastName', 'phone', 'email', 'birthDate', 'notes', 'tags', 'profilo', 'consensoPrivacy'];
  if (req.body.email !== undefined) {
    const em = String(req.body.email || '').toLowerCase().trim();
    const duplicata = em ? await Client.findOne({ email: em, _id: { $ne: req.params.id } }) : null;
    if (duplicata) return res.status(409).json({ message: `Questa email è già di ${duplicata.firstName} ${duplicata.lastName}` });
    req.body.email = em;
  }
  const update: any = {};
  allowed.forEach(k => { if (req.body[k] !== undefined) update[k] = req.body[k]; });
  if (update.consensoPrivacy === true) update.consensoPrivacyIl = new Date();
  const c = await Client.findByIdAndUpdate(req.params.id, update, { new: true }).select('-accessToken')
    .populate('operatoreOrigine', 'nome').populate('acquisitaDa', 'nome');
  if (!c) return res.status(404).json({ message: 'Cliente non trovato' });
  res.json(maskContatti(c, await contattiOk(req, c)));
});

// POST /api/clients/:id/link-accesso — genera/rigenera il link magico della cartella.
// Quando sarà configurato SMTP, lo stesso token verrà inviato via email.
router.post('/:id/link-accesso', requirePower('admin'), async (req, res) => {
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
