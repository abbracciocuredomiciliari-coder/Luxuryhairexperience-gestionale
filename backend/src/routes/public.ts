import { Router } from 'express';
import crypto from 'crypto';
import mongoose from 'mongoose';
import Client from '../models/Client';
import Service from '../models/Service';
import Appointment from '../models/Appointment';
import Operator from '../models/Operator';
import Product from '../models/Product';
import Order from '../models/Order';
import SiteMedia from '../models/SiteMedia';
import { slotOperatore, operatoriReparto, operatoreOccupato } from '../utils/agenda';
import { mailPrenCliente, mailPrenSalone, mailOrdCliente, mailOrdSalone, mailLinkCartella } from '../utils/mailer';
import { waConfermaPrenotazione, waInvia } from '../services/whatsapp';

const router = Router();

// Servizio "ombrello" interno: permette la prenotazione libera anche senza
// listino attivo. Creato una volta sola, mai esposto nel listino.
const generico = async () => {
  let s = await Service.findOne({ interno: true });
  if (!s) s = await Service.create({
    nome: 'Prenotazione libera', categoria: 'Generale', reparto: 'altro',
    durataMinuti: 60, prezzo: 0, attivo: true, interno: true,
  });
  return s;
};

// Operatori eleggibili: servizio interno → qualsiasi operatore attivo PRENOTABILE
const opsPer = async (service: any) =>
  service?.interno ? await Operator.find({ attivo: true, prenotabile: { $ne: false } }).sort({ nome: 1 }) : operatoriReparto(service.reparto);

// GET /api/public/services — listino attivo per il sito
router.get('/services', async (_req, res) => {
  res.json(await Service.find({ attivo: true, interno: { $ne: true } }).sort({ ordine: 1, nome: 1 }));
});

// GET /api/public/operatori?reparto= — nomi operatori del reparto (vuoto = tutti gli attivi)
router.get('/operatori', async (req, res) => {
  const reparto = req.query.reparto as string;
  const ops = reparto ? await operatoriReparto(reparto) : await Operator.find({ attivo: true, prenotabile: { $ne: false } }).sort({ nome: 1 });
  res.json(ops.map(o => ({ _id: o._id, nome: o.nome, reparti: o.reparti })));
});

// GET /api/public/squadra — "La nostra squadra": operatori attivi e visibili
// sul sito con foto e descrizione pubblica
router.get('/squadra', async (_req, res) => {
  const ops = await Operator.find({ attivo: true, mostraSito: { $ne: false } })
    .select('nome reparti descrizione foto')
    .sort({ ordine: 1, nome: 1 });
  res.json(ops.map(o => ({
    _id: o._id,
    nome: o.nome,
    reparti: o.reparti,
    descrizione: o.descrizione,
    foto: o.foto?.dati ? `data:${o.foto.tipo};base64,${o.foto.dati}` : '',
  })));
});

// GET /api/public/slots?serviceId=&data=&operatorId=
// Se operatorId: fasce di quell'operatore. Altrimenti: fasce libere su ALMENO
// un operatore del reparto del servizio (restituisce anche chi è libero).
router.get('/slots', async (req, res) => {
  const { serviceId, data, operatorId } = req.query as any;
  if (!serviceId || (serviceId !== 'generico' && !mongoose.isValidObjectId(serviceId)) || (operatorId && !mongoose.isValidObjectId(operatorId))) {
    return res.status(400).json({ message: 'Servizio e data obbligatori' });
  }
  const service = serviceId === 'generico' ? await generico() : await Service.findById(serviceId);
  if (!service || !data) return res.status(400).json({ message: 'Servizio e data obbligatori' });
  const giorno = new Date(`${data}T12:00:00`);
  if (isNaN(giorno.getTime())) return res.status(400).json({ message: 'Data non valida' });

  let ops: any[];
  if (operatorId) {
    const o = await Operator.findById(operatorId);
    ops = o && o.attivo ? [o] : [];
  } else {
    ops = await opsPer(service);
  }
  if (!ops.length) return res.json({ data, slots: [], operatori: [] });

  const perOperatore: Record<string, { ora: string; libera: boolean }[]> = {};
  for (const o of ops) perOperatore[String(o._id)] = await slotOperatore(o, data, service.durataMinuti);

  // Unione delle fasce: libera se almeno un operatore è libero
  const orari = new Set<string>();
  Object.values(perOperatore).forEach(list => list.forEach(s => orari.add(s.ora)));
  const slots = [...orari].sort().map(ora => ({
    ora,
    libera: ops.some(o => perOperatore[String(o._id)]?.find(s => s.ora === ora)?.libera),
    operatori: ops.filter(o => perOperatore[String(o._id)]?.find(s => s.ora === ora)?.libera).map(o => String(o._id)),
  }));
  res.json({ data, durata: service.durataMinuti, slots });
});

