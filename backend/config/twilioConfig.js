/**
 * Centralized configuration for Twilio WhatsApp Sandbox & Voice IVR integrations.
 * Reads values dynamically from environment variables so tests and runtime
 * configurations can override settings cleanly without hardcoded credentials.
 */

const E164_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;

export const CHANNEL_LANGUAGES = Object.freeze({
  te: {
    code: 'te',
    digit: '1',
    name: 'Telugu',
    nativeName: 'తెలుగు',
    twilioSpeechLang: 'te-IN',
    twilioSayLang: 'te-IN',
    twilioSayVoice: 'alice',
  },
  hi: {
    code: 'hi',
    digit: '2',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    twilioSpeechLang: 'hi-IN',
    twilioSayLang: 'hi-IN',
    twilioSayVoice: 'Polly.Aditi',
  },
  ta: {
    code: 'ta',
    digit: '3',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    twilioSpeechLang: 'ta-IN',
    twilioSayLang: 'ta-IN',
    twilioSayVoice: 'alice',
  },
  or: {
    code: 'or',
    digit: '4',
    name: 'Odia',
    nativeName: 'ଓଡ଼ିଆ',
    twilioSpeechLang: 'or-IN',
    twilioSayLang: 'en-IN',
    twilioSayVoice: 'Polly.Aditi',
  },
  en: {
    code: 'en',
    digit: '5',
    name: 'English',
    nativeName: 'English',
    twilioSpeechLang: 'en-IN',
    twilioSayLang: 'en-IN',
    twilioSayVoice: 'Polly.Aditi',
  },
});

export const LANGUAGE_DIGIT_MAP = Object.freeze(
  Object.values(CHANNEL_LANGUAGES).reduce((acc, lang) => {
    acc[lang.digit] = lang.code;
    return acc;
  }, {})
);

export const ALLOWED_AUDIO_MIME_TYPES = Object.freeze([
  'audio/ogg',
  'audio/opus',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/amr',
  'audio/webm',
]);

const DEFAULT_TWILIO_SPEECH_LANGUAGES = ['en', 'hi', 'te', 'ta'];

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function stripTrailingSlash(url) {
  return url ? String(url).trim().replace(/\/+$/, '') : '';
}

export function isValidE164Phone(phone) {
  return Boolean(phone && E164_PHONE_REGEX.test(String(phone).trim()));
}

/**
 * Masks phone numbers and WhatsApp IDs before logging to avoid exposing PII.
 */
export function maskIdentifier(value) {
  if (!value) return 'unknown';
  const raw = String(value).trim();
  const prefixMatch = raw.match(/^(whatsapp:)?(.+)$/i);
  const prefix = prefixMatch?.[1] || '';
  const body = prefixMatch?.[2] || raw;
  if (body.length <= 4) return `${prefix}****`;
  return `${prefix}${body.slice(0, 3)}******${body.slice(-4)}`;
}

/**
 * Resolves current runtime configuration for Twilio and backend API adapters.
 */
export function getTwilioConfig() {
  const port = parsePositiveInt(process.env.PORT, 5000);
  const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim() || '';
  const authToken = process.env.TWILIO_AUTH_TOKEN?.trim() || '';
  const whatsappNumber = process.env.TWILIO_WHATSAPP_NUMBER?.trim() || '';
  const phoneNumber = process.env.TWILIO_PHONE_NUMBER?.trim() || '';
  const humanSupportRaw = process.env.HUMAN_SUPPORT_NUMBER?.trim() || '';
  const humanSupportNumber = isValidE164Phone(humanSupportRaw) ? humanSupportRaw : '';

  const speechLangEnv = process.env.TWILIO_SPEECH_LANGUAGES?.trim();
  const twilioSpeechLanguages = speechLangEnv
    ? speechLangEnv
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : DEFAULT_TWILIO_SPEECH_LANGUAGES;

  const speechMode = (process.env.TELEPHONY_SPEECH_MODE?.trim() || 'auto').toLowerCase();

  let validateSignature = process.env.NODE_ENV === 'production' && Boolean(authToken);
  if (process.env.VALIDATE_TWILIO_SIGNATURE === 'true') {
    validateSignature = true;
  } else if (process.env.VALIDATE_TWILIO_SIGNATURE === 'false') {
    validateSignature = false;
  }

  return {
    accountSid,
    authToken,
    whatsappNumber,
    phoneNumber,
    humanSupportNumber,
    callTransferEnabled:
      process.env.ENABLE_CALL_TRANSFER === 'true' && Boolean(humanSupportNumber),
    backendApiUrl:
      stripTrailingSlash(process.env.BACKEND_API_URL) || `http://localhost:${port}`,
    backendApiContract: (process.env.BACKEND_API_CONTRACT?.trim() || 'auto').toLowerCase(),
    assistantQueryPath: process.env.ASSISTANT_QUERY_PATH?.trim() || '',
    assistantVoicePath: process.env.ASSISTANT_VOICE_PATH?.trim() || '/api/assistant/voice',
    speechApiUrl: stripTrailingSlash(process.env.SPEECH_API_URL),
    webhookBaseUrl: stripTrailingSlash(process.env.TWILIO_WEBHOOK_BASE_URL),
    backendApiTimeoutMs: parsePositiveInt(process.env.BACKEND_API_TIMEOUT_MS, 8000),
    mediaDownloadTimeoutMs: parsePositiveInt(process.env.MEDIA_DOWNLOAD_TIMEOUT_MS, 10000),
    maxMediaSizeBytes: parsePositiveInt(process.env.MAX_MEDIA_SIZE_BYTES, 5 * 1024 * 1024),
    maxIvrRetries: parsePositiveInt(process.env.MAX_IVR_RETRIES, 2),
    twilioSpeechLanguages,
    speechMode,
    validateSignature,
    whatsappConfigured: Boolean(accountSid && authToken && whatsappNumber),
    telephonyConfigured: Boolean(accountSid && authToken && phoneNumber),
    allowedMediaHosts: (
      process.env.TWILIO_ALLOWED_MEDIA_HOSTS?.trim() ||
      'api.twilio.com,media.twiliocdn.com,127.0.0.1,localhost'
    )
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
  };
}

export function getChannelLanguageConfig(code = 'en') {
  const normalized = String(code || 'en').trim().toLowerCase();
  return CHANNEL_LANGUAGES[normalized] || CHANNEL_LANGUAGES.en;
}

export function isSupportedChannelLanguage(code) {
  return Boolean(code && CHANNEL_LANGUAGES[String(code).trim().toLowerCase()]);
}

export function shouldUseExternalSpeechForLanguage(languageCode, config = getTwilioConfig()) {
  if (config.speechMode === 'external' || config.speechMode === 'record') {
    return true;
  }
  if (config.speechMode === 'twilio') {
    return false;
  }
  return !config.twilioSpeechLanguages.includes(String(languageCode || 'en').toLowerCase());
}
