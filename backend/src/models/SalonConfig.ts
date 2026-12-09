import mongoose from 'mongoose';

// Orari del salone (documento unico): base su cui si appoggiano le
// disponibilità quando l'operatore non ha un turno proprio per quel giorno.
// turni[0]=domenica … turni[6]=sabato.
const giornoSchema = new mongoose.Schema({
  aperto: { type: Boolean, default: true },
  inizio: { type: String, default: '09:00' },
  fine: { type: String, default: '19:00' },
  pausaInizio: { type: String, default: '' },
  pausaFine: { type: String, default: '' },
}, { _id: false });

const salonConfigSchema = new mongoose.Schema({
  turni: { type: [giornoSchema], default: [] },
  // Passkey funzioni protette (personale) + master key (solo titolari) per
  // cambiarla. Hash bcrypt; passkeyVersion invalida gli sblocchi attivi.
  passkeyHash: { type: String, default: '' },
  masterHash: { type: String, default: '' },
  passkeyVersion: { type: Number, default: 1 },
});

// Default richiesto: domenica e lunedì chiuso, mar–sab 9–19 pausa 13–14.
export const SALONE_DEFAULT = [
  { aperto: false, inizio: '09:00', fine: '19:00' },                                              // dom
  { aperto: false, inizio: '09:00', fine: '19:00' },                                              // lun
  ...Array(5).fill({ aperto: true, inizio: '09:00', fine: '19:00', pausaInizio: '13:00', pausaFine: '14:00' }), // mar–sab
];

export default mongoose.model('SalonConfig', salonConfigSchema);
