// ==========================================
// 1. LOGIKA NAVIGASI TAB
// ==========================================
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById('tab-' + tab.dataset.tab).classList.add('active');
  });
});

// ==========================================
// 2. FUNGSI TOAST NOTIFICATION
// ==========================================
function showToast(message, type = 'error') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = `toast ${type} show`;
  setTimeout(() => { toast.className = 'toast'; }, 3500); 
}

// ==========================================
// 3. FITUR DETEKSI AI
// ==========================================
const uploadArea = document.getElementById('upload-area');
const fileInput = document.getElementById('file-input');
const preview = document.getElementById('preview');
const btnDetect = document.getElementById('btn-detect');
const btnHelperText = document.getElementById('btn-helper-text');
const hasilDiv = document.getElementById('deteksi-hasil');
const skeletonDiv = document.getElementById('deteksi-skeleton');
const btnReset = document.getElementById('btn-reset-deteksi');
let selectedFile = null;

uploadArea.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', e => { if (e.target.files[0]) handleFile(e.target.files[0]); });

function handleFile(file) {
  selectedFile = file;
  preview.src = URL.createObjectURL(file);
  preview.style.display = 'block';
  btnDetect.disabled = false;
  btnHelperText.style.display = 'none';
  hasilDiv.style.display = 'none';
  skeletonDiv.style.display = 'none';
}

btnReset.addEventListener('click', () => {
  selectedFile = null;
  fileInput.value = '';
  preview.style.display = 'none';
  hasilDiv.style.display = 'none';
  btnDetect.disabled = true;
  btnHelperText.style.display = 'block';
});

btnDetect.addEventListener('click', async () => {
  if (!selectedFile) return;
  
  btnDetect.disabled = true;
  btnDetect.textContent = 'Memeriksa...';
  skeletonDiv.style.display = 'block';
  hasilDiv.style.display = 'none';

  // Jeda sebentar agar animasi skeleton terlihat
  await new Promise(r => setTimeout(r, 800));

  const formData = new FormData();
  formData.append('image', selectedFile);
  
  try {
    const res = await fetch('/api/detect', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    
    skeletonDiv.style.display = 'none';
    hasilDiv.style.display = 'block';
    
    // LOGIKA TAMPILAN HASIL BARU (Label Teks)
    const skorLabel = document.getElementById('skor-label-teks');
    const skorAngka = document.getElementById('skor-angka');
    const penjelasanTeks = document.getElementById('penjelasan');

    skorAngka.textContent = data.persen_ai + '%';
    penjelasanTeks.textContent = data.penjelasan;

    // Mengubah warna dan teks berdasarkan skor
    if (data.persen_ai > 65) {
      skorLabel.textContent = "Hati-hati!";
      skorAngka.className = 'skor-angka status-bahaya';
      skorAngka.textContent = "Kemungkinan AI";
    } else if (data.persen_ai > 40) {
      skorLabel.textContent = "Perlu Dicek";
      skorAngka.className = 'skor-angka status-waspada';
      skorAngka.textContent = "Meragukan";
    } else {
      skorLabel.textContent = "Aman";
      skorAngka.className = 'skor-angka status-aman';
      skorAngka.textContent = "Kemungkinan Asli";
    }

    document.getElementById('metode').textContent = 'Dianalisis oleh: ' + (data.metode || 'Sistem AI');

  } catch (err) {
    skeletonDiv.style.display = 'none';
    showToast('Gagal: ' + err.message, 'error');
  } finally {
    btnDetect.disabled = false;
    btnDetect.textContent = 'Periksa Gambar';
  }
});

// ==========================================
// 4. FITUR CHAT
// ==========================================
const sessionId = 'session_' + Math.random().toString(36).substr(2, 9);
const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const chatSend = document.getElementById('chat-send');

function addMessage(text, sender) {
  const div = document.createElement('div');
  div.className = 'message ' + sender;
  // Mengubah format *tebal* menjadi <b>tebal</b> dan enter menjadi <br>
  div.innerHTML = text.replace(/\n/g, '<br>').replace(/\*(.+?)\*/g, '<b>$1</b>');
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return div;
}

async function sendChat() {
  const text = chatInput.value.trim();
  if (!text) return;
  
  chatInput.value = '';
  addMessage(text, 'user');
  
  // Tampilkan Skeleton Chat
  const loadingDiv = document.createElement('div');
  loadingDiv.className = 'message bot';
  loadingDiv.innerHTML = '<div class="skeleton-box sk-chat-bubble"></div>';
  chatMessages.appendChild(loadingDiv);
  chatMessages.scrollTop = chatMessages.scrollHeight;

  // Jeda agar skeleton terlihat natural
  await new Promise(r => setTimeout(r, 800));

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, sessionId })
    });
    const data = await res.json();
    loadingDiv.remove();
    
    if (data.reply === '__START_QUIZ__') {
      addMessage('Oke Bunda! Silakan buka tab <b>Kuis</b> untuk mulai bermain.', 'bot');
      document.querySelector('[data-tab="kuis"]').click();
    } else {
      addMessage(data.reply, 'bot');
    }
  } catch {
    loadingDiv.remove();
    showToast('Maaf Bun, koneksi terputus. Coba lagi ya.', 'error');
  }
}

