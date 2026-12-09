const fs = require('fs');
const exifr = require('exifr');
const sharp = require('sharp');

// MENGGUNAKAN MODEL TERBARU SESUAI DAFTAR API KEY ANDA
const GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash'
];

async function detectWithGemini(imagePath) {
  if (!process.env.GEMINI_API_KEY) return { error: "GEMINI_API_KEY kosong" };

  const base64 = fs.readFileSync(imagePath).toString('base64');
  const prompt = `Kamu pendeteksi gambar AI untuk ibu-ibu PKK.
Analisis gambar ini. Periksa: tangan/jari, wajah, teks, latar belakang, pencahayaan.
Balas HANYA JSON: {"persen_ai": <0-100>, "penjelasan": "<3 kalimat spesifik, pakai 'Bunda'>"}`;

  const payload = {
    contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: "image/jpeg", data: base64 } }] }],
    generationConfig: { responseMimeType: "application/json" }
  };

  for (const model of GEMINI_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000)
      });
      
      if (!response.ok) continue;
      
      const data = await response.json();
      const raw = data.candidates[0].content.parts[0].text.trim();
      const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim().match(/\{[\s\S]*\}/)[0]);
      
      return {
        persen_ai: Math.max(0, Math.min(100, Math.round(parsed.persen_ai))),
        penjelasan: parsed.penjelasan,
        metode: `Gemini Vision (${model})`
      };
    } catch (err) { 
      console.warn(`[Gemini] ${model} gagal:`, err.message);
      continue; 
    }
  }
  return { error: "Semua model Gemini gagal" };
}

async function detectWithHF(imagePath) {
  if (!process.env.HF_TOKEN) return null;
  try {
    const imageBuffer = fs.readFileSync(imagePath);
    const response = await fetch('https://api-inference.huggingface.co/models/umm-maybe/AI-image-detector', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${process.env.HF_TOKEN}`, 'Content-Type': 'application/octet-stream' },
      body: imageBuffer,
      signal: AbortSignal.timeout(4000)
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (Array.isArray(data)) {
      const artificial = data.find(d => d.label === 'artificial' || d.label === 'fake');
      if (artificial) return Math.round(artificial.score * 100);
    }
    return null;
  } catch (err) { return null; }
}

async function analyzeOffline(imagePath) {
  const buffer = fs.readFileSync(imagePath);
  let persen = 50;
  const ciri = [];
  try {
    const exif = await exifr.parse(buffer, ['Make', 'Model', 'ISO']);
    if (!exif || Object.keys(exif).length === 0) { persen += 20; ciri.push('tidak ada metadata kamera'); }
    else if (exif.Make || exif.Model) { persen -= 25; ciri.push(`ada info kamera ${exif.Make || exif.Model}`); }
  } catch (e) {}
  try {
    const meta = await sharp(buffer).metadata();
    if (meta.width === 1024 && meta.height === 1024) { persen += 15; ciri.push('resolusi persis 1024x1024 (khas AI)'); }
  } catch (e) {}
  return { persen: Math.max(5, Math.min(95, persen)), ciri };
}

async function generateExplanationWithGemini(persen, ciri) {
  if (!process.env.GEMINI_API_KEY) return fallbackExplanation(persen, ciri);
  try {
    const ciriText = ciri && ciri.length > 0 ? ciri.join(', ') : 'pola visual yang tidak natural';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${process.env.GEMINI_API_KEY}`;
    
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `Skor AI: ${persen}%. Ciri: ${ciriText}. Buat 3 kalimat bahasa Indonesia hangat untuk ibu-ibu PKK (pakai "Bunda"). Tanpa istilah teknis.` }] }]
      }),
      signal: AbortSignal.timeout(4000)
    });
    
    if (!response.ok) return fallbackExplanation(persen, ciri);
    const data = await response.json();
    return data.candidates[0].content.parts[0].text.trim();
  } catch (err) {
    return fallbackExplanation(persen, ciri);
  }
}

function fallbackExplanation(persen, ciri) {
  const c = ciri && ciri.length > 0 ? ciri.join(', ') : 'pola tidak natural';
  if (persen > 70) return `Bunda, gambar ini kemungkinan besar dibuat AI (${persen}%). Ciri: ${c}. Jangan disebar dulu ya 💐`;
  if (persen > 40) return `Bunda, gambar ini meragukan (${persen}% AI). Cek dulu sumber aslinya 💐`;
  return `Bunda, gambar ini kemungkinan asli (${persen}% AI). Tapi tetap waspada ya 💐`;
}

async function detect(imagePath) {
  const geminiResult = await detectWithGemini(imagePath);
  if (geminiResult && !geminiResult.error) return geminiResult;

  const hfPersen = await detectWithHF(imagePath);
  if (hfPersen !== null) {
    const penjelasan = await generateExplanationWithGemini(hfPersen, ['pola visual tidak natural']);
    return { persen_ai: hfPersen, penjelasan, metode: 'HuggingFace + Gemini' };
  }

  const offline = await analyzeOffline(imagePath);
  const penjelasan = await generateExplanationWithGemini(offline.persen, offline.ciri);
  return { persen_ai: offline.persen, penjelasan, metode: 'Analisis Offline + Gemini' };
}

module.exports = { detect };