// POST /api/public/prenota — prenotazione dal sito.
// Se non è scelto l'operatore, assegna il primo libero del reparto.
router.post('/prenota', async (req, res) => {
  const { serviceId, data, ora, operatorId, firstName, lastName, email, phone, note, consensoPrivacy } = req.body || {};
  const telDigits = String(phone || '').replace(/\D/g, '');
  if (!serviceId || (serviceId !== 'generico' && !mongoose.isValidObjectId(serviceId)) || !data || !ora || !firstName || telDigits.length < 6) {
    return res.status(400).json({ message: 'Servizio, data, ora, nome e numero di telefono obbligatori' });
  }
  if (!consensoPrivacy) return res.status(400).json({ message: 'Serve il consenso privacy per prenotare' });
  const service = serviceId === 'generico' ? await generico() : await Service.findById(serviceId);
  if (!service || !service.attivo) return res.status(404).json({ message: 'Servizio non disponibile' });

  const inizio = new Date(`${data}T${ora}:00`);
  if (inizio <= new Date()) return res.status(400).json({ message: 'La fascia scelta è nel passato' });
  const fine = new Date(inizio.getTime() + service.durataMinuti * 60000);

  // Scelta operatore: richiesto oppure primo libero del reparto
  let operatore: any = null;
  if (operatorId) {
    if (!mongoose.isValidObjectId(operatorId)) return res.status(404).json({ message: 'Operatore non trovato' });
    operatore = await Operator.findById(operatorId);
    if (!operatore) return res.status(404).json({ message: 'Operatore non trovato' });
    if (operatore.prenotabile === false) return res.status(403).json({ message: 'Operatore non prenotabile dal sito' });
    if (await operatoreOccupato(operatore._id, inizio, fine)) {
      return res.status(409).json({ message: `${operatore.nome} è già impegnato in quella fascia` });
    }
  } else {
    const ops = await opsPer(service);
    for (const o of ops) {
      if (!(await operatoreOccupato(o._id, inizio, fine))) { operatore = o; break; }
    }
    if (!operatore) return res.status(409).json({ message: 'La fascia è appena stata occupata: scegline un\'altra' });
  }

  const mail = String(email || '').toLowerCase().trim();
  // Cliente abbinato per TELEFONO (cifre finali: tollera +39/spazi) — la mail,
  // se data, è un abbinamento secondario.
  const telCore = telDigits.length > 10 ? telDigits.slice(-10) : telDigits;
  const telRe = new RegExp(telCore.split('').join('\\D*') + '$');
  const cerca: any[] = [{ phone: telRe }];
  if (mail) cerca.push({ email: mail });
  let client = await Client.findOne({ $or: cerca });
  if (!client) {
    client = await Client.create({
      firstName, lastName: lastName || '', email: mail, phone: String(phone).trim(),
      consensoPrivacy: true, consensoPrivacyIl: new Date(),
    });
  } else {
    if (!client.phone) client.phone = String(phone).trim();
    if (mail && !client.email) client.email = mail;
    if (!client.consensoPrivacy) { client.consensoPrivacy = true; client.consensoPrivacyIl = new Date(); }
    await client.save();
  }

  const app = await Appointment.create({
    client: client._id, service: service._id, operator: operatore._id,
    reparto: service.reparto, data: inizio, fine, origine: 'sito',
    note: note || '', prezzo: service.prezzo,
  });

  if (!client.accessToken || !client.accessTokenScade || client.accessTokenScade < new Date()) {
    client.accessToken = crypto.randomBytes(24).toString('hex');
    client.accessTokenScade = new Date(Date.now() + 30 * 24 * 3600 * 1000);
    await client.save();
  }
  const base = process.env.PUBLIC_SITE_URL || 'http://localhost:5173';
  const linkCartella = `${base}/cartella?t=${client.accessToken}`;
  const nomeCliente = `${client.firstName} ${client.lastName}`.trim();
  // Mail di conferma solo se la cliente ha lasciato l'email (facoltativa)
  if (mail) mailPrenCliente({
    to: mail, nome: client.firstName, servizio: service.nome, operatore: operatore.nome,
    data: inizio, fine, prezzoCent: app.prezzo, linkCartella,
  });
  mailPrenSalone({
    cliente: nomeCliente, email: mail, telefono: client.phone || phone || '',
    servizio: service.nome, operatore: operatore.nome, data: inizio, fine,
  });
  // Conferma WhatsApp: canale principale (il telefono è obbligatorio)
  waConfermaPrenotazione(client, app, service.nome, operatore.nome);
  res.status(201).json({
    prenotazione: {
      id: String(app._id),
      servizio: service.nome,
      operatore: operatore.nome,
      data: inizio,
      fine,
      prezzo: app.prezzo,
      stato: app.stato,
    },
    linkCartella,
    messaggio: mail
      ? 'Prenotazione registrata. Conferma e promemoria via WhatsApp ed email.'
      : 'Prenotazione registrata. Ti arrivano conferma e promemoria su WhatsApp.',
  });
});

