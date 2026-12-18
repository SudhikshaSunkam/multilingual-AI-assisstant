import twilio from 'twilio';
import { getChannelLanguageConfig } from '../config/twilioConfig.js';

const { MessagingResponse, VoiceResponse } = twilio.twiml;

const MAX_WHATSAPP_MESSAGE_LENGTH = 1500;

export const LOCALIZED_PROMPTS = Object.freeze({
  en: {
    askQuestion: 'Please speak your question clearly after the tone.',
    noSpeech: 'Sorry, I did not hear anything. Please speak your question clearly after the tone.',
    noSpeechGoodbye: 'We could not hear your question. Please call again anytime. Thank you.',
    invalidLanguage:
      'Invalid selection. Press 1 for Telugu, 2 for Hindi, 3 for Tamil, 4 for Odia, or 5 for English.',
    followupPrompt:
      'Press 1 to ask another question. Press 2 to connect to our helpdesk, or stay on the line to end.',
    helpdeskForwarded:
      'We could not verify the requested information. Your question has been forwarded to our helpdesk. A volunteer will assist you shortly.',
    voiceApiUnavailable:
      'Voice message processing is temporarily unavailable. Please send your question as a text message.',
    voiceSpeechUnavailable:
      'Speech recognition for this language is temporarily unavailable. Please try again later or send a WhatsApp text message.',
    unsupportedMedia:
      'Unsupported media format. Please send a text question or an audio voice note (OGG, MP3, WAV, M4A, or AAC).',
    mediaTooLarge:
      'Your audio message exceeds the maximum allowed file size. Please send a shorter voice note or type your question.',
    backendUnavailable:
      'Our information service is temporarily unavailable. Please try again in a few moments.',
    emptyMessage:
      'Namaste! Welcome to Pushkara Mitra for Godavari Pushkaralu 2027. Please send a question in Telugu, Hindi, Tamil, Odia, or English.',
    transferringCall: 'Please hold while we connect you to a Pushkara Mitra volunteer.',
    operatorUnavailable:
      'All volunteers are currently busy. We have created a helpdesk ticket for your request and a volunteer will reach out.',
    goodbye: 'Thank you for contacting Pushkara Mitra. Have a safe and blessed Godavari Pushkaralu.',
  },
  te: {
    askQuestion: 'దయచేసి బీప్ శబ్దం తర్వాత మీ ప్రశ్నను స్పష్టంగా చెప్పండి.',
    noSpeech: 'క్షమించండి, మీ మాట వినిపించలేదు. దయచేసి మళ్లీ స్పష్టంగా చెప్పండి.',
    noSpeechGoodbye: 'మీ ప్రశ్న వినిపించలేదు. దయచేసి కొద్దిసేపటి తర్వాత మళ్లీ కాల్ చేయండి. ధన్యవాదాలు.',
    invalidLanguage:
      'తప్పు ఎంపిక. తెలుగు కోసం 1, హిందీ కోసం 2, తమిళం కోసం 3, ఒడియా కోసం 4, ఇంగ్లీష్ కోసం 5 నొక్కండి.',
    followupPrompt:
      'మరొక ప్రశ్న అడగడానికి 1 నొక్కండి. సహాయ కేంద్రానికి 2 నొక్కండి.',
    helpdeskForwarded:
      'మీరు అడిగిన సమాచారాన్ని మేము నిర్ధారించలేకపోయాము. మీ ప్రశ్నను మా సహాయ కేంద్రానికి పంపాము. త్వరలో ఒక వాలంటీర్ మీకు సహాయం చేస్తారు.',
    voiceApiUnavailable:
      'వాయిస్ సందేశ ప్రాసెసింగ్ ప్రస్తుతం అందుబాటులో లేదు. దయచేసి మీ ప్రశ్నను టెక్స్ట్ సందేశంగా పంపండి.',
    voiceSpeechUnavailable:
      'ఈ భాషకు వాయిస్ గుర్తింపు ప్రస్తుతం అందుబాటులో లేదు. దయచేసి WhatsApp లో టెక్స్ట్ పంపండి లేదా మళ్లీ ప్రయత్నించండి.',
    unsupportedMedia:
      'ఈ మీడియా ఫార్మాట్‌కు మద్దతు లేదు. దయచేసి టెక్స్ట్ ప్రశ్న లేదా ఆడియో వాయిస్ నోట్ పంపండి.',
    mediaTooLarge:
      'మీ ఆడియో ఫైల్ పరిమాణం అనుమతించిన పరిమితి కంటే ఎక్కువగా ఉంది. దయచేసి చిన్న వాయిస్ నోట్ లేదా టెక్స్ట్ పంపండి.',
    backendUnavailable:
      'సమాచార సేవ తాత్కాలికంగా అందుబాటులో లేదు. దయచేసి కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.',
    emptyMessage:
      'నమస్తే! గోదావరి పుష్కరాలు 2027 పుష్కర మిత్రకు స్వాగతం. దయచేసి తెలుగు, హిందీ, తమిళం, ఒడియా లేదా ఇంగ్లీష్‌లో మీ ప్రశ్నను పంపండి.',
    transferringCall: 'దయచేసి వేచి ఉండండి, మిమ్మల్ని పుష్కర మిత్ర వాలంటీర్‌తో కలుపుతున్నాము.',
    operatorUnavailable:
      'ప్రస్తుతం వాలంటీర్లు అందరూ బిజీగా ఉన్నారు. మీ అభ్యర్థన కోసం సహాయ కేంద్రం టికెట్ సృష్టించబడింది.',
    goodbye: 'పుష్కర మిత్రను సంప్రదించినందుకు ధన్యవాదాలు. శుభ గోదావరి పుష్కరాలు!',
  },
  hi: {
    askQuestion: 'कृपया बीप के बाद अपना प्रश्न स्पष्ट रूप से बोलें।',
    noSpeech: 'क्षमा करें, आपकी आवाज़ सुनाई नहीं दी। कृपया फिर से स्पष्ट रूप से बोलें।',
    noSpeechGoodbye: 'आपका प्रश्न सुनाई नहीं दिया। कृपया थोड़ी देर बाद फिर कॉल करें। धन्यवाद।',
    invalidLanguage:
      'अमान्य चयन। तेलुगु के लिए 1, हिंदी के लिए 2, तमिल के लिए 3, उड़िया के लिए 4, और अंग्रेजी के लिए 5 दबाएं।',
    followupPrompt:
      'दूसरा प्रश्न पूछने के लिए 1 दबाएं। हेल्पडेस्क से जुड़ने के लिए 2 दबाएं।',
    helpdeskForwarded:
      'हम मांगी गई जानकारी की पुष्टि नहीं कर सके। आपका प्रश्न हमारे हेल्पडेस्क को भेज दिया गया है। एक स्वयंसेवक शीघ्र ही आपकी सहायता करेगा।',
    voiceApiUnavailable:
      'वॉइस संदेश प्रोसेसिंग अभी उपलब्ध नहीं है। कृपया अपना प्रश्न टेक्स्ट संदेश के रूप में भेजें।',
    voiceSpeechUnavailable:
      'इस भाषा के लिए वॉइस पहचान अभी उपलब्ध नहीं है। कृपया WhatsApp पर टेक्स्ट भेजें या बाद में प्रयास करें।',
    unsupportedMedia:
      'असमर्थित मीडिया फ़ॉर्मेट। कृपया टेक्स्ट प्रश्न या ऑडियो वॉइस नोट भेजें।',
    mediaTooLarge:
      'आपकी ऑडियो फ़ाइल अधिकतम सीमा से बड़ी है। कृपया छोटा वॉइस नोट या टेक्स्ट भेजें।',
    backendUnavailable:
      'हमारी सूचना सेवा अस्थायी रूप से उपलब्ध नहीं है। कृपया कुछ देर बाद पुनः प्रयास करें।',
    emptyMessage:
      'नमस्ते! गोदावरी पुष्करालु 2027 के लिए पुष्कर मित्र में आपका स्वागत है। कृपया तेलुगु, हिंदी, तमिल, उड़िया या अंग्रेजी में प्रश्न पूछें।',
    transferringCall: 'कृपया प्रतीक्षा करें, हम आपको पुष्कर मित्र स्वयंसेवक से जोड़ रहे हैं।',
    operatorUnavailable:
      'सभी स्वयंसेवक अभी व्यस्त हैं। आपके अनुरोध के लिए हेल्पडेस्क टिकट बना दिया गया है।',
    goodbye: 'पुष्कर मित्र से संपर्क करने के लिए धन्यवाद। आपकी यात्रा मंगलमय हो।',
  },
  ta: {
    askQuestion: 'தயவுசெய்து பீப் சத்தத்திற்குப் பிறகு உங்கள் கேள்வியை தெளிவாகப் பேசுங்கள்.',
    noSpeech: 'மன்னிக்கவும், உங்கள் குரல் கேட்கவில்லை. தயவுசெய்து மீண்டும் தெளிவாகப் பேசுங்கள்.',
    noSpeechGoodbye: 'உங்கள் கேள்வி கேட்கவில்லை. தயவுசெய்து மீண்டும் அழைக்கவும். நன்றி.',
    invalidLanguage:
      'தவறான தேர்வு. தெலுங்கிற்கு 1, இந்திக்கு 2, தமிழுக்கு 3, ஒடியாவிற்கு 4, ஆங்கிலத்திற்கு 5 ஐ அழுத்தவும்.',
    followupPrompt:
      'மற்றொரு கேள்வி கேட்க 1 ஐ அழுத்தவும். உதவி மையத்திற்கு 2 ஐ அழுத்தவும்.',
    helpdeskForwarded:
      'கோரப்பட்ட தகவலை எங்களால் உறுதிப்படுத்த முடியவில்லை. உங்கள் கேள்வி எங்கள் உதவி மையத்திற்கு அனுப்பப்பட்டுள்ளது. விரைவில் ஒரு தன்னார்வலர் உதவுவார்.',
    voiceApiUnavailable:
      'குரல் செய்தி செயலாக்கம் தற்காலிகமாக கிடைக்கவில்லை. தயவுசெய்து உங்கள் கேள்வியை உரை செய்தியாக அனுப்பவும்.',
    voiceSpeechUnavailable:
      'இந்த மொழிக்கான குரல் அங்கீகாரம் தற்காலிகமாக கிடைக்கவில்லை. தயவுசெய்து WhatsApp இல் உரை அனுப்பவும்.',
    unsupportedMedia:
      'ஆதரிக்கப்படாத மீடியா வடிவம். தயவுசெய்து உரை கேள்வி அல்லது ஆடியோ குரல் செய்தியை அனுப்பவும்.',
    mediaTooLarge:
      'உங்கள் ஆடியோ கோப்பு அனுமதிக்கப்பட்ட அளவை விட பெரியது. தயவுசெய்து சிறிய குரல் செய்தி அல்லது உரையை அனுப்பவும்.',
    backendUnavailable:
      'எங்கள் தகவல் சேவை தற்காலிகமாக கிடைக்கவில்லை. சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.',
    emptyMessage:
      'வணக்கம்! கோதாவரி புஷ்கரலு 2027 புஷ்கர மித்ராவிற்கு வரவேற்கிறோம். தெலுங்கு, இந்தி, தமிழ், ஒடியா அல்லது ஆங்கிலத்தில் கேள்வி கேட்கவும்.',
    transferringCall: 'தயவுசெய்து காத்திருக்கவும், புஷ்கர மித்ரா தன்னார்வலருடன் இணைக்கிறோம்.',
    operatorUnavailable:
      'அனைத்து தன்னார்வலர்களும் தற்போது பிஸியாக உள்ளனர். உங்கள் கோரிக்கைக்கு உதவி டிக்கெட் உருவாக்கப்பட்டுள்ளது.',
    goodbye: 'புஷ்கர மித்ராவை தொடர்பு கொண்டதற்கு நன்றி. நல்வாழ்த்துக்கள்.',
  },
  or: {
    askQuestion: 'ଦୟାକରି ବିପ୍ ପରେ ଆପଣଙ୍କ ପ୍ରଶ୍ନ ସ୍ପଷ୍ଟ ଭାବରେ କୁହନ୍ତୁ।',
    noSpeech: 'କ୍ଷମା କରିବେ, ଆପଣଙ୍କ କଥା ଶୁଣାଗଲା ନାହିଁ। ଦୟାକରି ପୁଣି ସ୍ପଷ୍ଟ ଭାବରେ କୁହନ୍ତୁ।',
    noSpeechGoodbye: 'ଆପଣଙ୍କ ପ୍ରଶ୍ନ ଶୁଣାଗଲା ନାହିଁ। ଦୟାକରି ପରେ ପୁଣି କଲ୍ କରନ୍ତୁ। ଧନ୍ୟବାଦ।',
    invalidLanguage:
      'ଅବୈଧ ଚୟନ। ତେଲୁଗୁ ପାଇଁ 1, ହିନ୍ଦୀ ପାଇଁ 2, ତାମିଲ ପାଇଁ 3, ଓଡ଼ିଆ ପାଇଁ 4, ଇଂରାଜୀ ପାଇଁ 5 ଦବାନ୍ତୁ।',
    followupPrompt:
      'ଆଉ ଏକ ପ୍ରଶ୍ନ ପଚାରିବାକୁ 1 ଦବାନ୍ତୁ। ହେଲ୍ପଡେସ୍କ ପାଇଁ 2 ଦବାନ୍ତୁ।',
    helpdeskForwarded:
      'ଆମେ ଅନୁରୋଧ କରାଯାଇଥିବା ସୂଚନା ନିଶ୍ଚିତ କରିପାରିଲୁ ନାହିଁ। ଆପଣଙ୍କ ପ୍ରଶ୍ନ ଆମର ହେଲ୍ପଡେସ୍କକୁ ପଠାଯାଇଛି। ଶୀଘ୍ର ଜଣେ ସ୍ୱେଚ୍ଛାସେବୀ ସାହାଯ୍ୟ କରିବେ।',
    voiceApiUnavailable:
      'ଭଏସ୍ ବାର୍ତ୍ତା ପ୍ରକ୍ରିୟାକରଣ ସାମୟିକ ଭାବରେ ଉପଲବ୍ଧ ନାହିଁ। ଦୟାକରି ଟେକ୍ସଟ୍ ବାର୍ତ୍ତା ପଠାନ୍ତୁ।',
    voiceSpeechUnavailable:
      'ଏହି ଭାଷା ପାଇଁ ସ୍ପିଚ୍ ଚିହ୍ନଟ ବର୍ତ୍ତମାନ ଉପଲବ୍ଧ ନାହିଁ। ଦୟାକରି WhatsApp ରେ ଟେକ୍ସଟ୍ ପଠାନ୍ତୁ।',
    unsupportedMedia:
      'ଅସମର୍ଥିତ ମିଡିଆ ଫର୍ମାଟ୍। ଦୟାକରି ଟେକ୍ସଟ୍ ପ୍ରଶ୍ନ କିମ୍ବା ଅଡିଓ ଭଏସ୍ ନୋଟ୍ ପଠାନ୍ତୁ।',
    mediaTooLarge:
      'ଆପଣଙ୍କ ଅଡିଓ ଫାଇଲ୍ ଅନୁମୋଦିତ ସୀମାରୁ ବଡ଼। ଦୟାକରି ଛୋଟ ଭଏସ୍ ନୋଟ୍ କିମ୍ବା ଟେକ୍ସଟ୍ ପଠାନ୍ତୁ।',
    backendUnavailable:
      'ଆମର ସୂଚନା ସେବା ସାମୟିକ ଭାବରେ ଉପଲବ୍ଧ ନାହିଁ। ଦୟାକରି କିଛି ସମୟ ପରେ ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।',
    emptyMessage:
      'ନମସ୍କାର! ଗୋଦାବରୀ ପୁଷ୍କରାଳୁ 2027 ପାଇଁ ପୁଷ୍କର ମିତ୍ରକୁ ସ୍ୱାଗତ। ଦୟାକରି ତେଲୁଗୁ, ହିନ୍ଦୀ, ତାମିଲ, ଓଡ଼ିଆ କିମ୍ବା ଇଂରାଜୀରେ ପ୍ରଶ୍ନ ପଠାନ୍ତୁ।',
    transferringCall: 'ଦୟାକରି ଅପେକ୍ଷା କରନ୍ତୁ, ଆମେ ଆପଣଙ୍କୁ ପୁଷ୍କର ମିତ୍ର ସ୍ୱେଚ୍ଛାସେବୀଙ୍କ ସହ ସଂଯୋଗ କରୁଛୁ।',
    operatorUnavailable:
      'ବର୍ତ୍ତମାନ ସମସ୍ତ ସ୍ୱେଚ୍ଛାସେବୀ ବ୍ୟସ୍ତ ଅଛନ୍ତି। ଆପଣଙ୍କ ଅନୁରୋଧ ପାଇଁ ହେଲ୍ପଡେସ୍କ ଟିକେଟ୍ ତିଆରି ହୋଇଛି।',
    goodbye: 'ପୁଷ୍କର ମିତ୍ର ସହ ଯୋଗାଯୋଗ କରିଥିବାରୁ ଧନ୍ୟବାଦ।',
  },
});

