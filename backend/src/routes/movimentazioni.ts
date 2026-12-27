import { Router } from 'express';
import AuditLog from '../models/AuditLog';
import { requireAuth, requirePower } from '../middleware/auth';

const router = Router();
// SOLO master: registro credenziali — chiunque altro (operatore o non
// identificato) prende 403 e non vede nemmeno che esiste.
router.use(requireAuth, requirePower('master'));

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// GET /api/movimentazioni — registro filtrabile: ?op=nome&dal=YYYY-MM-DD&al=&q=&limite=
router.get('/', async (req, res) => {
  const { op, dal, al, q } = req.query as Record<string, string>;
  const filtro: any = {};
  if (op) filtro.operatore = op;
  if (dal || al) {
    filtro.createdAt = {};
    if (dal) filtro.createdAt.$gte = new Date(`${dal}T00:00:00`);
    if (al) filtro.createdAt.$lte = new Date(`${al}T23:59:59.999`);
  }
  if (q) {
    const re = new RegExp(esc(String(q)), 'i');
    filtro.$or = [{ azione: re }, { path: re }, { dettagli: re }, { operatore: re }];
  }
  const righe = await AuditLog.find(filtro).sort({ createdAt: -1 })
    .limit(Math.min(Number(req.query.limite) || 800, 2000)).lean();
  res.json(righe);
});

// GET /api/movimentazioni/operatori — nomi presenti nel registro (per il filtro)
router.get('/operatori', async (_req, res) => {
  res.json((await AuditLog.distinct('operatore')).sort());
});

// GET /api/movimentazioni/giorni — conteggio per operatore+giorno (riepilogo)
router.get('/giorni', async (req, res) => {
  const { op } = req.query as Record<string, string>;
  const match: any = op ? { operatore: op } : {};
  const agg = await AuditLog.aggregate([
    { $match: match },
    { $group: {
      _id: { op: '$operatore', giorno: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } } },
      n: { $sum: 1 },
      negati: { $sum: { $cond: [{ $gte: ['$esito', 400] }, 1, 0] } },
    } },
    { $sort: { '_id.op': 1, '_id.giorno': -1 } },
    { $limit: 500 },
  ]);
  res.json(agg);
});

export default router;
