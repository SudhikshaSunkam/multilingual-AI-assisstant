import {
  getTwilioConfig,
  isSupportedChannelLanguage,
  LANGUAGE_DIGIT_MAP,
  maskIdentifier,
  shouldUseExternalSpeechForLanguage,
} from '../../config/twilioConfig.js';
import {
  createHelpdeskTicket,
  processVoiceMessage,
  queryAssistant,
} from '../../services/assistantApiService.js';
import { downloadTwilioMedia } from '../../services/mediaService.js';
import {
  buildIvrAnswerAndFollowupTwiml,
  buildIvrHangupTwiml,
  buildIvrSpeechCaptureTwiml,
  buildIvrTransferTwiml,
  buildIvrWelcomeTwiml as buildWelcomeTwimlInternal,
  getLocalizedPrompt,
} from '../../utils/twimlHelpers.js';

const MAX_CALL_SESSIONS = 1000;
const callSessions = new Map();

export function getTelephonyStatus() {
  const config = getTwilioConfig();
  return {
    channel: 'telephony',
    configured: config.telephonyConfigured,
    mode: config.telephonyConfigured ? 'twilio-voice-ready' : 'mock-demo-mode',
    inDevelopment: !config.telephonyConfigured,
    callTransferEnabled: config.callTransferEnabled,
    supportedLanguages: ['te', 'hi', 'ta', 'or', 'en'],
    speechMode: config.speechMode,
  };
}

export function resetTelephonyState() {
  callSessions.clear();
}

export function getCallSession(callSid) {
  return callSessions.get(callSid) || null;
}

function getOrCreateCallSession(callSid, from = '') {
  const key = callSid || `anon-${from || 'call'}`;
  if (!callSessions.has(key)) {
    if (callSessions.size >= MAX_CALL_SESSIONS) {
      const oldestKey = callSessions.keys().next().value;
      callSessions.delete(oldestKey);
    }
    callSessions.set(key, {
      callSid: key,
      from: from || 'unknown',
      language: 'en',
      languageConfirmed: false,
      languageSelectionRetries: 0,
      speechRetries: 0,
      lastQuestion: '',
      ticketCode: null,
      createdAt: Date.now(),
    });
  }
  const session = callSessions.get(key);
  if (from && session.from === 'unknown') {
    session.from = from;
  }
  return session;
}

function resolveRouteUrl(baseUrl, path) {
  const cleanBase = baseUrl ? String(baseUrl).replace(/\/+$/, '') : '';
  return cleanBase ? `${cleanBase}${path}` : path;
}

function buildQuestionCaptureForSession(session, baseUrl, promptText = '') {
  const config = getTwilioConfig();
  const useExternal = shouldUseExternalSpeechForLanguage(session.language, config);
  const actionPath = useExternal
    ? `/api/telephony/recording?lang=${encodeURIComponent(session.language)}`
    : `/api/telephony/gather?lang=${encodeURIComponent(session.language)}`;

  return {
    useExternalRecording: useExternal,
    twiml: buildIvrSpeechCaptureTwiml({
      language: session.language,
      useExternalRecording: useExternal,
      actionUrl: resolveRouteUrl(baseUrl, actionPath),
      promptText: promptText || getLocalizedPrompt(session.language, 'askQuestion'),
    }),
  };
}

async function createCallHelpdeskTicket(session, language, question, backendBaseUrl) {
  if (session.ticketCode) {
    return {
      created: false,
      duplicatePrevented: true,
      ticketCode: session.ticketCode,
    };
  }

  const result = await createHelpdeskTicket({
    pilgrimName: 'Phone Caller',
    contactInfo: session.from || session.callSid,
    language,
    question: question || 'Caller requested human helpdesk assistance via IVR.',
    category: 'general',
    channel: 'telephony',
    backendBaseUrl,
  });

  if (result.success && result.ticket) {
    session.ticketCode = result.ticket.ticketCode || result.ticket._id;
    return {
      created: true,
      duplicatePrevented: false,
      ticketCode: session.ticketCode,
    };
  }

  return {
    created: false,
    duplicatePrevented: false,
    ticketCode: null,
  };
}

