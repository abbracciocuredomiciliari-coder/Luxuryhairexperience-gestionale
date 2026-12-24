import { Router } from 'express';
import Appointment from '../models/Appointment';
import Client from '../models/Client';
import Service from '../models/Service';
import Operator from '../models/Operator';
import Sale from '../models/Sale';
import CashMovement from '../models/CashMovement';
import { requireAuth, isElevated, requirePower, opAttivo } from '../middleware/auth';
import { operatoreOccupato } from '../utils/agenda';
import { waConfermaPrenotazione } from '../services/whatsapp';

const router = Router();
router.use(requireAuth);

const POPULATE = [
  { path: 'client', select: 'firstName lastName email phone origine operatoreOrigine acquisitaDa' },
  { path: 'service', select: 'nome categoria reparto durataMinuti prezzo' },
  { path: 'operator', select: 'nome reparti' },
];

// Contatti coperti di default. Visibili: passkey stealth, operatore master o
// 'rubrica', oppure cliente PROPRIA dell'operatore (operatoreOrigine/acquisitaDa).
const maschera = async (req: any, docs: any) => {
  const op = opAttivo(req);
  // Operatore identificato → valgono i suoi permessi; la passkey sbloccata
  // sulla postazione non scavalca. Elevazione solo senza operatore (admin).
  const rubrica = op
    ? (op.permessi.includes('master') || op.permessi.includes('rubrica'))
    : (!req.headers['x-operator'] && await isElevated(req));
  const uno = !Array.isArray(docs);
  const arr = (uno ? [docs] : docs).map((d: any) => {
    const o = d?.toObject ? d.toObject() : d;
    const c = o?.client;
    if (c && !rubrica && !(!!op?.id && (
      String(c.operatoreOrigine?._id || c.operatoreOrigine || '') === op.id ||
      String(c.acquisitaDa?._id || c.acquisitaDa || '') === op.id ||
      (op.cc || []).includes(String(c.operatoreOrigine?._id || c.operatoreOrigine || '')) ||
      (op.cc || []).includes(String(c.acquisitaDa?._id || c.acquisitaDa || ''))))) {
      if (c.email) c.email = '•••@•••';
      if (c.phone) c.phone = '••••••';
    }
    return o;
  });
  return uno ? arr[0] : arr;
};

// GET /api/appointments?from=&to=&stato=&operatore=&reparto=
router.get('/', async (req, res) => {
  const { from, to, stato, operatore, reparto } = req.query;
  const q: any = {};
  if (from || to) {
    q.data = {};
    if (from) q.data.$gte = new Date(`${from}T00:00:00`);
    if (to) q.data.$lte = new Date(`${to}T23:59:59.999`);
  }
  if (stato) q.stato = stato;
  if (operatore) q.operator = operatore;
  if (reparto) q.reparto = reparto;
  res.json(await maschera(req, await Appointment.find(q).populate(POPULATE).sort({ data: 1 })));
});

router.get('/today', async (req, res) => {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const end = new Date(); end.setHours(23, 59, 59, 999);
  res.json(await maschera(req, await Appointment.find({ data: { $gte: start, $lte: end }, stato: { $ne: 'annullato' } }).populate(POPULATE).sort({ data: 1 })));
});

