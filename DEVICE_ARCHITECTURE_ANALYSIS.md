# 📊 Device Management Architecture - Chi tiết phân tích

## I. CẤP TRÚC DATABASE

### 1. Các bảng chính

```
┌─────────────────┐
│     device      │ (Bảng chính cho thiết bị)
├─────────────────┤
│ device_id (PK)  │
│ zone_id (FK)    │
│ device_type_id  │
│ name            │
│ serial_number   │
│ connection_status
│ is_active       │
│ last_seen_at    │
│ created_at      │
│ updated_at      │
└─────────────────┘
        │
        ├─→ [Một trong hai]
        │
    ┌───┴────────────────────────────┐
    │                                │
    ▼                                ▼
┌──────────────────┐         ┌─────────────────────┐
│  sensor_device   │         │  control_device     │
├──────────────────┤         ├─────────────────────┤
│ device_id (PK)   │         │ device_id (PK)      │
│ read_interval_sec│         │ control_channel     │
└──────────────────┘         │ control_params (JSON)
        │                    │ current_state       │
        │                    │ manual_override_until
        │                    └─────────────────────┘
        │
        ▼
┌──────────────────────┐
│ channel_assignment   │ (Ternary: sensor_device ↔ sensor_metric)
├──────────────────────┤
│ assignment_id (PK)   │
│ device_id (FK)       │
│ sensor_metric_id (FK)│
│ channel_name         │ (V1, V2, ..., V20)
│ is_active            │
│ created_at           │
└──────────────────────┘
        │
        ▼
┌──────────────────────┐
│  sensor_metric       │ (Metadata: điều gì được đo)
├──────────────────────┤
│ sensor_metric_id(PK) │
│ device_type_id       │
│ metric_key           │ (temp, humidity, soil_moisture)
│ display_name         │
│ unit                 │ (°C, %, ppm)
│ min_value / max_value│
└──────────────────────┘
```

### 2. Ví dụ dữ liệu thực tế

**Scenario:** Thiết bị OhStem V1 (multi-channel sensor)

```
device (device_id=10):
  - name: "OhStem V1 - Khu A"
  - device_type_id: 5 (OhStem)
  - zone_id: 2
  
sensor_device (device_id=10):
  - read_interval_sec: 30

sensor_metric (device_type_id=5):
  - 3 sensors đo được: [Temperature, Humidity, Soil Moisture]
  
channel_assignment:
  - device_id=10 + sensor_metric_id=15 → channel_name="V1"
  - device_id=10 + sensor_metric_id=16 → channel_name="V2"
  - device_id=10 + sensor_metric_id=17 → channel_name="V3"

sensor_data (daily entries):
  2024-06-06 10:00: device_id=10, sensor_metric_id=15, value=28.5
  2024-06-06 10:00: device_id=10, sensor_metric_id=16, value=65.2
  2024-06-06 10:00: device_id=10, sensor_metric_id=17, value=45.8
```

---

## II. BACKEND LOGIC (deviceController.js)

### A. CREATE DEVICE

```javascript
// Endpoint: POST /api/devices
// Required fields: zone_id, device_type_id, name
// Optional: serial_number

Input Validation:
├─ zone_id: Check zone exists
├─ device_type_id: Check device_type exists
└─ name: Required

Database Operations (Transaction):
├─ INSERT device
├─ Check device_type.category:
│  ├─ If 'sensor': INSERT sensor_device (read_interval_sec=30)
│  └─ If 'control': INSERT control_device (channel='1', state='off')
└─ UPDATE zone.number_of_device++

Return:
└─ device_id (mới tạo)
```

**⚠️ Hardcoded Values (Limitation):**
- Control channel luôn = '1' (không configurable)
- Control state luôn = 'off' (không configurable)
- Sensor read_interval luôn = 30 giây (không configurable)

### B. UPDATE DEVICE

```javascript
// Endpoint: PUT /api/devices/{deviceId}
// Updatable fields: name, serial_number, connection_status

⚠️ CẤM cập nhật:
  ✗ device_type_id (không thể đổi loại thiết bị)
  ✗ zone_id (không thể chuyển khu vực)
  ✗ read_interval_sec (sensor settings)
  ✗ control_channel, control_params (control settings)
```

### C. DELETE DEVICE

```javascript
// Endpoint: DELETE /api/devices/{deviceId}
// Requires: admin role

Cascade Delete:
├─ DELETE device
├─ CASCADE → DELETE sensor_device/control_device
├─ CASCADE → DELETE channel_assignment
├─ CASCADE → DELETE sensor_data (via FK)
└─ UPDATE zone.number_of_device--
```

---

## III. FRONTEND FORM (Devices.tsx)

### Hiện tại chỉ hỗ trợ:

