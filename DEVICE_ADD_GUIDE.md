# 📱 Hướng dẫn: Thêm Thiết Bị IoT Mới cho Từng Zone

## 🎯 Tổng Quan

Bạn đã hoàn thành một hệ thống quản lý thiết bị IoT toàn diện với:

### ✅ Backend (Node.js/Express)
- **Controller mới**: `deviceConfigController.js` - Quản lý cấu hình chi tiết device
- **Routes mới**: `deviceConfigRoutes.js` - 7 endpoint cho sensor và control configuration
- **Server update**: `server.js` - Đã thêm routes mới vào API

### ✅ Frontend (React/TypeScript)
- **Component mới**: `AddDeviceDialog.tsx` - Dialog 2-bước với cấu hình đầy đủ
- **Screen update**: `Devices.tsx` - Đã cập nhật để sử dụng component mới

---

## 🚀 Các Tính Năng Mới

### 1️⃣ **Cho Sensor Device** 🔬

```
Bước 1: Thông tin cơ bản
├─ Chọn Khu vực
├─ Chọn Loại thiết bị (sensor)
├─ Nhập tên thiết bị
└─ Nhập Serial Number (tùy chọn)

Bước 2: Cấu hình Chi tiết
├─ Tab "Cấu hình Channel"
│  └─ Ánh xạ mỗi metric tới channel V1-V20 (OhStem)
└─ Tab "Chu kỳ đọc"
   └─ Đặt read_interval_sec (1-3600 giây, mặc định 30s)
```

**Ví dụ**: Sensor nhiệt độ + độ ẩm trên OhStem V1
```
- Metric: Nhiệt độ → Channel V1
- Metric: Độ ẩm → Channel V2
- Read Interval: 15 giây
```

### 2️⃣ **Cho Control Device** 🎛️

```
Bước 1: Thông tin cơ bản
├─ Chọn Khu vực
├─ Chọn Loại thiết bị (control)
├─ Nhập tên thiết bị
└─ Nhập Serial Number (tùy chọn)

Bước 2: Cấu hình Chi tiết
├─ Control Channel (mặc định: 1)
├─ Tham số JSON (tùy chọn)
└─ Danh sách lệnh có sẵn (hiển thị)
```

**Ví dụ**: Máy bơm điều khiển
```
- Control Channel: 2
- Control Params: {"mode": "auto", "power": "high"}
```

---

## 📚 API Endpoints

### Sensor Configuration
```
GET    /api/device-config/devices/:deviceId/sensor-config
       ↳ Lấy cấu hình đọc (read_interval) + danh sách channels

PATCH  /api/device-config/devices/:deviceId/sensor-config/read-interval
       ↳ Cập nhật chu kỳ đọc (1-3600 giây)

GET    /api/device-config/devices/:deviceId/available-channels
       ↳ Danh sách channel chưa được ánh xạ

POST   /api/device-config/devices/:deviceId/channel-assignments
       ↳ Tạo ánh xạ channel ↔ metric
       {
         "channel_number": 1,
         "sensor_metric_id": 123
       }

DELETE /api/device-config/devices/:deviceId/channel-assignments/:channelNumber
       ↳ Xóa ánh xạ channel
```

### Control Configuration
```
GET    /api/device-config/devices/:deviceId/control-config
       ↳ Lấy cấu hình điều khiển

PATCH  /api/device-config/devices/:deviceId/control-config
       ↳ Cập nhật channel + params
       {
         "control_channel": "1",
         "control_params": {"key": "value"}
       }
```

---

## 🔧 Cách Sử Dụng (Frontend)

### 1. Người dùng nhấp "Thêm Thiết Bị"
```
Dialog AddDeviceDialog mở lên
```

### 2. Điền Thông Tin Cơ Bản (Bước 1)
```typescript
// User fills:
- Khu vực: "Khu A"
- Loại thiết bị: "OhStem V1" (category: sensor)
- Tên: "OhStem V1 - Sensor Suite"
- Serial: "ADF-2024-001"
```

### 3. Cấu Hình Chi Tiết (Bước 2)
```typescript
// Nếu SENSOR:
- Chọn Tab "Cấu hình Channel"
  - Assign "Nhiệt độ" → V1
  - Assign "Độ ẩm" → V2
  - Assign "Ánh sáng" → V3
- Chọn Tab "Chu kỳ đọc"
  - Set read_interval_sec: 15

// Nếu CONTROL:
- Control Channel: 2
- Control Params: {}
```

### 4. Nhấp "Thêm Thiết Bị"
```
Flow tự động:
1. Tạo device cơ bản
2. Tạo sensor_device hoặc control_device
3. Nếu sensor: 
   - Cập nhật read_interval
   - Tạo channel_assignments cho mỗi metric
4. Nếu control:
   - Cập nhật control channel + params
5. ✅ Thiết bị sẵn sàng sử dụng!
```

---

