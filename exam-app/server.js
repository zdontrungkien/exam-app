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

// ══════════════════════════════════════════════════════════
//  SỔ ĐĂNG KÝ ĐỀ (multi-exam) — đáp án + tab lưu cho từng đề
//  Thêm đề mới = thêm 1 mục ở đây (backend) + 1 mục ở index.html (câu hỏi).
// ══════════════════════════════════════════════════════════
const EXAMS = {
  taphop_de01: {
    title: 'Bài 02. Tập hợp — Đề số 01',
    subtitle: '12 câu trắc nghiệm · 4 câu đúng–sai · 6 câu trả lời ngắn',
    sheetTab: 'KetQua_TapHop_De01',
    P1: { 1:'A',2:'D',3:'D',4:'B',5:'B',6:'C',7:'D',8:'B',9:'B',10:'A',11:'C',12:'D' },
    P2: {
      1:{a:'D',b:'D',c:'S',d:'S'},
      2:{a:'D',b:'S',c:'D',d:'D'},
      3:{a:'S',b:'S',c:'D',d:'D'},
      4:{a:'S',b:'D',c:'S',d:'S'}
    },
    P3choice: {},
    P3: { 1:'3', 2:'2', 3:'5', 4:'8', 5:'1', 6:'5' },
    P3accept: { 1:['3'], 2:['2'], 3:['5'], 4:['8'], 5:['1'], 6:['5'] }
  },
  taphop_de02: {
    title: 'Bài 02. Tập hợp — Đề số 02',
    subtitle: '12 câu trắc nghiệm · 4 câu đúng–sai · 6 câu trả lời ngắn',
    sheetTab: 'KetQua_TapHop_De02',
    P1: { 1:'C',2:'A',3:'B',4:'A',5:'C',6:'D',7:'C',8:'A',9:'C',10:'A',11:'C',12:'B' },
    P2: {
      1:{a:'D',b:'D',c:'S',d:'D'},
      2:{a:'S',b:'D',c:'S',d:'D'},
      3:{a:'D',b:'S',c:'S',d:'S'},
      4:{a:'D',b:'D',c:'S',d:'S'}
    },
    P3choice: {},
    P3: { 1:'15', 2:'1', 3:'4', 4:'2', 5:'18', 6:'16' },
    P3accept: { 1:['15'], 2:['1'], 3:['4'], 4:['2'], 5:['18'], 6:['16'] }
  },
  bpt_de01: {
    title: 'Bài 03. Bất phương trình bậc nhất hai ẩn — Đề số 01',
    subtitle: '12 câu trắc nghiệm · 4 câu đúng–sai · 6 câu trả lời ngắn',
    sheetTab: 'KetQua_BPT_De01',
    P1: { 1:'D',2:'C',3:'B',4:'D',5:'C',6:'C',7:'B',8:'A',9:'D',10:'A',11:'C',12:'C' },
    P2: {
      1:{a:'D',b:'S',c:'D',d:'D'},
      2:{a:'D',b:'S',c:'D',d:'D'},
      3:{a:'S',b:'D',c:'S',d:'D'},
      4:{a:'D',b:'S',c:'S',d:'D'}
    },
    P3choice: {},
    P3: { 1:'3', 2:'8', 3:'2', 4:'-2', 5:'16', 6:'17,2' },
    P3accept: { 1:['3'], 2:['8'], 3:['2'], 4:['-2'], 5:['16'], 6:['17,2','17.2','17;2'] }
  },
  hbpt_de02: {
    title: 'Bài 04. Hệ bất phương trình bậc nhất hai ẩn — Đề số 02',
    subtitle: '12 câu trắc nghiệm · 4 câu đúng–sai · 6 câu trả lời ngắn',
    sheetTab: 'KetQua_HBPT_De02',
    P1: { 1:'B',2:'A',3:'D',4:'A',5:'B',6:'B',7:'A',8:'D',9:'A',10:'C',11:'D',12:'A' },
    P2: {
      1:{a:'D',b:'S',c:'D',d:'S'},
      2:{a:'S',b:'D',c:'S',d:'S'},
      3:{a:'D',b:'D',c:'S',d:'S'},
      4:{a:'S',b:'D',c:'S',d:'D'}
    },
    P3choice: {},
    P3: { 1:'9', 2:'2,8', 3:'6,5', 4:'17', 5:'0', 6:'2,1' },
    P3accept: {
      1:['9'], 2:['2,8','2.8','2;8'], 3:['6,5','6.5','6;5'],
      4:['17'], 5:['0'], 6:['2,1','2.1','2;1']
    }
  }
};
const TOTAL_QUESTIONS = 12 + 4 + 6; // = 22 cho mọi đề

function getExam(id) { return EXAMS[id] || null; }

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
// Mỗi đề lưu vào một tab riêng (sheet). Server truyền tên tab theo từng request.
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

// Chống trùng theo TÊN đã chuẩn hoá (bỏ dấu, thường hoá), TRONG PHẠM VI 1 ĐỀ.
async function studentExists(examId, fullName) {
  const exam = getExam(examId);
  const key = normName(fullName);
  if (!exam || !key) return false;
  if (SHEETS_URL) {
    const r = await sheetsCall({ action: 'check', student_id: key, sheet: exam.sheetTab });
    return !!r.exists;
  }
  return readData().some(s => s.exam === examId && normName(s.full_name) === key);
}