async function handleHumanHandover({ session, language, question, baseUrl, backendBaseUrl }) {
  const config = getTwilioConfig();

  if (config.callTransferEnabled && config.humanSupportNumber) {
    return {
      action: 'transfer',
      requiresHuman: true,
      twiml: buildIvrTransferTwiml({
        language,
        supportNumber: config.humanSupportNumber,
        callerId: config.phoneNumber || undefined,
        transferActionUrl: resolveRouteUrl(baseUrl, '/api/telephony/transfer-status'),
      }),
    };
  }

  const ticket = await createCallHelpdeskTicket(session, language, question, backendBaseUrl);
  const baseMessage = getLocalizedPrompt(language, 'helpdeskForwarded');
  const message = ticket.ticketCode
    ? `${baseMessage} Reference code: ${ticket.ticketCode}.`
    : baseMessage;

  return {
    action: 'ticket-created',
    requiresHuman: true,
    ticketCode: ticket.ticketCode,
    duplicateTicketPrevented: ticket.duplicatePrevented,
    twiml: buildIvrHangupTwiml({ language, text: message }),
  };
}

/**
 * Handles initial incoming Twilio Voice call webhook.
 */
export function handleIncomingCall(payload = {}, options = {}) {
  const callSid = String(payload.CallSid || '').trim();
  const from = String(payload.From || '').trim();
  const callStatus = String(payload.CallStatus || '').trim().toLowerCase();

  if (callStatus === 'completed' || callStatus === 'canceled') {
    if (callSid) callSessions.delete(callSid);
    return {
      statusCode: 200,
      action: 'disconnected',
      twiml: '<?xml version="1.0" encoding="UTF-8"?><Response/>',
    };
  }

  const session = getOrCreateCallSession(callSid, from);
  session.languageSelectionRetries = 0;
  session.speechRetries = 0;

  console.info(`[Telephony] Incoming call ${callSid || 'unknown'} from ${maskIdentifier(from)}`);

  return {
    statusCode: 200,
    action: 'welcome-menu',
    callSid: session.callSid,
    twiml: buildWelcomeTwimlInternal({
      actionUrl: resolveRouteUrl(options.baseUrl, '/api/telephony/language'),
    }),
  };
}

/**
 * Handles IVR DTMF language selection (1=te, 2=hi, 3=ta, 4=or, 5=en).
 */
export function handleLanguageSelection(payload = {}, query = {}, options = {}) {
  const config = getTwilioConfig();
  const callSid = String(payload.CallSid || '').trim();
  const from = String(payload.From || '').trim();
  const digits = String(payload.Digits || '').trim();
  const isTimeout = query.timeout === '1' || !digits;

  const session = getOrCreateCallSession(callSid, from);

  if (!isTimeout && LANGUAGE_DIGIT_MAP[digits]) {
    const selectedLang = LANGUAGE_DIGIT_MAP[digits];
    session.language = selectedLang;
    session.languageConfirmed = true;
    session.languageSelectionRetries = 0;
    session.speechRetries = 0;

    const capture = buildQuestionCaptureForSession(session, options.baseUrl);
    return {
      statusCode: 200,
      action: 'language-selected',
      language: selectedLang,
      useExternalRecording: capture.useExternalRecording,
      twiml: capture.twiml,
    };
  }

  session.languageSelectionRetries += 1;
  if (session.languageSelectionRetries > config.maxIvrRetries) {
    return {
      statusCode: 200,
      action: 'max-retries-hangup',
      language: session.language,
      twiml: buildIvrHangupTwiml({
        language: 'en',
        text: getLocalizedPrompt('en', 'noSpeechGoodbye'),
      }),
    };
  }

  return {
    statusCode: 200,
    action: 'invalid-language-retry',
    language: session.language,
    retries: session.languageSelectionRetries,
    twiml: buildWelcomeTwimlInternal({
      actionUrl: resolveRouteUrl(options.baseUrl, '/api/telephony/language'),
      repeatNotice: getLocalizedPrompt('en', 'invalidLanguage'),
    }),
  };
}

