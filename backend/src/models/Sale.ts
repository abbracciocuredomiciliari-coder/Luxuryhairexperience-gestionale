import mongoose from 'mongoose';

// Vendita: righe di prodotti o servizi (anche da appuntamento).
// L'incasso collegato è un CashMovement automatico — non registrare due volte.
// Il documento fiscale (RT) resta separato: qui solo riferimento e stato emissione.
const rigaSchema = new mongoose.Schema({
  tipo: { type: String, enum: ['servizio', 'prodotto', 'appuntamento', 'libera'], required: true },
  rifId: { type: mongoose.Schema.Types.ObjectId },   // Service | Product | Appointment
  descrizione: { type: String, required: true },
  reparto: { type: String, default: 'altro' },
  quantita: { type: Number, required: true, default: 1 },
  prezzoCent: { type: Number, required: true, default: 0 },
  scontoPerc: { type: Number, default: 0 },           // sconto % applicato sulla riga
  prezzoAcquistoCent: { type: Number, default: 0 },   // costo al momento della vendita
  stornata: { type: Boolean, default: false },        // reso/cambio della sola riga
  // Riga "cassa libera" parrucchiere: chi e chi ha eseguito
  cliente: { type: mongoose.Schema.Types.ObjectId, ref: 'Client' },
  clienteNome: { type: String, default: '' },
  operatore: { type: String, default: '' },
  prodottoParrucchiere: { type: Boolean, default: false }, // prodotto, non servizio
}, { _id: false });

const saleSchema = new mongoose.Schema({
  numero: { type: Number, required: true },          // progressivo interno
  righe: { type: [rigaSchema], required: true },
  totaleCent: { type: Number, required: true },
  ivaCent: { type: Number, default: 0 },             // quota IVA 22% scorporata dal totale
  utileCent: { type: Number, default: 0 },           // margine articoli: (vendita−acquisto)×q
  metodo: { type: String, default: 'contanti' },     // contanti | pos | mypos | bonifico
  // Se parte (o tutto) l'importo è stato pagato con un buono da reso/cambio
  buonoUsato: {
    buono: { type: mongoose.Schema.Types.ObjectId, ref: 'Buono' },
    codice: { type: String, default: '' },
    importoCent: { type: Number, default: 0 },
  },
  client: { type: mongoose.Schema.Types.ObjectId, ref: 'Client' },
  cashMovement: { type: mongoose.Schema.Types.ObjectId, ref: 'CashMovement' },
  // Documento fiscale emesso su registratore telematico esterno
  rifFiscale: {
    numero: { type: String, default: '' },
    data: { type: String, default: '' },
    matricola: { type: String, default: '' },
    zNum: { type: String, default: '' },               // chiusura Z dello scontrino (serve per il VOID)
    // manuale = scontrino battuto a mano sul tastierino della RT (niente numero registrato)
    // senza_fiscale = vendita archiviata senza documento ("registra solo" — non va mai battuta)
    stato: { type: String, enum: ['non_emesso', 'emesso', 'errore', 'annullato', 'manuale', 'senza_fiscale'], default: 'non_emesso' },
  },
  // Chi era identificato sulla cassa touch al momento della vendita
  cassiere: { type: String, default: '' },
  stornata: { type: Boolean, default: false },
  stornataIl: { type: Date },
  motivoStorno: { type: String, default: '' },
  note: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
});

saleSchema.index({ numero: 1 }, { unique: true });
export default mongoose.model('Sale', saleSchema);