```
┌─────────────────────────────┐
│   Add Device Form           │
├─────────────────────────────┤
│                             │
│  [Khu vực] ▼                │ Required
│  
│  [Loại thiết bị] ▼          │ Required
│      ↓
│  Dynamic Info (Read-only):
│  • Sensor mode:
│    - Đo được: Temperature, Humidity, ...
│  • Control mode:
│    - Lệnh: ON, OFF, ...
│
│  [Tên thiết bị] ________    │ Required
│
│  [Số seri] ____________     │ Optional
│                             │
│  [Hủy] [Thêm thiết bị]      │
└─────────────────────────────┘
```

---

## IV. HIỆN TRẠNG - GẬP HẠNG CHỈ RA

| # | Tính năng | Database Support | Backend API | Frontend UI | Ghi chú |
|---|----------|-----------------|------------|-----------|---------|
| 1 | Create device | ✅ | ✅ | ✅ | Chỉ có 4 field |
| 2 | Update device | ✅ | ✅ (partial) | ❌ | Chỉ 3 field: name, serial, status |
| 3 | Delete device | ✅ | ✅ | ✅ | Cascade delete OK |
| 4 | **Channel assignment** | ✅ | ❌ | ❌ | **DB hỗ trợ, nhưng chưa expose** |
| 5 | **Configure read_interval** | ✅ | ❌ | ❌ | Hardcoded 30s |
| 6 | **Configure control_channel** | ✅ | ❌ | ❌ | Hardcoded '1' |
| 7 | **Configure control_params** | ✅ (JSON) | ❌ | ❌ | Unused |
| 8 | **Manual override** | ✅ | ❌ | ❌ | `manual_override_until` unused |
| 9 | Zone reassignment | ✅ (FK exists) | ❌ | ❌ | Không thể thay đổi sau tạo |
| 10 | Device reconfiguration | ✅ | ❌ | ❌ | Không thể đổi device_type |

---

## V. FLOW HIỆN TẠI

### Flow 1: Tạo Device Sensor

```
User selects:
  Khu vực: "Khu A"
  Loại thiết bị: "OhStem V1" (category=sensor)
  Tên: "Cảm biến A1"
  Số seri: "SN-001"
      ↓
[Frontend] POST /api/devices
  {
    zone_id: 2,
    device_type_id: 5,
    name: "Cảm biến A1",
    serial_number: "SN-001"
  }
      ↓
[Backend] createDevice():
  1. Validate zone_id=2 ✓
  2. Validate device_type_id=5 (category='sensor') ✓
  3. BEGIN TRANSACTION
  4. INSERT device (zone_id=2, device_type_id=5, name=..., status='offline')
     → device_id = 10
  5. device_type.category=='sensor' → INSERT sensor_device(device_id=10, read_interval_sec=30)
  6. UPDATE zone SET number_of_device=number_of_device+1
  7. COMMIT
      ↓
[Frontend] Success: device_id=10
      ↓
[Display] Device card shows:
  - Name: "Cảm biến A1"
  - Status: offline
  - Metrics: Temperature (°C), Humidity (%), Soil Moisture (%)
  ✓ User sees metrics but CAN'T configure which channel maps to which metric
```

### Flow 2: Xem danh sách Device

```
[Frontend] GET /api/devices
      ↓
[Backend]:
  - Permission check (admin/operator/viewer)
  - SELECT device JOIN device_type, zone
  - SELECT all sensor_metrics
  - SELECT all device_type_commands
  - Map metrics/commands to each device
      ↓
[Frontend] Render device cards
  - Each card shows related metrics/commands (read-only)
```

---

## VI. PROBLEMS & RECOMMENDATIONS

### 🔴 Problem 1: Channel Assignment Not Exposed

**Current:** Backend hardcodes channel assignment. User can't select which physical port (V1, V2, etc.) each sensor connects to.

**Database supports:** `channel_assignment` table (ternary relationship)

**Recommendation:**
```
Add POST /api/devices/{deviceId}/channel-assignments
{
  sensor_metric_id: 15,
  channel_name: "V1"
}

Add to UI:
┌─────────────────────────┐
│ Device Config Modal      │
├─────────────────────────┤
│ Channel Assignments:     │
│                          │
│ Temperature → [V1] ▼    │
│ Humidity    → [V2] ▼    │
│ Soil Moist  → [V3] ▼    │
│                          │
│ [Save] [Cancel]          │
└─────────────────────────┘
```

---

### 🔴 Problem 2: Sensor Configuration is Hardcoded

**Current:** read_interval_sec always 30 seconds

**Recommendation:**
```
Add field to sensor_device form:
[Read Interval (sec)] __ [10-3600]

Or create device configuration screen:
- Per-device sensor settings
- Global device type settings (inheritance model)
```

---

### 🔴 Problem 3: Control Device Not Configurable

**Current:** control_device created with channel='1', state='off', empty control_params

**Database supports:**
- `control_channel`: Multiple channels per device
- `control_params`: JSON config (e.g., PWM intensity, fade time)
- `manual_override_until`: Scheduler for manual overrides

