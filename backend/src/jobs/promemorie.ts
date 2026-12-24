import Appointment from '../models/Appointment';
import Client from '../models/Client';
import { waAttivo, waInvia, assicuraTokenCartella } from '../services/whatsapp';

// Promemoria WhatsApp ~1 ora prima dell'appuntamento.
// Ogni minuto cerca gli appuntamenti che iniziano entro 65 minuti, con stato
// 'prenotato' o 'confermato' e a cui il promemoria non è ancora partito.
// Cliente senza telefono → marcato e saltato. WhatsApp offline → si riprova
// al giro successivo finché l'appuntamento non è passato.
//
// Il link punta alla cartella pubblica (?a=<id>): la cliente da lì può
// confermare, segnalare un ritardo (+10/+20/+30) o annullare la fascia.

const SITE = process.env.PUBLIC_SITE_URL || 'https://www.luxuryhairexperience.it';
const FINESTRA_MS = 65 * 60 * 1000;

const giornoIt = (d: Date) => d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const oraIt = (d: Date) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

export async function giroPromemorie(): Promise<{ visti: number; inviati: number; saltati: number }> {
  const ora = Date.now();
  const lista = await Appointment.find({
    data: { $gt: new Date(ora), $lte: new Date(ora + FINESTRA_MS) },
    stato: { $in: ['prenotato', 'confermato'] },
    promemoriaInviato: { $ne: true },
  }).populate('service', 'nome').populate('operator', 'nome').lean();

  let inviati = 0, saltati = 0;
  for (const a of lista) {
    const client = await Client.findById(a.client);
    if (!client?.phone) {
      await Appointment.updateOne({ _id: a._id }, { promemoriaInviato: true });
      saltati++;
      continue;
    }
    if (!waAttivo()) continue; // offline: resta in coda, riprova al prossimo giro

    assicuraTokenCartella(client);
    await client.save();
    const link = `${SITE}/cartella?t=${client.accessToken}&a=${a._id}`;
    const servizio = (a.service as any)?.nome || 'appuntamento';
    const operatore = (a.operator as any)?.nome || a.operatore;
    const testo =
      `Ciao ${client.firstName}! ✂️ Ti ricordiamo il tuo appuntamento da *Luxury Hair Experience*\n\n` +
      `📅 ${giornoIt(new Date(a.data))} alle ${oraIt(new Date(a.data))}\n` +
      `💇 ${servizio}${operatore ? ` — con ${operatore}` : ''}\n\n` +
      `Conferma l'arrivo, avvisa se farai tardi o annulla qui (un tocco):\n${link}`;

    try {
      await waInvia(client.phone, testo);
      await Appointment.updateOne({ _id: a._id }, { promemoriaInviato: true });
      inviati++;
      console.log(`[promemorie] → ${client.firstName} ${client.lastName} (${servizio} ${oraIt(new Date(a.data))})`);
    } catch (e: any) {
      console.error(`[promemorie] invio fallito a ${client.phone}:`, e.message);
      // numero non su WhatsApp → marchio e non riprovo; altri errori → riprova
      if (String(e.message || '').includes('non registrato')) {
        await Appointment.updateOne({ _id: a._id }, { promemoriaInviato: true });
        saltati++;
      }
    }
  }
  return { visti: lista.length, inviati, saltati };
}

export function avviaJobPromemorie() {
  const giro = () => giroPromemorie().catch(e => console.error('[promemorie] errore job:', e.message));
  giro();                        // subito (copre appuntamenti creati "a ridosso")
  setInterval(giro, 60 * 1000);  // poi ogni minuto
}
