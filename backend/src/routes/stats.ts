import { Router } from 'express';
import Appointment from '../models/Appointment';
import Client from '../models/Client';
import Operator from '../models/Operator';
import { requireAuth, requirePower } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

// GET /api/stats/operatori?mese=YYYY-MM — report mensile lavoro operatori.
// "Clienti proprie" = cliente originaria dell'operatore (operatoreOrigine)
// oppure cliente del salone che l'operatore ha acquisito (acquisitaDa).
// Il fatturato si calcola solo sugli appuntamenti completati.
router.get('/operatori', requirePower('storico'), async (req, res) => {
  const [y, m] = String(req.query.mese || '').split('-').map(Number);
  const now = new Date();
  const anno = y > 2000 ? y : now.getFullYear();
  const mese = m >= 1 && m <= 12 ? m : now.getMonth() + 1;
  const from = new Date(anno, mese - 1, 1);
  const to = new Date(anno, mese, 1);

  const [apps, ops, acquisite] = await Promise.all([
    Appointment.find({ data: { $gte: from, $lt: to }, stato: { $ne: 'annullato' } })
      .populate('client', 'origine operatoreOrigine acquisitaDa').lean(),
    Operator.find({}).lean(),
    Client.find({ acquisitaDa: { $ne: null }, acquisitaIl: { $gte: from, $lt: to } })
      .select('acquisitaDa').lean(),
  ]);

  const righe = ops.map(o => {
    const id = String(o._id);
    const mie = apps.filter(a => a.operator && String(a.operator) === id);
    const comp = mie.filter(a => a.stato === 'completato');
    const propria = (a: any) => a.client &&
      (String((a.client as any).operatoreOrigine) === id || String((a.client as any).acquisitaDa) === id);
    const compProprie = comp.filter(propria);
    return {
      operatore: { _id: o._id, nome: o.nome, attivo: o.attivo },
      appuntamenti: mie.length,
      completati: comp.length,
      appuntamentiClientiProprie: compProprie.length,
      fatturato: comp.reduce((s, a: any) => s + (a.prezzo || 0), 0),
      fatturatoClientiProprie: compProprie.reduce((s, a: any) => s + (a.prezzo || 0), 0),
      clientiAcquisite: acquisite.filter((c: any) => String(c.acquisitaDa) === id).length,
    };
  });

  const senzaOp = apps.filter(a => !a.operator);
  res.json({
    mese: `${anno}-${String(mese).padStart(2, '0')}`,
    righe,
    nonAssegnati: senzaOp.length,
    totaleFatturatoSenzaOp: senzaOp.filter(a => a.stato === 'completato').reduce((s, a: any) => s + (a.prezzo || 0), 0),
  });
});

export default router;
