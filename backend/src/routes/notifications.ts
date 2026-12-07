import { Router } from 'express';
import Order from '../models/Order';
import Appointment from '../models/Appointment';
import { requireAuth } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

// GET /api/notifications/recenti?dopo=<ISO>
// Ordini e prenotazioni arrivati DAL SITO dopo la data indicata (default: ultime 24h).
// Il gestionale li usa per il popup "nuovo ordine / nuova prenotazione".
router.get('/recenti', async (req, res) => {
  const dopoParam = String(req.query.dopo || '');
  const dopo = dopoParam && !isNaN(Date.parse(dopoParam))
    ? new Date(dopoParam)
    : new Date(Date.now() - 24 * 3600 * 1000);

  const [ordini, appuntamenti] = await Promise.all([
    Order.find({ origine: 'sito', createdAt: { $gt: dopo }, stato: { $ne: 'annullato' } })
      .populate('client', 'firstName lastName')
      .sort({ createdAt: -1 }).limit(50).lean(),
    Appointment.find({ origine: 'sito', createdAt: { $gt: dopo }, stato: { $ne: 'annullato' } })
      .populate('client', 'firstName lastName email')
      .populate('service', 'nome')
      .populate('operator', 'nome')
      .sort({ createdAt: -1 }).limit(50).lean(),
  ]);

  res.json({
    ordini: ordini.map(o => ({
      id: String(o._id),
      numero: o.numero,
      cliente: (o.client as any)?.firstName
        ? `${(o.client as any).firstName} ${(o.client as any).lastName}`.trim()
        : o.clienteLibero || 'Cliente',
      email: o.email, telefono: o.telefono,
      consegna: o.consegna, indirizzo: o.indirizzo,
      totaleCent: o.totaleCent,
      articoli: o.righe.map(r => `${r.quantita}× ${r.descrizione}`).join(', '),
      createdAt: o.createdAt,
    })),
    appuntamenti: appuntamenti.map(a => ({
      id: String(a._id),
      cliente: (a.client as any)?.firstName
        ? `${(a.client as any).firstName} ${(a.client as any).lastName}`.trim()
        : 'Cliente',
      email: (a.client as any)?.email || '',
      servizio: (a.service as any)?.nome || '',
      operatore: (a.operator as any)?.nome || '',
      data: a.data, fine: a.fine,
      createdAt: a.createdAt,
    })),
  });
});

export default router;