// GET /api/public/cartella?t=token — cartella cliente via link magico
router.get('/cartella', async (req, res) => {
  const t = String(req.query.t || '');
  if (!t) return res.status(401).json({ message: 'Link non valido' });
  const client = await Client.findOne({ accessToken: t });
  if (!client || !client.accessTokenScade || client.accessTokenScade < new Date()) {
    return res.status(401).json({ message: 'Link scaduto: richiedine uno nuovo' });
  }
  const appuntamenti = await Appointment.find({ client: client._id })
    .populate('service', 'nome categoria durataMinuti prezzo')
    .populate('operator', 'nome')
    .sort({ data: -1 });
  const ordini = await Order.find({ client: client._id }).sort({ createdAt: -1 }).limit(50);
  res.json({
    cliente: { firstName: client.firstName, lastName: client.lastName, email: client.email },
    appuntamenti,
    ordini,
  });
});

// POST /api/public/cartella/annulla — annulla appuntamento futuro (libera la fascia)
router.post('/cartella/annulla', async (req, res) => {
  const { t, appointmentId } = req.body || {};
  const client = await Client.findOne({ accessToken: t || '' });
  if (!client || !client.accessTokenScade || client.accessTokenScade < new Date()) {
    return res.status(401).json({ message: 'Link scaduto' });
  }
  const app = mongoose.isValidObjectId(appointmentId)
    ? await Appointment.findOne({ _id: appointmentId, client: client._id })
    : null;
  if (!app) return res.status(404).json({ message: 'Appuntamento non trovato' });
  if (app.data < new Date()) return res.status(400).json({ message: 'Non puoi annullare un appuntamento passato' });
  app.stato = 'annullato';
  app.rispostaCliente = { tipo: 'annulla', il: new Date() } as any;
  await app.save();
  res.json({ message: 'Appuntamento annullato' });
});

// POST /api/public/cartella/conferma — dal link del promemoria WhatsApp:
// la cliente conferma l'arrivo (→ stato 'confermato', badge in agenda).
router.post('/cartella/conferma', async (req, res) => {
  const { t, appointmentId } = req.body || {};
  const client = await Client.findOne({ accessToken: t || '' });
  if (!client || !client.accessTokenScade || client.accessTokenScade < new Date()) {
    return res.status(401).json({ message: 'Link scaduto' });
  }
  const app = mongoose.isValidObjectId(appointmentId)
    ? await Appointment.findOne({ _id: appointmentId, client: client._id })
    : null;
  if (!app) return res.status(404).json({ message: 'Appuntamento non trovato' });
  if (app.stato === 'annullato') return res.status(400).json({ message: 'Appuntamento annullato' });
  app.stato = 'confermato';
  app.ritardoMin = 0;
  app.rispostaCliente = { tipo: 'conferma', il: new Date() } as any;
  await app.save();
  res.json({ message: 'Appuntamento confermato — ti aspettiamo!' });
});

