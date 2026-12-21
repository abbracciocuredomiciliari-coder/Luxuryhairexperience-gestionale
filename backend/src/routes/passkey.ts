import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import SalonConfig from '../models/SalonConfig';
import { requireAuth, requireRole, requirePower, isElevated, invalidatePvCache, AuthRequest } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret';
const PIN_OK = (p: any) => typeof p === 'string' && /^[0-9]{4,8}$/.test(p);

const cfgDoc = () => SalonConfig.findOneAndUpdate({}, { $setOnInsert: {} }, { new: true, upsert: true });

// GET /api/passkey/stato — il frontend sa se mostrare lucchetti e se è sbloccato
router.get('/stato', async (req, res) => {
  const cfg = await SalonConfig.findOne().lean();
  res.json({ configurata: !!cfg?.passkeyHash, sbloccata: await isElevated(req) });
});

// POST /api/passkey/unlock { pin } → token elevato 2h (header x-elevation)
router.post('/unlock', async (req, res) => {
  const cfg = await SalonConfig.findOne().lean();
  if (!cfg?.passkeyHash) return res.status(400).json({ message: 'Passkey non ancora configurata' });
  const ok = await bcrypt.compare(String(req.body?.pin || ''), cfg.passkeyHash);
  if (!ok) return res.status(403).json({ message: 'Passkey errata' }); // niente flag 'locked': non deve riaprire il modal PIN
  const token = jwt.sign({ type: 'elev', pv: cfg.passkeyVersion || 1 }, JWT_SECRET, { expiresIn: '2h' });
  res.json({ elevation: token, scadeOre: 2 });
});

// POST /api/passkey/setup { passkey, master } — prima configurazione.
// Solo utente admin e solo se non esiste ancora (poi il cambio vuole il master).
router.post('/setup', requireRole('admin'), async (req, res) => {
  const esiste = await SalonConfig.findOne().lean();
  if (esiste?.passkeyHash) return res.status(409).json({ message: 'Passkey già configurata: serve il master per cambiarla' });
  const { passkey, master } = req.body || {};
  if (!PIN_OK(passkey)) return res.status(400).json({ message: 'Passkey: 4–8 cifre' });
  if (!PIN_OK(master)) return res.status(400).json({ message: 'Master key: 4–8 cifre' });
  if (passkey === master) return res.status(400).json({ message: 'Passkey e master devono essere diversi' });
  const cfg = await cfgDoc();
  cfg.passkeyHash = await bcrypt.hash(String(passkey), 10);
  cfg.masterHash = await bcrypt.hash(String(master), 10);
  cfg.passkeyVersion = 1;
  await cfg.save();
  invalidatePvCache();
  res.json({ message: 'Passkey configurata — conserva il master in un posto sicuro (serve per cambiarla)' });
});

// POST /api/passkey/cambia { master, nuovo } — cambia la passkey delle
// funzioni protette. Richiede il MASTER (diverso dalla passkey, solo titolari).
// Incrementa la versione → tutti gli sblocchi attivi decadono subito.
router.post('/cambia', requirePower('admin'), async (req, res) => {
  const { master, nuovo } = req.body || {};
  if (!PIN_OK(nuovo)) return res.status(400).json({ message: 'Nuova passkey: 4–8 cifre' });
  const cfg = await cfgDoc();
  if (!cfg.masterHash) return res.status(400).json({ message: 'Passkey non configurata' });
  const ok = await bcrypt.compare(String(master || ''), cfg.masterHash);
  if (!ok) return res.status(403).json({ message: 'Master key errata' });
  cfg.passkeyHash = await bcrypt.hash(String(nuovo), 10);
  cfg.passkeyVersion = (cfg.passkeyVersion || 1) + 1;
  await cfg.save();
  invalidatePvCache();
  res.json({ message: 'Passkey aggiornata — tutti gli sblocchi precedenti sono stati revocati' });
});

// POST /api/passkey/master { master, nuovoMaster } — ruota anche il master
router.post('/master', requirePower('admin'), async (req, res) => {
  const { master, nuovoMaster } = req.body || {};
  if (!PIN_OK(nuovoMaster)) return res.status(400).json({ message: 'Nuovo master: 4–8 cifre' });
  const cfg = await cfgDoc();
  if (!cfg.masterHash) return res.status(400).json({ message: 'Passkey non configurata' });
  const ok = await bcrypt.compare(String(master || ''), cfg.masterHash);
  if (!ok) return res.status(403).json({ message: 'Master key errata' });
  cfg.masterHash = await bcrypt.hash(String(nuovoMaster), 10);
  await cfg.save();
  res.json({ message: 'Master key aggiornata' });
});

export default router;
