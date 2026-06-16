import pool from '../config/database.js';
import {
  cleanupOrphanActions,
  createThresholdActions,
  fetchThresholdActions,
  replaceThresholdActions,
  validateThresholdActions,
} from '../services/actionService.js';
import { logActivity } from '../services/activityLogService.js';

const mapThresholdRow = (row) => ({
  ...row,
  threshold_rule_id: row.threshold_id,
  metric_name: row.metric_display_name || row.metric_key || 'Unknown metric',
  is_enabled: row.status === 'active',
  current_state: row.current_state || 'unknown',
});

const assertZoneAccess = async (conn, req, zoneId) => {
  if (req.user.user_type === 'admin' || req.user.user_type === 'viewer') {
    return true;
  }

  const userId = req.user.user_id;
  const [rows] = await conn.query(
    `
      SELECT z.zone_id
      FROM zone z
      LEFT JOIN zone_permission zp
        ON zp.zone_id = z.zone_id
       AND zp.user_id = ?
      WHERE z.zone_id = ?
        AND (z.created_by = ? OR zp.user_id = ?)
      LIMIT 1
    `,
    [userId, zoneId, userId, userId]
  );

  return rows.length > 0;
};

export const getThresholds = async (req, res) => {
  let conn;

  try {
    const { zone_id, device_id, limit = 50, offset = 0 } = req.query;
    const userId = req.user.user_id;
    const userType = req.user.user_type;
    conn = await pool.getConnection();

    let query = `
      SELECT
        tr.*,
        z.name AS zone_name,
        d.name AS device_name,
        sm.metric_key,
        sm.display_name AS metric_display_name,
        sm.unit,
        slv.latest_value,
        slv.recorded_at AS latest_recorded_at,
        a.status AS current_alert_status,
        a.triggered_at AS current_alert_triggered_at,
        CASE
          WHEN slv.latest_value IS NULL THEN 'unknown'
          WHEN tr.threshold_up IS NOT NULL AND slv.latest_value > tr.threshold_up THEN 'upper'
          WHEN tr.threshold_down IS NOT NULL AND slv.latest_value < tr.threshold_down THEN 'lower'
          ELSE 'normal'
        END AS current_state
      FROM threshold_rule tr
      JOIN zone z ON tr.zone_id = z.zone_id
      JOIN device d ON tr.sensor_device_id = d.device_id
      JOIN sensor_metric sm ON tr.sensor_metric_id = sm.sensor_metric_id
      LEFT JOIN sensor_latest_value slv
        ON slv.device_id = tr.sensor_device_id
       AND slv.sensor_metric_id = tr.sensor_metric_id
      LEFT JOIN alert a ON a.alert_id = tr.current_alert_id
    `;
    const params = [];
    const whereConditions = [];

    if (userType === 'operator') {
      query += `
        LEFT JOIN zone_permission zp ON z.zone_id = zp.zone_id AND zp.user_id = ?
      `;
      params.push(userId);
      whereConditions.push('(z.created_by = ? OR zp.user_id = ?)');
      params.push(userId, userId);
    }

    if (zone_id) {
      whereConditions.push('tr.zone_id = ?');
      params.push(zone_id);
    }

    if (device_id) {
      whereConditions.push('tr.sensor_device_id = ?');
      params.push(device_id);
    }

    if (whereConditions.length > 0) {
      query += ` WHERE ${whereConditions.join(' AND ')}`;
    }

    query += ' ORDER BY tr.updated_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit, 10), parseInt(offset, 10));

    const [thresholds] = await conn.query(query, params);
    const mappedThresholds = thresholds.map(mapThresholdRow);
    const thresholdIds = mappedThresholds.map((item) => item.threshold_id);
    const actions = await fetchThresholdActions(conn, thresholdIds);
    const actionMap = actions.reduce((acc, action) => {
      if (!acc[action.threshold_id]) acc[action.threshold_id] = [];
      acc[action.threshold_id].push(action);
      return acc;
    }, {});

    conn.release();
    conn = null;
    res.json(
      mappedThresholds.map((item) => ({
        ...item,
        actions: actionMap[item.threshold_id] || [],
      }))
    );
  } catch (error) {
    if (conn) conn.release();
    console.error('Error fetching thresholds:', error);
    res.status(500).json({ error: 'Failed to fetch thresholds' });
  }
};

