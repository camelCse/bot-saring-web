require('dotenv').config();
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const detector = require('./src/handlers/detector');
const chatbot = require('./src/handlers/chatbot');
const quiz = require('./src/handlers/quiz');
const { checkRate, checkDetectorCooldown } = require('./src/lib/rateLimit');

const app = express();
const PORT = process.env.PORT || 3000;

// Validasi ukuran & tipe file
const upload = multer({
  dest: '/tmp/',
  limits: { fileSize: 4 * 1024 * 1024 }, // 4 MB
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Hanya file gambar yang diperbolehkan'));
    }
    cb(null, true);
  }
});

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Helper: dapatkan IP
const getIP = (req) => req.headers['x-forwarded-for']?.split(',')[0] || req.socket.remoteAddress || 'unknown';

// === API: Detektor AI ===
app.post('/api/detect', upload.single('image'), async (req, res) => {
  const ip = getIP(req);
  try {
    // Rate limit
    const rate = checkRate(ip);
    if (!rate.allowed) {
      return res.status(429).json({ error: `Terlalu banyak permintaan. Coba lagi dalam ${rate.retryAfter} detik.` });
    }
    // Cooldown khusus detektor
    const cd = checkDetectorCooldown(ip);
    if (!cd.allowed) {
      return res.status(429).json({ error: `Mohon tunggu ${cd.retryAfter} detik sebelum upload gambar lagi ya Bun 🙏` });
    }
    if (!req.file) return res.status(400).json({ error: 'Tidak ada gambar' });

    const result = await detector.detect(req.file.path);
    await new Promise(resolve => setTimeout(resolve, 1500));
    
    fs.unlink(req.file.path, () => {});
    res.json(result);
    fs.unlink(req.file.path, () => {});
    res.json(result);
  } catch (err) {
    if (req.file) fs.unlink(req.file.path, () => {});
    console.error('Detector error:', err);
    res.status(500).json({ error: 'Gagal mendeteksi: ' + err.message });
  }
});

// === API: Chat ===
app.post('/api/chat', async (req, res) => {
  const ip = getIP(req);
  try {
    const rate = checkRate(ip, 20); // chat lebih ketat: 20/menit
    if (!rate.allowed) {
      return res.status(429).json({ error: `Sabar ya Bun, coba lagi ${rate.retryAfter} detik lagi 🙏` });
    }
    const { message, sessionId } = req.body;
    if (!message || message.length > 500) {
      return res.status(400).json({ error: 'Pesan kosong atau terlalu panjang (maks 500 karakter)' });
    }
    const reply = await chatbot.reply(sessionId || 'default', message);
    res.json({ reply });
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: 'Maaf Bun, ada gangguan. Coba lagi ya 🙏' });
  }
});

