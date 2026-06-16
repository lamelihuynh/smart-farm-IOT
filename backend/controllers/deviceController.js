import pool from '../config/database.js';
import { cleanupOrphanActions } from '../services/actionService.js';
import { logActivity } from '../services/activityLogService.js';

const normalizeCommandRow = (row) => ({
  ...row,
  device_type_command_id: row.device_type_command_id ?? row.command_id,
});

const deleteThresholdRulesForSensorDevice = async (conn, deviceId) => {
  const [thresholds] = await conn.query(
    'SELECT threshold_id FROM threshold_rule WHERE sensor_device_id = ?',
    [deviceId]
  );
  const thresholdIds = thresholds.map((item) => item.threshold_id);

  if (thresholdIds.length === 0) {
    return;
  }

  const [linkedActions] = await conn.query(
    'SELECT action_id FROM threshold_action WHERE threshold_id IN (?)',
    [thresholdIds]
  );
  const actionIds = linkedActions.map((item) => item.action_id);

  await conn.query('DELETE FROM threshold_action WHERE threshold_id IN (?)', [thresholdIds]);
  await conn.query('DELETE FROM alert WHERE threshold_rule_id IN (?)', [thresholdIds]);
  await conn.query('DELETE FROM threshold_rule WHERE threshold_id IN (?)', [thresholdIds]);

  await cleanupOrphanActions(conn, actionIds);
};

const deleteActionsTargetingControlDevice = async (conn, deviceId) => {
  const [actions] = await conn.query(
    `
      SELECT DISTINCT a.action_id
      FROM action a
      LEFT JOIN action_control ac ON ac.action_id = a.action_id
      WHERE a.target_device_id = ? OR ac.target_device_id = ?
    `,
    [deviceId, deviceId]
  );
  const actionIds = actions.map((item) => item.action_id);

  if (actionIds.length === 0) {
    return;
  }

  await conn.query('DELETE FROM threshold_action WHERE action_id IN (?)', [actionIds]);
  await conn.query('DELETE FROM schedule_action WHERE action_id IN (?)', [actionIds]);
  await cleanupOrphanActions(conn, actionIds);
};

