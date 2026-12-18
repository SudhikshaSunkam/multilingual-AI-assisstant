import twilio from 'twilio';
import {
  getTwilioConfig,
  isSupportedChannelLanguage,
  maskIdentifier,
} from '../../config/twilioConfig.js';
import {
  createHelpdeskTicket,
  processVoiceMessage,
  queryAssistant,
} from '../../services/assistantApiService.js';
import { detectLanguageFallback } from '../../services/languageService.js';
import {
  downloadTwilioMedia,
  isAllowedAudioMimeType,
} from '../../services/mediaService.js';
import {
  buildEmptyMessagingTwiml,
  buildWhatsAppTextTwiml,
  getLocalizedPrompt,
} from '../../utils/twimlHelpers.js';

const MAX_SESSION_ENTRIES = 1000;
const TICKET_DEDUP_TTL_MS = 24 * 60 * 60 * 1000;

const userSessions = new Map();
const activeTicketsByUser = new Map();

const LANGUAGE_SELECTION_ALIASES = Object.freeze({
  te: 'te',
  telugu: 'te',
  'తెలుగు': 'te',
  hi: 'hi',
  hindi: 'hi',
  'हिन्दी': 'hi',
  'हिंदी': 'hi',
  ta: 'ta',
  tamil: 'ta',
  'தமிழ்': 'ta',
  or: 'or',
  odia: 'or',
  oriya: 'or',
  'ଓଡ଼ିଆ': 'or',
  en: 'en',
  english: 'en',
});

const LANGUAGE_CONFIRMED_PROMPTS = Object.freeze({
  te: 'తెలుగు భాష ఎంచుకోబడింది. దయచేసి గోదావరి పుష్కరాలు 2027 గురించి మీ ప్రశ్నను అడగండి.',
  hi: 'हिंदी भाषा चुनी गई है। कृपया गोदावरी पुष्करालु 2027 के बारे में अपना प्रश्न पूछें।',
  ta: 'தமிழ் மொழி தேர்ந்தெடுக்கப்பட்டது. கோதாவரி புஷ்கரலு 2027 பற்றிய உங்கள் கேள்வியைக் கேளுங்கள்.',
  or: 'ଓଡ଼ିଆ ଭାଷା ଚୟନ କରାଯାଇଛି। ଦୟାକରି ଗୋଦାବରୀ ପୁଷ୍କରାଳୁ 2027 ବିଷୟରେ ଆପଣଙ୍କ ପ୍ରଶ୍ନ ପଚାରନ୍ତୁ।',
  en: 'English selected. Please send your question about Godavari Pushkaralu 2027.',
});

export function getWhatsAppStatus() {
  const config = getTwilioConfig();
  return {
    channel: 'whatsapp',
    configured: config.whatsappConfigured,
    mode: config.whatsappConfigured ? 'twilio-sandbox-ready' : 'mock-demo-mode',
    inDevelopment: !config.whatsappConfigured,
    supportedLanguages: ['te', 'hi', 'ta', 'or', 'en'],
  };
}

export function resetWhatsAppState() {
  userSessions.clear();
  activeTicketsByUser.clear();
}

function getOrCreateSession(userId) {
  if (!userSessions.has(userId)) {
    if (userSessions.size >= MAX_SESSION_ENTRIES) {
      const oldestKey = userSessions.keys().next().value;
      userSessions.delete(oldestKey);
    }
    userSessions.set(userId, {
      explicitLanguage: null,
      lastDetectedLanguage: 'en',
      updatedAt: Date.now(),
    });
  }
  const session = userSessions.get(userId);
  session.updatedAt = Date.now();
  return session;
}

function parseLanguageCommand(text) {
  const cleaned = String(text || '')
    .trim()
    .toLowerCase()
    .replace(/^(lang|language)\s*[:=]?\s*/i, '');
  return LANGUAGE_SELECTION_ALIASES[cleaned] || null;
}