export const getThresholdById = async (req, res) => {
  let conn;

  try {
    const { id } = req.params;
    const userId = req.user.user_id;
    const userType = req.user.user_type;

    conn = await pool.getConnection();

    let query = `
      SELECT
        tr.*,
        z.name AS zone_name,
        d.name AS device_name,
        sm.metric_key,
        sm.display_name AS metric_display_name,
        sm.unit,
        slv.latest_value,
        slv.recorded_at AS latest_recorded_at,
        a.status AS current_alert_status,
        a.triggered_at AS current_alert_triggered_at,
        CASE
          WHEN slv.latest_value IS NULL THEN 'unknown'
          WHEN tr.threshold_up IS NOT NULL AND slv.latest_value > tr.threshold_up THEN 'upper'
          WHEN tr.threshold_down IS NOT NULL AND slv.latest_value < tr.threshold_down THEN 'lower'
          ELSE 'normal'
        END AS current_state
      FROM threshold_rule tr
      JOIN zone z ON tr.zone_id = z.zone_id
      JOIN device d ON tr.sensor_device_id = d.device_id
      JOIN sensor_metric sm ON tr.sensor_metric_id = sm.sensor_metric_id
      LEFT JOIN sensor_latest_value slv
        ON slv.device_id = tr.sensor_device_id
       AND slv.sensor_metric_id = tr.sensor_metric_id
      LEFT JOIN alert a ON a.alert_id = tr.current_alert_id
    `;
    const params = [id];

    if (userType === 'operator') {
      query += `
        LEFT JOIN zone_permission zp ON z.zone_id = zp.zone_id AND zp.user_id = ?
        WHERE tr.threshold_id = ? AND (z.created_by = ? OR zp.user_id = ?)
      `;
      params.unshift(userId);
      params.push(userId, userId);
    } else {
      query += ' WHERE tr.threshold_id = ?';
    }

    const [thresholds] = await conn.query(query, params);
    if (thresholds.length === 0) {
      conn.release();
      conn = null;
      return res.status(404).json({ error: 'Threshold not found or access denied' });
    }

    const actions = await fetchThresholdActions(conn, [id]);

    conn.release();
    conn = null;

    res.json({
      ...mapThresholdRow(thresholds[0]),
      actions,
    });
  } catch (error) {
    if (conn) conn.release();
    console.error('Error fetching threshold:', error);
    res.status(500).json({ error: 'Failed to fetch threshold' });
  }
};

