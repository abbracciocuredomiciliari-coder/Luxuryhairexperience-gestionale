import 'dotenv/config';
import express from 'express';
import path from 'path';
import cors from 'cors';
import { connectDB } from './config/db';
import authRoutes from './routes/auth';
import serviceRoutes from './routes/services';
import appointmentRoutes from './routes/appointments';
import clientRoutes from './routes/clients';
import publicRoutes from './routes/public';
import operatorRoutes from './routes/operators';
import productRoutes from './routes/products';
import cashRoutes from './routes/cash';
import salesRoutes from './routes/sales';
import orderRoutes from './routes/orders';
import supplierRoutes from './routes/suppliers';
import consultationRoutes from './routes/consultations';
import commercialistaRoutes from './routes/commercialista';
import backupRoutes from './routes/backup';
import luxRoutes from './routes/lux';
import printerRoutes from './routes/printer';
import mediaRoutes from './routes/media';
import salonRoutes from './routes/salon';
import notificationRoutes from './routes/notifications';
import passkeyRoutes from './routes/passkey';
import statsRoutes from './routes/stats';
import cardRoutes from './routes/cards';
import { avviaJobCompleanni } from './jobs/compleanni';
import { avviaJobPromemorie } from './jobs/promemorie';
import { avviaWhatsApp } from './services/whatsapp';
import whatsappRoutes from './routes/whatsapp';
import movimentazioniRoutes from './routes/movimentazioni';
import { auditMovimenti } from './middleware/audit';

const app = express();
const PORT = Number(process.env.PORT || 4100);

const origins = (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map(s => s.trim());
app.use(cors({ origin: origins, credentials: true }));
app.use(express.json({ limit: '6mb' }));

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'Luxury Gestionale API' }));

// Registro movimentazioni credenziali: traccia ogni chiamata autenticata
app.use('/api', auditMovimenti);

app.use('/api/auth', authRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/operators', operatorRoutes);
app.use('/api/products', productRoutes);
app.use('/api/cash', cashRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/printer', printerRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/consultations', consultationRoutes);
app.use('/api/commercialista', commercialistaRoutes);
app.use('/api/backup', backupRoutes);
app.use('/api/lux', luxRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/salon', salonRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/passkey', passkeyRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/cards', cardRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/movimentazioni', movimentazioniRoutes);
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

connectDB()
  .then(() => {
    avviaJobCompleanni(); // auguri automatici + buono piega gratuita
    avviaWhatsApp();      // ponte WhatsApp (numero salone, dispositivo collegato)
    avviaJobPromemorie(); // promemoria WhatsApp ~1h prima dell'appuntamento
    app.listen(PORT, () => console.log(`API Luxury Gestionale su porta ${PORT}`));
  })
  .catch((err) => { console.error('Errore connessione MongoDB:', err.message); process.exit(1); });
