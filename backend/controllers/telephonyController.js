import { getTwilioConfig } from '../config/twilioConfig.js';
import {
  getTelephonyStatus,
  handleCallStatusCallback,
  handleFollowupSelection,
  handleIncomingCall,
  handleLanguageSelection,
  handleRecordingCallback,
  handleSpeechGather,
  handleTransferStatus,
} from '../integrations/telephony/callService.js';

function resolveBackendBaseUrl(req) {
  if (process.env.BACKEND_API_URL?.trim()) {
    return process.env.BACKEND_API_URL.trim().replace(/\/+$/, '');
  }
  const localPort = req.socket?.localPort || process.env.PORT || 5000;
  return `http://127.0.0.1:${localPort}`;
}

function resolveWebhookBaseUrl() {
  return getTwilioConfig().webhookBaseUrl || '';
}

function sendTwimlOrJson(req, res, outcome) {
  if (req.query.format === 'json') {
    return res.status(outcome.statusCode || 200).json({
      success: true,
      data: outcome,
    });
  }
  return res.status(outcome.statusCode || 200).type('text/xml').send(outcome.twiml);
}

export function handleGetTelephonyStatus(_req, res) {
  return res.json({
    success: true,
    data: getTelephonyStatus(),
  });
}

export function handleIncomingCallWebhook(req, res, next) {
  try {
    const outcome = handleIncomingCall(req.body, {
      baseUrl: resolveWebhookBaseUrl(),
    });
    return sendTwimlOrJson(req, res, outcome);
  } catch (error) {
    return next(error);
  }
}

export function handleLanguageWebhook(req, res, next) {
  try {
    const outcome = handleLanguageSelection(req.body, req.query, {
      baseUrl: resolveWebhookBaseUrl(),
    });
    return sendTwimlOrJson(req, res, outcome);
  } catch (error) {
    return next(error);
  }
}

export async function handleGatherWebhook(req, res, next) {
  try {
    const outcome = await handleSpeechGather(req.body, req.query, {
      baseUrl: resolveWebhookBaseUrl(),
      backendBaseUrl: resolveBackendBaseUrl(req),
    });
    return sendTwimlOrJson(req, res, outcome);
  } catch (error) {
    return next(error);
  }
}

export async function handleRecordingWebhook(req, res, next) {
  try {
    const outcome = await handleRecordingCallback(req.body, req.query, {
      baseUrl: resolveWebhookBaseUrl(),
      backendBaseUrl: resolveBackendBaseUrl(req),
    });
    return sendTwimlOrJson(req, res, outcome);
  } catch (error) {
    return next(error);
  }
}

export async function handleFollowupWebhook(req, res, next) {
  try {
    const outcome = await handleFollowupSelection(req.body, req.query, {
      baseUrl: resolveWebhookBaseUrl(),
      backendBaseUrl: resolveBackendBaseUrl(req),
    });
    return sendTwimlOrJson(req, res, outcome);
  } catch (error) {
    return next(error);
  }
}

export async function handleTransferStatusWebhook(req, res, next) {
  try {
    const outcome = await handleTransferStatus(req.body, {
      backendBaseUrl: resolveBackendBaseUrl(req),
    });
    return sendTwimlOrJson(req, res, outcome);
  } catch (error) {
    return next(error);
  }
}

export function handleCallStatusWebhook(req, res, next) {
  try {
    const result = handleCallStatusCallback(req.body);
    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}

export async function handleTelephonyMock(req, res, next) {
  try {
    const { step = 'incoming', payload = {}, query = {} } = req.body || {};
    const options = {
      baseUrl: resolveWebhookBaseUrl(),
      backendBaseUrl: resolveBackendBaseUrl(req),
    };

    let outcome;
    switch (step) {
      case 'incoming':
        outcome = handleIncomingCall(payload, options);
        break;
      case 'language':
        outcome = handleLanguageSelection(payload, query, options);
        break;
      case 'gather':
        outcome = await handleSpeechGather(payload, query, options);
        break;
      case 'recording':
        outcome = await handleRecordingCallback(payload, query, options);
        break;
      case 'followup':
        outcome = await handleFollowupSelection(payload, query, options);
        break;
      case 'transfer-status':
        outcome = await handleTransferStatus(payload, options);
        break;
      case 'status':
        outcome = handleCallStatusCallback(payload);
        break;
      default:
        return res.status(400).json({
          success: false,
          error: `Unsupported mock IVR step: ${step}`,
        });
    }

    return res.status(200).json({
      success: true,
      data: outcome,
    });
  } catch (error) {
    return next(error);
  }
}