/**
 * Handles speech recognition result from Twilio <Gather input="speech">.
 */
export async function handleSpeechGather(payload = {}, query = {}, options = {}) {
  const config = getTwilioConfig();
  const callSid = String(payload.CallSid || '').trim();
  const from = String(payload.From || '').trim();
  const speechResult = typeof payload.SpeechResult === 'string' ? payload.SpeechResult.trim() : '';
  const requestedLang = typeof query.lang === 'string' ? query.lang.trim().toLowerCase() : '';

  const session = getOrCreateCallSession(callSid, from);
  if (requestedLang && !isSupportedChannelLanguage(requestedLang)) {
    return {
      statusCode: 200,
      action: 'unsupported-language',
      language: 'en',
      twiml: buildWelcomeTwimlInternal({
        actionUrl: resolveRouteUrl(options.baseUrl, '/api/telephony/language'),
        repeatNotice: getLocalizedPrompt('en', 'invalidLanguage'),
      }),
    };
  }

  const language = requestedLang || session.language || 'en';
  session.language = language;

  if (query.timeout === '1' || !speechResult) {
    session.speechRetries += 1;
    if (session.speechRetries > config.maxIvrRetries) {
      return {
        statusCode: 200,
        action: 'no-speech-hangup',
        language,
        twiml: buildIvrHangupTwiml({
          language,
          text: getLocalizedPrompt(language, 'noSpeechGoodbye'),
        }),
      };
    }

    const capture = buildQuestionCaptureForSession(
      session,
      options.baseUrl,
      getLocalizedPrompt(language, 'noSpeech')
    );
    return {
      statusCode: 200,
      action: 'no-speech-retry',
      language,
      retries: session.speechRetries,
      twiml: capture.twiml,
    };
  }

  session.speechRetries = 0;
  session.lastQuestion = speechResult;

  const qaResult = await queryAssistant({
    question: speechResult,
    language,
    channel: 'telephony',
    userId: from || callSid || 'voice-caller',
    backendBaseUrl: options.backendBaseUrl,
  });

  if (!qaResult.success) {
    return {
      statusCode: 200,
      action: 'backend-unavailable',
      language,
      twiml: buildIvrAnswerAndFollowupTwiml({
        language,
        answerText: getLocalizedPrompt(language, 'backendUnavailable'),
        followupActionUrl: resolveRouteUrl(
          options.baseUrl,
          `/api/telephony/followup?lang=${encodeURIComponent(language)}`
        ),
      }),
    };
  }

  if (qaResult.requiresHuman) {
    return handleHumanHandover({
      session,
      language: qaResult.language || language,
      question: speechResult,
      baseUrl: options.baseUrl,
      backendBaseUrl: options.backendBaseUrl,
    });
  }

  const responseLang = isSupportedChannelLanguage(qaResult.language)
    ? qaResult.language
    : language;

  return {
    statusCode: 200,
    action: 'answered',
    language: responseLang,
    answerText: qaResult.answer,
    requiresHuman: false,
    twiml: buildIvrAnswerAndFollowupTwiml({
      language: responseLang,
      answerText: qaResult.answer,
      followupActionUrl: resolveRouteUrl(
        options.baseUrl,
        `/api/telephony/followup?lang=${encodeURIComponent(responseLang)}`
      ),
    }),
  };
}

/**
 * Handles Twilio <Record> callback for languages using external speech APIs (e.g. Odia).
 */
