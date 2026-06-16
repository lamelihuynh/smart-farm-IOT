# 🔧 Technical Reference - Implementation Guide

## I. CHANNEL ASSIGNMENT (🔥 URGENT)

### Database Schema (Already Exists)

```sql
CREATE TABLE channel_assignment (
    assignment_id     INT             NOT NULL AUTO_INCREMENT,
    device_id         INT             NOT NULL,
    sensor_metric_id  INT             NOT NULL,
    channel_name      VARCHAR(5)      NOT NULL,
    is_active         TINYINT(1)      NOT NULL DEFAULT 1,
    created_at        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
 
    PRIMARY KEY (assignment_id),
    UNIQUE KEY uq_ca_channel (channel_name),
    UNIQUE KEY uq_ca_device_metric (device_id, sensor_metric_id),
 
    CONSTRAINT fk_ca_sensor_device FOREIGN KEY (device_id) REFERENCES sensor_device(device_id)
	ON UPDATE CASCADE ON DELETE RESTRICT,
    
    CONSTRAINT fk_ca_sensor_metric FOREIGN KEY (sensor_metric_id) REFERENCES sensor_metric(sensor_metric_id)
	ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### Backend API Implementation

#### Endpoint 1: Get Channel Assignments for Device

```javascript
// File: backend/controllers/channelAssignmentController.js

export const getChannelAssignments = async (req, res) => {
  const { deviceId } = req.params;
  
  try {
    const conn = await pool.getConnection();
    
    // Get device (must be sensor_device)
    const [device] = await conn.query(
      'SELECT * FROM sensor_device WHERE device_id = ?',
      [deviceId]
    );
    
    if (device.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Sensor device not found' });
    }
    
    // Get channel assignments with metric details
    const [assignments] = await conn.query(`
      SELECT 
        ca.assignment_id,
        ca.device_id,
        ca.sensor_metric_id,
        ca.channel_name,
        ca.is_active,
        sm.display_name,
        sm.unit,
        sm.metric_key
      FROM channel_assignment ca
      JOIN sensor_metric sm ON ca.sensor_metric_id = sm.sensor_metric_id
      WHERE ca.device_id = ?
      ORDER BY ca.channel_name
    `, [deviceId]);
    
    conn.release();
    res.status(200).json(assignments);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};
```

#### Endpoint 2: Create/Update Channel Assignments (Batch)

```javascript
// File: backend/controllers/channelAssignmentController.js

export const updateChannelAssignments = async (req, res) => {
  const { deviceId } = req.params;
  const { assignments } = req.body;
  
  // assignments = [
  //   { sensor_metric_id: 15, channel_name: "V1" },
  //   { sensor_metric_id: 16, channel_name: "V2" },
  //   { sensor_metric_id: 17, channel_name: "V3" }
  // ]
  
  if (!Array.isArray(assignments) || assignments.length === 0) {
    return res.status(400).json({ error: 'assignments must be a non-empty array' });
  }
  
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    
    // Verify sensor_device exists
    const [devices] = await conn.query(
      'SELECT * FROM sensor_device WHERE device_id = ?',
      [deviceId]
    );
    
    if (devices.length === 0) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ error: 'Sensor device not found' });
    }
    
    // Delete existing assignments for this device
    await conn.query(
      'DELETE FROM channel_assignment WHERE device_id = ?',
      [deviceId]
    );
    
    // Insert new assignments with validation
    for (const assignment of assignments) {
      const { sensor_metric_id, channel_name } = assignment;
      
      // Verify sensor_metric exists and belongs to same device_type
      const [metrics] = await conn.query(`
        SELECT sm.* FROM sensor_metric sm
        JOIN device d ON d.device_type_id = sm.device_type_id
        WHERE sm.sensor_metric_id = ? AND d.device_id = ?
      `, [sensor_metric_id, deviceId]);
      
      if (metrics.length === 0) {
        await conn.rollback();
        conn.release();
        return res.status(400).json({ 
          error: `Sensor metric ${sensor_metric_id} not compatible with this device` 
        });
      }
      
      // Check if channel_name is already used
      const [existingChannel] = await conn.query(
        'SELECT * FROM channel_assignment WHERE channel_name = ?',
        [channel_name]
      );
      
      if (existingChannel.length > 0) {
        await conn.rollback();
        conn.release();
        return res.status(400).json({ 
          error: `Channel ${channel_name} already assigned to another device` 
        });
      }
      
      // Insert assignment
      await conn.query(`
        INSERT INTO channel_assignment (device_id, sensor_metric_id, channel_name, is_active)
        VALUES (?, ?, ?, 1)
      `, [deviceId, sensor_metric_id, channel_name]);
    }
    
    await conn.commit();
    conn.release();
    
    res.status(201).json({ message: 'Channel assignments updated successfully' });
  } catch (error) {
    if (conn) await conn.rollback();
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};
```

#### Endpoint 3: Delete Single Channel Assignment

```javascript
// DELETE /api/channel-assignments/{assignmentId}

