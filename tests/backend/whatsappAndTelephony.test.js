import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import app from '../../backend/app.js';

const require = createRequire(new URL('../../backend/package.json', import.meta.url));
const twilio = require('twilio');
import { resetWhatsAppState } from '../../backend/integrations/whatsapp/whatsappService.js';
import { resetTelephonyState } from '../../backend/integrations/telephony/callService.js';
import {
  resetAssistantApiOverride,
  setAssistantApiOverride,
} from '../../backend/services/assistantApiService.js';
import { resetWebhookDedupCache } from '../../backend/middleware/twilioWebhookMiddleware.js';

let server;
let baseUrl;
let mockExternalServer;
let mockExternalUrl;
let mockExternalHandlers = {};

function formEncode(obj) {
  return new URLSearchParams(obj).toString();
}

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      baseUrl = `http://127.0.0.1:${address.port}`;
      resolve();
    });
  });

  mockExternalServer = http.createServer((req, res) => {
    if (req.url === '/media/sample.ogg') {
      res.writeHead(200, { 'Content-Type': 'audio/ogg' });
      res.end(Buffer.from('OggS-fake-audio-payload'));
      return;
    }
    if (req.url === '/media/sample.wav') {
      res.writeHead(200, { 'Content-Type': 'audio/wav' });
      res.end(Buffer.from('RIFF-fake-wav-payload'));
      return;
    }
    if (req.url === '/media/oversized.ogg') {
      res.writeHead(200, { 'Content-Type': 'audio/ogg' });
      res.end(Buffer.alloc(2048, 1));
      return;
    }
    if (req.url === '/media/image.jpg') {
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      res.end(Buffer.from('fake-jpg'));
      return;
    }
    if (req.url === '/api/assistant/voice' && req.method === 'POST') {
      if (mockExternalHandlers.voice) {
        mockExternalHandlers.voice(req, res);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          success: true,
          transcript: 'Where is drinking water?',
          language: 'en',
        })
      );
      return;
    }
    if (req.url === '/api/assistant/query' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        const parsed = JSON.parse(body || '{}');
        if (mockExternalHandlers.query) {
          mockExternalHandlers.query(parsed, res);
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: true,
            answer: `Answer in ${parsed.language}: Drinking water is near Ghat 1.`,
            language: parsed.language,
            requiresHuman: false,
          })
        );
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: 'Not found' }));
  });

  await new Promise((resolve) => {
    mockExternalServer.listen(0, '127.0.0.1', () => {
      const addr = mockExternalServer.address();
      mockExternalUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mockExternalServer) {
    await new Promise((resolve) => mockExternalServer.close(resolve));
  }
});

beforeEach(() => {
  resetWhatsAppState();
  resetTelephonyState();
  resetAssistantApiOverride();
  resetWebhookDedupCache();
  mockExternalHandlers = {};

  delete process.env.BACKEND_API_URL;
  delete process.env.BACKEND_API_CONTRACT;
  delete process.env.SPEECH_API_URL;
  delete process.env.VALIDATE_TWILIO_SIGNATURE;
  delete process.env.TWILIO_AUTH_TOKEN;
  delete process.env.TWILIO_WEBHOOK_BASE_URL;
  delete process.env.MAX_MEDIA_SIZE_BYTES;
  delete process.env.ENABLE_CALL_TRANSFER;
  delete process.env.HUMAN_SUPPORT_NUMBER;
  delete process.env.MAX_IVR_RETRIES;
});

describe('Module A: WhatsApp Chatbot Integration', () => {
  it('Scenario 1: Handles incoming English WhatsApp text message and returns TwiML', async () => {
    const res = await fetch(`${baseUrl}/api/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({
        From: 'whatsapp:+919876543210',
        Body: 'Where can pilgrims find drinking water?',
        MessageSid: 'SM001',
      }),
    });

    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/xml/);
    const xml = await res.text();
    assert.match(xml, /<Response><Message>.*Drinking water stations/s);
  });

  it('Scenarios 2-5: Detects and preserves Telugu, Hindi, Tamil, and Odia languages', async () => {
    process.env.BACKEND_API_URL = mockExternalUrl;
    process.env.BACKEND_API_CONTRACT = 'assistant';

    const cases = [
      { lang: 'te', text: 'దగ్గరలో వైద్య శిబిరం ఎక్కడ ఉంది?', sid: 'SM_TE' },
      { lang: 'hi', text: 'पीने का पानी कहाँ मिलेगा?', sid: 'SM_HI' },
      { lang: 'ta', text: 'குடிநீர் எங்கே கிடைக்கும்?', sid: 'SM_TA' },
      { lang: 'or', text: 'ପିଇବା ପାଣି କେଉଁଠି ମିଳିବ?', sid: 'SM_OR' },
    ];

    for (const testCase of cases) {
      let receivedLanguage = null;
      mockExternalHandlers.query = (parsed, res) => {
        receivedLanguage = parsed.language;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: true,
            answer: `Localized reply (${parsed.language})`,
            language: parsed.language,
            requiresHuman: false,
          })
        );
      };

      const res = await fetch(`${baseUrl}/api/whatsapp/mock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: `whatsapp:+91990000000${testCase.lang.length}`,
          message: testCase.text,
          messageSid: testCase.sid,
        }),
      });

      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(receivedLanguage, testCase.lang);
      assert.equal(body.data.language, testCase.lang);
      assert.match(body.data.replyText, new RegExp(`Localized reply \\(${testCase.lang}\\)`));
    }
  });

  it('Handles empty and malformed WhatsApp webhook requests safely', async () => {
    const malformedRes = await fetch(`${baseUrl}/api/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({ Body: 'Hello without sender' }),
    });
    assert.equal(malformedRes.status, 400);

    const emptyRes = await fetch(`${baseUrl}/api/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({ From: 'whatsapp:+919876543210', Body: '   ' }),
    });
    assert.equal(emptyRes.status, 200);
    const xml = await emptyRes.text();
    assert.match(xml, /Welcome to Pushkara Mitra/);
  });

  it('Scenario 6: Processes incoming WhatsApp voice note via speech API and QA backend', async () => {
    process.env.SPEECH_API_URL = mockExternalUrl;
    let receivedMultipart = false;
    mockExternalHandlers.voice = (req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c.toString()));
      req.on('end', () => {
        receivedMultipart =
          /multipart\/form-data/i.test(req.headers['content-type'] || '') &&
          raw.includes('name="audio"') &&
          raw.includes('name="channel"');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: true,
            transcript: 'Where is drinking water?',
            language: 'en',
          })
        );
      });
    };

    const res = await fetch(`${baseUrl}/api/whatsapp/mock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'whatsapp:+919876543211',
        NumMedia: '1',
        MediaUrl0: `${mockExternalUrl}/media/sample.ogg`,
        MediaContentType0: 'audio/ogg; codecs=opus',
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(receivedMultipart, true);
    assert.equal(body.data.messageType, 'voice-answered');
    assert.equal(body.data.transcript, 'Where is drinking water?');
    assert.match(body.data.replyText, /Drinking water stations/);
  });

  it('Scenario 6b: Returns friendly text fallback when speech API is unavailable (never fabricates transcript)', async () => {
    const res = await fetch(`${baseUrl}/api/whatsapp/mock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'whatsapp:+919876543212',
        NumMedia: '1',
        MediaUrl0: `${mockExternalUrl}/media/sample.ogg`,
        MediaContentType0: 'audio/ogg',
      }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.messageType, 'voice-api-unavailable');
    assert.match(body.data.replyText, /temporarily unavailable.*text message/i);
  });

  it('Scenario 7: Rejects unsupported audio formats and oversized files safely', async () => {
    const badFormatRes = await fetch(`${baseUrl}/api/whatsapp/mock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'whatsapp:+919876543213',
        NumMedia: '1',
        MediaUrl0: `${mockExternalUrl}/media/image.jpg`,
        MediaContentType0: 'image/jpeg',
      }),
    });
    assert.equal(badFormatRes.status, 200);
    const badFormatBody = await badFormatRes.json();
    assert.equal(badFormatBody.data.messageType, 'unsupported-media');

    process.env.MAX_MEDIA_SIZE_BYTES = '512';
    const largeRes = await fetch(`${baseUrl}/api/whatsapp/mock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'whatsapp:+919876543213',
        NumMedia: '1',
        MediaUrl0: `${mockExternalUrl}/media/oversized.ogg`,
        MediaContentType0: 'audio/ogg',
      }),
    });
    assert.equal(largeRes.status, 200);
    const largeBody = await largeRes.json();
    assert.equal(largeBody.data.errorCode, 'MEDIA_TOO_LARGE');
    assert.match(largeBody.data.replyText, /maximum allowed file size/i);
  });

  it('Scenario 8: Handles backend API unavailable gracefully', async () => {
    process.env.BACKEND_API_URL = 'http://127.0.0.1:1';
    const res = await fetch(`${baseUrl}/api/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({
        From: 'whatsapp:+919876543214',
        Body: 'Where is drinking water?',
      }),
    });
    assert.equal(res.status, 200);
    const xml = await res.text();
    assert.match(xml, /temporarily unavailable/i);
  });

  it('Scenario 9: Escalates unmatched query to helpdesk and prevents duplicate tickets', async () => {
    const question = 'What is the VIP helicopter landing fee for 2027?';
    const firstRes = await fetch(`${baseUrl}/api/whatsapp/mock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'whatsapp:+919876543215',
        message: question,
      }),
    });
    assert.equal(firstRes.status, 200);
    const firstBody = await firstRes.json();
    assert.equal(firstBody.data.requiresHuman, true);
    assert.ok(firstBody.data.ticketCode);
    assert.equal(firstBody.data.duplicateTicketPrevented, false);

    const secondRes = await fetch(`${baseUrl}/api/whatsapp/mock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'whatsapp:+919876543215',
        message: question,
      }),
    });
    assert.equal(secondRes.status, 200);
    const secondBody = await secondRes.json();
    assert.equal(secondBody.data.requiresHuman, true);
    assert.equal(secondBody.data.ticketCode, firstBody.data.ticketCode);
    assert.equal(secondBody.data.duplicateTicketPrevented, true);
  });
});

describe('Module B: Phone-Call IVR Integration', () => {
  it('Scenario 10: Incoming phone call plays welcome message and 5-language DTMF menu', async () => {
    const res = await fetch(`${baseUrl}/api/telephony/incoming`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({
        CallSid: 'CA100',
        From: '+919876543220',
      }),
    });

    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/xml/);
    const xml = await res.text();
    assert.match(xml, /Welcome to Pushkara Mitra/);
    assert.match(xml, /Press 1 for Telugu/);
    assert.match(xml, /Press 4 for Odia/);
    assert.match(xml, /Press 5 for English/);
    assert.match(xml, /<Gather[^>]*input="dtmf"/);
  });

  it('Scenario 11: Language selection routes Twilio-supported languages to speech gather and Odia to external recording', async () => {
    const teRes = await fetch(`${baseUrl}/api/telephony/language`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({ CallSid: 'CA101', From: '+919876543221', Digits: '1' }),
    });
    assert.equal(teRes.status, 200);
    const teXml = await teRes.text();
    assert.match(teXml, /<Gather[^>]*input="speech"[^>]*language="te-IN"/);

    const orRes = await fetch(`${baseUrl}/api/telephony/language`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({ CallSid: 'CA102', From: '+919876543222', Digits: '4' }),
    });
    assert.equal(orRes.status, 200);
    const orXml = await orRes.text();
    assert.match(orXml, /<Record[^>]*action="\/api\/telephony\/recording\?lang=or"/);
  });

  it('Scenario 12: Caller provides a question and receives spoken answer plus follow-up prompt', async () => {
    const res = await fetch(`${baseUrl}/api/telephony/gather?lang=en`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({
        CallSid: 'CA103',
        From: '+919876543223',
        SpeechResult: 'Where can pilgrims find drinking water?',
      }),
    });

    assert.equal(res.status, 200);
    const xml = await res.text();
    assert.match(xml, /Drinking water stations/);
    assert.match(xml, /Press 1 to ask another question/);

    // External speech recording flow for Odia
    process.env.SPEECH_API_URL = mockExternalUrl;
    const recRes = await fetch(`${baseUrl}/api/telephony/recording?lang=or`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({
        CallSid: 'CA104',
        From: '+919876543224',
        RecordingUrl: `${mockExternalUrl}/media/sample.wav`,
        RecordingDuration: '4',
      }),
    });
    assert.equal(recRes.status, 200);
    const recXml = await recRes.text();
    assert.match(recXml, /Drinking water stations/);
  });

  it('Scenario 13: Handles caller not speaking with retries and eventual hangup', async () => {
    process.env.MAX_IVR_RETRIES = '1';

    const first = await fetch(`${baseUrl}/api/telephony/gather?lang=en&timeout=1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({ CallSid: 'CA105', From: '+919876543225' }),
    });
    assert.equal(first.status, 200);
    assert.match(await first.text(), /did not hear anything/);

    const second = await fetch(`${baseUrl}/api/telephony/gather?lang=en&timeout=1`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({ CallSid: 'CA105', From: '+919876543225' }),
    });
    assert.equal(second.status, 200);
    const secondXml = await second.text();
    assert.match(secondXml, /<Hangup\/>/);
  });

  it('Scenario 14: Handles invalid language selection with retry and eventual hangup', async () => {
    process.env.MAX_IVR_RETRIES = '1';

    const first = await fetch(`${baseUrl}/api/telephony/language`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({ CallSid: 'CA106', From: '+919876543226', Digits: '9' }),
    });
    assert.equal(first.status, 200);
    assert.match(await first.text(), /Invalid selection/);

    const second = await fetch(`${baseUrl}/api/telephony/language`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({ CallSid: 'CA106', From: '+919876543226', Digits: '9' }),
    });
    assert.equal(second.status, 200);
    assert.match(await second.text(), /<Hangup\/>/);
  });

  it('Scenario 15: Handles human handover ticket fallback, live transfer, and operator unavailable', async () => {
    // 1. Ticket fallback when transfer is disabled / number not configured
    const fallbackRes = await fetch(`${baseUrl}/api/telephony/mock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        step: 'gather',
        query: { lang: 'en' },
        payload: {
          CallSid: 'CA107',
          From: '+919876543227',
          SpeechResult: 'Need VIP helicopter landing rules for 2027',
        },
      }),
    });
    assert.equal(fallbackRes.status, 200);
    const fallbackBody = await fallbackRes.json();
    assert.equal(fallbackBody.data.action, 'ticket-created');
    assert.ok(fallbackBody.data.ticketCode);
    assert.match(fallbackBody.data.twiml, /<Hangup\/>/);

    // 2. Live transfer when configured
    process.env.ENABLE_CALL_TRANSFER = 'true';
    process.env.HUMAN_SUPPORT_NUMBER = '+919111111111';
    const transferRes = await fetch(`${baseUrl}/api/telephony/gather?lang=en`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({
        CallSid: 'CA108',
        From: '+919876543228',
        SpeechResult: 'Need VIP helicopter landing rules for 2027',
      }),
    });
    assert.equal(transferRes.status, 200);
    const transferXml = await transferRes.text();
    assert.match(transferXml, /<Dial[^>]*><Number>\+919111111111<\/Number><\/Dial>/);

    // 3. Operator busy/unavailable fallback creates ticket
    const busyRes = await fetch(`${baseUrl}/api/telephony/mock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        step: 'transfer-status',
        payload: {
          CallSid: 'CA108',
          From: '+919876543228',
          DialCallStatus: 'busy',
        },
      }),
    });
    assert.equal(busyRes.status, 200);
    const busyBody = await busyRes.json();
    assert.equal(busyBody.data.action, 'operator-unavailable-ticket');
    assert.ok(busyBody.data.ticketCode);
  });
});

