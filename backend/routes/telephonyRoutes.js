import { Router } from 'express';
import {
  handleCallStatusWebhook,
  handleFollowupWebhook,
  handleGatherWebhook,
  handleGetTelephonyStatus,
  handleIncomingCallWebhook,
  handleLanguageWebhook,
  handleRecordingWebhook,
  handleTelephonyMock,
  handleTransferStatusWebhook,
} from '../controllers/telephonyController.js';
import { validateTwilioSignature } from '../middleware/twilioWebhookMiddleware.js';

const router = Router();

router.get('/status', handleGetTelephonyStatus);
router.post('/incoming', validateTwilioSignature, handleIncomingCallWebhook);
router.post('/language', validateTwilioSignature, handleLanguageWebhook);
router.post('/gather', validateTwilioSignature, handleGatherWebhook);
router.post('/recording', validateTwilioSignature, handleRecordingWebhook);
router.post('/followup', validateTwilioSignature, handleFollowupWebhook);
router.post('/transfer-status', validateTwilioSignature, handleTransferStatusWebhook);
router.post('/status', validateTwilioSignature, handleCallStatusWebhook);
router.post('/mock', handleTelephonyMock);

export default router;
