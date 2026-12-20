import { Router } from 'express';
import SalonConfig, { SALONE_DEFAULT } from '../models/SalonConfig';
import { requireAuth, requirePower } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

const ORA = /^([01]\d|2[0-3]):[0-5]\d$/;

// GET /api/salon — turni del salone (default se mai configurato)
router.get('/', async (_req, res) => {
  const cfg = await SalonConfig.findOne().lean();
  res.json({ turni: cfg?.turni?.length ? cfg.turni : SALONE_DEFAULT });
});

// PUT /api/salon — salva i 7 giorni. turni[0]=dom … turni[6]=sab.
router.put('/', requirePower('admin'), async (req, res) => {
  const turni = req.body?.turni;
  if (!Array.isArray(turni) || turni.length !== 7) {
    return res.status(400).json({ message: 'Servono i 7 giorni della settimana' });
  }
  for (const t of turni) {
    if (!t || !ORA.test(t.inizio) || !ORA.test(t.fine)) {
      return res.status(400).json({ message: 'Orari non validi (HH:MM)' });
    }
    if (t.pausaInizio && !ORA.test(t.pausaInizio)) return res.status(400).json({ message: 'Pausa non valida' });
    if (t.pausaFine && !ORA.test(t.pausaFine)) return res.status(400).json({ message: 'Pausa non valida' });
  }
  const cfg = await SalonConfig.findOneAndUpdate({}, { turni }, { new: true, upsert: true });
  res.json(cfg);
});

export default router;
