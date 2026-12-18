# Pushkara Mitra — WhatsApp & Phone-Call (IVR) Integration

Multilingual communication integration module for **Pushkara Mitra (Godavari Pushkaralu 2027)** enabling pilgrims to interact via **WhatsApp text**, **WhatsApp voice notes**, and **Twilio Voice IVR phone calls** without installing any mobile app.

---

## 1. Module Overview

- **Supported Languages:** Telugu (`te`), Hindi (`hi`), Tamil (`ta`), Odia (`or`), and English (`en`)
- **Channels:**
  - **Module A — WhatsApp Chatbot (`/api/whatsapp/*`)**: Text Q&A, language detection/selection, voice note download + speech-API forwarding, and deduplicated helpdesk escalation.
  - **Module B — Phone-Call IVR (`/api/telephony/*`)**: Welcome greeting, 5-language DTMF menu (`1` Telugu, `2` Hindi, `3` Tamil, `4` Odia, `5` English), configurable speech adapter (Twilio `<Gather input="speech">` + `<Record>` external speech fallback), follow-up loop, and live call transfer or helpdesk ticket fallback.
- **Zero-Config Mock Mode:** All endpoints run and can be tested locally without live Twilio credentials or external speech APIs.

---

## 2. Architecture & Message Flow

### WhatsApp Text & Voice Flow
```text
Pilgrim (WhatsApp)
  │
  ▼  POST /api/whatsapp/webhook (Twilio Sandbox)
twilioWebhookMiddleware (Signature check + MessageSid deduplication)
  │
  ▼
whatsappController -> whatsappService
  ├── Text message:
  │     ├── Language detection (te/hi/ta/or/en) + session memory
  │     ├── assistantApiService.queryAssistant() -> /api/chat or /api/assistant/query
  │     ├── If requiresHuman=true -> deduplicated /api/tickets escalation
  │     └── Reply as TwiML <Response><Message>...</Message></Response>
  │
  └── Voice message (NumMedia > 0):
        ├── mediaService.downloadTwilioMedia() (Twilio Auth, MIME & size checks, in-memory)
        ├── assistantApiService.processVoiceMessage() -> POST /api/assistant/voice (multipart/form-data)
        ├── If speech API unavailable -> friendly text fallback (no fabricated transcript)
        └── If transcript/answer returned -> QA + helpdesk escalation if needed -> TwiML reply
```

### Phone-Call IVR Flow
```text
Pilgrim (Phone Call)
  │
  ▼  POST /api/telephony/incoming
Welcome + 5-Language DTMF Menu (1=te, 2=hi, 3=ta, 4=or, 5=en)
  │
  ▼  POST /api/telephony/language
  ├── Twilio speech-supported languages (en, hi, te, ta):
  │     <Gather input="speech"> -> POST /api/telephony/gather
  └── External speech languages (or, or TELEPHONY_SPEECH_MODE=external):
        <Record> -> POST /api/telephony/recording -> speech API -> QA backend
  │
  ├── Answer found -> Speak answer + Follow-up menu (1=another question, 2=helpdesk)
  └── requiresHuman=true:
        ├── ENABLE_CALL_TRANSFER=true & valid HUMAN_SUPPORT_NUMBER -> <Dial> transfer
        │     └── Busy/No-Answer (/api/telephony/transfer-status) -> Create Helpdesk Ticket
        └── Otherwise -> Create Helpdesk Ticket + Reference Code + Hangup
```

---

## 3. File Structure

```text
backend/
├── config/
│   └── twilioConfig.js                  # Env config, language map, MIME & timeout settings
├── controllers/
│   ├── whatsappController.js            # WhatsApp webhook, mock, voice-upload & status handlers
│   └── telephonyController.js           # Twilio Voice IVR webhook & mock handlers
├── integrations/
│   ├── README.md                        # This documentation
│   ├── whatsapp/whatsappService.js      # WhatsApp text/voice orchestration & ticket deduplication
│   └── telephony/callService.js         # IVR call flow, speech adapter & human handover
├── middleware/
│   └── twilioWebhookMiddleware.js       # X-Twilio-Signature verification & MessageSid dedup
├── routes/
│   ├── whatsappRoutes.js                # /api/whatsapp/*
│   └── telephonyRoutes.js               # /api/telephony/*
├── services/
│   ├── assistantApiService.js           # Axios adapter for QA, Speech, and Tickets APIs
│   └── mediaService.js                  # Authenticated Twilio media download & multer upload
└── utils/
    └── twimlHelpers.js                  # Twilio MessagingResponse/VoiceResponse builders & prompts
```

---

## 4. Installation

