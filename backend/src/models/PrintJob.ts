import mongoose from 'mongoose';

// Coda scontrini fiscali: il gestionale accoda, l'agente sul PC del salone
// preleva e manda alla Epson FP-81 II RT via rete, poi riporta l'esito.
const schema = new mongoose.Schema({
  sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale' },
  numeroVendita: Number,
  righe: [{ descrizione: String, quantita: Number, prezzoCent: Number }],
  totaleCent: Number,
  metodo: { type: String, default: 'contanti' },            // contanti | pos | mypos | bonifico
  stato: { type: String, enum: ['coda', 'inviato', 'stampato', 'errore'], default: 'coda' },
  tentativi: { type: Number, default: 0 },
  errore: { type: String, default: '' },
  numeroScontrino: { type: String, default: '' },
  claimedAt: Date,
}, { timestamps: true });

export default mongoose.model('PrintJob', schema);
