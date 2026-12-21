import mongoose from 'mongoose';

// Card / pacchetto venduto a una cliente registrata: copre N utilizzi
// di un trattamento (le note del servizio lo descrivono). Si scala un
// utilizzo ogni volta che la cliente usufruisce del trattamento.
const clientCardSchema = new mongoose.Schema({
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'Client', required: true, index: true },
  sale: { type: mongoose.Schema.Types.ObjectId, ref: 'Sale' },     // vendita d'origine
  service: { type: mongoose.Schema.Types.ObjectId, ref: 'Service' },
  nome: { type: String, required: true },                          // es. "CARD 8 PIEGHE MESE"
  trattamento: { type: String, default: '' },                      // cosa copre (note del servizio)
  totale: { type: Number, required: true, default: 1 },            // utilizzi compresi
  usate: { type: Number, default: 0 },
  attiva: { type: Boolean, default: true },
  note: { type: String, default: '' },
  esauritaIl: { type: Date },
  createdAt: { type: Date, default: Date.now },
});

export default mongoose.model('ClientCard', clientCardSchema);