// GET all devices in accessible zones
export const getDevices = async (req, res) => {
  try {
    const conn = await pool.getConnection();
    
    let devices;
    if (req.user.user_type === 'admin') {
      // Admin sees all devices
      [devices] = await conn.query(`
        SELECT d.*, dt.name as device_type_name, dt.category as device_category, z.name as zone_name
        FROM device d
        LEFT JOIN device_type dt ON d.device_type_id = dt.device_type_id
        LEFT JOIN zone z ON d.zone_id = z.zone_id
        ORDER BY d.created_at DESC
      `);
    } else if (req.user.user_type === 'operator') {
      // Operator sees only devices in assigned zones
      [devices] = await conn.query(`
        SELECT d.*, dt.name as device_type_name, dt.category as device_category, z.name as zone_name
        FROM device d
        LEFT JOIN device_type dt ON d.device_type_id = dt.device_type_id
        LEFT JOIN zone z ON d.zone_id = z.zone_id
        INNER JOIN zone_permission zp ON d.zone_id = zp.zone_id
        WHERE zp.user_id = ?
        ORDER BY d.created_at DESC
      `, [req.user.user_id]);
    } else {
      // Viewer sees all but read-only
      [devices] = await conn.query(`
        SELECT d.*, dt.name as device_type_name, dt.category as device_category, z.name as zone_name
        FROM device d
        LEFT JOIN device_type dt ON d.device_type_id = dt.device_type_id
        LEFT JOIN zone z ON d.zone_id = z.zone_id
        ORDER BY d.created_at DESC
      `);
    }

    // Fetch per-device configuration once so the UI can render each card fully
    const [allMetrics] = await conn.query('SELECT * FROM sensor_metric');
    const [allCommandsRaw] = await conn.query('SELECT * FROM device_type_command');
    const allCommands = allCommandsRaw.map(normalizeCommandRow);
    const [allSensorConfigs] = await conn.query('SELECT * FROM sensor_device');
    const [allControlConfigs] = await conn.query('SELECT * FROM control_device');
    const [allAssignments] = await conn.query(`
      SELECT
        ca.assignment_id,
        ca.device_id,
        ca.sensor_metric_id,
        ca.channel_number,
        ca.adafruit_feed_key,
        ca.adafruit_topic,
        ca.is_active,
        sm.metric_key,
        sm.display_name,
        sm.unit
      FROM channel_assignment ca
      LEFT JOIN sensor_metric sm ON ca.sensor_metric_id = sm.sensor_metric_id
      ORDER BY ca.device_id ASC, CAST(ca.channel_number AS UNSIGNED) ASC
    `);
    const [allLatestValues] = await conn.query(`
      SELECT
        slv.device_id,
        slv.sensor_metric_id,
        slv.assignment_id,
        slv.raw_value,
        slv.latest_value,
        slv.recorded_at,
        sm.metric_key,
        sm.display_name,
        sm.unit,
        ca.channel_number,
        ca.adafruit_feed_key,
        ca.adafruit_topic
      FROM sensor_latest_value slv
      LEFT JOIN sensor_metric sm ON slv.sensor_metric_id = sm.sensor_metric_id
      LEFT JOIN channel_assignment ca ON slv.assignment_id = ca.assignment_id
      ORDER BY slv.device_id ASC, CAST(COALESCE(ca.channel_number, 0) AS UNSIGNED) ASC
    `);

    const sensorConfigMap = Object.fromEntries(allSensorConfigs.map((cfg) => [cfg.device_id, cfg]));
    const controlConfigMap = Object.fromEntries(allControlConfigs.map((cfg) => [cfg.device_id, cfg]));
    const assignmentMap = allAssignments.reduce((acc, assignment) => {
      if (!acc[assignment.device_id]) acc[assignment.device_id] = [];
      acc[assignment.device_id].push(assignment);
      return acc;
    }, {});
    const latestValueMap = allLatestValues.reduce((acc, item) => {
      if (!acc[item.device_id]) acc[item.device_id] = [];
      acc[item.device_id].push(item);
      return acc;
    }, {});

    devices = devices.map(device => {
      if (device.device_category === 'sensor') {
        device.metrics = allMetrics.filter(m => m.device_type_id === device.device_type_id);
        device.sensor_config = sensorConfigMap[device.device_id] || null;
        device.channel_assignments = assignmentMap[device.device_id] || [];
        device.latest_values = latestValueMap[device.device_id] || [];
      } else {
        device.commands = allCommands.filter(c => c.device_type_id === device.device_type_id);
        device.control_config = controlConfigMap[device.device_id] || null;
      }
      return device;
    });
    
    conn.release();
    res.status(200).json(devices);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};

// GET single device
export const getDeviceById = async (req, res) => {
  const { deviceId } = req.params;
  
  try {
    const conn = await pool.getConnection();
    
    const [devices] = await conn.query(`
      SELECT d.*, dt.name as device_type_name, z.name as zone_name
      FROM device d
      LEFT JOIN device_type dt ON d.device_type_id = dt.device_type_id
      LEFT JOIN zone z ON d.zone_id = z.zone_id
      WHERE d.device_id = ?
    `, [deviceId]);
    
    if (devices.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Device not found' });
    }
    
    const device = devices[0];
    
    // Check permission
    if (req.user.user_type === 'operator') {
      const [permission] = await conn.query(`
        SELECT * FROM zone_permission
        WHERE zone_id = ? AND user_id = ?
      `, [device.zone_id, req.user.user_id]);
      
      if (permission.length === 0) {
        conn.release();
        return res.status(403).json({ error: 'Access denied' });
      }
    }

    const [sensorConfig] = await conn.query(
      'SELECT * FROM sensor_device WHERE device_id = ?',
      [deviceId]
    );
    const [controlConfig] = await conn.query(
      'SELECT * FROM control_device WHERE device_id = ?',
      [deviceId]
    );
    const [assignments] = await conn.query(`
      SELECT
        ca.assignment_id,
        ca.channel_number,
        ca.adafruit_feed_key,
        ca.adafruit_topic,
        ca.is_active,
        sm.sensor_metric_id,
        sm.metric_key,
        sm.display_name,
        sm.unit
      FROM channel_assignment ca
      LEFT JOIN sensor_metric sm ON ca.sensor_metric_id = sm.sensor_metric_id
      WHERE ca.device_id = ?
      ORDER BY CAST(ca.channel_number AS UNSIGNED) ASC
    `, [deviceId]);
    const [latestValues] = await conn.query(`
      SELECT
        slv.device_id,
        slv.sensor_metric_id,
        slv.assignment_id,
        slv.raw_value,
        slv.latest_value,
        slv.recorded_at,
        sm.metric_key,
        sm.display_name,
        sm.unit,
        ca.channel_number,
        ca.adafruit_feed_key,
        ca.adafruit_topic
      FROM sensor_latest_value slv
      LEFT JOIN sensor_metric sm ON slv.sensor_metric_id = sm.sensor_metric_id
      LEFT JOIN channel_assignment ca ON slv.assignment_id = ca.assignment_id
      WHERE slv.device_id = ?
      ORDER BY CAST(COALESCE(ca.channel_number, 0) AS UNSIGNED) ASC
    `, [deviceId]);

    device.sensor_config = sensorConfig[0] || null;
    device.control_config = controlConfig[0] || null;
    device.channel_assignments = assignments;
    device.latest_values = latestValues;
    
    conn.release();
    res.status(200).json(device);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};

// CREATE device (admin only, needs device_type first)
export const createDevice = async (req, res) => {
  const { zone_id, device_type_id, name, serial_number } = req.body;
  
  if (!zone_id || !device_type_id || !name) {
    return res.status(400).json({ 
      error: 'zone_id, device_type_id, and name are required' 
    });
  }
  
  try {
    const conn = await pool.getConnection();
    await conn.beginTransaction();
    
    // Verify zone exists
    const [zones] = await conn.query(
      'SELECT * FROM zone WHERE zone_id = ?',
      [zone_id]
    );
    
    if (zones.length === 0) {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ error: 'Zone not found' });
    }
    
    // Verify device type exists
    const [deviceTypes] = await conn.query(
      'SELECT * FROM device_type WHERE device_type_id = ?',
      [device_type_id]
    );
    
    if (deviceTypes.length === 0) {
      await conn.rollback();
      conn.release();
      return res.status(400).json({ error: 'Device type not found' });
    }
    
    // Create device
    const [result] = await conn.query(`
      INSERT INTO device (zone_id, device_type_id, name, serial_number, connection_status)
      VALUES (?, ?, ?, ?, ?)
    `, [zone_id, device_type_id, name, serial_number || null, 'offline']);
    
    // Update zone device count
    await conn.query('UPDATE zone SET number_of_device = number_of_device + 1 WHERE zone_id = ?', [zone_id]);
    
    // If device_type is 'sensor', create sensor_device record
    if (deviceTypes[0].category === 'sensor') {
      await conn.query(
        'INSERT INTO sensor_device (device_id, read_interval_sec) VALUES (?, ?)',
        [result.insertId, 30]
      );
    }
    // If device_type is 'control', create control_device record
    else if (deviceTypes[0].category === 'control') {
      await conn.query(
        'INSERT INTO control_device (device_id, control_channel, current_state) VALUES (?, ?, ?)',
        [result.insertId, '1', 'off']
      );
    }
    
    await conn.commit();
    conn.release();

    await logActivity({
      req,
      category: 'device',
      actionKey: 'create',
      entityType: 'device',
      entityId: result.insertId,
      entityName: name,
      description: `Tao thiet bi ${name}`,
      zoneId: zone_id,
      zoneName: zones[0]?.name || null,
      deviceId: result.insertId,
      deviceName: name,
      metadata: {
        device_type_id,
        serial_number: serial_number || null,
        category: deviceTypes[0]?.category || null,
      },
    });
    
    res.status(201).json({
      message: 'Device created successfully',
      device_id: result.insertId
    });
  } catch (error) {
    const conn = await pool.getConnection();
    await conn.rollback();
    conn.release();
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};

// UPDATE device (admin or assigned operator)
export const updateDevice = async (req, res) => {
  const { deviceId } = req.params;
  const { name, serial_number, connection_status } = req.body;
  
  try {
    const conn = await pool.getConnection();
    
    // Get device
    const [devices] = await conn.query(
      'SELECT * FROM device WHERE device_id = ?',
      [deviceId]
    );
    
    if (devices.length === 0) {
      conn.release();
      return res.status(404).json({ error: 'Device not found' });
    }
    
    const device = devices[0];
    
    // Check permission
    if (req.user.user_type === 'operator') {
      const [permission] = await conn.query(`
        SELECT * FROM zone_permission
        WHERE zone_id = ? AND user_id = ?
      `, [device.zone_id, req.user.user_id]);
      
      if (permission.length === 0) {
        conn.release();
        return res.status(403).json({ error: 'Access denied' });
      }
    }
    
    // Update device
    const updateFields = [];
    const values = [];
    
    if (name) {
      updateFields.push('name = ?');
      values.push(name);
    }
    if (serial_number !== undefined) {
      updateFields.push('serial_number = ?');
      values.push(serial_number);
    }
    if (connection_status) {
      updateFields.push('connection_status = ?');
      values.push(connection_status);
    }
    
    if (updateFields.length === 0) {
      conn.release();
      return res.status(400).json({ error: 'No fields to update' });
    }
    
    values.push(deviceId);
    
    await conn.query(
      `UPDATE device SET ${updateFields.join(', ')} WHERE device_id = ?`,
      values
    );

    await logActivity({
      req,
      conn,
      category: 'device',
      actionKey: 'update',
      entityType: 'device',
      entityId: deviceId,
      entityName: name || device.name,
      description: `Cap nhat thiet bi ${name || device.name}`,
      zoneId: device.zone_id,
      deviceId: Number(deviceId),
      deviceName: name || device.name,
      metadata: {
        before: {
          name: device.name,
          serial_number: device.serial_number,
          connection_status: device.connection_status,
        },
        after: {
          name: name ?? device.name,
          serial_number: serial_number ?? device.serial_number,
          connection_status: connection_status ?? device.connection_status,
        },
      },
    });
    
    conn.release();
    res.status(200).json({ message: 'Device updated successfully' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};

// DELETE device (admin only)
export const deleteDevice = async (req, res) => {
  const { deviceId } = req.params;
  
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    
    // Get device
    const [devices] = await conn.query(
      'SELECT * FROM device WHERE device_id = ?',
      [deviceId]
    );
    
    if (devices.length === 0) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({ error: 'Device not found' });
    }
    
    const device = devices[0];

    const [deviceTypes] = await conn.query(
      `
        SELECT dt.category
        FROM device d
        JOIN device_type dt ON dt.device_type_id = d.device_type_id
        WHERE d.device_id = ?
      `,
      [deviceId]
    );
    const deviceCategory = deviceTypes[0]?.category;

    if (deviceCategory === 'sensor') {
      await deleteThresholdRulesForSensorDevice(conn, deviceId);
      await conn.query('DELETE FROM sensor_data WHERE device_id = ?', [deviceId]);
      await conn.query('DELETE FROM sensor_latest_value WHERE device_id = ?', [deviceId]);
      await conn.query('DELETE FROM channel_assignment WHERE device_id = ?', [deviceId]);
    }

    if (deviceCategory === 'control') {
      await deleteActionsTargetingControlDevice(conn, deviceId);
    }
    
    await conn.query('DELETE FROM device WHERE device_id = ?', [deviceId]);
    
    await conn.query('UPDATE zone SET number_of_device = GREATEST(number_of_device - 1, 0) WHERE zone_id = ?', [device.zone_id]);
    
    await conn.commit();
    conn.release();

    await logActivity({
      req,
      category: 'device',
      actionKey: 'delete',
      entityType: 'device',
      entityId: deviceId,
      entityName: device.name,
      description: `Xoa thiet bi ${device.name}`,
      zoneId: device.zone_id,
      deviceId: Number(deviceId),
      deviceName: device.name,
      metadata: {
        serial_number: device.serial_number,
      },
    });
    
    res.status(200).json({ message: 'Device deleted successfully' });
  } catch (error) {
    if (conn) {
      try {
        await conn.rollback();
      } finally {
        conn.release();
      }
    }
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};
