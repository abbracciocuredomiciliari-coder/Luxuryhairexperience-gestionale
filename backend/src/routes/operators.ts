import { Router } from 'express';
import bcrypt from 'bcryptjs';
import Operator from '../models/Operator';
import Appointment from '../models/Appointment';
import SalonConfig from '../models/SalonConfig';
import { requireAuth, requirePower, signOp } from '../middleware/auth';

const router = Router();
const PIN_OK = (p: any) => /^\d{4,8}$/.test(String(p ?? ''));

// GET /api/operators — pubblico (il sito mostra nomi/reparti disponibili, non dati sensibili)
router.get('/', async (_req, res) => {
  const ops = await Operator.find({ attivo: true }).sort({ ordine: 1, nome: 1 })
    .select('nome reparti');
  res.json(ops);
});

// ── Gestione interna ──
router.get('/all', requireAuth, async (_req, res) => {
  const ops = await Operator.find().sort({ ordine: 1, nome: 1 }).select('+pinHash').lean();
  res.json(ops.map((o: any) => ({ ...o, pinSet: !!o.pinHash, pinHash: undefined })));
});

// POST /api/operators/identify { pin } — PIN personale cassa touch:
// identifica chi sta operando e rilascia il token turno con i permessi.
// Errore generico, nessun indizio.
router.post('/identify', requireAuth, async (req, res) => {
  const pin = String(req.body?.pin || '');
  if (!PIN_OK(pin)) return res.status(400).json({ message: 'PIN non valido' });
  const ops = await Operator.find({ attivo: true, pinHash: { $exists: true, $ne: '' } }).select('+pinHash nome permessi condividiClienti');
  for (const o of ops) {
    if (await bcrypt.compare(pin, (o as any).pinHash)) {
      return res.json({
        op: { _id: o._id, nome: o.nome, permessi: (o as any).permessi || [] },
        token: signOp(o as any),
      });
    }
  }
  // Nessun PIN operatore corrisponde → prova la MASTER key della Sicurezza:
  // il titolare entra come l'operatore marcato 'master' (o come Titolare se
  // non esiste ancora), con permessi pieni su tutto.
  const cfg = await SalonConfig.findOne();
  if (cfg?.masterHash && await bcrypt.compare(pin, cfg.masterHash)) {
    const mo = await Operator.findOne({ attivo: true, permessi: 'master' });
    const master = mo
      ? { _id: mo._id, nome: mo.nome, permessi: ['master'] }
      : { _id: 'master', nome: 'Titolare', permessi: ['master'] };
    return res.json({ op: master, token: signOp(master) });
  }
  return res.status(401).json({ message: 'PIN non riconosciuto' });
});

// POST /api/operators/:id/pin { pin } — il TITOLARE assegna il PIN personale
// cassa touch all'operatore (passkey gestionale). pin:'' lo rimuove.
router.post('/:id/pin', requireAuth, requirePower('admin'), async (req, res) => {
  const pin = String(req.body?.pin ?? '');
  const o = await Operator.findById(req.params.id);
  if (!o) return res.status(404).json({ message: 'Operatore non trovato' });
  if (pin === '') { (o as any).pinHash = undefined; await o.save(); return res.json({ ok: true, pinSet: false }); }
  if (!PIN_OK(pin)) return res.status(400).json({ message: 'PIN cassa: 4–8 cifre' });
  (o as any).pinHash = await bcrypt.hash(pin, 10);
  await o.save();
  res.json({ ok: true, pinSet: true });
});

router.post('/', requireAuth, requirePower('admin'), async (req, res) => {
  const { nome, reparti, turni, descrizione, foto, mostraSito, prenotabile, permessi, condividiClienti } = req.body || {};
  if (!nome) return res.status(400).json({ message: 'Nome obbligatorio' });
  const o = await Operator.create({ nome, reparti: reparti || [], turni, descrizione, foto, mostraSito, prenotabile, permessi: permessi || [], condividiClienti: condividiClienti || [] });
  res.status(201).json(o);
});

router.put('/:id', requireAuth, requirePower('admin'), async (req, res) => {
  const allowed = ['nome', 'reparti', 'attivo', 'ordine', 'turni', 'descrizione', 'foto', 'mostraSito', 'prenotabile', 'permessi', 'condividiClienti'];
  const update: any = {};
  allowed.forEach(k => { if (req.body[k] !== undefined) update[k] = req.body[k]; });
  const o = await Operator.findByIdAndUpdate(req.params.id, update, { new: true });
  if (!o) return res.status(404).json({ message: 'Operatore non trovato' });
  res.json(o);
});

// POST /api/operators/:id/assenze — aggiungi/togli ferie (giorni YYYY-MM-DD)
router.post('/:id/assenze', requireAuth, requirePower('admin'), async (req, res) => {
  const { giorni, rimuovi } = req.body || {};
  if (!Array.isArray(giorni)) return res.status(400).json({ message: 'Elenco giorni obbligatorio' });
  const o = await Operator.findById(req.params.id);
  if (!o) return res.status(404).json({ message: 'Operatore non trovato' });
  const set = new Set(o.assenze || []);
  if (rimuovi) giorni.forEach((g: string) => set.delete(g));
  else giorni.forEach((g: string) => set.add(g));
  o.assenze = [...set].sort();
  await o.save();
  res.json(o);
});

router.delete('/:id', requireAuth, requirePower('admin'), async (req, res) => {
  const n = await Appointment.countDocuments({ operator: req.params.id });
  if (n) return res.status(400).json({ message: `Impossibile eliminare: ha ${n} appuntamenti assegnati. Disattivalo.` });
  const o = await Operator.findByIdAndDelete(req.params.id);
  if (!o) return res.status(404).json({ message: 'Operatore non trovato' });
  res.json({ ok: true });
});

// Appuntamenti senza operatore assegnato (da distribuire manualmente)
router.get('/da-assegnare', requireAuth, async (_req, res) => {
  const apps = await Appointment.find({ operator: { $exists: false }, stato: { $nin: ['annullato', 'completato'] } })
    .populate('client', 'firstName lastName')
    .populate('service', 'nome durataMinuti')
    .sort({ data: 1 });
  res.json(apps);
});

export default router;
