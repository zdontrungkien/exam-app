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
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ start: null, end: null, durationMinutes: 60 }, null, 2), 'utf8');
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
  catch { return { start: null, end: null, durationMinutes: 60 }; }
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

async function studentExists(student_id) {
  if (SHEETS_URL) {
    const r = await sheetsCall({ action: 'check', student_id });
    return !!r.exists;
  }
  return readData().some(s => s.student_id === student_id);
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

const ANSWER_KEY = {
  1:'B',2:'C',3:'A',4:'B',5:'B',6:'C',7:'C',8:'C',9:'C',10:'B',
  11:'A',12:'C',13:'C',14:'B',15:'B',16:'B',17:'C',18:'B',19:'C',20:'B',
  21:'A',22:'C',23:'B',24:'C',25:'C',26:'A',27:'B',28:'A',29:'B',30:'B',
  31:'B',32:'B',33:'B',34:'C',35:'A',36:'B',37:'A',38:'B',39:'A',40:'B',
  41:'B',42:'A',43:'B',44:'C',45:'B',46:'C',47:'A',48:'C',49:'B',50:'C'
};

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
    durationMinutes: Number.isFinite(dur) && dur > 0 ? Math.floor(dur) : 60
  };
  writeConfig(cfg);
  res.json({ ok: true, ...examWindowStatus() });
});

// Check if student already submitted
app.get('/api/check/:student_id', async (req, res) => {
  try {
    const exists = await studentExists(req.params.student_id);
    res.json({ exists });
  } catch (e) {
    console.error('check error:', e.message);
    res.status(502).json({ error: 'Không kết nối được kho dữ liệu (Google Sheet). Vui lòng thử lại.' });
  }
});

// Submit exam
app.post('/api/submit', async (req, res) => {
  const { full_name, student_id, class_code, answers } = req.body;

  if (!full_name || !student_id || !class_code || !answers) {
    return res.status(400).json({ error: 'Thiếu thông tin bắt buộc.' });
  }

  // Reject submissions before the exam window opens
  const win = examWindowStatus();
  if (!win.open && win.reason === 'before') {
    return res.status(403).json({ error: 'Chưa đến giờ làm bài.' });
  }

  let correct_count = 0;
  const total = Object.keys(ANSWER_KEY).length;
  const detail = {};

  for (let q = 1; q <= total; q++) {
    const studentAnswer = (answers[q] || '').toUpperCase();
    const correct = ANSWER_KEY[q];
    const isCorrect = studentAnswer === correct;
    if (isCorrect) correct_count++;
    detail[q] = { student: studentAnswer, correct, isCorrect };
  }

  const score = parseFloat(((correct_count / total) * 10).toFixed(2));

  const record = {
    id: Date.now(),
    student_id,
    full_name: full_name.trim(),
    class_code: class_code.trim(),
    answers,
    score,
    correct_count,
    submitted_at: new Date().toISOString()
  };

  try {
    const result = await saveSubmission(record);
    if (!result.ok && result.duplicate) {
      return res.status(409).json({ error: 'Mã số sinh viên này đã nộp bài. Mỗi sinh viên chỉ được làm bài một lần.' });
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
