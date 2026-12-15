import mongoose from 'mongoose';

// Coda scontrini fiscali: il gestionale accoda, l'agente sul PC del salone
// preleva e manda alla Epson FP-81 II RT via rete, poi riporta l'esito.
const schema = new mongoose.Schema({
  // scontrino = vendita; lettura = rapporto X (non fiscale);
  // chiusura = rapporto Z = chiusura fiscale giornaliera;
  // cortesia = scontrino NON fiscale con codice LHX-<n> per reso/cambio;
  // buono = buono spesa stampato come documento non fiscale;
  // annullo = VOID fiscale: annulla uno scontrino emesso (reso totale RT)
  tipo: { type: String, enum: ['scontrino', 'lettura', 'chiusura', 'cortesia', 'buono', 'annullo'], default: 'scontrino' },
  sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale' },
  numeroVendita: Number,
  righe: [{ descrizione: String, quantita: Number, prezzoCent: Number }],
  linee: [String],            // righe libere per documenti non fiscali (buono ecc.)
  codice: { type: String, default: '' }, // barcode da stampare (LHX-n / LUX-BUONO-x)
  // VOID fiscale: riferimenti dello scontrino da annullare sulla RT
  void: { docNum: String, zNum: String, docDate: String, matricola: String },
  totaleCent: Number,
  metodo: { type: String, default: 'contanti' },            // contanti | pos | mypos | bonifico
  stato: { type: String, enum: ['coda', 'inviato', 'stampato', 'errore', 'annullato'], default: 'coda' },
  tentativi: { type: Number, default: 0 },
  errore: { type: String, default: '' },
  numeroScontrino: { type: String, default: '' },
  claimedAt: Date,
}, { timestamps: true });

export default mongoose.model('PrintJob', schema);
