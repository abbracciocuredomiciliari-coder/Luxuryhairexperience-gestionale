import mongoose from 'mongoose';

// Registro "Movimentazione credenziali": ogni chiamata API fatta da un
// operatore identificato (PIN cassa touch) o dalla sessione gestionale
// (titolare). Consultabile solo dal master dalla pagina Movimentazioni.
const auditLogSchema = new mongoose.Schema({
  operatore: { type: String, default: '?' },      // nome operatore o 'TITOLARE'
  origine: { type: String, default: 'gestionale' }, // gestionale | touch
  metodo: { type: String, default: '' },
  path: { type: String, default: '' },
  azione: { type: String, default: '' },          // etichetta leggibile
  dettagli: { type: String, default: '' },        // body/query sanificati
  esito: { type: Number, default: 0 },            // HTTP status (403 = negato)
  ip: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
});
auditLogSchema.index({ operatore: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: -1 });

export default mongoose.model('AuditLog', auditLogSchema);