// POST /api/public/cartella/ritardo — "faccio tardi": conferma + avviso di
// N minuti di ritardo (badge 🕐 +N' sull'appuntamento in agenda).
router.post('/cartella/ritardo', async (req, res) => {
  const { t, appointmentId, minuti } = req.body || {};
  const min = Number(minuti);
  if (![10, 15, 20, 30, 45, 60].includes(min)) {
    return res.status(400).json({ message: 'Ritardo non valido' });
  }
  const client = await Client.findOne({ accessToken: t || '' });
  if (!client || !client.accessTokenScade || client.accessTokenScade < new Date()) {
    return res.status(401).json({ message: 'Link scaduto' });
  }
  const app = mongoose.isValidObjectId(appointmentId)
    ? await Appointment.findOne({ _id: appointmentId, client: client._id })
    : null;
  if (!app) return res.status(404).json({ message: 'Appuntamento non trovato' });
  if (app.stato === 'annullato') return res.status(400).json({ message: 'Appuntamento annullato' });
  if (app.stato === 'confermato' || app.stato === 'prenotato') app.stato = 'confermato';
  app.ritardoMin = min;
  app.rispostaCliente = { tipo: 'ritardo', il: new Date() } as any;
  await app.save();
  res.json({ message: `Grazie! Abbiamo segnato ${min} minuti di ritardo — ti aspettiamo.` });
});

// ── Shop online ──────────────────────────────────────────────────

// GET /api/public/media — posizioni media personalizzate del sito
// (chiave → url/poster/caption). Il sito unisce con i contenuti di default.
router.get('/media', async (_req, res) => {
  const docs = await SiteMedia.find({}).select('key kind url poster caption').lean();
  const map: Record<string, any> = {};
  for (const d of docs) map[d.key] = { kind: d.kind, url: d.url, poster: d.poster, caption: d.caption };
  res.json(map);
});

// GET /api/public/shop — articoli vendibili online (solo dati vetrina)
router.get('/shop', async (_req, res) => {
  const prodotti = await Product.find({ attivo: true, vendibileOnline: true })
    .select('nome categoria descrizione prezzoCent giacenza immagine')
    .sort({ categoria: 1, nome: 1 });
  res.json(prodotti.map(p => ({
    _id: p._id, nome: p.nome, categoria: p.categoria, descrizione: p.descrizione,
    prezzoCent: p.prezzoCent, disponibile: p.giacenza > 0,
    immagine: p.immagine?.dati ? `data:${p.immagine.tipo};base64,${p.immagine.dati}` : '',
  })));
});

// POST /api/public/shop/ordine — ordine online: scarico scorte atomico,
// nessun pagamento online (ritiro/consegna, pagamento alla consegna o in negozio)
router.post('/shop/ordine', async (req, res) => {
  const { righe, firstName, lastName, email, phone, consegna, indirizzo, note } = req.body || {};
  if (!Array.isArray(righe) || !righe.length) return res.status(400).json({ message: 'Carrello vuoto' });
  if (!firstName || !email) return res.status(400).json({ message: 'Nome ed email obbligatori' });

  // Scarico scorte atomico riga per riga; solo articoli vendibili online
  const scaricate: any[] = [];
  const righeOk: any[] = [];
  try {
    for (const r of righe) {
      const p = await Product.findOneAndUpdate(
        { _id: r.productId, attivo: true, vendibileOnline: true, giacenza: { $gte: r.quantita } },
        { $inc: { giacenza: -r.quantita } }, { new: true },
      );
      if (!p) {
        const esiste = await Product.findById(r.productId);
        throw Object.assign(new Error(
          !esiste ? 'Articolo non disponibile'
            : esiste.giacenza < r.quantita ? `Disponibilità esaurita: ${esiste.nome} (rimasti ${esiste.giacenza})`
            : `${esiste.nome} non è vendibile online`), { status: 409 });
      }
      scaricate.push({ productId: p._id, quantita: r.quantita });
      righeOk.push({ product: p._id, descrizione: p.nome, quantita: r.quantita, prezzoCent: p.prezzoCent, prezzoAcquistoCent: p.prezzoAcquistoCent || 0 });
    }
    const mail = String(email).toLowerCase().trim();
    const client = await Client.findOne({ email: mail })
      || await Client.create({ firstName, lastName: lastName || '', email: mail, phone: phone || '', consensoPrivacy: true, consensoPrivacyIl: new Date() });

    const ultimo = await Order.findOne().sort({ numero: -1 });
    const order = await Order.create({
      numero: (ultimo?.numero || 0) + 1,
      client: client._id,
      clienteLibero: `${firstName} ${lastName || ''}`.trim(),
      email: mail, telefono: phone || '',
      origine: 'sito',
      consegna: consegna === 'domicilio' ? 'domicilio' : 'ritiro',
      indirizzo: consegna === 'domicilio' ? (indirizzo || '') : '',
      righe: righeOk,
      totaleCent: righeOk.reduce((s, r) => s + r.prezzoCent * r.quantita, 0),
      note: note || '',
    });
    const nomeCliente = `${firstName} ${lastName || ''}`.trim();
    // Link magico cartella — come per le prenotazioni: la cliente rientra con questo
    if (!client.accessToken || !client.accessTokenScade || client.accessTokenScade < new Date()) {
      client.accessToken = crypto.randomBytes(24).toString('hex');
      client.accessTokenScade = new Date(Date.now() + 30 * 24 * 3600 * 1000);
      await client.save();
    }
    const base = process.env.PUBLIC_SITE_URL || 'http://localhost:5173';
    const linkCartella = `${base}/cartella?t=${client.accessToken}`;
    const righeMail = order.righe.map(r => ({ descrizione: r.descrizione, quantita: r.quantita, prezzoCent: r.prezzoCent }));
    mailOrdCliente({
      to: mail, nome: firstName, numero: order.numero, righe: righeMail,
      totaleCent: order.totaleCent, consegna: order.consegna, indirizzo: order.indirizzo,
      linkCartella,
    });
    mailOrdSalone({
      numero: order.numero, cliente: nomeCliente, email: mail, telefono: phone || '',
      righe: righeMail, totaleCent: order.totaleCent, consegna: order.consegna,
      indirizzo: order.indirizzo, note: note || '',
    });
    res.status(201).json({
      ordine: {
        numero: order.numero,
        totaleCent: order.totaleCent,
        consegna: order.consegna,
        stato: order.stato,
      },
      linkCartella,
      messaggio: order.consegna === 'ritiro'
        ? 'Ordine registrato. Ti avvisiamo quando è pronto per il ritiro in salone.'
        : 'Ordine registrato. Ti contatteremo per concordare la consegna.',
    });
  } catch (e: any) {
    for (const s of scaricate) {
      await Product.findByIdAndUpdate(s.productId, { $inc: { giacenza: s.quantita } }).catch(() => {});
    }
    res.status(e.status || 500).json({ message: e.message });
  }
});