// === API: Quiz ===
app.post('/api/quiz', async (req, res) => {
  const ip = getIP(req);
  try {
    const rate = checkRate(ip, 60); // quiz lebih longgar
    if (!rate.allowed) {
      return res.status(429).json({ error: 'Sabar ya Bun, coba lagi sebentar 🙏' });
    }
    const { action, sessionId, answer } = req.body;
    const result = await quiz.handle(sessionId || 'default', action, answer);
    res.json(result);
  } catch (err) {
    console.error('Quiz error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Error handler global (termasuk error multer)
app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Gambar terlalu besar. Maksimal 4 MB ya Bun 💐' });
  }
  res.status(500).json({ error: err.message });
});

// Endpoint untuk cek variabel (HAPUS saat sudah production!)
app.get('/api/check-env', (req, res) => {
  res.json({
    GEMINI_API_KEY: process.env.GEMINI_API_KEY ? "✅ Terbaca (Panjang: " + process.env.GEMINI_API_KEY.length + ")" : "❌ KOSONG",
    GROQ_API_KEY: process.env.GROQ_API_KEY ? "✅ Terbaca" : "❌ KOSONG",
    HF_TOKEN: process.env.HF_TOKEN ? "✅ Terbaca" : "❌ KOSONG"
  });
});

// ==========================================
// DIAGNOSTIC: Cek koneksi Gemini secara menyeluruh
// ==========================================
app.get('/api/diagnose-gemini', async (req, res) => {
  const report = {};

  // 1. Cek API Key ada atau tidak
  report.step1_api_key = {
    exists: !!process.env.GEMINI_API_KEY,
    prefix: process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY.substring(0, 10) + '...' : 'KOSONG',
    length: process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY.length : 0
  };

  if (!process.env.GEMINI_API_KEY) {
    report.status = '❌ GAGAL: API Key tidak ditemukan di Vercel';
    report.solusi = 'Buka Vercel → Settings → Environment Variables → tambahkan GEMINI_API_KEY → Redeploy';
    return res.json(report);
  }

  // 2. Cek model apa saja yang tersedia untuk API Key ini
  try {
    const listUrl = `https://generativelanguage.googleapis.com/v1beta/models?key=${process.env.GEMINI_API_KEY}`;
    const listRes = await fetch(listUrl, { signal: AbortSignal.timeout(5000) });
    const listData = await listRes.json();
    
    if (!listRes.ok) {
      report.step2_list_models = {
        success: false,
        http_status: listRes.status,
        error: listData.error?.message || 'Gagal ambil daftar model'
      };
      report.status = '❌ GAGAL: API Key tidak valid';
      report.solusi = 'API Key mungkin salah copy atau sudah expired. Buat key baru di https://aistudio.google.com/app/apikey';
      return res.json(report);
    }

    // Filter hanya model yang mendukung generateContent
    const availableModels = (listData.models || [])
      .filter(m => m.supportedGenerationMethods?.includes('generateContent'))
      .map(m => m.name.replace('models/', ''));

    report.step2_list_models = {
      success: true,
      total_models: listData.models?.length || 0,
      models_with_generateContent: availableModels
    };

  } catch (err) {
    report.step2_list_models = {
      success: false,
      error: err.message
    };
    report.status = '❌ GAGAL: Tidak bisa hubungi Google API';
    report.solusi = 'Kemungkinan diblokir network atau timeout. Cek log Vercel.';
    return res.json(report);
  }

  // 3. Tes generateContent dengan model ringan (text-only)
  const testModels = ['gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-flash-latest'];
  report.step3_text_generation = {};

  for (const model of testModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;
      const start = Date.now();
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Balas dengan "OK" saja' }] }]
        }),
        signal: AbortSignal.timeout(8000)
      });
      const latency = Date.now() - start;
      
      if (response.ok) {
        const data = await response.json();
        report.step3_text_generation[model] = {
          success: true,
          latency_ms: latency,
          response: data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '(kosong)'
        };
      } else {
        const errData = await response.json();
        report.step3_text_generation[model] = {
          success: false,
          http_status: response.status,
          error: errData.error?.message?.substring(0, 150) || 'Unknown error'
        };
      }
    } catch (err) {
      report.step3_text_generation[model] = {
        success: false,
        error: err.message
      };
    }
  }

  // 4. Kesimpulan
  const anyTextSuccess = Object.values(report.step3_text_generation).some(r => r.success);
  if (anyTextSuccess) {
    report.status = '✅ Gemini Terhubung! Masalah sebelumnya mungkin sementara (model sibuk).';
    report.solusi = 'Coba upload gambar lagi. Kalau masih gagal, berarti masalah di Vision (bukan text).';
  } else {
    report.status = '❌ GAGAL: Tidak ada model yang merespons';
    report.solusi = 'Cek "error" di step3 untuk detail. Kemungkinan: API Key salah, kuota habis, atau semua model deprecated untuk akun Anda.';
  }

  res.json(report);
});

app.listen(PORT, () => {
  console.log(`\n✅ Bot S.A.R.I.N.G. berjalan di http://localhost:${PORT}\n`);
});

module.exports = app; 
