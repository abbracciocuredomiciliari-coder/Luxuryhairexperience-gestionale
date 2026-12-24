import mongoose from 'mongoose';

// Cartella cliente: si crea alla prima prenotazione o manualmente.
// Il cliente accede alla sua cartella via link magico (token) — l'invio email
// arriverà quando sarà configurata info@luxuryhairexperience.it.
const clientSchema = new mongoose.Schema({
  firstName: { type: String, required: true, trim: true },
  lastName: { type: String, default: '', trim: true },
  email: { type: String, default: '', lowercase: true, trim: true, index: true }, // opzionale: prenotazioni telefoniche spesso senza
  phone: { type: String, default: '', trim: true },
  birthDate: { type: Date },
  notes: { type: String, default: '' },
  tags: [{ type: String }],
  // Scheda tecnica salone (armocromia, preferenze, allergie)
  profilo: {
    stagione: { type: String, default: '' },
    palette: { type: String, default: '' },
    allergie: { type: String, default: '' },
    preferenze: { type: String, default: '' },
  },
  // Origine cliente: 'salone' = nuova cliente del salone, 'operatore' = già
  // cliente di un operatore. operatoreOrigine resta FISSO: anche se poi viene
  // assegnata ad altri operatori, rimane cliente originaria di chi l'ha portata.
  origine: { type: String, enum: ['salone', 'operatore'], default: 'salone' },
  operatoreOrigine: { type: mongoose.Schema.Types.ObjectId, ref: 'Operator', default: null },
  // Cliente del salone che un operatore ha "conquistato": origine resta
  // 'salone' ma qui si segna chi l'ha fatta diventare sua cliente.
  acquisitaDa: { type: mongoose.Schema.Types.ObjectId, ref: 'Operator', default: null },
  acquisitaIl: { type: Date },
  // Buono "piega gratuita" inviato automaticamente il giorno del compleanno:
  // anno = ultimo anno in cui è stato emesso (uno all'anno, mai doppio)
  buonoCompleanno: {
    anno: { type: Number, default: 0 },
    codice: { type: String, default: '' },
    emailInviata: { type: Boolean, default: false },
    whatsappInviata: { type: Boolean, default: false },
    utilizzato: { type: Boolean, default: false },
    utilizzatoIl: { type: Date },
  },
  // Token di accesso alla cartella (link magico). Ruotato a ogni richiesta.
  accessToken: { type: String, default: '', index: true },
  accessTokenScade: { type: Date },
  consensoPrivacy: { type: Boolean, default: false },
  consensoPrivacyIl: { type: Date },
  createdAt: { type: Date, default: Date.now },
});

export default mongoose.model('Client', clientSchema);