// POST /api/appointments — nuovo appuntamento interno.
// Se è indicato operator, controllo conflitto sull'intero intervallo.
router.post('/', requirePower('appuntamenti'), async (req, res) => {
  const { clientId, serviceId, data, ora, operatorId, reparto, note, prezzo } = req.body || {};
  if (!clientId || !data || !ora) {
    return res.status(400).json({ message: 'Cliente, data e ora obbligatori' });
  }
  // Servizio opzionale: prenotazioni telefoniche — il servizio si sceglie in negozio
  const service = serviceId ? await Service.findById(serviceId) : null;
  const client = await Client.findById(clientId);
  if (serviceId && !service) return res.status(404).json({ message: 'Servizio non trovato' });
  if (!client) return res.status(404).json({ message: 'Cliente non trovato' });
  const inizio = new Date(`${data}T${ora}:00`);
  // Durata del trattamento: blocco operatore inizio→fine. Se passata a mano
  // (durataMinuti) vince sulla durata standard del servizio.
  const durMin = Number(req.body.durataMinuti);
  const fine = new Date(inizio.getTime() + (durMin > 0 ? durMin : (service?.durataMinuti || 60)) * 60000);

  let operatorDoc = null;
  if (operatorId) {
    operatorDoc = await Operator.findById(operatorId);
    if (!operatorDoc) return res.status(404).json({ message: 'Operatore non trovato' });
    // forzaOverlap: solo dal gestionale (tempi tecnici di posa — es. colore in
    // asciugatura mentre si fa una piega). Il sito non passa mai questo flag.
    if (!req.body.forzaOverlap) {
      const conflitto = await operatoreOccupato(operatorId, inizio, fine);
      if (conflitto) {
        return res.status(409).json({
          message: `${operatorDoc.nome} è già impegnato in quella fascia`,
          conflict: true,
          occupa: { da: conflitto.data, a: conflitto.fine },
        });
      }
    }
  }
  const app = await Appointment.create({
    client: clientId, service: service?._id,
    operator: operatorId || undefined,
    reparto: reparto || service?.reparto || 'parrucchiere',
    operatore: operatorDoc ? '' : (req.body.operatore || ''),
    note, data: inizio, fine, origine: 'interno',
    prezzo: prezzo ?? service?.prezzo ?? 0,
  });
  // Conferma WhatsApp alla cliente (copre chi non ha email) — non blocca la risposta
  waConfermaPrenotazione(client, app, service?.nome || 'appuntamento', operatorDoc?.nome || '');
  res.status(201).json(await maschera(req, await app.populate(POPULATE)));
});

// PATCH /api/appointments/:id — sposta/modifica (ricontrolla i conflitti se cambia l'operatore o l'orario)
router.patch('/:id', requirePower('appuntamenti'), async (req, res) => {
  const app = await Appointment.findById(req.params.id);
  if (!app) return res.status(404).json({ message: 'Appuntamento non trovato' });
  const { data, ora, operatorId, reparto, note, prezzo, serviceId } = req.body || {};

  if (serviceId) {
    const s = await Service.findById(serviceId);
    if (!s) return res.status(404).json({ message: 'Servizio non trovato' });
    app.service = s._id as any;
  }
  // Ricalcolo inizio/fine se data/ora cambiano
  let nuovoInizio = app.data;
  if (data && ora) nuovoInizio = new Date(`${data}T${ora}:00`);
  const durata = Number(req.body.durataMinuti) > 0
    ? Number(req.body.durataMinuti) * 60000
    : serviceId
      ? (await Service.findById(serviceId))!.durataMinuti * 60000
      : app.fine.getTime() - app.data.getTime();
  const nuovaFine = new Date(nuovoInizio.getTime() + durata);

  const nuovoOp = operatorId !== undefined ? (operatorId || undefined) : app.operator;
  if (nuovoOp && !req.body.forzaOverlap) {
    const conflitto = await operatoreOccupato(nuovoOp, nuovoInizio, nuovaFine, app._id);
    if (conflitto) return res.status(409).json({
      message: 'Operatore già impegnato nella nuova fascia',
      conflict: true,
      occupa: { da: conflitto.data, a: conflitto.fine },
    });
  }
  const spostato = nuovoInizio.getTime() !== app.data.getTime();
  app.data = nuovoInizio;
  app.fine = nuovaFine;
  app.operator = nuovoOp as any;
  // Orario spostato → nuovo promemoria WhatsApp e risposta cliente azzerata
  if (spostato || req.body.forzaPromemoria) {
    app.promemoriaInviato = false;
    app.ritardoMin = 0;
    app.rispostaCliente = { tipo: '', il: undefined } as any;
  }
  if (reparto) app.reparto = reparto;
  if (note !== undefined) app.note = note;
  if (prezzo !== undefined) app.prezzo = prezzo;
  await app.save();
  res.json(await maschera(req, await app.populate(POPULATE)));
});