export async function handleRecordingCallback(payload = {}, query = {}, options = {}) {
  const config = getTwilioConfig();
  const callSid = String(payload.CallSid || '').trim();
  const from = String(payload.From || '').trim();
  const recordingUrl = typeof payload.RecordingUrl === 'string' ? payload.RecordingUrl.trim() : '';
  const duration = Number.parseInt(payload.RecordingDuration ?? '0', 10) || 0;
  const requestedLang = typeof query.lang === 'string' ? query.lang.trim().toLowerCase() : '';

  const session = getOrCreateCallSession(callSid, from);
  const language = isSupportedChannelLanguage(requestedLang)
    ? requestedLang
    : session.language || 'en';
  session.language = language;

  if (query.timeout === '1' || !recordingUrl || duration <= 0) {
    session.speechRetries += 1;
    if (session.speechRetries > config.maxIvrRetries) {
      return {
        statusCode: 200,
        action: 'no-speech-hangup',
        language,
        twiml: buildIvrHangupTwiml({
          language,
          text: getLocalizedPrompt(language, 'noSpeechGoodbye'),
        }),
      };
    }

    const capture = buildQuestionCaptureForSession(
      session,
      options.baseUrl,
      getLocalizedPrompt(language, 'noSpeech')
    );
    return {
      statusCode: 200,
      action: 'no-speech-retry',
      language,
      retries: session.speechRetries,
      twiml: capture.twiml,
    };
  }

  const normalizedRecordingUrl =
    recordingUrl.includes('api.twilio.com') && !/\.(wav|mp3)$/i.test(recordingUrl)
      ? `${recordingUrl}.wav`
      : recordingUrl;

  const downloaded = await downloadTwilioMedia({
    mediaUrl: normalizedRecordingUrl,
    expectedContentType: 'audio/wav',
  });

  if (!downloaded.ok) {
    return {
      statusCode: 200,
      action: 'recording-download-failed',
      language,
      twiml: buildIvrHangupTwiml({
        language,
        text: getLocalizedPrompt(language, 'voiceSpeechUnavailable'),
      }),
    };
  }

  const voiceResult = await processVoiceMessage({
    audioBuffer: downloaded.buffer,
    filename: downloaded.filename,
    contentType: downloaded.contentType,
    language,
    channel: 'telephony',
    userId: from || callSid || 'voice-caller',
    backendBaseUrl: options.backendBaseUrl,
  });

  if (!voiceResult.success) {
    return {
      statusCode: 200,
      action: 'external-speech-unavailable',
      language,
      twiml: buildIvrHangupTwiml({
        language,
        text: getLocalizedPrompt(language, 'voiceSpeechUnavailable'),
      }),
    };
  }

  session.lastQuestion = voiceResult.transcript || '[Phone voice query]';

  if (voiceResult.answer) {
    if (voiceResult.requiresHuman) {
      return handleHumanHandover({
        session,
        language,
        question: session.lastQuestion,
        baseUrl: options.baseUrl,
        backendBaseUrl: options.backendBaseUrl,
      });
    }

    return {
      statusCode: 200,
      action: 'answered-external-speech',
      language,
      answerText: voiceResult.answer,
      twiml: buildIvrAnswerAndFollowupTwiml({
        language,
        answerText: voiceResult.answer,
        audioUrl: voiceResult.audioUrl,
        followupActionUrl: resolveRouteUrl(
          options.baseUrl,
          `/api/telephony/followup?lang=${encodeURIComponent(language)}`
        ),
      }),
    };
  }

  const qaResult = await queryAssistant({
    question: voiceResult.transcript,
    language,
    channel: 'telephony',
    userId: from || callSid || 'voice-caller',
    backendBaseUrl: options.backendBaseUrl,
  });

  if (!qaResult.success) {
    return {
      statusCode: 200,
      action: 'backend-unavailable',
      language,
      twiml: buildIvrHangupTwiml({
        language,
        text: getLocalizedPrompt(language, 'backendUnavailable'),
      }),
    };
  }

  if (qaResult.requiresHuman) {
    return handleHumanHandover({
      session,
      language,
      question: voiceResult.transcript,
      baseUrl: options.baseUrl,
      backendBaseUrl: options.backendBaseUrl,
    });
  }

  return {
    statusCode: 200,
    action: 'answered-external-speech',
    language,
    answerText: qaResult.answer,
    twiml: buildIvrAnswerAndFollowupTwiml({
      language,
      answerText: qaResult.answer,
      followupActionUrl: resolveRouteUrl(
        options.baseUrl,
        `/api/telephony/followup?lang=${encodeURIComponent(language)}`
      ),
    }),
  };
}

