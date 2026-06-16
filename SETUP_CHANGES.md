# 🔧 THAY ĐỔI & SETUP - Thêm Thiết Bị IoT

## 📋 Danh Sách Thay Đổi

### Backend (Node.js)

| File | Loại | Chi tiết |
|------|------|---------|
| `backend/controllers/deviceConfigController.js` | ✨ NEW | Controller quản lý cấu hình device (sensor/control) |
| `backend/routes/deviceConfigRoutes.js` | ✨ NEW | 7 API endpoints cho config |
| `backend/server.js` | 📝 UPDATE | Thêm import & route cho device config |

### Frontend (React/TypeScript)

| File | Loại | Chi tiết |
|------|------|---------|
| `src/app/components/AddDeviceDialog.tsx` | ✨ NEW | Component dialog 2-step cho thêm device |
| `src/app/screens/Devices.tsx` | 📝 UPDATE | Thay old dialog bằng AddDeviceDialog |

### Documentation

| File | Loại | Chi tiết |
|------|------|---------|
| `DEVICE_ADD_GUIDE.md` | ✨ NEW | Hướng dẫn sử dụng chi tiết |
| `SETUP_CHANGES.md` | ✨ NEW | File này |

---

## 🚀 Quick Setup

### 1. Backend - Không cần thay đổi gì
Các file đã được tạo/cập nhật tự động:
```bash
cd backend
npm install  # Nếu cần
npm start    # Server sẽ chạy trên port 5001
```

**Kiểm tra**: Mở browser → `http://localhost:5001/api/device-config/devices/1/available-channels`
Nếu có response: ✅ API hoạt động

### 2. Frontend - Không cần thay đổi gì
```bash
cd .
npm install  # Nếu cần
npm run dev  # Vite dev server trên port 5173
```

**Kiểm tra**: 
- Mở DevTypes screen → Thêm loại thiết bị
- Mở Devices screen → Thêm thiết bị
- Nhấp "Thêm thiết bị" → Dialog mới xuất hiện ✅

---

## 🎯 Các Tính Năng Được Thêm

### 🔴 Phần Sensor Device
```
✅ Cấu hình read_interval (1-3600s)
✅ Ánh xạ metric → channel (V1-V20)
✅ Quản lý channel assignments
✅ Hiển thị available channels
```

### 🟢 Phần Control Device
```
✅ Cấu hình control_channel
✅ Cấu hình control_params (JSON)
✅ Hiển thị danh sách lệnh
```

---

## 📝 API Endpoints Mới

### Sensor Management
```
GET    /api/device-config/devices/:deviceId/sensor-config
PATCH  /api/device-config/devices/:deviceId/sensor-config/read-interval
GET    /api/device-config/devices/:deviceId/available-channels
POST   /api/device-config/devices/:deviceId/channel-assignments
DELETE /api/device-config/devices/:deviceId/channel-assignments/:channelNumber
```

### Control Management
```
GET    /api/device-config/devices/:deviceId/control-config
PATCH  /api/device-config/devices/:deviceId/control-config
```

---

## 🧪 Test Checklist

### Test Device Creation Flow
- [ ] Mở Devices screen
- [ ] Nhấp "Thêm thiết bị" 
- [ ] Dialog mở với 2 bước
- [ ] Bước 1: Nhập basic info
- [ ] Bước 2: Cấu hình chi tiết
- [ ] Nhấp "Thêm Thiết Bị"
- [ ] Device xuất hiện trong danh sách

### Test Sensor Device
- [ ] Tạo Device Type "Test Sensor" với 3 metrics
- [ ] Thêm thiết bị mới, chọn loại sensor
- [ ] Bước 2: Assign 2 trong 3 metrics tới channels
- [ ] Cập nhật read_interval thành 15s
- [ ] ✅ Device tạo thành công

