import crypto from 'crypto';
import Client from '../models/Client';
import { mailAuguriCompleanno, mailAttiva } from '../utils/mailer';
import { waAuguriCompleanno } from '../services/whatsapp';

// Auguri di compleanno automatici: ogni giorno (dalle 8:00) cerca le clienti
// che compiono gli anni oggi e con email registrata → genera il buono
// "piega gratuita" e invia l'email. Il campo buonoCompleanno.anno evita
// doppi invii nello stesso anno; chi è senza email il buono lo trova in cartella.
const OGGI = () => { const d = new Date(); return { m: d.getMonth() + 1, g: d.getDate(), a: d.getFullYear() }; };

export async function inviaAuguriOggi(): Promise<{ trovate: number; inviate: number }> {
  const { m, g, a } = OGGI();
  // compleanni di oggi: mese+giorno dalla data di nascita (a prescindere dall'anno)
  const clienti = await Client.find({
    birthDate: { $exists: true, $ne: null },
    'buonoCompleanno.anno': { $ne: a },
  });
  const delGiorno = clienti.filter(c => {
    const d = new Date(c.birthDate!);
    return d.getMonth() + 1 === m && d.getDate() === g;
  });
  let inviate = 0, inviateWa = 0;
  for (const c of delGiorno) {
    c.buonoCompleanno = {
      ...(c.buonoCompleanno as any),
      anno: a,
      codice: `LUX-PIEGA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      emailInviata: false, whatsappInviata: false, utilizzato: false, utilizzatoIl: undefined,
    } as any;
    if (c.email && mailAttiva()) {
      try {
        await mailAuguriCompleanno({ to: c.email, nome: c.firstName, codice: c.buonoCompleanno!.codice! });
        (c.buonoCompleanno as any).emailInviata = true;
        inviate++;
      } catch { /* log già nel mailer */ }
    }
    // Auguri WhatsApp: arriva a chi non ha email (la maggior parte delle clienti)
    if (c.phone && await waAuguriCompleanno(c)) {
      (c.buonoCompleanno as any).whatsappInviata = true;
      inviateWa++;
    }
    await c.save();
  }
  if (delGiorno.length) console.log(`[compleanni] ${delGiorno.length} compleanni oggi — email inviate: ${inviate}${mailAttiva() ? '' : ' (SMTP non configurato)'} · whatsapp: ${inviateWa}`);
  return { trovate: delGiorno.length, inviate };
}

let ultimoGiro = '';
export function avviaJobCompleanni() {
  const giro = async () => {
    const oggi = new Date().toISOString().slice(0, 10);
    if (new Date().getHours() < 8 || ultimoGiro === oggi) return;
    ultimoGiro = oggi;
    await inviaAuguriOggi().catch(e => console.error('[compleanni] errore job:', e.message));
  };
  giro();                              // all'avvio se siamo già oltre le 8
  setInterval(giro, 30 * 60 * 1000);   // poi ogni 30 minuti
}
