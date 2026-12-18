import {
  getWhatsAppStatus,
  processIncomingWhatsAppWebhook,
  sendWhatsAppMessage,
} from '../integrations/whatsapp/whatsappService.js';
import { processVoiceMessage, queryAssistant } from '../services/assistantApiService.js';
import { createAudioUploadMiddleware } from '../services/mediaService.js';

function resolveBackendBaseUrl(req) {
  if (process.env.BACKEND_API_URL?.trim()) {
    return process.env.BACKEND_API_URL.trim().replace(/\/+$/, '');
  }
  const localPort = req.socket?.localPort || process.env.PORT || 5000;
  return `http://127.0.0.1:${localPort}`;
}

export function handleGetWhatsAppStatus(_req, res) {
  return res.json({
    success: true,
    data: getWhatsAppStatus(),
  });
}

export function handleWhatsAppWebhookVerification(_req, res) {
  return res.json({
    success: true,
    message: 'Pushkara Mitra WhatsApp webhook endpoint is active. Send POST requests from Twilio.',
    status: getWhatsAppStatus(),
  });
}

export async function handleWhatsAppWebhook(req, res, next) {
  try {
    const result = await processIncomingWhatsAppWebhook(req.body, {
      backendBaseUrl: resolveBackendBaseUrl(req),
    });

    if (!result.valid) {
      return res.status(result.statusCode || 400).json({
        success: false,
        error: result.error,
      });
    }

    if (req.query.format === 'json') {
      return res.status(200).json({
        success: true,
        data: result,
      });
    }

    return res.status(200).type('text/xml').send(result.twiml);
  } catch (error) {
    return next(error);
  }
}

export async function handleWhatsAppMock(req, res, next) {
  try {
    const body = req.body || {};
    const normalizedPayload = {
      From: body.From || body.from || '',
      Body: body.Body ?? body.message ?? body.question ?? '',
      ProfileName: body.ProfileName || body.profileName || 'Mock Pilgrim',
      NumMedia: body.NumMedia ?? (body.mediaUrl || body.MediaUrl0 ? '1' : '0'),
      MediaUrl0: body.MediaUrl0 || body.mediaUrl || '',
      MediaContentType0: body.MediaContentType0 || body.mediaContentType || '',
      Language: body.Language || body.language || '',
      MessageSid: body.MessageSid || body.messageSid || '',
    };

    const result = await processIncomingWhatsAppWebhook(normalizedPayload, {
      backendBaseUrl: resolveBackendBaseUrl(req),
    });

    if (!result.valid) {
      return res.status(result.statusCode || 400).json({
        success: false,
        error: result.error,
      });
    }

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function handleWhatsAppSendStub(req, res, next) {
  try {
    const { to, message, body } = req.body || {};
    const text = message || body;
    if (!to || !text) {
      return res.status(400).json({
        success: false,
        error: 'Both "to" and "message" fields are required.',
      });
    }

    const result = await sendWhatsAppMessage({ to, body: text });
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

const uploadAudio = createAudioUploadMiddleware().single('audio');

export function handleWhatsAppVoiceUploadMiddleware(req, res, next) {
  uploadAudio(req, res, (err) => {
    if (!err) return next();
    const statusCode = err.code === 'LIMIT_FILE_SIZE' ? 413 : err.statusCode || 400;
    return res.status(statusCode).json({
      success: false,
      error: err.message || 'Invalid audio upload.',
    });
  });
}

export async function handleWhatsAppVoiceUploadTest(req, res, next) {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: 'Audio file field "audio" is required.',
      });
    }

    const language = req.body?.language || '';
    const userId = req.body?.userId || 'whatsapp:+910000000000';
    const backendBaseUrl = resolveBackendBaseUrl(req);

    const voiceResult = await processVoiceMessage({
      audioBuffer: req.file.buffer,
      filename: req.file.originalname || 'voice.ogg',
      contentType: req.file.mimetype,
      language,
      channel: 'whatsapp',
      userId,
      backendBaseUrl,
    });

    if (!voiceResult.success) {
      return res.status(503).json({
        success: false,
        unavailable: true,
        error: 'Voice processing API is currently unavailable. Please send a text question.',
        reason: voiceResult.reason,
      });
    }

    if (voiceResult.answer) {
      return res.json({
        success: true,
        data: voiceResult,
      });
    }

    const qaResult = await queryAssistant({
      question: voiceResult.transcript,
      language: voiceResult.language || language || 'en',
      channel: 'whatsapp',
      userId,
      backendBaseUrl,
    });

    return res.json({
      success: qaResult.success,
      data: {
        transcript: voiceResult.transcript,
        ...qaResult,
      },
    });
  } catch (error) {
    return next(error);
  }
}