// Trả về { ok: bool, duplicate?: bool }
async function saveSubmission(examId, record) {
  const exam = getExam(examId);
  if (SHEETS_URL) {
    return await sheetsCall({ action: 'submit', record, sheet: exam.sheetTab });
  }
  const submissions = readData();
  if (submissions.some(s => s.exam === examId && s.student_id === record.student_id)) {
    return { ok: false, duplicate: true };
  }
  submissions.push({ ...record, exam: examId });
  writeData(submissions);
  return { ok: true };
}

async function listSubmissions(examId) {
  const exam = getExam(examId);
  if (SHEETS_URL) {
    const r = await sheetsCall({ action: 'list', sheet: exam.sheetTab });
    return r.rows || [];
  }
  return readData()
    .filter(s => s.exam === examId)
    .map(({ answers: _a, ...rest }) => rest);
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

// ── Chấm điểm 1 bài theo đáp án của đề (Phần I/II/III) ──
function gradeExam(exam, answers) {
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
    const correct = exam.P1[q];
    const isCorrect = student === correct;
    if (isCorrect) correct_count++;
    detail.push({ label: `Phần I · Câu ${q}`, student: student || '(bỏ trống)', correct, isCorrect });
  }

  // Phần II — 4 câu Đúng/Sai, đúng khi CẢ 4 ý đều đúng
  for (let q = 1; q <= 4; q++) {
    const key = exam.P2[q];
    const sub = p2[q] || {};
    let allRight = true;
    ['a','b','c','d'].forEach(k => {
      if ((sub[k] || '').toUpperCase() !== key[k]) allRight = false;
    });
    if (allRight) correct_count++;
    const studentStr = ['a','b','c','d'].map(k => `${k}) ${DS((sub[k] || '').toUpperCase())}`).join('  ');
    const correctStr = ['a','b','c','d'].map(k => `${k}) ${DS(key[k])}`).join('  ');
    detail.push({ label: `Phần II · Câu ${q}`, student: studentStr, correct: correctStr, isCorrect: allRight });
  }

  // Phần III — câu chọn (nếu có trong P3choice) hoặc trả lời ngắn (số)
  for (let q = 1; q <= 6; q++) {
    let isCorrect, studentDisp;
    if (exam.P3choice[q]) {
      const student = (p3[q] || '').toUpperCase();
      isCorrect = student === exam.P3choice[q];
      studentDisp = student || '(bỏ trống)';
    } else {
      const raw = p3[q] || '';
      const norm = normShort(raw);
      const accept = (exam.P3accept[q] || []).map(normShort);
      isCorrect = norm !== '' && accept.includes(norm);
      studentDisp = raw.trim() || '(bỏ trống)';
    }
    if (isCorrect) correct_count++;
    detail.push({ label: `Phần III · Câu ${q}`, student: studentDisp, correct: exam.P3[q], isCorrect });
  }

  const score = parseFloat(((correct_count / total) * 10).toFixed(2));
  return { score, correct_count, total, detail };
}

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Danh sách đề cho màn hình chọn đề
app.get('/api/exams', (req, res) => {
  res.json(Object.entries(EXAMS).map(([id, e]) => ({ id, title: e.title, subtitle: e.subtitle })));
});

// Public: exam window status (for students) — dùng chung cho mọi đề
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

// Check if student already submitted a given exam (theo tên chuẩn hoá, theo từng đề)
app.get('/api/check', async (req, res) => {
  const examId = req.query.exam;
  if (!getExam(examId)) return res.status(400).json({ error: 'Đề không hợp lệ.' });
  try {
    const exists = await studentExists(examId, req.query.name || '');
    res.json({ exists });
  } catch (e) {
    console.error('check error:', e.message);
    res.status(502).json({ error: 'Không kết nối được kho dữ liệu (Google Sheet). Vui lòng thử lại.' });
  }
});

// Submit exam
app.post('/api/submit', async (req, res) => {
  const { exam: examId, full_name, answers } = req.body;
  const exam = getExam(examId);

  if (!exam) return res.status(400).json({ error: 'Đề không hợp lệ.' });
  if (!full_name || !full_name.trim() || !answers) {
    return res.status(400).json({ error: 'Thiếu thông tin bắt buộc.' });
  }

  // Reject submissions before the exam window opens
  const win = examWindowStatus();
  if (!win.open && win.reason === 'before') {
    return res.status(403).json({ error: 'Chưa đến giờ làm bài.' });
  }

  const graded = gradeExam(exam, answers);

  const record = {
    id: Date.now(),
    student_id: normName(full_name), // khoá chống trùng = tên đã bỏ dấu/thường hoá
    full_name: full_name.trim(),
    answers,
    score: graded.score,
    correct_count: graded.correct_count,
    submitted_at: new Date().toISOString()
  };

  try {
    const result = await saveSubmission(examId, record);
    if (!result.ok && result.duplicate) {
      return res.status(409).json({ error: 'Tên này đã nộp bài đề này. Mỗi thí sinh chỉ được làm mỗi đề một lần.' });
    }
    if (!result.ok) {
      throw new Error('save failed');
    }
  } catch (e) {
    console.error('submit error:', e.message);
    return res.status(502).json({ error: 'Không lưu được kết quả vào Google Sheet. Vui lòng thử nộp lại.' });
  }

  res.json({ score: graded.score, correct_count: graded.correct_count, total: graded.total, detail: graded.detail });
});

// Admin: view all results of an exam
app.get('/api/results', async (req, res) => {
  const token = req.headers['x-admin-token'];
  if (process.env.ADMIN_TOKEN && token !== process.env.ADMIN_TOKEN) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const examId = req.query.exam;
  if (!getExam(examId)) return res.status(400).json({ error: 'Đề không hợp lệ.' });
  try {
    const rows = await listSubmissions(examId);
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
