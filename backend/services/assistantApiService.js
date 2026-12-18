import axios from 'axios';
import { getTwilioConfig } from '../config/twilioConfig.js';
import { answerPilgrimQuestion } from './aiService.js';
import { createTicket } from './escalationService.js';

/**
 * Adapter layer between WhatsApp/Telephony channels and the shared Pushkara Mitra
 * backend APIs (question answering, speech processing, and helpdesk tickets).
 *
 * Supports both:
 * 1) Pushkara Mitra core backend routes (/api/chat, /api/tickets)
 * 2) Proposed external/team contract (/api/assistant/query, /api/assistant/voice)
 */

let customAdapterOverride = null;

/**
 * Allows unit/integration tests to inject deterministic mock adapters without
 * touching global process state or external networks.
 */
export function setAssistantApiOverride(overrideFnMap) {
  customAdapterOverride = overrideFnMap;
}

export function resetAssistantApiOverride() {
  customAdapterOverride = null;
}

function getEffectiveBaseUrl(overrideUrl) {
  if (overrideUrl) return String(overrideUrl).replace(/\/+$/, '');
  return getTwilioConfig().backendApiUrl;
}

function normalizeQueryResponse(raw, fallbackLanguage) {
  // Handle proposed /api/assistant/query format
  if (raw && typeof raw.answer === 'string') {
    return {
      success: raw.success !== false,
      answer: raw.answer,
      language: raw.language || fallbackLanguage || 'en',
      requiresHuman: Boolean(raw.requiresHuman),
      matched: raw.matched !== undefined ? Boolean(raw.matched) : !raw.requiresHuman,
      matchedFaqId: raw.matchedFaqId || null,
      confidence: raw.confidence ?? 0,
      source: raw.source || 'assistant-api',
      isDemoData: Boolean(raw.isDemoData),
    };
  }

  // Handle Pushkara Mitra core /api/chat format: { success, data: { reply, needsEscalation, ... } }
  const data = raw?.data || raw;
  if (data && typeof data.reply === 'string') {
    return {
      success: raw?.success !== false,
      answer: data.reply,
      language: data.language || fallbackLanguage || 'en',
      requiresHuman: Boolean(data.needsEscalation || data.requiresHuman),
      matched: Boolean(data.matched),
      matchedFaqId: data.matchedFaqId || null,
      confidence: data.confidence ?? 0,
      source: data.source || 'pushkara-core-chat',
      isDemoData: Boolean(data.isDemoData),
    };
  }

  return null;
}

/**
 * Queries the shared Pushkara Mitra backend for a pilgrim question.
 */
export async function queryAssistant({
  question,
  language = 'en',
  channel = 'whatsapp',
  userId = 'anonymous',
  backendBaseUrl,
}) {
  if (customAdapterOverride?.queryAssistant) {
    return customAdapterOverride.queryAssistant({ question, language, channel, userId });
  }

  const config = getTwilioConfig();
  const baseUrl = getEffectiveBaseUrl(backendBaseUrl);

  if (process.env.BACKEND_API_MODE === 'direct') {
    const result = await answerPilgrimQuestion({ message: question, language });
    return normalizeQueryResponse({ success: true, data: result }, language);
  }

  const useAssistantContract =
    config.backendApiContract === 'assistant' || Boolean(config.assistantQueryPath);
  const endpointPath = config.assistantQueryPath || (useAssistantContract ? '/api/assistant/query' : '/api/chat');

  const payload = useAssistantContract
    ? { question, language, channel, userId }
    : { message: question, language, sessionId: userId };

  try {
    const response = await axios.post(`${baseUrl}${endpointPath}`, payload, {
      timeout: config.backendApiTimeoutMs,
      headers: { 'Content-Type': 'application/json' },
    });

    const normalized = normalizeQueryResponse(response.data, language);
    if (!normalized) {
      return {
        success: false,
        unavailable: true,
        error: 'Unexpected response structure from backend assistant API.',
      };
    }
    return normalized;
  } catch (error) {
    return {
      success: false,
      unavailable: true,
      statusCode: error.response?.status || 503,
      error: error.code === 'ECONNABORTED' ? 'Backend request timed out.' : error.message,
    };
  }
}