/**
 * Handles caller follow-up choice after hearing an answer.
 */
export async function handleFollowupSelection(payload = {}, query = {}, options = {}) {
  const callSid = String(payload.CallSid || '').trim();
  const from = String(payload.From || '').trim();
  const digits = String(payload.Digits || '').trim();
  const session = getOrCreateCallSession(callSid, from);
  const language = isSupportedChannelLanguage(query.lang)
    ? query.lang
    : session.language || 'en';
  session.language = language;

  if (digits === '1') {
    const capture = buildQuestionCaptureForSession(session, options.baseUrl);
    return {
      statusCode: 200,
      action: 'ask-another-question',
      language,
      twiml: capture.twiml,
    };
  }

  if (digits === '2') {
    return handleHumanHandover({
      session,
      language,
      question: session.lastQuestion || 'Caller requested helpdesk assistance.',
      baseUrl: options.baseUrl,
      backendBaseUrl: options.backendBaseUrl,
    });
  }

  return {
    statusCode: 200,
    action: 'goodbye',
    language,
    twiml: buildIvrHangupTwiml({
      language,
      text: getLocalizedPrompt(language, 'goodbye'),
    }),
  };
}

/**
 * Handles <Dial> completion/failure callback when transferring to HUMAN_SUPPORT_NUMBER.
 */
export async function handleTransferStatus(payload = {}, options = {}) {
  const callSid = String(payload.CallSid || '').trim();
  const from = String(payload.From || '').trim();
  const dialStatus = String(payload.DialCallStatus || '').trim().toLowerCase();
  const session = getOrCreateCallSession(callSid, from);
  const language = session.language || 'en';

  if (dialStatus === 'completed' || dialStatus === 'answered') {
    if (callSid) callSessions.delete(callSid);
    return {
      statusCode: 200,
      action: 'transfer-completed',
      language,
      twiml: buildIvrHangupTwiml({
        language,
        text: getLocalizedPrompt(language, 'goodbye'),
      }),
    };
  }

  const ticket = await createCallHelpdeskTicket(
    session,
    language,
    session.lastQuestion || 'Human operator unavailable during live transfer.',
    options.backendBaseUrl
  );

  const baseMessage = getLocalizedPrompt(language, 'operatorUnavailable');
  const text = ticket.ticketCode ? `${baseMessage} Ticket: ${ticket.ticketCode}.` : baseMessage;

  return {
    statusCode: 200,
    action: 'operator-unavailable-ticket',
    language,
    ticketCode: ticket.ticketCode,
    twiml: buildIvrHangupTwiml({ language, text }),
  };
}

/**
 * Handles Twilio call status lifecycle callbacks (disconnect cleanup).
 */
export function handleCallStatusCallback(payload = {}) {
  const callSid = String(payload.CallSid || '').trim();
  const callStatus = String(payload.CallStatus || '').trim().toLowerCase();

  if (callSid && ['completed', 'canceled', 'busy', 'failed', 'no-answer'].includes(callStatus)) {
    callSessions.delete(callSid);
  }

  return {
    success: true,
    callSid: callSid || null,
    callStatus: callStatus || 'unknown',
  };
}

export function buildIvrWelcomeTwiml(language = 'en') {
  return buildWelcomeTwimlInternal({
    actionUrl: `/api/telephony/language?defaultLang=${encodeURIComponent(language)}`,
  });
}