export function getLocalizedPrompt(language = 'en', key) {
  const langPrompts = LOCALIZED_PROMPTS[language] || LOCALIZED_PROMPTS.en;
  return langPrompts[key] || LOCALIZED_PROMPTS.en[key] || '';
}

export function splitLongMessage(text, maxLength = MAX_WHATSAPP_MESSAGE_LENGTH) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return [];
  if (cleanText.length <= maxLength) return [cleanText];

  const chunks = [];
  let remaining = cleanText;
  while (remaining.length > maxLength) {
    let splitAt = remaining.lastIndexOf('\n', maxLength);
    if (splitAt < maxLength * 0.5) {
      splitAt = remaining.lastIndexOf(' ', maxLength);
    }
    if (splitAt < maxLength * 0.5) {
      splitAt = maxLength;
    }
    chunks.push(remaining.slice(0, splitAt).trim());
    remaining = remaining.slice(splitAt).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

export function buildWhatsAppTextTwiml(messageText) {
  const twiml = new MessagingResponse();
  const chunks = splitLongMessage(messageText);
  for (const chunk of chunks) {
    twiml.message(chunk);
  }
  return twiml.toString();
}

export function buildEmptyMessagingTwiml() {
  const twiml = new MessagingResponse();
  return twiml.toString();
}

export function buildIvrWelcomeTwiml({ actionUrl, repeatNotice = '' }) {
  const twiml = new VoiceResponse();
  const gather = twiml.gather({
    input: 'dtmf',
    numDigits: 1,
    timeout: 8,
    action: actionUrl,
    method: 'POST',
  });

  if (repeatNotice) {
    gather.say({ language: 'en-IN', voice: 'Polly.Aditi' }, repeatNotice);
  } else {
    gather.say(
      { language: 'en-IN', voice: 'Polly.Aditi' },
      'Welcome to Pushkara Mitra, your Godavari Pushkaralu 2027 information assistant.'
    );
  }

  gather.say(
    { language: 'en-IN', voice: 'Polly.Aditi' },
    'Press 1 for Telugu. Press 2 for Hindi. Press 3 for Tamil. Press 4 for Odia. Press 5 for English.'
  );

  // If caller presses nothing, redirect back so the controller can track retry count.
  twiml.redirect({ method: 'POST' }, `${actionUrl}?timeout=1`);
  return twiml.toString();
}

export function buildIvrSpeechCaptureTwiml({
  language = 'en',
  useExternalRecording = false,
  actionUrl,
  promptText,
}) {
  const twiml = new VoiceResponse();
  const langCfg = getChannelLanguageConfig(language);
  const textToSpeak = promptText || getLocalizedPrompt(language, 'askQuestion');

  if (useExternalRecording) {
    twiml.say(
      { language: langCfg.twilioSayLang, voice: langCfg.twilioSayVoice },
      textToSpeak
    );
    twiml.record({
      action: actionUrl,
      method: 'POST',
      maxLength: 15,
      timeout: 5,
      playBeep: true,
      trim: 'trim-silence',
    });
    twiml.redirect({ method: 'POST' }, `${actionUrl}?timeout=1`);
    return twiml.toString();
  }

  const gather = twiml.gather({
    input: 'speech',
    language: langCfg.twilioSpeechLang,
    speechTimeout: 'auto',
    timeout: 6,
    action: actionUrl,
    method: 'POST',
  });
  gather.say(
    { language: langCfg.twilioSayLang, voice: langCfg.twilioSayVoice },
    textToSpeak
  );
  twiml.redirect({ method: 'POST' }, `${actionUrl}?timeout=1`);
  return twiml.toString();
}

export function buildIvrAnswerAndFollowupTwiml({
  language = 'en',
  answerText,
  audioUrl = null,
  followupActionUrl,
}) {
  const twiml = new VoiceResponse();
  const langCfg = getChannelLanguageConfig(language);

  if (audioUrl) {
    twiml.play(audioUrl);
  } else {
    twiml.say(
      { language: langCfg.twilioSayLang, voice: langCfg.twilioSayVoice },
      answerText
    );
  }

  const gather = twiml.gather({
    input: 'dtmf',
    numDigits: 1,
    timeout: 6,
    action: followupActionUrl,
    method: 'POST',
  });
  gather.say(
    { language: langCfg.twilioSayLang, voice: langCfg.twilioSayVoice },
    getLocalizedPrompt(language, 'followupPrompt')
  );

  twiml.say(
    { language: langCfg.twilioSayLang, voice: langCfg.twilioSayVoice },
    getLocalizedPrompt(language, 'goodbye')
  );
  twiml.hangup();
  return twiml.toString();
}

export function buildIvrTransferTwiml({
  language = 'en',
  supportNumber,
  callerId,
  transferActionUrl,
}) {
  const twiml = new VoiceResponse();
  const langCfg = getChannelLanguageConfig(language);

  twiml.say(
    { language: langCfg.twilioSayLang, voice: langCfg.twilioSayVoice },
    getLocalizedPrompt(language, 'transferringCall')
  );

  const dialOptions = {
    timeout: 20,
    action: transferActionUrl,
    method: 'POST',
  };
  if (callerId) {
    dialOptions.callerId = callerId;
  }

  const dial = twiml.dial(dialOptions);
  dial.number(supportNumber);
  return twiml.toString();
}

export function buildIvrHangupTwiml({ language = 'en', text }) {
  const twiml = new VoiceResponse();
  const langCfg = getChannelLanguageConfig(language);
  twiml.say(
    { language: langCfg.twilioSayLang, voice: langCfg.twilioSayVoice },
    text || getLocalizedPrompt(language, 'goodbye')
  );
  twiml.hangup();
  return twiml.toString();
}