// GET /api/public/shop/ordine/:numero?email= — stato ordine pubblico (solo con email verificata)
router.get('/shop/ordine/:numero', async (req, res) => {
  const email = String(req.query.email || '').toLowerCase().trim();
  const order = await Order.findOne({ numero: Number(req.params.numero), email });
  if (!order) return res.status(404).json({ message: 'Ordine non trovato. Controlla numero ed email.' });
  res.json({
    numero: order.numero, stato: order.stato, consegna: order.consegna,
    totaleCent: order.totaleCent, pagato: order.pagato,
    righe: order.righe.map(r => ({ descrizione: r.descrizione, quantita: r.quantita, prezzoCent: r.prezzoCent })),
    createdAt: order.createdAt,
  });
});

// POST /api/public/accesso-cartella — link cartella su WhatsApp (numero) o via
// email se il sito manda la mail. Risposta sempre generica: niente enumerazione.
router.post('/accesso-cartella', async (req, res) => {
  const msgOk = { message: 'Se i dati corrispondono a una cartella, ti arriva il link di accesso su WhatsApp.' };
  const telDigits = String(req.body?.phone || '').replace(/\D/g, '');
  const mail = String(req.body?.email || '').toLowerCase().trim();
  if (telDigits.length < 6 && !mail) return res.status(400).json({ message: 'Inserisci il tuo numero di telefono' });

  let client: any = null;
  if (telDigits.length >= 6) {
    const telCore = telDigits.length > 10 ? telDigits.slice(-10) : telDigits;
    const telRe = new RegExp(telCore.split('').join('\\D*') + '$');
    client = await Client.findOne({ phone: telRe });
  }
  if (!client && mail) client = await Client.findOne({ email: mail });
  if (!client) return res.json(msgOk);

  if (!client.accessToken || !client.accessTokenScade || client.accessTokenScade < new Date()) {
    client.accessToken = crypto.randomBytes(24).toString('hex');
    client.accessTokenScade = new Date(Date.now() + 30 * 24 * 3600 * 1000);
    await client.save();
  }
  const base = process.env.PUBLIC_SITE_URL || 'http://localhost:5173';
  const link = `${base}/cartella?t=${client.accessToken}`;
  if (client.phone) {
    waInvia(client.phone,
      `Ciao ${client.firstName}! 📋 Ecco il link alla tua cartella personale di *Luxury Hair Experience*:\n\n${link}\n\nDa lì vedi appuntamenti, buoni e card — e puoi annullare una prenotazione.`)
      .catch(() => {});
  }
  if (mail && client.email) mailLinkCartella(mail, client.firstName, link);
  res.json(msgOk);
});

export default router;
