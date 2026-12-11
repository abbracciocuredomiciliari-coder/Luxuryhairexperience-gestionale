import mongoose from 'mongoose';

// Buono spesa emesso da un reso/cambio: spendibile in cassa al posto di
// contanti/carta. residuoCent scende a ogni uso fino a esaurimento (attivo=false).
const buonoSchema = new mongoose.Schema({
  codice: { type: String, required: true, unique: true, index: true },
  importoCent: { type: Number, required: true },      // valore iniziale
  residuoCent: { type: Number, required: true },      // quanto resta da spendere
  attivo: { type: Boolean, default: true },           // false = esaurito
  origine: {
    sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale' },
    descrizione: { type: String, default: '' },       // articolo reso che l'ha generato
    motivo: { type: String, default: '' },
  },
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'Client' }, // se la vendita l'aveva
  inviataA: { type: String, default: '' },            // email a cui è stato mandato il buono
  inviataIl: { type: Date },
  emessoIl: { type: Date, default: Date.now },
  esauritoIl: { type: Date },
});
export default mongoose.model('Buono', buonoSchema);
