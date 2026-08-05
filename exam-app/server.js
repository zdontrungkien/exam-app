const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'submissions.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

// ── Google Sheets (Apps Script Web App) ──
// Khi đặt SHEETS_WEBAPP_URL: kết quả thi được lưu vào Google Sheet.
// Khi để trống: fallback lưu vào file JSON cục bộ (tiện chạy/dev).
const SHEETS_URL = process.env.SHEETS_WEBAPP_URL || '';
const SHEETS_SECRET = process.env.SHEETS_SECRET || '';

fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, '[]', 'utf8');
// config: { start: ISO string|null, end: ISO string|null, durationMinutes: number }
if (!fs.existsSync(CONFIG_FILE)) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ start: null, end: null, durationMinutes: 90 }, null, 2), 'utf8');
}

function readData() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
  catch { return []; }
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function readConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); }
  catch { return { start: null, end: null, durationMinutes: 90 }; }
}

function writeConfig(cfg) {
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
}

// ── Storage layer (Google Sheet nếu cấu hình, ngược lại dùng JSON cục bộ) ──
async function sheetsCall(payload) {
  const res = await fetch(SHEETS_URL, {
    method: 'POST',
    // redirect: follow — Apps Script trả 302 sang googleusercontent, fetch tự đi theo
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, secret: SHEETS_SECRET })
  });
  if (!res.ok) throw new Error('Google Sheet HTTP ' + res.status);
  const data = await res.json();
  if (data && data.error) throw new Error('Google Sheet: ' + data.error);
  return data;
}

// Chống trùng theo TÊN đã chuẩn hoá (bỏ dấu, thường hoá). Khoá này lưu ở
// trường student_id của bản ghi (và cột dedup trên Google Sheet).
async function studentExists(fullName) {
  const key = normName(fullName);
  if (!key) return false;
  if (SHEETS_URL) {
    const r = await sheetsCall({ action: 'check', student_id: key });
    return !!r.exists;
  }
  return readData().some(s => normName(s.full_name) === key);
}

// Trả về { ok: bool, duplicate?: bool }
async function saveSubmission(record) {
  if (SHEETS_URL) {
    return await sheetsCall({ action: 'submit', record });
  }
  const submissions = readData();
  if (submissions.some(s => s.student_id === record.student_id)) {
    return { ok: false, duplicate: true };
  }
  submissions.push(record);
  writeData(submissions);
  return { ok: true };
}

async function listSubmissions() {
  if (SHEETS_URL) {
    const r = await sheetsCall({ action: 'list' });
    return r.rows || [];
  }
  return readData().map(({ answers: _a, ...rest }) => rest);
}

// Returns { open: bool, reason: string, ...config }
function examWindowStatus() {
  const cfg = readConfig();
  const now = Date.now();
  const start = cfg.start ? new Date(cfg.start).getTime() : null;
  const end = cfg.end ? new Date(cfg.end).getTime() : null;

  let open = true;
  let reason = '';
  if (start && now < start) {
    open = false;
    reason = 'before';
  } else if (end && now > end) {
    open = false;
    reason = 'after';
  }
  return { open, reason, start: cfg.start, end: cfg.end, durationMinutes: cfg.durationMinutes, serverNow: new Date().toISOString() };
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── ĐÁP ÁN — Đề 02: Bài 01 Mệnh đề ──
// Phần I: 12 câu trắc nghiệm A/B/C/D
const PART1_KEY = {
  1:'A',2:'C',3:'D',4:'D',5:'D',6:'D',
  7:'D',8:'D',9:'D',10:'D',11:'D',12:'D'
};
// Phần II: 4 câu Đúng/Sai, mỗi câu 4 ý (D = Đúng, S = Sai)
const PART2_KEY = {
  1:{a:'D',b:'D',c:'S',d:'S'},
  2:{a:'D',b:'S',c:'D',d:'S'},
  3:{a:'D',b:'S',c:'D',d:'S'},
  4:{a:'D',b:'S',c:'D',d:'D'}
};
// Phần III: 6 câu. Câu 1 là câu CHỌN (A–D) để chấm chính xác tuyệt đối;
// các câu 2–6 là trả lời ngắn (số), nhận nhiều cách gõ (đã chuẩn hoá).
const PART3_CHOICE_KEY = { 1: 'A' };            // câu chọn → đáp án đúng là A
const PART3_KEY = {
  1:'A. $x \\neq -1$ và $x \\neq -4$',
  2:'4', 3:'2', 4:'50', 5:'1', 6:'1'
};
const PART3_ACCEPT = {
  2:['4'], 3:['2'], 4:['50'], 5:['1'], 6:['1']
};
const TOTAL_QUESTIONS = 12 + 4 + 6; // = 22

// Chuẩn hoá câu trả lời ngắn: bỏ khoảng trắng, thường hoá, gộp dấu, đồng nhất dấu.
function normShort(s) {
  return String(s == null ? '' : s)
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[−–—]/g, '-')        // các loại dấu gạch/trừ Unicode → '-'
    .replace(/≠|!=|<>/g, '#')      // đồng nhất ký hiệu "khác" → '#'
    .replace(/[,]/g, ';');         // dấu phẩy ngăn cách → ';'
}