chatSend.addEventListener('click', sendChat);
chatInput.addEventListener('keypress', e => { if (e.key === 'Enter') sendChat(); });

// Tombol Balasan Cepat (Quick Replies)
document.querySelectorAll('.quick-btn').forEach(btn => {
  btn.addEventListener('click', () => { 
    chatInput.value = btn.dataset.msg; 
    sendChat(); 
  });
});

// ==========================================
// 5. FITUR KUIS (DENGAN PENGUNCIAN ANTI-SPAM)
// ==========================================
const QUIZ_DATA = [
  { gambar: '/img/ai1.jpg', pertanyaan: 'Wajah ini asli atau dibuat AI?', jawaban: 'ai', penjelasan: 'Ini dibuat AI. Ciri: detail telinga aneh, rambut tidak natural, atau gigi tidak konsisten.' },
  { gambar: '/img/asli1.jpg', pertanyaan: 'Foto ini asli atau AI?', jawaban: 'asli', penjelasan: 'Foto asli. Detail objek, tekstur, dan pencahayaan sangat natural.' },
  { gambar: '/img/ai2.jpg', pertanyaan: 'Wajah ini asli atau AI?', jawaban: 'ai', penjelasan: 'Ini dibuat AI. Perhatikan tekstur kulit yang terlalu halus dan bayangan aneh.' },
  { gambar: '/img/asli2.jpg', pertanyaan: 'Foto ini asli atau AI?', jawaban: 'asli', penjelasan: 'Foto asli. Tidak ada cacat visual atau artefak yang biasanya ada di gambar AI.' },
  { gambar: '/img/ai3.jpg', pertanyaan: 'Wajah ini asli atau AI?', jawaban: 'ai', penjelasan: 'Wajah ini AI. Ciri: anting tidak simetris, atau detail gigi tidak wajar.' }
];

let kuisState = { questions: [], current: 0, correct: 0, finished: false };
let isAnswering = false; // Kunci ganda untuk mencegah spam klik

const btnStartKuis = document.getElementById('btn-start-kuis');
const kuisStartArea = document.getElementById('kuis-start-area');
const kuisArea = document.getElementById('kuis-area');
const kuisFinish = document.getElementById('kuis-finish');
const kuisFeedback = document.getElementById('kuis-feedback');
const kuisGambar = document.getElementById('kuis-gambar');
const btnKuisArray = document.querySelectorAll('.btn-kuis');

// Fallback jika gambar kuis gagal dimuat
kuisGambar.onerror = function() {
  this.src = 'https://placehold.co/500x400/e2e8f0/475569?text=Gambar+Tidak+Dapat+Dimuat';
};