export const deleteChannelAssignment = async (req, res) => {
  const { assignmentId } = req.params;
  
  let conn;
  try {
    conn = await pool.getConnection();
    
    // Verify assignment exists
    const [assignments] = await conn.query(
      'SELECT * FROM channel_assignment WHERE assignment_id = ?',
      [assignmentId]
    );
    
    if (assignments.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Assignment not found' });
    }
    
    // Delete (RESTRICT will prevent if sensor_data references it)
    await conn.query(
      'DELETE FROM channel_assignment WHERE assignment_id = ?',
      [assignmentId]
    );
    
    conn.release();
    res.status(200).json({ message: 'Assignment deleted successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};
```

### Backend Routes

```javascript
// File: backend/routes/channelAssignmentRoutes.js

import express from 'express';
import { authMiddleware } from '../middleware/authMiddleware.js';
import {
  getChannelAssignments,
  updateChannelAssignments,
  deleteChannelAssignment,
} from '../controllers/channelAssignmentController.js';

const router = express.Router();

// GET /api/devices/{deviceId}/channel-assignments
router.get('/devices/:deviceId/channel-assignments', authMiddleware, getChannelAssignments);

// PUT /api/devices/{deviceId}/channel-assignments
router.put('/devices/:deviceId/channel-assignments', authMiddleware, updateChannelAssignments);

// DELETE /api/channel-assignments/{assignmentId}
router.delete('/channel-assignments/:assignmentId', authMiddleware, deleteChannelAssignment);

export default router;
```

### Frontend UI Component

```typescript
// File: src/app/components/ChannelAssignmentDialog.tsx

import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { Label } from './ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';

interface ChannelAssignment {
  assignment_id: number;
  sensor_metric_id: number;
  channel_name: string;
  display_name: string;
  unit: string;
}

interface SensorMetric {
  sensor_metric_id: number;
  display_name: string;
  unit: string;
  metric_key: string;
}

export default function ChannelAssignmentDialog({
  deviceId,
  isOpen,
  onClose,
  sensorMetrics,
  onSave,
}: {
  deviceId: number;
  isOpen: boolean;
  onClose: () => void;
  sensorMetrics: SensorMetric[];
  onSave: () => Promise<void>;
}) {
  const { token } = useAuth();
  const [assignments, setAssignments] = useState<ChannelAssignment[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Available channels (V1-V20)
  const availableChannels = Array.from({ length: 20 }, (_, i) => `V${i + 1}`);

  useEffect(() => {
    if (isOpen && deviceId) {
      fetchAssignments();
    }
  }, [isOpen, deviceId]);

  const fetchAssignments = async () => {
    try {
      setLoading(true);
      const res = await fetch(
        `http://localhost:5001/api/devices/${deviceId}/channel-assignments`,
        {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }
      );
      
      if (res.ok) {
        const data = await res.json();
        setAssignments(data);
      }
    } catch (error) {
      console.error('Error fetching assignments:', error);
      toast.error('Failed to load channel assignments');
    } finally {
      setLoading(false);
    }
  };

  const handleChannelChange = (metricId: number, newChannel: string) => {
    setAssignments(assignments.map(a => 
      a.sensor_metric_id === metricId 
        ? { ...a, channel_name: newChannel }
        : a
    ));
  };

  const handleSave = async () => {
    try {
      setSubmitting(true);
      
      const payload = assignments.map(a => ({
        sensor_metric_id: a.sensor_metric_id,
        channel_name: a.channel_name,
      }));
      
      const res = await fetch(
        `http://localhost:5001/api/devices/${deviceId}/channel-assignments`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          credentials: 'include',
          body: JSON.stringify({ assignments: payload }),
        }
      );
      
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || 'Failed to save assignments');
      }
      
      toast.success('Channel assignments saved');
      await onSave();
      onClose();
    } catch (error) {
      console.error('Error saving:', error);
      toast.error(error instanceof Error ? error.message : 'Failed to save');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cấu hình kênh (Channel Assignment)</DialogTitle>
          <DialogDescription>
            Chọn cổng vật lý (V1-V20) cho mỗi thông số cảm biến
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {loading ? (
            <p className="text-center text-gray-500">Đang tải...</p>
          ) : assignments.length === 0 ? (
            <p className="text-center text-gray-500">Không có thông số nào</p>
          ) : (
            assignments.map(assignment => (
              <div key={assignment.sensor_metric_id} className="space-y-2">
                <Label className="text-sm font-medium">
                  {assignment.display_name} <span className="text-xs text-gray-500">({assignment.unit})</span>
                </Label>
                <Select 
                  value={assignment.channel_name} 
                  onValueChange={(channel) => handleChannelChange(assignment.sensor_metric_id, channel)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {availableChannels.map(ch => (
                      <SelectItem key={ch} value={ch}>
                        {ch}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ))
          )}
        </div>

        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Hủy
          </Button>
          <Button onClick={handleSave} disabled={submitting}>
            Lưu cấu hình
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
```

---

## II. SENSOR CONFIGURATION (🔥 URGENT)

### Backend API

```javascript
// File: backend/controllers/sensorConfigController.js

export const getSensorConfig = async (req, res) => {
  const { deviceId } = req.params;
  
  try {
    const conn = await pool.getConnection();
    
    const [config] = await conn.query(
      'SELECT device_id, read_interval_sec FROM sensor_device WHERE device_id = ?',
      [deviceId]
    );
    
    if (config.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Sensor device not found' });
    }
    
    conn.release();
    res.status(200).json(config[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};

export const updateSensorConfig = async (req, res) => {
  const { deviceId } = req.params;
  const { read_interval_sec } = req.body;
  
  if (!read_interval_sec || read_interval_sec < 10 || read_interval_sec > 3600) {
    return res.status(400).json({ 
      error: 'read_interval_sec must be between 10 and 3600 seconds' 
    });
  }
  
  try {
    const conn = await pool.getConnection();
    
    const [result] = await conn.query(
      'UPDATE sensor_device SET read_interval_sec = ? WHERE device_id = ?',
      [read_interval_sec, deviceId]
    );
    
    if (result.affectedRows === 0) {
      conn.release();
      return res.status(404).json({ error: 'Sensor device not found' });
    }
    
    conn.release();
    res.status(200).json({ message: 'Sensor config updated successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};
```

### Frontend UI Component

```typescript
// File: src/app/components/SensorConfigDialog.tsx

import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { Label } from './ui/label';
import { Input } from './ui/input';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';

export default function SensorConfigDialog({
  deviceId,
  isOpen,
  onClose,
  onSave,
}: {
  deviceId: number;
  isOpen: boolean;
  onClose: () => void;
  onSave: () => Promise<void>;
}) {
  const { token } = useAuth();
  const [readInterval, setReadInterval] = useState('30');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen && deviceId) {
      fetchConfig();
    }
  }, [isOpen, deviceId]);

  const fetchConfig = async () => {
    try {
      setLoading(true);
      const res = await fetch(
        `http://localhost:5001/api/devices/${deviceId}/sensor-config`,
        {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }
      );
      
      if (res.ok) {
        const data = await res.json();
        setReadInterval(data.read_interval_sec.toString());
      }
    } catch (error) {
      console.error('Error fetching config:', error);
      toast.error('Failed to load sensor config');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    const interval = parseInt(readInterval);
    
    if (isNaN(interval) || interval < 10 || interval > 3600) {
      toast.error('Khoảng thời gian phải từ 10 đến 3600 giây');
      return;
    }
    
    try {
      setSubmitting(true);
      const res = await fetch(
        `http://localhost:5001/api/devices/${deviceId}/sensor-config`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          credentials: 'include',
          body: JSON.stringify({ read_interval_sec: interval }),
        }
      );
      
      if (!res.ok) {
        throw new Error('Failed to save config');
      }
      
      toast.success('Cấu hình cảm biến đã được lưu');
      await onSave();
      onClose();
    } catch (error) {
      console.error('Error saving:', error);
      toast.error('Không thể lưu cấu hình');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cấu hình Cảm biến</DialogTitle>
          <DialogDescription>
            Điều chỉnh khoảng thời gian đọc dữ liệu từ cảm biến
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="interval">
              Khoảng thời gian đọc (giây) <span className="text-xs text-gray-500">10-3600</span>
            </Label>
            <Input
              id="interval"
              type="number"
              min="10"
              max="3600"
              value={readInterval}
              onChange={(e) => setReadInterval(e.target.value)}
              placeholder="30"
              disabled={loading || submitting}
            />
            <p className="text-xs text-gray-500">
              Cảm biến sẽ gửi dữ liệu mỗi {readInterval} giây
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={submitting}>
            Hủy
          </Button>
          <Button onClick={handleSave} disabled={submitting || loading}>
            Lưu
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
```

---

## III. CONTROL DEVICE CONFIGURATION (⚡ HIGH)

### Backend API

```javascript
// File: backend/controllers/controlConfigController.js

export const getControlConfig = async (req, res) => {
  const { deviceId } = req.params;
  
  try {
    const conn = await pool.getConnection();
    
    const [config] = await conn.query(
      `SELECT device_id, control_channel, control_params, current_state, manual_override_until 
       FROM control_device WHERE device_id = ?`,
      [deviceId]
    );
    
    if (config.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Control device not found' });
    }
    
    conn.release();
    res.status(200).json(config[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};

export const updateControlConfig = async (req, res) => {
  const { deviceId } = req.params;
  const { control_channel, control_params } = req.body;
  
  if (!control_channel || control_channel < 1 || control_channel > 8) {
    return res.status(400).json({ error: 'control_channel must be between 1 and 8' });
  }
  
  try {
    const conn = await pool.getConnection();
    
    // Validate control_params is valid JSON if provided
    let paramsJson = null;
    if (control_params) {
      paramsJson = JSON.stringify(control_params);
    }
    
    const [result] = await conn.query(
      `UPDATE control_device 
       SET control_channel = ?, control_params = ? 
       WHERE device_id = ?`,
      [control_channel, paramsJson, deviceId]
    );
    
    if (result.affectedRows === 0) {
      conn.release();
      return res.status(404).json({ error: 'Control device not found' });
    }
    
    conn.release();
    res.status(200).json({ message: 'Control config updated successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};
```

---

## IV. DATABASE UTILITY QUERIES

### List all available channels (not yet assigned)

```sql
SELECT 
  CONCAT('V', @num := IF(@num := COALESCE(@num, 0) + 1, @num, @num)) as channel_name
FROM (SELECT 1 UNION SELECT 2 UNION SELECT 3 /* ... up to 20 */) t
CROSS JOIN (SELECT @num := 0) init
WHERE @num <= 20
AND @num NOT IN (SELECT SUBSTRING_INDEX(channel_name, 'V', -1) FROM channel_assignment)
ORDER BY @num;
```

### Get device with all its configuration

```sql
SELECT 
  d.device_id,
  d.name,
  d.serial_number,
  d.connection_status,
  d.device_type_id,
  dt.name as device_type_name,
  dt.category,
  d.zone_id,
  z.name as zone_name,
  CASE 
    WHEN dt.category = 'sensor' THEN sd.read_interval_sec
    ELSE NULL
  END as sensor_read_interval,
  CASE 
    WHEN dt.category = 'control' THEN cd.control_channel
    ELSE NULL
  END as control_channel,
  CASE 
    WHEN dt.category = 'control' THEN cd.control_params
    ELSE NULL
  END as control_params,
  CASE 
    WHEN dt.category = 'control' THEN cd.current_state
    ELSE NULL
  END as control_state
FROM device d
LEFT JOIN device_type dt ON d.device_type_id = dt.device_type_id
LEFT JOIN zone z ON d.zone_id = z.zone_id
LEFT JOIN sensor_device sd ON d.device_id = sd.device_id
LEFT JOIN control_device cd ON d.device_id = cd.device_id
WHERE d.device_id = ?;
```

---

## V. INTEGRATION CHECKLIST

- [ ] Create channelAssignmentController.js
- [ ] Create channelAssignmentRoutes.js
- [ ] Create sensorConfigController.js methods
- [ ] Create ChannelAssignmentDialog.tsx component
- [ ] Create SensorConfigDialog.tsx component
- [ ] Update Devices.tsx to include "Configure" button
- [ ] Update device detail modal to show config buttons
- [ ] Test with real multi-channel sensor
- [ ] Update API documentation
- [ ] Add error handling for edge cases
- [ ] Add loading states in UI
- [ ] Test permission checks (only admin)

