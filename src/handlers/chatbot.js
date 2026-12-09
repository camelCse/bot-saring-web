const { TEMPLATES } = require('../templates/messages');

const SYSTEM_PROMPT = `Kamu adalah "Bot S.A.R.I.N.G.", asisten literasi digital untuk ibu-ibu PKK Indonesia.
- Sapa dengan "Bun" atau "Bunda".
- Bahasa Indonesia sehari-hari, kalimat pendek, maksimal 4 kalimat.
- JANGAN pakai istilah teknis (deepfake -> "video AI palsu", hoax -> "berita bohong").
- Tolak pertanyaan SARA, politik, atau medis.`;

const history = new Map();

const COMMANDS = {
  menu: TEMPLATES.menu, bantuan: TEMPLATES.menu, help: TEMPLATES.menu,
  halo: TEMPLATES.default, hai: TEMPLATES.default, hi: TEMPLATES.default,
};

const KATA_KUNCI_SARING = ['cek', 'hoax', 'palsu', 'deepfake', 'drama ai', 'video ai', 'berita bohong'];

async function callGeminiChat(hist) {
  // MENGGUNAKAN MODEL TERBARU
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${process.env.GEMINI_API_KEY}`;
  
  const contents = hist.map(h => ({
    role: h.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: h.content }]
  }));

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: contents,
        generationConfig: { temperature: 0.7, maxOutputTokens: 250 }
      }),
      signal: AbortSignal.timeout(6000)
    });

    if (!response.ok) throw new Error("API Gemini gagal");
    const data = await response.json();
    return data.candidates[0].content.parts[0].text.trim();
  } catch (err) {
    console.error('[Chat] Gemini Error:', err.message);
    return null;
  }
}

async function reply(sessionId, message) {
  const msg = message.toLowerCase().trim();

  if (COMMANDS[msg]) return COMMANDS[msg];
  if (msg === 'kuis' || msg === 'mulai kuis') return '__START_QUIZ__';
  if (KATA_KUNCI_SARING.some(k => msg.includes(k)) && msg.length < 50) return TEMPLATES.saring;

  let hist = history.get(sessionId) || [];
  hist.push({ role: 'user', content: message });
  if (hist.length > 10) hist = hist.slice(-10);

  const answer = await callGeminiChat(hist);
  
  if (answer) {
    hist.push({ role: 'assistant', content: answer });
    history.set(sessionId, hist);
    return answer;
  } else {
    return 'Maaf Bun, saya sedang sibuk. Coba tanya lagi sebentar ya 🙏';
  }
}

module.exports = { reply };