```bash
cd backend
npm install
```

Dependencies used by this module: `express`, `axios`, `multer`, `twilio`, `dotenv`.

---

## 5. Environment Variable Setup

Copy `backend/.env.example` to `backend/.env` (never commit `.env`):

```env
PORT=5000

# Twilio Credentials (leave blank for local mock mode)
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_WHATSAPP_NUMBER=whatsapp:+14155238886
TWILIO_PHONE_NUMBER=
HUMAN_SUPPORT_NUMBER=
ENABLE_CALL_TRANSFER=false

# Backend & Public Webhook URLs
BACKEND_API_URL=http://localhost:5000
TWILIO_WEBHOOK_BASE_URL=
BACKEND_API_CONTRACT=auto
ASSISTANT_QUERY_PATH=
ASSISTANT_VOICE_PATH=/api/assistant/voice
SPEECH_API_URL=

# Speech & Security Controls
TELEPHONY_SPEECH_MODE=auto
TWILIO_SPEECH_LANGUAGES=en,hi,te,ta
VALIDATE_TWILIO_SIGNATURE=
MAX_MEDIA_SIZE_BYTES=5242880
BACKEND_API_TIMEOUT_MS=8000
MEDIA_DOWNLOAD_TIMEOUT_MS=10000
MAX_IVR_RETRIES=2
```

