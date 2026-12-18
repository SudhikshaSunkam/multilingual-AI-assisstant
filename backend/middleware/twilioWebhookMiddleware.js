import twilio from 'twilio';
import { getTwilioConfig } from '../config/twilioConfig.js';

const DEDUP_TTL_MS = 5 * 60 * 1000;
const MAX_DEDUP_ENTRIES = 2000;
const processedWebhookCache = new Map();

export function resetWebhookDedupCache() {
  processedWebhookCache.clear();
}

function pruneDedupCache() {
  const now = Date.now();
  for (const [key, entry] of processedWebhookCache.entries()) {
    if (now - entry.timestamp > DEDUP_TTL_MS) {
      processedWebhookCache.delete(key);
    }
  }
  while (processedWebhookCache.size >= MAX_DEDUP_ENTRIES) {
    const oldestKey = processedWebhookCache.keys().next().value;
    processedWebhookCache.delete(oldestKey);
  }
}

function buildWebhookValidationUrl(req, config) {
  if (config.webhookBaseUrl) {
    return `${config.webhookBaseUrl}${req.originalUrl}`;
  }
  const protoHeader = req.headers['x-forwarded-proto'];
  const protocol = protoHeader ? String(protoHeader).split(',')[0].trim() : req.protocol;
  const hostHeader = req.headers['x-forwarded-host'];
  const host = hostHeader ? String(hostHeader).split(',')[0].trim() : req.get('host');
  return `${protocol}://${host}${req.originalUrl}`;
}

/**
 * Validates Twilio X-Twilio-Signature on incoming webhook requests when
 * signature validation is enabled (production default or explicit env flag).
 */
export function validateTwilioSignature(req, res, next) {
  const config = getTwilioConfig();
  if (!config.validateSignature) {
    return next();
  }

  if (!config.authToken) {
    return res.status(500).json({
      success: false,
      error: 'Twilio signature validation is enabled but TWILIO_AUTH_TOKEN is not configured.',
    });
  }

  const signature = req.get('X-Twilio-Signature');
  if (!signature) {
    return res.status(403).json({
      success: false,
      error: 'Missing X-Twilio-Signature header.',
    });
  }

  const validationUrl = buildWebhookValidationUrl(req, config);
  const isValid = twilio.validateRequest(
    config.authToken,
    signature,
    validationUrl,
    req.body || {}
  );

  if (!isValid) {
    return res.status(403).json({
      success: false,
      error: 'Invalid Twilio webhook signature.',
    });
  }

  return next();
}

/**
 * Prevents duplicate processing of retried Twilio webhooks (e.g., identical MessageSid).
 * Caches the TwiML response briefly so retries receive the same XML without re-running QA/tickets.
 */
export function preventDuplicateWebhook(req, res, next) {
  const sid = typeof req.body?.MessageSid === 'string' ? req.body.MessageSid.trim() : '';
  if (!sid) {
    return next();
  }

  pruneDedupCache();
  const cacheKey = `${req.baseUrl}${req.path}:${sid}`;
  const cached = processedWebhookCache.get(cacheKey);
  if (cached) {
    res.set('X-Webhook-Duplicate', 'true');
    return res.status(cached.statusCode).type(cached.contentType).send(cached.body);
  }

  const originalSend = res.send.bind(res);
  res.send = (body) => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      processedWebhookCache.set(cacheKey, {
        statusCode: res.statusCode,
        contentType: res.get('Content-Type') || 'text/xml; charset=utf-8',
        body,
        timestamp: Date.now(),
      });
    }
    return originalSend(body);
  };

  return next();
}
