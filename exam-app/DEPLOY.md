# Hướng Dẫn Deploy

## 1. Chạy cục bộ với Docker Compose

> `Dockerfile` và `docker-compose.yml` nằm ở **thư mục gốc** (ngoài `exam-app/`).
> Chạy các lệnh dưới đây từ thư mục gốc đó.

```bash
# Build và khởi động
docker-compose up -d

# Xem log
docker-compose logs -f

# Dừng
docker-compose down
```

Truy cập: http://localhost:3000
Trang admin: http://localhost:3000/admin (mật khẩu: `changeme-secret-token`)

**Đổi mật khẩu admin** trong `docker-compose.yml`:
```yaml
- ADMIN_TOKEN=your-strong-password-here
```

---

## 2. Deploy miễn phí trên Render.com (khuyến nghị)

Render.com hỗ trợ tối đa 100 người dùng đồng thời trên gói Free, phù hợp cho bài thi nhỏ.

### Bước 1 — Đẩy code lên GitHub

```bash
git init
git add .
git commit -m "Initial exam app"
git remote add origin https://github.com/<your-username>/exam-app.git
git push -u origin main
```

### Bước 2 — Tạo Web Service trên Render (dùng Dockerfile)

> Render **không dùng** `docker-compose.yml` — nó chỉ build từ `Dockerfile`.
> Mọi cấu hình port/volume/biến môi trường khai báo trong compose phải đặt lại bằng giao diện Render như bên dưới.

1. Vào https://render.com → **New → Web Service**
2. Kết nối repo GitHub vừa tạo
3. Cài đặt:
   - **Language / Runtime**: **Docker**
   - **Dockerfile Path**: `./Dockerfile`
   - **Docker Build Context Directory**: `.` (thư mục gốc — vì `Dockerfile` copy theo đường dẫn `exam-app/...`)
   - Không cần Build Command / Start Command (đã nằm trong Dockerfile).
4. Thêm **Environment Variables**:
   - `ADMIN_TOKEN` = `your-strong-password`
   - `DATA_DIR` = `/app/data`
   - (Không cần đặt `PORT` — Render tự cấp, app đã đọc `process.env.PORT`.)

### Bước 3 — Thêm Persistent Disk (giữ dữ liệu khi restart)

1. Vào tab **Disks** của service → **Add Disk**
2. Cài đặt:
   - **Mount Path**: `/app/data` (trùng với `DATA_DIR` ở trên)
   - **Size**: 1 GB (miễn phí)

### Bước 4 — Deploy

Click **Create Web Service** → Render tự động build và deploy.

URL sẽ có dạng: `https://exam-app-xxxx.onrender.com`

> **Lưu ý**: Gói Free của Render sẽ tắt sau 15 phút không có request.  
> Sinh viên truy cập lần đầu có thể chờ ~30 giây để server khởi động lại.  
> Để tránh điều này, nâng lên gói Starter ($7/tháng) hoặc dùng UptimeRobot ping mỗi 10 phút.

---

## 3. Xem kết quả & đặt giờ làm bài

Truy cập `/admin` và nhập `ADMIN_TOKEN`.

Trang admin có:
- **Cấu hình khung giờ làm bài**: đặt thời gian mở (bắt đầu), thời gian đóng (kết thúc) và thời lượng làm bài (phút).
  - Ví dụ: mở 19:00 – đóng 22:00. Trước 19:00 sinh viên thấy màn hình đếm ngược "Bài thi chưa mở"; sau 22:00 thấy "Bài thi đã kết thúc".
  - Thời lượng làm bài là đồng hồ đếm ngược riêng cho mỗi sinh viên (tự rút ngắn nếu sát giờ đóng).
  - Để trống cả hai mốc giờ = sinh viên làm bài bất cứ lúc nào.
  - Giờ nhập theo **giờ địa phương của máy admin**, tự động đồng bộ cho sinh viên.
- Thống kê tổng hợp (điểm TB, tỷ lệ đạt, cao nhất/thấp nhất)
- Danh sách từng sinh viên với điểm và xếp loại
- Xuất file CSV

> Cấu hình giờ được lưu tại `data/config.json` (cùng volume với kết quả).

## 4. Backup dữ liệu

File kết quả được lưu tại `/app/data/submissions.json` (Docker) hoặc `/var/data/submissions.json` (Render).

```bash
# Lấy file từ Docker container
docker cp exam-app-exam-app-1:/app/data/submissions.json ./backup.json
```