## 📊 Database Schema Liên Quan

### Những bảng chính được sử dụng:

```sql
-- Thiết bị cơ bản
device
├─ device_id (PK)
├─ zone_id (FK → zone)
├─ device_type_id (FK → device_type)
├─ name
├─ serial_number
└─ connection_status

-- Thiết bị cảm biến
sensor_device
├─ device_id (PK, FK → device)
└─ read_interval_sec ⭐ (được cập nhật từ form)

-- Thiết bị điều khiển
control_device
├─ device_id (PK, FK → device)
├─ control_channel ⭐ (được cập nhật từ form)
└─ control_params ⭐ (được cập nhật từ form)

-- Ánh xạ channel (OhStem V1-V20)
channel_assignment ⭐
├─ assignment_id (PK)
├─ device_id (FK → device)
├─ sensor_metric_id (FK → sensor_metric)
└─ channel_number (1-20)

-- Thông số đo lường
sensor_metric
├─ sensor_metric_id (PK)
├─ device_type_id (FK → device_type)
├─ metric_key
├─ display_name
├─ unit
├─ min_value
└─ max_value
```

---

## 🧪 Testing

### Test Case 1: Thêm Sensor Device
```
1. Nhấp "Thêm Thiết Bị"
2. Chọn Zone: "Khu A"
3. Chọn Device Type: "OhStem V1" (sensor)
4. Nhập Name: "Sensor A"
5. Nhấp "Tiếp tục →"
6. Assign channels:
   - Nhiệt độ → V1
   - Độ ẩm → V2
7. Set read_interval: 30
8. Nhấp "Thêm Thiết Bị"
✅ Device được tạo với 2 channel assignments
```

### Test Case 2: Thêm Control Device
```
1. Nhấp "Thêm Thiết Bị"
2. Chọn Zone: "Khu B"
3. Chọn Device Type: "Máy bơm" (control)
4. Nhập Name: "Máy bơm A"
5. Nhấp "Tiếp tục →"
6. Control Channel: 1
7. Control Params: {"auto_mode": true}
8. Nhấp "Thêm Thiết Bị"
✅ Control device được tạo
```

---

## 🐛 Troubleshooting

### Error: "Channel assignment not created"
**Nguyên nhân**: Server chưa được restart
```bash
# Giải pháp:
cd /path/to/backend
npm restart
# hoặc
node server.js
```

### Error: "Sensor metric not found"
**Nguyên nhân**: Device type không có metrics
```bash
# Kiểm tra:
- Vào DeviceTypes screen
- Chọn device type đó
- Nhấp "Cấu hình"
- Thêm ít nhất 1 sensor metric
```

### Channels không hiển thị
**Nguyên nhân**: Fetch sensor-metrics bị fail
```bash
# Kiểm tra:
1. Browser DevTools → Network tab
2. Kiếm request `sensor-metrics?device_type_id=...`
3. Nếu 404: Device type không có metrics
4. Nếu 500: Server error, kiểm tra console
```

---

## 🎓 Quy Trình Hoàn Chỉnh

### Bước 1: Thiết lập Device Types (Admin)
```
DeviceTypes Screen → Thêm loại mới
- Tên: "OhStem V1"
- Category: "sensor"
- Thêm metrics:
  - Nhiệt độ (°C)
  - Độ ẩm (%)
  - Ánh sáng (lux)
```

### Bước 2: Tạo Zones
```
Zones Screen → Thêm khu vực
- Tên: "Khu A - Trồng rau"
- Plant type: "Rau sạch"
```

### Bước 3: Thêm Devices
```
Devices Screen → Thêm thiết bị
- Chọn Zone (Khu A)
- Chọn Device Type (OhStem V1)
- Cấu hình channels
- ✅ Sẵn sàng!
```

### Bước 4: Thiết lập Thresholds & Alerts
```
Thresholds Screen → Thêm quy tắc cảnh báo
- Chọn device/metric
- Đặt ngưỡng (VD: nhiệt độ > 35°C)
- Chọn action (email, SMS, ...)
```

---

## 📈 Lợi Ích

✅ **Chi tiết hơn**: Cấu hình channel-level thay vì chỉ device-level
✅ **Linh hoạt hơn**: Thay đổi read_interval mà không cần restart device
✅ **Dễ sử dụng**: UI step-by-step, hướng dẫn rõ ràng
✅ **Scalable**: Hỗ trợ tới 20 channel (OhStem), dễ mở rộng
✅ **Phù hợp DB**: Sử dụng đầy đủ schema `channel_assignment`

---

## 📞 Support

Nếu gặp vấn đề:
1. Kiểm tra console của React DevTools
2. Kiểm tra Network tab xem API response
3. Kiểm tra backend logs
4. Đọc lại phần "Troubleshooting" ở trên

---

**Phiên bản**: v1.0
**Cập nhật**: 2024
**Status**: ✅ Sẵn sàng sử dụng