// Chuẩn hoá tên để so trùng: thường hoá + bỏ dấu tiếng Việt + gộp khoảng trắng.
// Ví dụ: "Nguyễn Văn An" và "nguyen  van an" → cùng "nguyen van an".
function normName(s) {
  return String(s == null ? '' : s)
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // bỏ dấu thanh/dấu phụ
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

// Public: exam window status (for students)
app.get('/api/exam-window', (req, res) => {
  res.json(examWindowStatus());
});

// Admin: set exam window
app.post('/api/exam-window', (req, res) => {
  const token = req.headers['x-admin-token'];
  if (process.env.ADMIN_TOKEN && token !== process.env.ADMIN_TOKEN) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const { start, end, durationMinutes } = req.body;

  // Validate ISO dates (or null)
  if (start && isNaN(new Date(start).getTime())) {
    return res.status(400).json({ error: 'Thời gian bắt đầu không hợp lệ.' });
  }
  if (end && isNaN(new Date(end).getTime())) {
    return res.status(400).json({ error: 'Thời gian kết thúc không hợp lệ.' });
  }
  if (start && end && new Date(start).getTime() >= new Date(end).getTime()) {
    return res.status(400).json({ error: 'Thời gian bắt đầu phải trước thời gian kết thúc.' });
  }

  const dur = Number(durationMinutes);
  const cfg = {
    start: start || null,
    end: end || null,
    durationMinutes: Number.isFinite(dur) && dur > 0 ? Math.floor(dur) : 90
  };
  writeConfig(cfg);
  res.json({ ok: true, ...examWindowStatus() });
});

// Check if student already submitted (theo tên, đã chuẩn hoá bỏ dấu)
app.get('/api/check', async (req, res) => {
  try {
    const exists = await studentExists(req.query.name || '');
    res.json({ exists });
  } catch (e) {
    console.error('check error:', e.message);
    res.status(502).json({ error: 'Không kết nối được kho dữ liệu (Google Sheet). Vui lòng thử lại.' });
  }
});

// Submit exam
app.post('/api/submit', async (req, res) => {
  const { full_name, answers } = req.body;

  if (!full_name || !full_name.trim() || !answers) {
    return res.status(400).json({ error: 'Thiếu thông tin bắt buộc.' });
  }

  // Reject submissions before the exam window opens
  const win = examWindowStatus();
  if (!win.open && win.reason === 'before') {
    return res.status(403).json({ error: 'Chưa đến giờ làm bài.' });
  }

  const p1 = (answers && answers.p1) || {};
  const p2 = (answers && answers.p2) || {};
  const p3 = (answers && answers.p3) || {};

  let correct_count = 0;
  const total = TOTAL_QUESTIONS;
  const detail = [];
  const DS = v => (v === 'D' ? 'Đúng' : v === 'S' ? 'Sai' : '(trống)');

  // Phần I — 12 câu trắc nghiệm A/B/C/D
  for (let q = 1; q <= 12; q++) {
    const student = (p1[q] || '').toUpperCase();
    const correct = PART1_KEY[q];
    const isCorrect = student === correct;
    if (isCorrect) correct_count++;
    detail.push({
      label: `Phần I · Câu ${q}`,
      student: student || '(bỏ trống)',
      correct, isCorrect
    });
  }

  // Phần II — 4 câu Đúng/Sai, đúng khi CẢ 4 ý đều đúng
  for (let q = 1; q <= 4; q++) {
    const key = PART2_KEY[q];
    const sub = p2[q] || {};
    let allRight = true;
    ['a','b','c','d'].forEach(k => {
      if ((sub[k] || '').toUpperCase() !== key[k]) allRight = false;
    });
    if (allRight) correct_count++;
    const studentStr = ['a','b','c','d']
      .map(k => `${k}) ${DS((sub[k] || '').toUpperCase())}`).join('  ');
    const correctStr = ['a','b','c','d']
      .map(k => `${k}) ${DS(key[k])}`).join('  ');
    detail.push({
      label: `Phần II · Câu ${q}`,
      student: studentStr,
      correct: correctStr,
      isCorrect: allRight
    });
  }

  // Phần III — câu 1 là câu chọn (A–D), câu 2–6 là trả lời ngắn
  for (let q = 1; q <= 6; q++) {
    let isCorrect, studentDisp;
    if (PART3_CHOICE_KEY[q]) {
      const student = (p3[q] || '').toUpperCase();
      isCorrect = student === PART3_CHOICE_KEY[q];
      studentDisp = student || '(bỏ trống)';
    } else {
      const raw = p3[q] || '';
      const norm = normShort(raw);
      const accept = (PART3_ACCEPT[q] || []).map(normShort);
      isCorrect = norm !== '' && accept.includes(norm);
      studentDisp = raw.trim() || '(bỏ trống)';
    }
    if (isCorrect) correct_count++;
    detail.push({
      label: `Phần III · Câu ${q}`,
      student: studentDisp,
      correct: PART3_KEY[q],
      isCorrect
    });
  }

  const score = parseFloat(((correct_count / total) * 10).toFixed(2));

  const record = {
    id: Date.now(),
    student_id: normName(full_name), // khoá chống trùng = tên đã bỏ dấu/thường hoá
    full_name: full_name.trim(),
    answers,
    score,
    correct_count,
    submitted_at: new Date().toISOString()
  };

  try {
    const result = await saveSubmission(record);
    if (!result.ok && result.duplicate) {
      return res.status(409).json({ error: 'Tên này đã nộp bài. Mỗi thí sinh chỉ được làm bài một lần.' });
    }
    if (!result.ok) {
      throw new Error('save failed');
    }
  } catch (e) {
    console.error('submit error:', e.message);
    return res.status(502).json({ error: 'Không lưu được kết quả vào Google Sheet. Vui lòng thử nộp lại.' });
  }

  res.json({ score, correct_count, total, detail });
});

// Admin: view all results
app.get('/api/results', async (req, res) => {
  const token = req.headers['x-admin-token'];
  if (process.env.ADMIN_TOKEN && token !== process.env.ADMIN_TOKEN) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const rows = await listSubmissions();
    res.json(rows);
  } catch (e) {
    console.error('results error:', e.message);
    res.status(502).json({ error: 'Không đọc được dữ liệu từ Google Sheet.' });
  }
});

// Admin HTML page
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.listen(PORT, () => {
  console.log(`Exam server running on http://localhost:${PORT}`);
  console.log(SHEETS_URL ? 'Storage: Google Sheet (Apps Script)' : 'Storage: local JSON file (data/submissions.json)');
});
