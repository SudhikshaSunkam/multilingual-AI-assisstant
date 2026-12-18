import { Router } from 'express';
import {
  handleGetWhatsAppStatus,
  handleWhatsAppMock,
  handleWhatsAppSendStub,
  handleWhatsAppVoiceUploadMiddleware,
  handleWhatsAppVoiceUploadTest,
  handleWhatsAppWebhook,
  handleWhatsAppWebhookVerification,
} from '../controllers/whatsappController.js';
import {
  preventDuplicateWebhook,
  validateTwilioSignature,
} from '../middleware/twilioWebhookMiddleware.js';

const router = Router();

router.get('/status', handleGetWhatsAppStatus);
router.get('/webhook', handleWhatsAppWebhookVerification);
router.post(
  '/webhook',
  validateTwilioSignature,
  preventDuplicateWebhook,
  handleWhatsAppWebhook
);
router.post('/mock', handleWhatsAppMock);
router.post('/send', handleWhatsAppSendStub);
router.post(
  '/voice-upload',
  handleWhatsAppVoiceUploadMiddleware,
  handleWhatsAppVoiceUploadTest
);

export default router;
