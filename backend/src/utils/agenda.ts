import Appointment from '../models/Appointment';
import Operator from '../models/Operator';
import SalonConfig, { SALONE_DEFAULT } from '../models/SalonConfig';

export const toMin = (h: string) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
export const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// Conflitto intervallo per OPERATORE: un operatore non può essere in due
// reparti o due sedi alla stessa ora. Controlla l'intero intervallo.
// Anche le richieste attive (prenotato/confermato) riservano il tempo.
export async function operatoreOccupato(operatorId: any, inizio: Date, fine: Date, escludiId?: any) {
  const q: any = {
    operator: operatorId,
    stato: { $nin: ['annullato', 'no_show'] },
    data: { $lt: fine },
    fine: { $gt: inizio },
  };
  if (escludiId) q._id = { $ne: escludiId };
  return Appointment.findOne(q);
}

// Turno del salone per un giorno della settimana (0=dom…6=sab).
// Senza configurazione salvata si usa SALONE_DEFAULT.
export async function turnoSalone(dow: number) {
  const cfg = await SalonConfig.findOne().lean();
  const t = (cfg?.turni?.length ? cfg.turni : SALONE_DEFAULT)[dow];
  return t?.aperto ? t : null;
}

// Turno dell'operatore per un giorno specifico.
// turni[0]=domenica … turni[6]=sabato. Turno operatore definito → vince
// (apertura straordinaria o chiusura personale); assente → orario salone.
export async function turnoDel(operator: any, data: Date, salone?: any) {
  const dow = data.getDay();
  const t = operator.turni?.[dow];
  const ds = `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}-${String(data.getDate()).padStart(2, '0')}`;
  if ((operator.assenze || []).includes(ds)) return null;
  if (t) return t.attivo ? t : null;
  return salone !== undefined ? salone : turnoSalone(dow);
}

// Fasce libere di UN operatore per un giorno e una durata.
export async function slotOperatore(operator: any, dataStr: string, durata: number, passo = 30) {
  const giorno = new Date(`${dataStr}T12:00:00`);
  const turno = await turnoDel(operator, giorno);
  if (!turno) return [];
  const occupati = await Appointment.find({
    operator: operator._id,
    stato: { $nin: ['annullato', 'no_show'] },
    data: { $gte: new Date(`${dataStr}T00:00:00`), $lte: new Date(`${dataStr}T23:59:59.999`) },
  });
  const apertura = toMin(turno.inizio), chiusura = toMin(turno.fine);
  const pA = turno.pausaInizio ? toMin(turno.pausaInizio) : -1;
  const pB = turno.pausaFine ? toMin(turno.pausaFine) : -1;
  const oggi = new Date();
  const out: { ora: string; libera: boolean }[] = [];
  for (let m = apertura; m + durata <= chiusura; m += passo) {
    const inizio = new Date(`${dataStr}T${toHHMM(m)}:00`);
    const fine = new Date(inizio.getTime() + durata * 60000);
    if (inizio <= oggi) continue;
    if (pA >= 0 && m < pB && m + durata > pA) continue;
    const conflitto = occupati.some(a => a.data < fine && a.fine > inizio);
    out.push({ ora: toHHMM(m), libera: !conflitto });
  }
  return out;
}

// Per il sito: operatori attivi e PRENOTABILI su un reparto (o tutti).
// prenotabile=false = lavora solo internamente: mai proposto/assegnato dal sito.
export async function operatoriReparto(reparto?: string) {
  const q: any = { attivo: true, prenotabile: { $ne: false } };
  if (reparto) q.reparti = reparto;
  return Operator.find(q).sort({ ordine: 1, nome: 1 });
}