export const createThreshold = async (req, res) => {
  let conn;

  try {
    const {
      zone_id,
      sensor_device_id,
      sensor_metric_id,
      name,
      threshold_up,
      threshold_down,
      alert_level,
      cooldown_sec,
      status,
      actions = [],
    } = req.body;
    const userId = req.user.user_id;

    if (!sensor_device_id || !sensor_metric_id) {
      return res.status(400).json({
        error: 'sensor_device_id and sensor_metric_id are required',
      });
    }

    conn = await pool.getConnection();

    const [devices] = await conn.query(
      `
        SELECT d.device_id, d.zone_id
        FROM device d
        WHERE d.device_id = ?
      `,
      [sensor_device_id]
    );

    if (devices.length === 0) {
      conn.release();
      conn = null;
      return res.status(404).json({ error: 'Device not found' });
    }

    const resolvedZoneId = zone_id || devices[0].zone_id;
    if (Number(resolvedZoneId) !== Number(devices[0].zone_id)) {
      conn.release();
      conn = null;
      return res.status(400).json({ error: 'zone_id does not match the selected sensor device' });
    }

    const hasAccess = await assertZoneAccess(conn, req, resolvedZoneId);
    if (!hasAccess) {
      conn.release();
      conn = null;
      return res.status(403).json({ error: 'Access denied' });
    }

    const [metrics] = await conn.query(
      'SELECT * FROM sensor_metric WHERE sensor_metric_id = ?',
      [sensor_metric_id]
    );

    if (metrics.length === 0) {
      conn.release();
      conn = null;
      return res.status(404).json({ error: 'Sensor metric not found' });
    }

    await validateThresholdActions(conn, resolvedZoneId, actions);
    await conn.beginTransaction();

    const [result] = await conn.query(
      `
        INSERT INTO threshold_rule (
          zone_id,
          sensor_device_id,
          sensor_metric_id,
          name,
          threshold_up,
          threshold_down,
          alert_level,
          status,
          cooldown_sec,
          created_by
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        resolvedZoneId,
        sensor_device_id,
        sensor_metric_id,
        name || `${metrics[0].display_name || metrics[0].metric_key} · Zone ${resolvedZoneId}`,
        threshold_up ?? null,
        threshold_down ?? null,
        alert_level || 'warning',
        status || 'active',
        cooldown_sec || 300,
        userId,
      ]
    );

    await createThresholdActions(
      conn,
      result.insertId,
      name || `${metrics[0].display_name || metrics[0].metric_key} · Zone ${resolvedZoneId}`,
      userId,
      actions
    );

    await conn.commit();

    await logActivity({
      req,
      conn,
      category: 'threshold',
      actionKey: 'create',
      entityType: 'threshold',
      entityId: result.insertId,
      entityName: name || `${metrics[0].display_name || metrics[0].metric_key} · Zone ${resolvedZoneId}`,
      description: `Tao nguong ${name || `${metrics[0].display_name || metrics[0].metric_key} · Zone ${resolvedZoneId}`}`,
      zoneId: Number(resolvedZoneId),
      thresholdId: result.insertId,
      metadata: {
        sensor_device_id: Number(sensor_device_id),
        sensor_metric_id: Number(sensor_metric_id),
        threshold_up: threshold_up ?? null,
        threshold_down: threshold_down ?? null,
        alert_level: alert_level || 'warning',
        action_count: actions.length,
      },
    });

    conn.release();
    conn = null;

    res.status(201).json({
      message: 'Threshold created successfully',
      threshold_id: result.insertId,
      threshold_rule_id: result.insertId,
    });
  } catch (error) {
    if (conn) {
      try {
        await conn.rollback();
      } catch {}
      conn.release();
    }
    console.error('Error creating threshold:', error);
    res.status(500).json({ error: 'Failed to create threshold' });
  }
};

export const updateThreshold = async (req, res) => {
  let conn;

  try {
    const { id } = req.params;
    const {
      zone_id,
      sensor_device_id,
      name,
      sensor_metric_id,
      threshold_up,
      threshold_down,
      alert_level,
      cooldown_sec,
      status,
      actions,
    } = req.body;
    const userId = req.user.user_id;

    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [thresholds] = await conn.query(
      'SELECT * FROM threshold_rule WHERE threshold_id = ?',
      [id]
    );

    if (thresholds.length === 0) {
      await conn.rollback();
      conn.release();
      conn = null;
      return res.status(404).json({ error: 'Threshold not found' });
    }

    const threshold = thresholds[0];
    const resolvedZoneId = zone_id ?? threshold.zone_id;
    const resolvedSensorDeviceId = sensor_device_id ?? threshold.sensor_device_id;
    const hasAccess = await assertZoneAccess(conn, req, resolvedZoneId);
    if (threshold.created_by !== userId && req.user.user_type !== 'admin' && !hasAccess) {
      await conn.rollback();
      conn.release();
      conn = null;
      return res.status(403).json({ error: 'Access denied' });
    }

    if (zone_id !== undefined || sensor_device_id !== undefined) {
      const [devices] = await conn.query(
        `
          SELECT d.device_id, d.zone_id
          FROM device d
          WHERE d.device_id = ?
        `,
        [resolvedSensorDeviceId]
      );

      if (devices.length === 0) {
        await conn.rollback();
        conn.release();
        conn = null;
        return res.status(404).json({ error: 'Device not found' });
      }

      if (Number(devices[0].zone_id) !== Number(resolvedZoneId)) {
        await conn.rollback();
        conn.release();
        conn = null;
        return res.status(400).json({ error: 'zone_id does not match the selected sensor device' });
      }
    }

    await validateThresholdActions(conn, resolvedZoneId, actions || []);

    const updates = [];
    const params = [];

    if (zone_id !== undefined) {
      updates.push('zone_id = ?');
      params.push(zone_id);
    }

    if (sensor_device_id !== undefined) {
      updates.push('sensor_device_id = ?');
      params.push(sensor_device_id);
    }

    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }

    if (sensor_metric_id !== undefined) {
      const [metrics] = await conn.query(
        'SELECT * FROM sensor_metric WHERE sensor_metric_id = ?',
        [sensor_metric_id]
      );
      if (metrics.length === 0) {
        await conn.rollback();
        conn.release();
        conn = null;
        return res.status(404).json({ error: 'Sensor metric not found' });
      }
      updates.push('sensor_metric_id = ?');
      params.push(sensor_metric_id);
    }

    if (threshold_up !== undefined) {
      updates.push('threshold_up = ?');
      params.push(threshold_up);
    }

    if (threshold_down !== undefined) {
      updates.push('threshold_down = ?');
      params.push(threshold_down);
    }

    if (alert_level !== undefined) {
      updates.push('alert_level = ?');
      params.push(alert_level);
    }

    if (cooldown_sec !== undefined) {
      updates.push('cooldown_sec = ?');
      params.push(cooldown_sec);
    }

    if (status !== undefined) {
      updates.push('status = ?');
      params.push(status);
    }

    if (updates.length === 0) {
      if (actions === undefined) {
        await conn.rollback();
        conn.release();
        conn = null;
        return res.status(400).json({ error: 'No updates provided' });
      }
    }

    if (updates.length > 0) {
      params.push(id);
      await conn.query(
        `UPDATE threshold_rule SET ${updates.join(', ')} WHERE threshold_id = ?`,
        params
      );
    }

    if (actions !== undefined) {
      await replaceThresholdActions(
        conn,
        Number(id),
        name !== undefined ? name : threshold.name,
        threshold.created_by || userId,
        actions
      );
    }

    await conn.commit();

    await logActivity({
      req,
      conn,
      category: 'threshold',
      actionKey: 'update',
      entityType: 'threshold',
      entityId: id,
      entityName: name !== undefined ? name : threshold.name,
      description: `Cap nhat nguong ${name !== undefined ? name : threshold.name}`,
      zoneId: Number(resolvedZoneId),
      thresholdId: Number(id),
      metadata: {
        before: {
          zone_id: threshold.zone_id,
          sensor_device_id: threshold.sensor_device_id,
          name: threshold.name,
          sensor_metric_id: threshold.sensor_metric_id,
          threshold_up: threshold.threshold_up,
          threshold_down: threshold.threshold_down,
          alert_level: threshold.alert_level,
          cooldown_sec: threshold.cooldown_sec,
          status: threshold.status,
        },
        after: {
          zone_id: zone_id ?? threshold.zone_id,
          sensor_device_id: sensor_device_id ?? threshold.sensor_device_id,
          name: name ?? threshold.name,
          sensor_metric_id: sensor_metric_id ?? threshold.sensor_metric_id,
          threshold_up: threshold_up ?? threshold.threshold_up,
          threshold_down: threshold_down ?? threshold.threshold_down,
          alert_level: alert_level ?? threshold.alert_level,
          cooldown_sec: cooldown_sec ?? threshold.cooldown_sec,
          status: status ?? threshold.status,
          action_count: Array.isArray(actions) ? actions.length : undefined,
        },
      },
    });

    conn.release();
    conn = null;

    res.json({ message: 'Threshold updated successfully' });
  } catch (error) {
    if (conn) {
      try {
        await conn.rollback();
      } catch {}
      conn.release();
    }
    console.error('Error updating threshold:', error);
    res.status(500).json({ error: 'Failed to update threshold' });
  }
};

export const deleteThreshold = async (req, res) => {
  let conn;

  try {
    const { id } = req.params;
    const userId = req.user.user_id;

    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [thresholds] = await conn.query(
      'SELECT * FROM threshold_rule WHERE threshold_id = ?',
      [id]
    );

    if (thresholds.length === 0) {
      await conn.rollback();
      conn.release();
      conn = null;
      return res.status(404).json({ error: 'Threshold not found' });
    }

    const threshold = thresholds[0];
    const hasAccess = await assertZoneAccess(conn, req, threshold.zone_id);
    if (threshold.created_by !== userId && req.user.user_type !== 'admin' && !hasAccess) {
      await conn.rollback();
      conn.release();
      conn = null;
      return res.status(403).json({ error: 'Access denied' });
    }

    const [linkedActions] = await conn.query(
      'SELECT action_id FROM threshold_action WHERE threshold_id = ?',
      [id]
    );
    const actionIds = linkedActions.map((item) => item.action_id);

    await conn.query('DELETE FROM threshold_action WHERE threshold_id = ?', [id]);
    await conn.query('DELETE FROM alert WHERE threshold_rule_id = ?', [id]);
    await conn.query('DELETE FROM threshold_rule WHERE threshold_id = ?', [id]);
    await cleanupOrphanActions(conn, actionIds);

    await conn.commit();

    await logActivity({
      req,
      conn,
      category: 'threshold',
      actionKey: 'delete',
      entityType: 'threshold',
      entityId: id,
      entityName: threshold.name,
      description: `Xoa nguong ${threshold.name}`,
      zoneId: threshold.zone_id,
      thresholdId: Number(id),
      metadata: {
        action_count: actionIds.length,
      },
    });

    conn.release();
    conn = null;

    res.json({ message: 'Threshold deleted successfully' });
  } catch (error) {
    if (conn) {
      try {
        await conn.rollback();
      } catch {}
      conn.release();
    }
    console.error('Error deleting threshold:', error);
    res.status(500).json({ error: 'Failed to delete threshold' });
  }
};