describe('Security & Webhook Integrity', () => {
  it('Rejects invalid/missing Twilio signatures when validation is enabled and accepts valid signatures', async () => {
    const authToken = 'test-twilio-auth-token-12345';
    process.env.VALIDATE_TWILIO_SIGNATURE = 'true';
    process.env.TWILIO_AUTH_TOKEN = authToken;
    process.env.TWILIO_WEBHOOK_BASE_URL = baseUrl;

    const params = {
      From: 'whatsapp:+919876543299',
      Body: 'Where can pilgrims find drinking water?',
      MessageSid: 'SM_SIG_1',
    };

    const unauthRes = await fetch(`${baseUrl}/api/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode(params),
    });
    assert.equal(unauthRes.status, 403);

    const validSignature = twilio.getExpectedTwilioSignature(
      authToken,
      `${baseUrl}/api/whatsapp/webhook`,
      params
    );
    const authRes = await fetch(`${baseUrl}/api/whatsapp/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Twilio-Signature': validSignature,
      },
      body: formEncode(params),
    });
    assert.equal(authRes.status, 200);
    const xml = await authRes.text();
    assert.match(xml, /Drinking water stations/);
  });

  it('Prevents duplicate processing of identical MessageSid webhooks', async () => {
    let callCount = 0;
    setAssistantApiOverride({
      queryAssistant: async () => {
        callCount += 1;
        return {
          success: true,
          answer: 'Mocked answer once',
          language: 'en',
          requiresHuman: false,
        };
      },
    });

    const payload = formEncode({
      From: 'whatsapp:+919876543288',
      Body: 'Where is drinking water?',
      MessageSid: 'SM_DUP_123',
    });

    const res1 = await fetch(`${baseUrl}/api/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: payload,
    });
    assert.equal(res1.status, 200);
    assert.equal(callCount, 1);

    const res2 = await fetch(`${baseUrl}/api/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: payload,
    });
    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get('x-webhook-duplicate'), 'true');
    assert.equal(callCount, 1);
  });

  it('Tests local mock voice upload (multer), outbound send mock, IVR followup, and status cleanup', async () => {
    process.env.SPEECH_API_URL = mockExternalUrl;
    const form = new FormData();
    form.append('audio', new Blob([Buffer.from('OggS-audio')], { type: 'audio/ogg' }), 'voice.ogg');
    form.append('language', 'en');

    const uploadRes = await fetch(`${baseUrl}/api/whatsapp/voice-upload`, {
      method: 'POST',
      body: form,
    });
    assert.equal(uploadRes.status, 200);
    const uploadBody = await uploadRes.json();
    assert.equal(uploadBody.success, true);
    assert.match(uploadBody.data.answer, /Drinking water stations/);

    const sendRes = await fetch(`${baseUrl}/api/whatsapp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: 'whatsapp:+919876543210', message: 'Test update' }),
    });
    assert.equal(sendRes.status, 200);
    const sendBody = await sendRes.json();
    assert.equal(sendBody.data.delivered, false);
    assert.equal(sendBody.data.mode, 'mock-demo-mode');

    const followupRes = await fetch(`${baseUrl}/api/telephony/followup?lang=hi`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({ CallSid: 'CA_FOLLOW', From: '+919876543277', Digits: '1' }),
    });
    assert.equal(followupRes.status, 200);
    assert.match(await followupRes.text(), /<Gather[^>]*input="speech"[^>]*language="hi-IN"/);

    const statusRes = await fetch(`${baseUrl}/api/telephony/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({ CallSid: 'CA_FOLLOW', CallStatus: 'completed' }),
    });
    assert.equal(statusRes.status, 200);
  });
});