function detectWhatsAppLanguage(text, session, preferredOverride) {
  const detected = detectLanguageFallback(text, 'en');
  if (detected !== 'en' && isSupportedChannelLanguage(detected)) {
    session.lastDetectedLanguage = detected;
    return detected;
  }
  if (preferredOverride && isSupportedChannelLanguage(preferredOverride)) {
    return preferredOverride;
  }
  if (session.explicitLanguage && isSupportedChannelLanguage(session.explicitLanguage)) {
    return session.explicitLanguage;
  }
  session.lastDetectedLanguage = 'en';
  return 'en';
}

function normalizeQuestionKey(question) {
  return String(question || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function pruneExpiredTickets(userTickets) {
  const now = Date.now();
  for (const [key, entry] of userTickets.entries()) {
    if (now - entry.createdAt > TICKET_DEDUP_TTL_MS) {
      userTickets.delete(key);
    }
  }
}

async function escalateToHelpdesk({
  userId,
  pilgrimName,
  language,
  question,
  backendBaseUrl,
}) {
  const normalizedKey = normalizeQuestionKey(question);
  if (!activeTicketsByUser.has(userId)) {
    activeTicketsByUser.set(userId, new Map());
  }
  const userTickets = activeTicketsByUser.get(userId);
  pruneExpiredTickets(userTickets);

  const existing = userTickets.get(normalizedKey);
  if (existing) {
    return {
      created: false,
      duplicatePrevented: true,
      ticketCode: existing.ticketCode,
      message: `${getLocalizedPrompt(language, 'helpdeskForwarded')} (Ref: ${existing.ticketCode})`,
    };
  }

  const ticketResult = await createHelpdeskTicket({
    pilgrimName: pilgrimName || 'WhatsApp Pilgrim',
    contactInfo: userId,
    language,
    question,
    category: 'general',
    channel: 'whatsapp',
    backendBaseUrl,
  });

  if (!ticketResult.success || !ticketResult.ticket) {
    return {
      created: false,
      duplicatePrevented: false,
      ticketCode: null,
      message: getLocalizedPrompt(language, 'helpdeskForwarded'),
    };
  }

  const ticketCode = ticketResult.ticket.ticketCode || ticketResult.ticket._id;
  userTickets.set(normalizedKey, {
    ticketCode,
    createdAt: Date.now(),
  });

  return {
    created: true,
    duplicatePrevented: false,
    ticketCode,
    message: `${getLocalizedPrompt(language, 'helpdeskForwarded')} (Ticket: ${ticketCode})`,
  };
}

async function handleVoiceNote({
  from,
  profileName,
  mediaUrl,
  mediaContentType,
  session,
  preferredLanguage,
  backendBaseUrl,
}) {
  const fallbackLang =
    preferredLanguage || session.explicitLanguage || session.lastDetectedLanguage || 'en';

  if (mediaContentType && !isAllowedAudioMimeType(mediaContentType)) {
    return {
      replyText: getLocalizedPrompt(fallbackLang, 'unsupportedMedia'),
      language: fallbackLang,
      messageType: 'unsupported-media',
      requiresHuman: false,
    };
  }

  const downloaded = await downloadTwilioMedia({
    mediaUrl,
    expectedContentType: mediaContentType,
  });

  if (!downloaded.ok) {
    let promptKey = 'voiceApiUnavailable';
    if (downloaded.code === 'UNSUPPORTED_MEDIA_TYPE') promptKey = 'unsupportedMedia';
    if (downloaded.code === 'MEDIA_TOO_LARGE') promptKey = 'mediaTooLarge';

    return {
      replyText: getLocalizedPrompt(fallbackLang, promptKey),
      language: fallbackLang,
      messageType: 'voice-error',
      errorCode: downloaded.code,
      requiresHuman: false,
    };
  }

  const speechLangHint =
    preferredLanguage || session.explicitLanguage || session.lastDetectedLanguage || '';

  const voiceResult = await processVoiceMessage({
    audioBuffer: downloaded.buffer,
    filename: downloaded.filename,
    contentType: downloaded.contentType,
    language: speechLangHint,
    channel: 'whatsapp',
    userId: from,
    backendBaseUrl,
  });

  if (!voiceResult.success) {
    return {
      replyText: getLocalizedPrompt(fallbackLang, 'voiceApiUnavailable'),
      language: fallbackLang,
      messageType: 'voice-api-unavailable',
      requiresHuman: false,
    };
  }

  const activeLang = isSupportedChannelLanguage(voiceResult.language)
    ? voiceResult.language
    : fallbackLang;
  session.lastDetectedLanguage = activeLang;

  if (voiceResult.answer) {
    if (voiceResult.requiresHuman) {
      const escalation = await escalateToHelpdesk({
        userId: from,
        pilgrimName: profileName,
        language: activeLang,
        question: voiceResult.transcript || '[WhatsApp voice query]',
        backendBaseUrl,
      });
      return {
        replyText: escalation.message,
        language: activeLang,
        messageType: 'voice-escalation',
        requiresHuman: true,
        ticketCode: escalation.ticketCode,
        transcript: voiceResult.transcript || null,
      };
    }

    return {
      replyText: voiceResult.answer,
      language: activeLang,
      messageType: 'voice-answered',
      requiresHuman: false,
      transcript: voiceResult.transcript || null,
    };
  }

  // Transcript was returned without an answer: query the central QA backend.
  const qaResult = await queryAssistant({
    question: voiceResult.transcript,
    language: activeLang,
    channel: 'whatsapp',
    userId: from,
    backendBaseUrl,
  });

  if (!qaResult.success) {
    return {
      replyText: getLocalizedPrompt(activeLang, 'backendUnavailable'),
      language: activeLang,
      messageType: 'backend-unavailable',
      requiresHuman: false,
    };
  }

  if (qaResult.requiresHuman) {
    const escalation = await escalateToHelpdesk({
      userId: from,
      pilgrimName: profileName,
      language: qaResult.language || activeLang,
      question: voiceResult.transcript,
      backendBaseUrl,
    });
    return {
      replyText: escalation.message,
      language: qaResult.language || activeLang,
      messageType: 'voice-escalation',
      requiresHuman: true,
      ticketCode: escalation.ticketCode,
      duplicateTicketPrevented: escalation.duplicatePrevented,
      transcript: voiceResult.transcript,
    };
  }

  return {
    replyText: qaResult.answer,
    language: qaResult.language || activeLang,
    messageType: 'voice-answered',
    requiresHuman: false,
    transcript: voiceResult.transcript,
  };
}

/**
 * Processes an incoming Twilio WhatsApp webhook payload (text or voice media).
 */
export async function processIncomingWhatsAppWebhook(payload, options = {}) {
  if (!payload || typeof payload !== 'object') {
    return {
      valid: false,
      statusCode: 400,
      error: 'Malformed WhatsApp webhook payload.',
    };
  }

  const from = typeof payload.From === 'string' ? payload.From.trim() : '';
  if (!from) {
    return {
      valid: false,
      statusCode: 400,
      error: 'Sender identifier (From) is required.',
    };
  }

  const profileName =
    typeof payload.ProfileName === 'string' ? payload.ProfileName.trim() : '';
  const body = typeof payload.Body === 'string' ? payload.Body.trim() : '';
  const numMedia = Number.parseInt(payload.NumMedia ?? '0', 10) || 0;
  const mediaUrl = typeof payload.MediaUrl0 === 'string' ? payload.MediaUrl0.trim() : '';
  const mediaContentType =
    typeof payload.MediaContentType0 === 'string' ? payload.MediaContentType0.trim() : '';
  const preferredLanguage =
    typeof payload.Language === 'string' ? payload.Language.trim().toLowerCase() : '';

  const session = getOrCreateSession(from);
  const backendBaseUrl = options.backendBaseUrl;

  console.info(
    `[WhatsApp] Processing incoming message from ${maskIdentifier(from)} (numMedia=${numMedia})`
  );

  // 1. Handle incoming media (voice note or unsupported attachment)
  if (numMedia > 0 || mediaUrl) {
    if (!mediaUrl) {
      const lang = session.explicitLanguage || session.lastDetectedLanguage || 'en';
      const replyText = getLocalizedPrompt(lang, 'unsupportedMedia');
      return {
        valid: true,
        statusCode: 200,
        from,
        language: lang,
        messageType: 'invalid-media',
        replyText,
        requiresHuman: false,
        twiml: buildWhatsAppTextTwiml(replyText),
      };
    }

    const voiceOutcome = await handleVoiceNote({
      from,
      profileName,
      mediaUrl,
      mediaContentType,
      session,
      preferredLanguage,
      backendBaseUrl,
    });

    return {
      valid: true,
      statusCode: 200,
      from,
      ...voiceOutcome,
      twiml: buildWhatsAppTextTwiml(voiceOutcome.replyText),
    };
  }

  // 2. Handle empty text messages safely
  if (!body) {
    const lang = session.explicitLanguage || session.lastDetectedLanguage || 'en';
    const replyText = getLocalizedPrompt(lang, 'emptyMessage');
    return {
      valid: true,
      statusCode: 200,
      from,
      language: lang,
      messageType: 'empty',
      replyText,
      requiresHuman: false,
      twiml: buildWhatsAppTextTwiml(replyText),
    };
  }

  // 3. Handle explicit language switch commands
  const selectedLang = parseLanguageCommand(body);
  if (selectedLang) {
    session.explicitLanguage = selectedLang;
    session.lastDetectedLanguage = selectedLang;
    const replyText = LANGUAGE_CONFIRMED_PROMPTS[selectedLang] || LANGUAGE_CONFIRMED_PROMPTS.en;
    return {
      valid: true,
      statusCode: 200,
      from,
      language: selectedLang,
      messageType: 'language-selection',
      replyText,
      requiresHuman: false,
      twiml: buildWhatsAppTextTwiml(replyText),
    };
  }

  // 4. Process pilgrim question through central Pushkara Mitra QA backend
  const language = detectWhatsAppLanguage(body, session, preferredLanguage);
  const qaResult = await queryAssistant({
    question: body,
    language,
    channel: 'whatsapp',
    userId: from,
    backendBaseUrl,
  });

  if (!qaResult.success) {
    const replyText = getLocalizedPrompt(language, 'backendUnavailable');
    return {
      valid: true,
      statusCode: 200,
      from,
      language,
      messageType: 'backend-unavailable',
      replyText,
      requiresHuman: false,
      twiml: buildWhatsAppTextTwiml(replyText),
    };
  }

  const effectiveLanguage = isSupportedChannelLanguage(qaResult.language)
    ? qaResult.language
    : language;

  if (qaResult.requiresHuman) {
    const escalation = await escalateToHelpdesk({
      userId: from,
      pilgrimName: profileName,
      language: effectiveLanguage,
      question: body,
      backendBaseUrl,
    });

    return {
      valid: true,
      statusCode: 200,
      from,
      language: effectiveLanguage,
      messageType: 'helpdesk-escalation',
      replyText: escalation.message,
      requiresHuman: true,
      ticketCode: escalation.ticketCode,
      duplicateTicketPrevented: escalation.duplicatePrevented,
      twiml: buildWhatsAppTextTwiml(escalation.message),
    };
  }

  return {
    valid: true,
    statusCode: 200,
    from,
    language: effectiveLanguage,
    messageType: 'text-answered',
    replyText: qaResult.answer,
    requiresHuman: false,
    matchedFaqId: qaResult.matchedFaqId || null,
    twiml: buildWhatsAppTextTwiml(qaResult.answer),
  };
}

/**
 * Sends an outbound WhatsApp message via Twilio REST API when configured,
 * or returns a clear mock result when running without live credentials.
 */
export async function sendWhatsAppMessage({ to, body }) {
  const config = getTwilioConfig();
  if (!to || !body) {
    throw new Error('Recipient (to) and message body are required.');
  }

  if (!config.whatsappConfigured) {
    return {
      ...getWhatsAppStatus(),
      delivered: false,
      to: maskIdentifier(to),
      previewMessage: body,
      note: 'WhatsApp REST delivery skipped: Twilio credentials are not configured.',
    };
  }

  const client = twilio(config.accountSid, config.authToken);
  const message = await client.messages.create({
    from: config.whatsappNumber,
    to,
    body,
  });

  return {
    channel: 'whatsapp',
    configured: true,
    delivered: true,
    sid: message.sid,
    status: message.status,
    to: maskIdentifier(to),
  };
}

export async function sendWhatsAppReplyStub({ to, message }) {
  return sendWhatsAppMessage({ to: to || 'demo-recipient', body: message || '' });
}

export { buildEmptyMessagingTwiml };