### External API Credentials Required for Production
1. **Twilio Account SID & Auth Token** (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`) — for WhatsApp Sandbox / WhatsApp Business API, Twilio Voice webhooks, signature verification, and authenticated media downloads.
2. **Twilio WhatsApp Sender** (`TWILIO_WHATSAPP_NUMBER`, e.g., `whatsapp:+14155238886` in Sandbox).
3. **Twilio Voice Phone Number** (`TWILIO_PHONE_NUMBER`, E.164 format).
4. **Human Support Number** (`HUMAN_SUPPORT_NUMBER`, optional E.164 format; only active when `ENABLE_CALL_TRANSFER=true`).
5. **External Speech Processing Service** (`SPEECH_API_URL` / `ASSISTANT_VOICE_PATH`) — required for server-side audio transcription (WhatsApp voice notes and non-Twilio IVR speech such as Odia).

---

## 6. Twilio Account, WhatsApp Sandbox & Ngrok Setup

### Step 1: Start Backend Locally
```bash
cd backend
npm run dev
```

### Step 2: Expose Local Server via Ngrok (HTTPS)
```bash
ngrok http 5000
```
Copy the `https://<id>.ngrok-free.app` URL and set it in `backend/.env`:
```env
TWILIO_WEBHOOK_BASE_URL=https://<id>.ngrok-free.app
```

### Step 3: Configure Twilio WhatsApp Sandbox
1. Open **Twilio Console → Messaging → Try it out → Send a WhatsApp message**.
2. Join the sandbox from your phone using the join code shown in Twilio.
3. Under **Sandbox Settings → When a message comes in**, set:
   - **URL:** `https://<id>.ngrok-free.app/api/whatsapp/webhook`
   - **Method:** `HTTP POST`

### Step 4: Configure Twilio Voice Webhook
1. Open **Twilio Console → Phone Numbers → Manage → Active numbers** and select your Twilio number.
2. Under **Voice Configuration → A call comes in**:
   - **URL:** `https://<id>.ngrok-free.app/api/telephony/incoming`
   - **Method:** `HTTP POST`
3. Under **Call status changes** (optional cleanup):
   - **URL:** `https://<id>.ngrok-free.app/api/telephony/status`
   - **Method:** `HTTP POST`

---

## 7. Connecting to the Central Pushkara Mitra Backend

The adapter in `backend/services/assistantApiService.js` supports both schemas cleanly:

1. **Current Repository Backend (`BACKEND_API_CONTRACT=auto` default):**
   - Calls `POST ${BACKEND_API_URL}/api/chat` with `{ message, language, sessionId }`
   - Calls `POST ${BACKEND_API_URL}/api/tickets` with `{ pilgrimName, contactInfo, language, question, category, channel }`
2. **Proposed Shared Assistant Contract (`BACKEND_API_CONTRACT=assistant`):**
   - Calls `POST ${BACKEND_API_URL}/api/assistant/query` with:
     ```json
     {
       "question": "Where is the nearest medical camp?",
       "language": "en",
       "channel": "whatsapp",
       "userId": "whatsapp:+919876543210"
     }
     ```
     Expected response:
     ```json
     {
       "success": true,
       "answer": "...",
       "language": "en",
       "requiresHuman": false
     }
     ```
   - Calls `POST ${SPEECH_API_URL || BACKEND_API_URL}/api/assistant/voice` (`multipart/form-data` with fields `audio`, `language`, `channel`, `userId`).
     Expected response:
     ```json
     {
       "success": true,
       "transcript": "...",
       "answer": "...",
       "language": "te",
       "requiresHuman": false
     }
     ```
     *(If `answer` is omitted and only `transcript` is returned, this module automatically forwards `transcript` to the QA query API. If the speech API is unavailable, a polite message asks the pilgrim to send text.)*

---

## 8. Local & Postman Testing Instructions

### Run Automated Tests (No Twilio Credentials Required)
```bash
cd backend
npm test
```

### Postman / cURL Testing Examples

1. **Check integration status:**
   - `GET http://localhost:5000/api/whatsapp/status`
   - `GET http://localhost:5000/api/telephony/status`

2. **Test WhatsApp Text (English / Telugu / Hindi / Tamil / Odia):**
   - `POST http://localhost:5000/api/whatsapp/mock` (`Content-Type: application/json`)
   ```json
   {
     "from": "whatsapp:+919876543210",
     "message": "Where can pilgrims find drinking water?"
   }
   ```
   Or simulate raw Twilio form webhook (`POST http://localhost:5000/api/whatsapp/webhook`, `x-www-form-urlencoded`):
   - `From=whatsapp:+919876543210`
   - `Body=దగ్గరలో వైద్య శిబిరం ఎక్కడ ఉంది?`
   - `MessageSid=SM_TEST_01`

3. **Test WhatsApp Voice Upload Locally (Multer):**
   - `POST http://localhost:5000/api/whatsapp/voice-upload` (`multipart/form-data`)
   - Form fields: `audio` (file `.ogg`/`.mp3`/`.wav`), `language` (`en`), `userId` (`whatsapp:+919876543210`)

4. **Test Helpdesk Escalation (Unmatched Query):**
   - `POST http://localhost:5000/api/whatsapp/mock`
   ```json
   {
     "from": "whatsapp:+919876543210",
     "message": "What is the VIP helicopter landing fee for 2027?"
   }
   ```
   Sending the exact same payload again reuses the same ticket code instead of creating a duplicate ticket.

5. **Test Phone-Call IVR Flow (`/api/telephony/mock`):**
   - Incoming call: `{ "step": "incoming", "payload": { "CallSid": "CA1", "From": "+919876543210" } }`
   - Select Telugu (`1`) or Odia (`4`): `{ "step": "language", "payload": { "CallSid": "CA1", "Digits": "1" } }`
   - Ask question: `{ "step": "gather", "query": { "lang": "en" }, "payload": { "CallSid": "CA1", "SpeechResult": "Where is drinking water?" } }`
   - No speech timeout: `{ "step": "gather", "query": { "lang": "en", "timeout": "1" }, "payload": { "CallSid": "CA1" } }`
   - Invalid digit: `{ "step": "language", "payload": { "CallSid": "CA1", "Digits": "9" } }`

---

## 9. Common Errors & Solutions

| Error / Symptom | Cause | Solution |
| :--- | :--- | :--- |
| `403 Invalid Twilio webhook signature` | `TWILIO_WEBHOOK_BASE_URL` mismatches the Ngrok public URL or `TWILIO_AUTH_TOKEN` is wrong | Set `TWILIO_WEBHOOK_BASE_URL` to exact `https://...` Ngrok URL (no trailing slash). For local Postman tests, leave `VALIDATE_TWILIO_SIGNATURE=false` in dev. |
| Voice note replies "Voice processing is temporarily unavailable" | External speech API (`/api/assistant/voice`) is not yet running or `SPEECH_API_URL` is unset | Expected safe fallback; start the speech engine and set `SPEECH_API_URL` / `ASSISTANT_VOICE_PATH`. |
| `415 Unsupported media` or `MEDIA_TOO_LARGE` | Non-audio attachment or file > `MAX_MEDIA_SIZE_BYTES` | Send standard audio (`ogg`, `mp3`, `wav`, `m4a`, `aac`) under 5 MB. |
| Odia IVR uses `<Record>` instead of `<Gather input="speech">` | `or` is not in `TWILIO_SPEECH_LANGUAGES` by default | Intentional adapter behavior so unsupported Twilio ASR languages route to external STT. |
| Call transfer not triggered on escalation | `ENABLE_CALL_TRANSFER` is `false` or `HUMAN_SUPPORT_NUMBER` is missing/invalid E.164 | Set `ENABLE_CALL_TRANSFER=true` and `HUMAN_SUPPORT_NUMBER=+91...`; otherwise ticket fallback is used safely. |
