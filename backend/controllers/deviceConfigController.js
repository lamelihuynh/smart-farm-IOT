/**
 * Device Configuration Controller
 * Quản lý chi tiết cấu hình thiết bị (channel assignment, read_interval, control_channel)
 */

import pool from '../config/database.js';
import { logActivity } from '../services/activityLogService.js';

// ============================================================
// SENSOR CONFIGURATION
// ============================================================

/**
 * GET sensor configuration for a sensor device
 * Includes: read_interval_sec, channel assignments
 */
export const getSensorConfig = async (req, res) => {
  try {
    const { deviceId } = req.params;
    const conn = await pool.getConnection();

    // Get sensor_device config
    const [sensorDevice] = await conn.query(
      'SELECT * FROM sensor_device WHERE device_id = ?',
      [deviceId]
    );

    if (sensorDevice.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Sensor device not found' });
    }

    // Get channel assignments with metrics info
    const [channels] = await conn.query(`
      SELECT 
        ca.assignment_id,
        ca.channel_number,
        ca.adafruit_feed_key,
        ca.adafruit_topic,
        ca.is_active,
        sm.sensor_metric_id,
        sm.metric_key,
        sm.display_name,
        sm.unit,
        sm.min_value,
        sm.max_value
      FROM channel_assignment ca
      LEFT JOIN sensor_metric sm ON ca.sensor_metric_id = sm.sensor_metric_id
      WHERE ca.device_id = ?
      ORDER BY ca.channel_number ASC
    `, [deviceId]);

    conn.release();

    res.json({
      read_interval_sec: sensorDevice[0].read_interval_sec,
      channels: channels
    });
  } catch (error) {
    console.error('Error fetching sensor config:', error);
    res.status(500).json({ error: 'Failed to fetch sensor config' });
  }
};

/**
 * UPDATE sensor read interval
 */
export const updateSensorReadInterval = async (req, res) => {
  try {
    const { deviceId } = req.params;
    const { read_interval_sec } = req.body;

    if (!read_interval_sec || read_interval_sec < 1 || read_interval_sec > 3600) {
      return res.status(400).json({
        error: 'read_interval_sec must be between 1 and 3600 seconds'
      });
    }

    const conn = await pool.getConnection();

    // Verify sensor device exists
    const [sensor] = await conn.query(
      `
        SELECT sd.*, d.name AS device_name, d.zone_id, z.name AS zone_name
        FROM sensor_device sd
        JOIN device d ON d.device_id = sd.device_id
        LEFT JOIN zone z ON z.zone_id = d.zone_id
        WHERE sd.device_id = ?
      `,
      [deviceId]
    );

    if (sensor.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Sensor device not found' });
    }

    // Update read interval
    await conn.query(
      'UPDATE sensor_device SET read_interval_sec = ? WHERE device_id = ?',
      [read_interval_sec, deviceId]
    );

    await logActivity({
      req,
      conn,
      category: 'device_config',
      actionKey: 'update_read_interval',
      entityType: 'sensor_device',
      entityId: deviceId,
      entityName: sensor[0].device_name,
      description: `Cap nhat chu ky doc cua ${sensor[0].device_name} thanh ${read_interval_sec}s`,
      zoneId: sensor[0].zone_id,
      zoneName: sensor[0].zone_name,
      deviceId: Number(deviceId),
      deviceName: sensor[0].device_name,
      metadata: {
        previous_read_interval_sec: sensor[0].read_interval_sec,
        read_interval_sec,
      },
    });

    conn.release();
    res.json({ message: 'Read interval updated successfully' });
  } catch (error) {
    console.error('Error updating read interval:', error);
    res.status(500).json({ error: 'Failed to update read interval' });
  }
};

/**
 * CREATE channel assignment
 * Ánh xạ sensor metric tới channel cụ thể (V1-V20 cho OhStem)
 */