**Recommendation:**
```
Add control device configuration UI:
- Select control_channel (1-8 depending on device type)
- Configure control_params as JSON/form
- Set manual override schedule

Example:
┌─────────────────────────────────┐
│ Control Device Configuration    │
├─────────────────────────────────┤
│ Control Channel: [1] ▼          │
│                                 │
│ Control Params:                 │
│ [Intensity] ____ [0-255]        │
│ [Fade Time] ____ [0-5000ms]     │
│                                 │
│ Manual Override:                │
│ [□] Enable Override             │
│    Until: [2024-06-06 18:00] ▼  │
│                                 │
│ [Save] [Cancel]                 │
└─────────────────────────────────┘
```

---

### 🔴 Problem 4: Device Type Cannot Be Changed

**Current:** Once created, device_type_id is permanent

**Recommendation:**
```
Option A: Allow device_type change (with validation)
- Delete old sensor_device/control_device
- Create new ones for new type

Option B: Create device reconfiguration wizard
- Backup current configuration
- Support rollback if new type incompatible

API: PATCH /api/devices/{deviceId}
{
  device_type_id: 8  // Change from type 5 to type 8
}
```

---

### 🔴 Problem 5: Zone Reassignment Not Supported

**Current:** zone_id is fixed at creation

**Recommendation:**
```
Add zone reassignment endpoint:
PATCH /api/devices/{deviceId}
{
  zone_id: 3  // Move from zone 2 to zone 3
}

Update UI:
- Add "Move to Zone" option in device card actions
- Confirm with user
```

---

### 🟡 Problem 6: Device Bulk Operations Missing

**Recommendation:**
```
Add bulk operations:
1. Bulk create from CSV
   - Template: zone_id, device_type_id, name, serial_number
   - Async job, email when complete

2. Bulk update channel assignments
   - Select multiple devices
   - Assign channels in batch

3. Bulk delete devices
   - Select multiple devices
   - Cascade delete with confirmation

4. Export devices to CSV
   - For backup / data analysis
```

---

## VII. PROPOSED ENHANCEMENTS

### Phase 1: Core Configuration (🔥 HIGH PRIORITY)

```
1. Channel Assignment UI
   - Endpoint: POST /api/channel-assignments
   - UI: Device detail modal with channel selector
   
2. Sensor Configuration
   - Endpoint: PATCH /api/devices/{id}/sensor-config
   - UI: Form with read_interval_sec
   
3. Control Configuration
   - Endpoint: PATCH /api/devices/{id}/control-config
   - UI: Form with channel + control_params
```

### Phase 2: Advanced Operations (MEDIUM PRIORITY)

```
4. Device Reconfiguration
   - Endpoint: PATCH /api/devices/{id} (support device_type_id change)
   - UI: Reconfiguration wizard
   
5. Zone Reassignment
   - Endpoint: PATCH /api/devices/{id} (support zone_id change)
   - UI: Move to zone dialog
```

### Phase 3: Bulk & Import (NICE-TO-HAVE)

```
6. Bulk operations
   - CSV import/export
   - Batch channel assignment
   - Batch device update
   
7. Device discovery
   - Auto-detect from gateway
   - API: POST /api/devices/discover
```

---

## VIII. IMPLEMENTATION CHECKLIST

- [ ] Phase 1.1: Channel Assignment API
- [ ] Phase 1.2: Channel Assignment UI
- [ ] Phase 1.3: Sensor Configuration API
- [ ] Phase 1.4: Sensor Configuration UI
- [ ] Phase 1.5: Control Configuration API
- [ ] Phase 1.6: Control Configuration UI
- [ ] Phase 2.1: Device Reconfiguration API
- [ ] Phase 2.2: Device Reconfiguration UI
- [ ] Phase 2.3: Zone Reassignment API/UI
- [ ] Phase 3.1: Bulk operations
- [ ] Testing & documentation

---

## IX. Database Queries Reference

### Get device with all configuration:

```sql
SELECT 
  d.*,
  dt.name as device_type_name,
  dt.category,
  z.name as zone_name,
  sd.read_interval_sec,
  cd.control_channel,
  cd.control_params,
  cd.current_state
FROM device d
LEFT JOIN device_type dt ON d.device_type_id = dt.device_type_id
LEFT JOIN zone z ON d.zone_id = z.zone_id
LEFT JOIN sensor_device sd ON d.device_id = sd.device_id
LEFT JOIN control_device cd ON d.device_id = cd.device_id
WHERE d.device_id = ?;
```

### Get channel assignments for sensor device:

```sql
SELECT 
  ca.*,
  sm.display_name,
  sm.unit,
  sm.metric_key
FROM channel_assignment ca
JOIN sensor_metric sm ON ca.sensor_metric_id = sm.sensor_metric_id
WHERE ca.device_id = ?
ORDER BY ca.channel_name;
```

### Get sensor data for device:

```sql
SELECT 
  sd.*,
  sm.display_name,
  ca.channel_name
FROM sensor_data sd
JOIN sensor_metric sm ON sd.sensor_metric_id = sm.sensor_metric_id
LEFT JOIN channel_assignment ca ON sd.assignment_id = ca.assignment_id
WHERE sd.device_id = ?
ORDER BY sd.recorded_at DESC
LIMIT 1000;
```

