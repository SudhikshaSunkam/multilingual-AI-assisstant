import axios from 'axios';
import multer from 'multer';
import {
  ALLOWED_AUDIO_MIME_TYPES,
  getTwilioConfig,
} from '../config/twilioConfig.js';

const MIME_EXTENSION_MAP = Object.freeze({
  'audio/ogg': 'ogg',
  'audio/opus': 'opus',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mp4': 'm4a',
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/amr': 'amr',
  'audio/webm': 'webm',
});

export function normalizeMimeType(mimeType = '') {
  return String(mimeType).split(';')[0].trim().toLowerCase();
}

export function isAllowedAudioMimeType(mimeType) {
  const normalized = normalizeMimeType(mimeType);
  return ALLOWED_AUDIO_MIME_TYPES.includes(normalized);
}

export function getAudioExtension(mimeType) {
  const normalized = normalizeMimeType(mimeType);
  return MIME_EXTENSION_MAP[normalized] || 'bin';
}

/**
 * Prevents SSRF and credential leakage by verifying media URLs belong to
 * Twilio media hosts (or explicitly allowed local test hosts).
 */
export function isAllowedMediaUrl(mediaUrl, allowedHosts = getTwilioConfig().allowedMediaHosts) {
  try {
    const parsed = new URL(mediaUrl);
    const hostname = parsed.hostname.toLowerCase();
    const isLocalTestHost = hostname === 'localhost' || hostname === '127.0.0.1';

    if (parsed.protocol !== 'https:' && !(isLocalTestHost && parsed.protocol === 'http:')) {
      return false;
    }

    return allowedHosts.some(
      (allowed) => hostname === allowed || hostname.endsWith(`.${allowed}`)
    );
  } catch {
    return false;
  }
}

function isTwilioHostedUrl(mediaUrl) {
  try {
    const hostname = new URL(mediaUrl).hostname.toLowerCase();
    return (
      hostname === 'api.twilio.com' ||
      hostname.endsWith('.twilio.com') ||
      hostname === 'media.twiliocdn.com' ||
      hostname.endsWith('.twiliocdn.com')
    );
  } catch {
    return false;
  }
}

/**
 * Downloads a Twilio media asset securely into memory (without persisting
 * sensitive user audio to disk), validating MIME type and size limits.
 */
export async function downloadTwilioMedia({ mediaUrl, expectedContentType = '' }) {
  const config = getTwilioConfig();

  if (!mediaUrl || !isAllowedMediaUrl(mediaUrl, config.allowedMediaHosts)) {
    return {
      ok: false,
      code: 'INVALID_MEDIA_URL',
      message: 'Media URL is missing or outside allowed Twilio domains.',
    };
  }

  if (expectedContentType && !isAllowedAudioMimeType(expectedContentType)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      contentType: normalizeMimeType(expectedContentType),
      message: 'Unsupported audio media type.',
    };
  }

  const requestConfig = {
    responseType: 'arraybuffer',
    timeout: config.mediaDownloadTimeoutMs,
    maxContentLength: config.maxMediaSizeBytes,
    maxBodyLength: config.maxMediaSizeBytes,
  };

  // Only attach Twilio Basic Auth credentials when requesting Twilio-owned hosts.
  if (config.accountSid && config.authToken && isTwilioHostedUrl(mediaUrl)) {
    requestConfig.auth = {
      username: config.accountSid,
      password: config.authToken,
    };
  }

  try {
    const response = await axios.get(mediaUrl, requestConfig);
    const headerContentLength = Number.parseInt(response.headers?.['content-length'], 10);
    if (Number.isFinite(headerContentLength) && headerContentLength > config.maxMediaSizeBytes) {
      return {
        ok: false,
        code: 'MEDIA_TOO_LARGE',
        message: 'Media exceeds maximum permitted file size.',
      };
    }

    const buffer = Buffer.from(response.data);
    if (buffer.length === 0) {
      return {
        ok: false,
        code: 'EMPTY_MEDIA',
        message: 'Downloaded audio file is empty.',
      };
    }

    if (buffer.length > config.maxMediaSizeBytes) {
      return {
        ok: false,
        code: 'MEDIA_TOO_LARGE',
        message: 'Media exceeds maximum permitted file size.',
      };
    }

    const rawHeaderType = normalizeMimeType(response.headers?.['content-type']);
    const resolvedContentType =
      rawHeaderType && rawHeaderType !== 'application/octet-stream'
        ? rawHeaderType
        : normalizeMimeType(expectedContentType);

    if (!isAllowedAudioMimeType(resolvedContentType)) {
      return {
        ok: false,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        contentType: resolvedContentType,
        message: 'Downloaded media is not a supported audio format.',
      };
    }

    return {
      ok: true,
      buffer,
      contentType: resolvedContentType,
      sizeBytes: buffer.length,
      filename: `voice-${Date.now()}.${getAudioExtension(resolvedContentType)}`,
    };
  } catch (error) {
    const isTooLarge =
      error.code === 'ERR_BAD_RESPONSE' ||
      /maxContentLength|maxBodyLength/i.test(error.message || '');
    return {
      ok: false,
      code: isTooLarge ? 'MEDIA_TOO_LARGE' : 'MEDIA_DOWNLOAD_FAILED',
      message: error.message || 'Failed to download media.',
    };
  }
}

/**
 * Multer middleware for direct local audio upload testing without storing files on disk.
 */
export function createAudioUploadMiddleware() {
  const { maxMediaSizeBytes } = getTwilioConfig();
  return multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxMediaSizeBytes,
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      if (!isAllowedAudioMimeType(file.mimetype)) {
        const err = new Error('Unsupported audio format.');
        err.statusCode = 415;
        return cb(err);
      }
      return cb(null, true);
    },
  });
}