export const createChannelAssignment = async (req, res) => {
  let conn;
  let requestedChannelNumber = null;
  try {
    const { deviceId } = req.params;
    const { channel_number, sensor_metric_id, adafruit_feed_key, adafruit_topic, is_active = 1 } = req.body;
    requestedChannelNumber = channel_number;

    if (!channel_number || !sensor_metric_id) {
      return res.status(400).json({
        error: 'channel_number and sensor_metric_id are required'
      });
    }

    // Validate channel number (1-20 for OhStem)
    if (channel_number < 1 || channel_number > 20) {
      return res.status(400).json({
        error: 'channel_number must be between 1 and 20'
      });
    }

    const normalizedFeedKey = (adafruit_feed_key && String(adafruit_feed_key).trim())
      ? String(adafruit_feed_key).trim()
      : `sensor${channel_number}`;
    const normalizedTopic = (adafruit_topic && String(adafruit_topic).trim())
      ? String(adafruit_topic).trim()
      : `device/${deviceId}/V${channel_number}`;

    conn = await pool.getConnection();
    await conn.beginTransaction();

    // Verify device is sensor type
    const [device] = await conn.query(`
      SELECT d.*, dt.category, z.name AS zone_name
      FROM device d
      LEFT JOIN device_type dt ON d.device_type_id = dt.device_type_id
      LEFT JOIN zone z ON z.zone_id = d.zone_id
      WHERE d.device_id = ?
    `, [deviceId]);

    if (device.length === 0 || device[0].category !== 'sensor') {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ error: 'Sensor device not found' });
    }

    // Verify metric exists
    const [metric] = await conn.query(
      'SELECT * FROM sensor_metric WHERE sensor_metric_id = ?',
      [sensor_metric_id]
    );

    if (metric.length === 0) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ error: 'Sensor metric not found' });
    }

    // Check if channel already assigned
    const [existing] = await conn.query(
      'SELECT * FROM channel_assignment WHERE device_id = ? AND channel_number = ?',
      [deviceId, channel_number]
    );

    if (existing.length > 0) {
      // Update existing assignment
      await conn.query(
        `UPDATE channel_assignment
         SET sensor_metric_id = ?, adafruit_feed_key = ?, adafruit_topic = ?, is_active = ?
         WHERE device_id = ? AND channel_number = ?`,
        [sensor_metric_id, normalizedFeedKey, normalizedTopic, is_active ? 1 : 0, deviceId, channel_number]
      );
    } else {
      // Create new assignment
      await conn.query(
        `INSERT INTO channel_assignment
         (device_id, sensor_metric_id, channel_number, adafruit_feed_key, adafruit_topic, is_active)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [deviceId, sensor_metric_id, channel_number, normalizedFeedKey, normalizedTopic, is_active ? 1 : 0]
      );
    }

    await conn.commit();

    await logActivity({
      req,
      conn,
      category: 'device_config',
      actionKey: existing.length > 0 ? 'update_channel_assignment' : 'create_channel_assignment',
      entityType: 'channel_assignment',
      entityId: `${deviceId}:${channel_number}`,
      entityName: `${device[0].name} - V${channel_number}`,
      description: `${existing.length > 0 ? 'Cap nhat' : 'Tao'} mapping kenh V${channel_number} cho ${device[0].name}`,
      zoneId: device[0].zone_id,
      zoneName: device[0].zone_name,
      deviceId: Number(deviceId),
      deviceName: device[0].name,
      metadata: {
        channel_number: Number(channel_number),
        sensor_metric_id: Number(sensor_metric_id),
        adafruit_feed_key: normalizedFeedKey,
        adafruit_topic: normalizedTopic,
        is_active: !!is_active,
      },
    });
    conn.release();
    conn = null;

    res.status(201).json({ message: 'Channel assignment created successfully' });
  } catch (error) {
    if (conn) {
      try {
        await conn.rollback();
      } finally {
        conn.release();
      }
    }
    console.error('Error creating channel assignment:', error);

    if (error.code === 'ER_DUP_ENTRY') {
      if (String(error.sqlMessage || '').includes('uq_ca_channel')) {
        return res.status(409).json({
          error: 'Database is still using the old global channel constraint. Restart backend to auto-fix channel_assignment indexes, then try again.'
        });
      }

      if (String(error.sqlMessage || '').includes('uq_ca_device_channel')) {
        return res.status(409).json({
          error: 'Channel V' + requestedChannelNumber + ' is already assigned for this device.'
        });
      }

      if (String(error.sqlMessage || '').includes('uq_ca_device_metric')) {
        return res.status(409).json({
          error: 'This metric is already mapped for the selected device.'
        });
      }
    }

    res.status(500).json({ error: 'Failed to create channel assignment' });
  }
};

/**
 * DELETE channel assignment
 */
export const deleteChannelAssignment = async (req, res) => {
  try {
    const { deviceId, channelNumber } = req.params;

    const conn = await pool.getConnection();

    // Verify channel assignment exists
    const [assignment] = await conn.query(
      `
        SELECT ca.*, d.name AS device_name, d.zone_id, z.name AS zone_name
        FROM channel_assignment ca
        JOIN device d ON d.device_id = ca.device_id
        LEFT JOIN zone z ON z.zone_id = d.zone_id
        WHERE ca.device_id = ? AND ca.channel_number = ?
      `,
      [deviceId, channelNumber]
    );

    if (assignment.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Channel assignment not found' });
    }

    // Delete
    await conn.query(
      'DELETE FROM channel_assignment WHERE device_id = ? AND channel_number = ?',
      [deviceId, channelNumber]
    );

    await logActivity({
      req,
      conn,
      category: 'device_config',
      actionKey: 'delete_channel_assignment',
      entityType: 'channel_assignment',
      entityId: `${deviceId}:${channelNumber}`,
      entityName: `${assignment[0].device_name} - V${channelNumber}`,
      description: `Xoa mapping kenh V${channelNumber} cua ${assignment[0].device_name}`,
      zoneId: assignment[0].zone_id,
      zoneName: assignment[0].zone_name,
      deviceId: Number(deviceId),
      deviceName: assignment[0].device_name,
      metadata: {
        channel_number: Number(channelNumber),
        sensor_metric_id: assignment[0].sensor_metric_id,
      },
    });

    conn.release();
    res.json({ message: 'Channel assignment deleted successfully' });
  } catch (error) {
    console.error('Error deleting channel assignment:', error);
    res.status(500).json({ error: 'Failed to delete channel assignment' });
  }
};

// ============================================================
// CONTROL CONFIGURATION
// ============================================================

/**
 * GET control device configuration
 * Includes: control_channel, control_params, current_state
 */
export const getControlConfig = async (req, res) => {
  try {
    const { deviceId } = req.params;
    const conn = await pool.getConnection();

    // Get control_device config
    const [controlDevice] = await conn.query(
      `
        SELECT cd.*, d.name AS device_name, d.zone_id, z.name AS zone_name
        FROM control_device cd
        JOIN device d ON d.device_id = cd.device_id
        LEFT JOIN zone z ON z.zone_id = d.zone_id
        WHERE cd.device_id = ?
      `,
      [deviceId]
    );

    if (controlDevice.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Control device not found' });
    }

    conn.release();

    res.json({
      control_channel: controlDevice[0].control_channel,
      control_params: controlDevice[0].control_params,
      current_state: controlDevice[0].current_state,
      last_command_time: controlDevice[0].last_command_time
    });
  } catch (error) {
    console.error('Error fetching control config:', error);
    res.status(500).json({ error: 'Failed to fetch control config' });
  }
};

/**
 * UPDATE control device configuration
 */
export const updateControlConfig = async (req, res) => {
  try {
    const { deviceId } = req.params;
    const { control_channel, control_params, current_state } = req.body;

    if (control_channel === undefined && control_params === undefined && current_state === undefined) {
      return res.status(400).json({
        error: 'At least one of control_channel, control_params, current_state is required'
      });
    }

    const conn = await pool.getConnection();

    // Verify control device exists
    const [controlDevice] = await conn.query(
      'SELECT * FROM control_device WHERE device_id = ?',
      [deviceId]
    );

    if (controlDevice.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Control device not found' });
    }

    // Update control config
    const updateFields = [];
    const values = [];

    if (control_channel !== undefined) {
      updateFields.push('control_channel = ?');
      values.push(control_channel);
    }

    if (control_params !== undefined) {
      updateFields.push('control_params = ?');
      values.push(
        typeof control_params === 'string'
          ? control_params
          : JSON.stringify(control_params)
      );
    }

    if (current_state !== undefined) {
      updateFields.push('current_state = ?');
      values.push(current_state);
    }

    values.push(deviceId);

    await conn.query(
      `UPDATE control_device SET ${updateFields.join(', ')} WHERE device_id = ?`,
      values
    );

    await logActivity({
      req,
      conn,
      category: 'device_config',
      actionKey: 'update_control_config',
      entityType: 'control_device',
      entityId: deviceId,
      entityName: controlDevice[0].device_name,
      description: `Cap nhat cau hinh dieu khien cua ${controlDevice[0].device_name}`,
      zoneId: controlDevice[0].zone_id,
      zoneName: controlDevice[0].zone_name,
      deviceId: Number(deviceId),
      deviceName: controlDevice[0].device_name,
      metadata: {
        before: {
          control_channel: controlDevice[0].control_channel,
          control_params: controlDevice[0].control_params,
          current_state: controlDevice[0].current_state,
        },
        after: {
          control_channel: control_channel ?? controlDevice[0].control_channel,
          control_params: control_params ?? controlDevice[0].control_params,
          current_state: current_state ?? controlDevice[0].current_state,
        },
      },
    });

    conn.release();
    res.json({ message: 'Control config updated successfully' });
  } catch (error) {
    console.error('Error updating control config:', error);
    res.status(500).json({ error: 'Failed to update control config' });
  }
};

// ============================================================
// HELPER: Get available channels (not yet assigned)
// ============================================================

/**
 * GET available channels for a sensor device
 * Trả về danh sách channel chưa được ánh xạ
 */
export const getAvailableChannels = async (req, res) => {
  try {
    const { deviceId } = req.params;
    const conn = await pool.getConnection();

    // Get all assigned channels
    const [assigned] = await conn.query(
      'SELECT channel_number FROM channel_assignment WHERE device_id = ?',
      [deviceId]
    );

    const assignedNumbers = assigned.map(a => a.channel_number);

    // Generate available channels (1-20)
    const available = [];
    for (let i = 1; i <= 20; i++) {
      if (!assignedNumbers.includes(i)) {
        available.push(i);
      }
    }

    conn.release();
    res.json({ available_channels: available });
  } catch (error) {
    console.error('Error fetching available channels:', error);
    res.status(500).json({ error: 'Failed to fetch available channels' });
  }
};