function lockButtons() {
  btnKuisArray.forEach(btn => {
    btn.disabled = true;
    btn.style.pointerEvents = 'none'; 
    btn.style.opacity = '0.6';
  });
}

function unlockButtons() {
  btnKuisArray.forEach(btn => {
    btn.disabled = false;
    btn.style.pointerEvents = 'auto';
    btn.style.opacity = '1';
  });
}

function mulaiKuis() {
  kuisState.questions = [...QUIZ_DATA].sort(() => Math.random() - 0.5);
  kuisState.current = 0;
  kuisState.correct = 0;
  kuisState.finished = false;
  isAnswering = false;
  
  kuisStartArea.style.display = 'none';
  kuisFinish.style.display = 'none';
  kuisArea.style.display = 'block';
  
  renderQuestion();
  unlockButtons();
}

function renderQuestion() {
  kuisFeedback.style.display = 'none';
  const q = kuisState.questions[kuisState.current];
  
  document.getElementById('kuis-nomor').textContent = kuisState.current + 1;
  document.getElementById('kuis-total').textContent = kuisState.questions.length;
  document.getElementById('kuis-skor').textContent = kuisState.correct;
  
  kuisGambar.src = q.gambar;
  document.getElementById('kuis-pertanyaan').textContent = q.pertanyaan;
}

function jawabKuis(jawabanUser) {
  if (isAnswering || kuisState.finished) return; // Tolak klik jika sedang diproses
  isAnswering = true;
  lockButtons();

  const q = kuisState.questions[kuisState.current];
  const benar = jawabanUser === q.jawaban;
  
  if (benar) kuisState.correct++;
  
  kuisFeedback.style.display = 'block';
  kuisFeedback.className = 'feedback ' + (benar ? 'benar' : 'salah');
  kuisFeedback.innerHTML = (benar ? '✅ Benar!<br>' : `❌ Salah. Jawaban: <b>${q.jawaban === 'ai' ? 'Buatan AI' : 'Foto Asli'}</b><br>`) + q.penjelasan;
  
  kuisState.current++;
  
  setTimeout(() => {
    if (kuisState.current >= kuisState.questions.length) {
      // KUIS SELESAI
      kuisState.finished = true;
      kuisArea.style.display = 'none';
      kuisFinish.style.display = 'flex'; 
      
      const persen = Math.round((kuisState.correct / kuisState.questions.length) * 100);
      let badgeEmoji = '💪', badgeNama = 'Calon Detektif';
      if (persen >= 90) { badgeEmoji = '🏆'; badgeNama = 'Detektif Level 3'; }
      else if (persen >= 60) { badgeEmoji = '🥈'; badgeNama = 'Detektif Level 2'; }
      else if (persen >= 40) { badgeEmoji = '🥉'; badgeNama = 'Detektif Level 1'; }
      
      document.getElementById('finish-badge').textContent = `${badgeEmoji} ${badgeNama}`;
      document.getElementById('finish-skor').textContent = `Skor: ${kuisState.correct}/${kuisState.questions.length} (${persen}%)`;
    } else {
      // LANJUT SOAL BERIKUTNYA
      renderQuestion();
      unlockButtons();
    }
    isAnswering = false; 
  }, 1500); // Jeda 1.5 detik
}

btnStartKuis.addEventListener('click', () => {
  btnStartKuis.disabled = true;
  btnStartKuis.textContent = 'Memuat Soal...';
  setTimeout(() => {
    btnStartKuis.disabled = false;
    btnStartKuis.textContent = 'Mulai Kuis';
    mulaiKuis();
  }, 300);
});

btnKuisArray.forEach(btn => {
  btn.addEventListener('click', () => {
    jawabKuis(btn.dataset.answer);
  });
});

document.getElementById('btn-ulang-kuis').addEventListener('click', () => {
  document.getElementById('btn-ulang-kuis').disabled = true;
  setTimeout(() => {
    document.getElementById('btn-ulang-kuis').disabled = false;
    mulaiKuis();
  }, 300);
});