### Test Control Device
- [ ] Tạo Device Type "Test Control"
- [ ] Thêm thiết bị mới, chọn loại control
- [ ] Bước 2: Đặt control_channel = 2
- [ ] Nhập control_params: `{"test": "value"}`
- [ ] ✅ Device tạo thành công

### Test API (Developer)
```bash
# 1. Tạo device (qua UI)
# Device ID: 1

# 2. Get sensor config
curl http://localhost:5001/api/device-config/devices/1/sensor-config \
  -H "Authorization: Bearer YOUR_TOKEN"

# 3. Update read interval
curl -X PATCH http://localhost:5001/api/device-config/devices/1/sensor-config/read-interval \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{"read_interval_sec": 15}'

# 4. Create channel assignment
curl -X POST http://localhost:5001/api/device-config/devices/1/channel-assignments \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{"channel_number": 1, "sensor_metric_id": 10}'
```

---

## ⚡ Performance Notes

### Database Queries Optimized
- Channel assignments fetched in single query
- Metrics attached efficiently
- No N+1 queries

### Frontend Optimization
- Dialog is lazy-loaded
- Tabs used for better UX (no page scroll)
- Concurrent device type operations

---

## 🔐 Security Notes

### Permissions Checked
- Device config respects zone_permission
- Only admins can create/delete devices
- Operators limited to assigned zones

### Validation
- Channel number: 1-20 only
- Read interval: 1-3600s
- Metric/device existence verified
- FK constraints enforced

---

## 🐛 Common Issues & Solutions

| Issue | Cause | Solution |
|-------|-------|----------|
| Channel assignments not saved | Server not restarted | `npm start` in backend |
| Metrics not showing in dialog | Device type has no metrics | Add metrics in DeviceTypes |
| "Available channels" always 1-20 | No assignments exist yet | Normal on new device |
| Control params validation error | Invalid JSON | Use valid JSON: `{}` or `{"key": "value"}` |

---

## 📚 File Structure

```
Smart-Farm-main/
├── backend/
│   ├── controllers/
│   │   ├── deviceController.js (existing)
│   │   └── deviceConfigController.js (✨ NEW)
│   ├── routes/
│   │   ├── deviceRoutes.js (existing)
│   │   └── deviceConfigRoutes.js (✨ NEW)
│   └── server.js (📝 UPDATED)
├── src/
│   └── app/
│       ├── components/
│       │   ├── AddDeviceDialog.tsx (✨ NEW)
│       │   └── ui/
│       │       ├── button.tsx
│       │       ├── card.tsx
│       │       ├── dialog.tsx
│       │       ├── input.tsx
│       │       ├── label.tsx
│       │       ├── select.tsx
│       │       ├── tabs.tsx (sử dụng)
│       │       └── ...
│       └── screens/
│           └── Devices.tsx (📝 UPDATED)
└── DEVICE_ADD_GUIDE.md (✨ NEW)
```

---

## 🎓 Next Steps

### Bước 1: Test toàn bộ flow
```bash
# Terminal 1 - Backend
cd backend && npm start

# Terminal 2 - Frontend
cd . && npm run dev
```

### Bước 2: Tạo test data
- DeviceTypes: OhStem V1 (sensor), Máy bơm (control)
- Metrics: Nhiệt độ, Độ ẩm, Ánh sáng
- Zones: Khu A, Khu B

### Bước 3: Test device creation
- Thêm sensor device: Assign channels, set interval
- Thêm control device: Set channel, params

### Bước 4: Verify database
```sql
SELECT * FROM device WHERE created_at > NOW() - INTERVAL 1 HOUR;
SELECT * FROM channel_assignment WHERE device_id = 1;
SELECT * FROM sensor_device WHERE device_id = 1;
```

---

## 📞 Questions?

Xem file `DEVICE_ADD_GUIDE.md` để có hướng dẫn chi tiết hơn.

---

**Last Updated**: June 2024
**Version**: 1.0
**Status**: ✅ Ready for Testing