router.patch('/:id/stato', requirePower('appuntamenti'), async (req, res) => {
  const { stato } = req.body || {};
  if (!['prenotato', 'confermato', 'completato', 'annullato', 'no_show'].includes(stato)) {
    return res.status(400).json({ message: 'Stato non valido' });
  }
  const app = await Appointment.findByIdAndUpdate(req.params.id, { stato }, { new: true }).populate(POPULATE);
  if (!app) return res.status(404).json({ message: 'Appuntamento non trovato' });
  res.json(await maschera(req, app));
});

router.delete('/:id', requirePower('appuntamenti'), async (req, res) => {
  await Appointment.findByIdAndDelete(req.params.id);
  res.json({ message: 'Eliminato' });
});

// POST /api/appointments/:id/incassa — l'appuntamento diventa vendita:
// riga tipo 'appuntamento' collegata (rifId), con cliente/operatore/prezzo
// presi dalla prenotazione. Crea il movimento cassa come una vendita da banco
// e segna l'appuntamento come incassato (niente doppi).
router.post('/:id/incassa', requirePower('vendita'), async (req, res) => {
  try {
    const a = await Appointment.findById(req.params.id)
      .populate('operator', 'nome').populate('service', 'nome').populate('client', 'firstName lastName');
    if (!a) return res.status(404).json({ message: 'Appuntamento non trovato' });
    if (a.sale) return res.status(409).json({ message: 'Appuntamento già incassato', saleId: a.sale });
    if (a.stato === 'annullato') return res.status(400).json({ message: 'Appuntamento annullato' });
    const metodo = ['contanti', 'pos', 'mypos', 'bonifico'].includes(req.body?.metodo) ? req.body.metodo : 'contanti';
    const totaleCent = Math.round((a.prezzo || 0) * 100);
    if (!(totaleCent > 0)) return res.status(400).json({ message: "Prezzo mancante: imposta prima il prezzo dell'appuntamento" });
    const opNome = (a.operator as any)?.nome || a.operatore || '';
    const cliNome = `${(a.client as any)?.firstName || ''} ${(a.client as any)?.lastName || ''}`.trim();
    const riga = {
      tipo: 'appuntamento' as const, rifId: a._id,
      descrizione: (a.service as any)?.nome || 'Prestazione',
      reparto: a.reparto || 'parrucchiere',
      quantita: 1, prezzoCent: totaleCent, scontoPerc: 0, prezzoAcquistoCent: 0,
      cliente: a.client?._id, clienteNome: cliNome, operatore: opNome,
    };
    let sale: any = null, lastErr: any = null;
    for (let tent = 0; tent < 3 && !sale; tent++) {
      const ultima = await Sale.findOne().sort({ numero: -1 });
      const numero = (ultima?.numero || 0) + 1;
      const mov = await CashMovement.create({
        tipo: 'entrata', reparto: riga.reparto, metodo,
        importoCent: totaleCent, nota: `Vendita n. ${numero} (da agenda)`,
        automatico: true, collegamento: { tipo: 'sale' },
      });
      try {
        sale = await Sale.create({
          numero, righe: [riga], totaleCent,
          ivaCent: totaleCent - Math.round(totaleCent / 1.22),
          metodo, client: a.client?._id, cashMovement: mov._id,
        });
        mov.collegamento!.rifId = sale._id; await mov.save();
      } catch (e: any) {
        await mov.deleteOne().catch(() => {});
        if (e?.code !== 11000) throw e;
        lastErr = e;
      }
    }
    if (!sale) throw lastErr || new Error('Errore creazione vendita');
    a.sale = sale._id;
    if (a.stato !== 'completato') a.stato = 'completato';
    await a.save();
    res.status(201).json({ sale, appointment: await maschera(req, a) });
  } catch (e: any) {
    res.status(e.status || 500).json({ message: e.message });
  }
});

export default router;