/**
 * Forwards an audio buffer as multipart/form-data to the shared speech-processing API.
 * Never fabricates a transcription if the speech API is unavailable.
 */
export async function processVoiceMessage({
  audioBuffer,
  filename = 'voice-message.ogg',
  contentType = 'audio/ogg',
  language = '',
  channel = 'whatsapp',
  userId = 'anonymous',
  backendBaseUrl,
}) {
  if (customAdapterOverride?.processVoiceMessage) {
    return customAdapterOverride.processVoiceMessage({
      audioBuffer,
      filename,
      contentType,
      language,
      channel,
      userId,
    });
  }

  const config = getTwilioConfig();
  const baseUrl = config.speechApiUrl || getEffectiveBaseUrl(backendBaseUrl);
  const voicePath = config.assistantVoicePath || '/api/assistant/voice';

  const form = new FormData();
  const blob = new Blob([audioBuffer], { type: contentType });
  form.append('audio', blob, filename);
  if (language) form.append('language', language);
  form.append('channel', channel);
  form.append('userId', userId);

  try {
    const response = await axios.post(`${baseUrl}${voicePath}`, form, {
      timeout: config.backendApiTimeoutMs,
    });

    const data = response.data?.data || response.data || {};
    if (data.inDevelopment && !data.transcript && !data.answer) {
      return {
        success: false,
        unavailable: true,
        reason: 'speech-api-in-development',
      };
    }

    const transcript = typeof data.transcript === 'string' ? data.transcript.trim() : '';
    const answer = typeof data.answer === 'string' ? data.answer.trim() : (typeof data.reply === 'string' ? data.reply.trim() : '');

    if (!transcript && !answer) {
      return {
        success: false,
        unavailable: true,
        reason: 'empty-speech-response',
      };
    }

    return {
      success: true,
      transcript,
      answer,
      audioUrl: data.audioUrl || null,
      language: data.language || language || 'en',
      requiresHuman: Boolean(data.requiresHuman || data.needsEscalation),
    };
  } catch (error) {
    return {
      success: false,
      unavailable: true,
      statusCode: error.response?.status || 503,
      reason: error.response?.status === 404 ? 'speech-endpoint-not-implemented' : error.message,
    };
  }
}

/**
 * Creates a helpdesk escalation ticket through the shared backend API.
 */
export async function createHelpdeskTicket({
  pilgrimName = 'Pilgrim',
  contactInfo,
  language = 'en',
  question,
  category = 'general',
  channel = 'whatsapp',
  backendBaseUrl,
}) {
  if (customAdapterOverride?.createHelpdeskTicket) {
    return customAdapterOverride.createHelpdeskTicket({
      pilgrimName,
      contactInfo,
      language,
      question,
      category,
      channel,
    });
  }

  const config = getTwilioConfig();
  const baseUrl = getEffectiveBaseUrl(backendBaseUrl);

  if (process.env.BACKEND_API_MODE === 'direct') {
    const ticket = await createTicket({
      pilgrimName,
      contactInfo,
      language,
      question,
      category,
      channel,
    });
    return { success: true, ticket };
  }

  try {
    const response = await axios.post(
      `${baseUrl}/api/tickets`,
      {
        pilgrimName,
        contactInfo,
        language,
        question,
        category,
        channel,
      },
      {
        timeout: config.backendApiTimeoutMs,
        headers: { 'Content-Type': 'application/json' },
      }
    );

    const ticket = response.data?.data || response.data;
    return {
      success: true,
      ticket,
    };
  } catch (error) {
    return {
      success: false,
      unavailable: true,
      error: error.message,
    };
  }
}
