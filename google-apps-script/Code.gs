/**
 * GOOGLE APPS SCRIPT — Kho lưu kết quả thi cho exam-app
 * =====================================================
 *
 * CÁCH CÀI ĐẶT (làm 1 lần, ~5 phút):
 *
 * 1. Mở file Google Sheet bạn muốn dùng để lưu kết quả (file "Kiên").
 * 2. Menu: Tiện ích mở rộng (Extensions) → Apps Script.
 * 3. Xóa hết code mẫu, DÁN TOÀN BỘ file này vào.
 * 4. Sửa biến SECRET bên dưới thành một chuỗi bí mật của riêng bạn
 *    (chuỗi này phải TRÙNG với biến môi trường SHEETS_SECRET của server).
 * 5. Bấm "Triển khai" (Deploy) → "Bản triển khai mới" (New deployment).
 *    - Loại (Select type): "Ứng dụng web" (Web app)
 *    - Thực thi với tư cách (Execute as): "Tôi" (Me)
 *    - Người có quyền truy cập (Who has access): "Bất kỳ ai" (Anyone)
 *    - Bấm Deploy → cấp quyền (Authorize) cho tài khoản của bạn.
 * 6. Copy "URL ứng dụng web" (kết thúc bằng /exec).
 *    → Đặt vào biến môi trường SHEETS_WEBAPP_URL của server.
 *
 * Mỗi lần sửa code phải bấm Deploy → "Quản lý bản triển khai" → chỉnh sửa
 * (icon bút chì) → Phiên bản: "Mới" → Deploy, để URL cũ nhận code mới.
 */

// ⚠️ ĐỔI chuỗi này, và đặt y hệt vào SHEETS_SECRET của server.
const SECRET = 'doi-chuoi-bi-mat-nay';

// Tên tab (sheet con) chứa kết quả. Tự tạo nếu chưa có.
// Đề 01 (Tập hợp) lưu vào tab riêng để không lẫn với các đề khác.
const SHEET_NAME = 'KetQua_TapHop_De01';

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000); // tránh 2 sinh viên nộp cùng lúc bị trùng/đua
  try {
    const body = JSON.parse(e.postData.contents);

    if (body.secret !== SECRET) {
      return json({ error: 'Unauthorized' });
    }

    // Mỗi đề lưu vào 1 tab riêng: server gửi kèm body.sheet. Thiếu thì dùng mặc định.
    const sheet = getSheet_(body.sheet || SHEET_NAME);

    if (body.action === 'check') {
      return json({ exists: studentExists_(sheet, body.student_id) });
    }

    if (body.action === 'submit') {
      const r = body.record || {};
      if (studentExists_(sheet, r.student_id)) {
        return json({ ok: false, duplicate: true });
      }
      sheet.appendRow([
        r.submitted_at || new Date().toISOString(),
        r.student_id || '',
        r.full_name || '',
        r.class_code || '',
        (r.score !== undefined && r.score !== null) ? r.score : '',
        (r.correct_count !== undefined && r.correct_count !== null) ? r.correct_count : '',
        JSON.stringify(r.answers || {})
      ]);
      return json({ ok: true });
    }

    if (body.action === 'list') {
      return json({ rows: listRows_(sheet) });
    }

    return json({ error: 'Unknown action' });
  } catch (err) {
    return json({ error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function getSheet_(name) {
  const sheetName = name || SHEET_NAME;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.appendRow(['Thời gian nộp', 'MSSV', 'Họ tên', 'Lớp', 'Điểm', 'Số câu đúng', 'Đáp án (JSON)']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// Cột B (index 2) = MSSV
function studentExists_(sheet, sid) {
  if (!sid) return false;
  const last = sheet.getLastRow();
  if (last < 2) return false;
  const ids = sheet.getRange(2, 2, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(sid)) return true;
  }
  return false;
}

function listRows_(sheet) {
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const values = sheet.getRange(2, 1, last - 1, 6).getValues();
  return values.map(function (row) {
    return {
      submitted_at: row[0],
      student_id: row[1],
      full_name: row[2],
      class_code: row[3],
      score: row[4],
      correct_count: row[5]
    };
  });
}

function json(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
