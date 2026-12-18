import express from 'express';
import { createCorsMiddleware } from './config/cors.js';
import { isDatabaseConnected } from './config/database.js';
import chatRoutes from './routes/chatRoutes.js';
import voiceRoutes from './routes/voiceRoutes.js';
import faqRoutes from './routes/faqRoutes.js';
import emergencyRoutes from './routes/emergencyRoutes.js';
import ticketRoutes from './routes/ticketRoutes.js';
import whatsappRoutes from './routes/whatsappRoutes.js';
import telephonyRoutes from './routes/telephonyRoutes.js';
import { getWhatsAppStatus } from './integrations/whatsapp/whatsappService.js';
import { getTelephonyStatus } from './integrations/telephony/callService.js';
import { notFoundHandler, errorHandler } from './middleware/errorMiddleware.js';

const app = express();

app.use(createCorsMiddleware());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get('/api/health', (_req, res) => {
  res.json({
    success: true,
    status: 'ok',
    service: 'pushkara-mitra-backend',
    timestamp: new Date().toISOString(),
    database: {
      connected: isDatabaseConnected(),
      mode: isDatabaseConnected() ? 'mongodb' : 'json-fallback',
    },
    integrations: {
      bhashiniConfigured: Boolean(process.env.BHASHINI_API_KEY?.trim()),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      whatsapp: getWhatsAppStatus(),
      telephony: getTelephonyStatus(),
    },
  });
});

app.use('/api/chat', chatRoutes);
app.use('/api/voice', voiceRoutes);
app.use('/api/faqs', faqRoutes);
app.use('/api/emergency', emergencyRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/telephony', telephonyRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
