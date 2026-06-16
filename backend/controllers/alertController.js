import pool from '../config/database.js';
import { logActivity } from '../services/activityLogService.js';

const canAccessZone = async (conn, req, zoneId) => {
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

const buildAlertSelect = () => `
  SELECT
    a.*,
    tr.zone_id,
    tr.name AS threshold_name,
    tr.threshold_up,
    tr.threshold_down,
    z.name AS zone_name,
    d.name AS device_name,
    sm.metric_key,
    sm.display_name AS metric_display_name,
    sm.unit
  FROM alert a
  JOIN threshold_rule tr ON a.threshold_rule_id = tr.threshold_id
  JOIN zone z ON tr.zone_id = z.zone_id
  JOIN device d ON tr.sensor_device_id = d.device_id
  JOIN sensor_metric sm ON tr.sensor_metric_id = sm.sensor_metric_id
`;

export const getAlerts = async (req, res) => {
  try {
    const { zone_id, status, alert_level, limit = 50, offset = 0 } = req.query;
    const userId = req.user.user_id;
    const userType = req.user.user_type;

    let query = buildAlertSelect();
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

    if (status) {
      whereConditions.push('a.status = ?');
      params.push(status);
    }

    if (alert_level) {
      whereConditions.push('a.alert_level = ?');
      params.push(alert_level);
    }

    if (whereConditions.length > 0) {
      query += ` WHERE ${whereConditions.join(' AND ')}`;
    }

    query += ' ORDER BY a.triggered_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit, 10), parseInt(offset, 10));

    const [alerts] = await pool.query(query, params);
    res.json(alerts);
  } catch (error) {
    console.error('Error fetching alerts:', error);
    res.status(500).json({ error: 'Failed to fetch alerts' });
  }
};

export const getAlertById = async (req, res) => {
  let conn;

  try {
    const { id } = req.params;

    conn = await pool.getConnection();
    const [alerts] = await conn.query(
      `${buildAlertSelect()} WHERE a.alert_id = ?`,
      [id]
    );

    if (alerts.length === 0) {
      conn.release();
      conn = null;
      return res.status(404).json({ error: 'Alert not found' });
    }

    const hasAccess = await canAccessZone(conn, req, alerts[0].zone_id);
    if (!hasAccess) {
      conn.release();
      conn = null;
      return res.status(403).json({ error: 'Access denied' });
    }

    conn.release();
    conn = null;
    res.json(alerts[0]);
  } catch (error) {
    if (conn) conn.release();
    console.error('Error fetching alert:', error);
    res.status(500).json({ error: 'Failed to fetch alert' });
  }
};

export const acknowledgeAlert = async (req, res) => {
  let conn;

  try {
    const { id } = req.params;

    conn = await pool.getConnection();
    const [alerts] = await conn.query(
      `
        SELECT a.alert_id, a.status, tr.zone_id, z.name AS zone_name, tr.name AS threshold_name
        FROM alert a
        JOIN threshold_rule tr ON a.threshold_rule_id = tr.threshold_id
        JOIN zone z ON z.zone_id = tr.zone_id
        WHERE a.alert_id = ?
      `,
      [id]
    );

    if (alerts.length === 0) {
      conn.release();
      conn = null;
      return res.status(404).json({ error: 'Alert not found' });
    }

    const hasAccess = await canAccessZone(conn, req, alerts[0].zone_id);
    if (!hasAccess) {
      conn.release();
      conn = null;
      return res.status(403).json({ error: 'Access denied' });
    }

    await conn.query(
      `
        UPDATE alert
        SET status = CASE WHEN status = 'new' THEN 'viewed' ELSE status END,
            view_at = COALESCE(view_at, NOW())
        WHERE alert_id = ?
      `,
      [id]
    );

    await logActivity({
      req,
      conn,
      category: 'alert',
      actionKey: 'acknowledge',
      entityType: 'alert',
      entityId: id,
      entityName: alerts[0].threshold_name || `Alert ${id}`,
      description: `Da xem canh bao ${alerts[0].threshold_name || id}`,
      zoneId: alerts[0].zone_id,
      zoneName: alerts[0].zone_name,
      alertId: Number(id),
      metadata: {
        previous_status: alerts[0].status,
        next_status: alerts[0].status === 'new' ? 'viewed' : alerts[0].status,
      },
    });

    conn.release();
    conn = null;
    res.json({ message: 'Alert acknowledged' });
  } catch (error) {
    if (conn) conn.release();
    console.error('Error acknowledging alert:', error);
    res.status(500).json({ error: 'Failed to acknowledge alert' });
  }
};

export const markAlertAsResolved = async (req, res) => {
  let conn;

  try {
    const { id } = req.params;
    const userId = req.user.user_id;

    conn = await pool.getConnection();
    const [alerts] = await conn.query(
      `
        SELECT a.alert_id, a.status, tr.zone_id, z.name AS zone_name, tr.name AS threshold_name
        FROM alert a
        JOIN threshold_rule tr ON a.threshold_rule_id = tr.threshold_id
        JOIN zone z ON z.zone_id = tr.zone_id
        WHERE a.alert_id = ?
      `,
      [id]
    );

    if (alerts.length === 0) {
      conn.release();
      conn = null;
      return res.status(404).json({ error: 'Alert not found' });
    }

    const hasAccess = await canAccessZone(conn, req, alerts[0].zone_id);
    if (!hasAccess) {
      conn.release();
      conn = null;
      return res.status(403).json({ error: 'Access denied' });
    }

    await conn.query(
      `
        UPDATE alert
        SET status = 'resolved', resolved_at = NOW(), resolved_by = ?
        WHERE alert_id = ?
      `,
      [userId, id]
    );

    await conn.query(
      `
        UPDATE threshold_rule
        SET current_alert_id = NULL
        WHERE current_alert_id = ?
      `,
      [id]
    );

    await logActivity({
      req,
      conn,
      category: 'alert',
      actionKey: 'resolve',
      entityType: 'alert',
      entityId: id,
      entityName: alerts[0].threshold_name || `Alert ${id}`,
      description: `Da xu ly canh bao ${alerts[0].threshold_name || id}`,
      zoneId: alerts[0].zone_id,
      zoneName: alerts[0].zone_name,
      alertId: Number(id),
      metadata: {
        previous_status: alerts[0].status,
        next_status: 'resolved',
      },
    });

    conn.release();
    conn = null;
    res.json({ message: 'Alert marked as resolved' });
  } catch (error) {
    if (conn) conn.release();
    console.error('Error marking alert as resolved:', error);
    res.status(500).json({ error: 'Failed to mark alert as resolved' });
  }
};

export const deleteAlert = async (req, res) => {
  let conn;

  try {
    const { id } = req.params;

    conn = await pool.getConnection();
    const [alerts] = await conn.query(
      `
        SELECT a.alert_id, a.status, tr.zone_id, z.name AS zone_name, tr.name AS threshold_name
        FROM alert a
        JOIN threshold_rule tr ON a.threshold_rule_id = tr.threshold_id
        JOIN zone z ON z.zone_id = tr.zone_id
        WHERE a.alert_id = ?
      `,
      [id]
    );

    if (alerts.length === 0) {
      conn.release();
      conn = null;
      return res.status(404).json({ error: 'Alert not found' });
    }

    const hasAccess = await canAccessZone(conn, req, alerts[0].zone_id);
    if (!hasAccess) {
      conn.release();
      conn = null;
      return res.status(403).json({ error: 'Access denied' });
    }

    if (alerts[0].status !== 'resolved') {
      conn.release();
      conn = null;
      return res.status(400).json({ error: 'Can only delete resolved alerts' });
    }

    await conn.query('DELETE FROM alert WHERE alert_id = ?', [id]);

    await logActivity({
      req,
      conn,
      category: 'alert',
      actionKey: 'delete',
      entityType: 'alert',
      entityId: id,
      entityName: alerts[0].threshold_name || `Alert ${id}`,
      description: `Xoa canh bao ${alerts[0].threshold_name || id}`,
      zoneId: alerts[0].zone_id,
      zoneName: alerts[0].zone_name,
      alertId: Number(id),
      metadata: {
        previous_status: alerts[0].status,
      },
    });

    conn.release();
    conn = null;
    res.json({ message: 'Alert deleted successfully' });
  } catch (error) {
    if (conn) conn.release();
    console.error('Error deleting alert:', error);
    res.status(500).json({ error: 'Failed to delete alert' });
  }
};

export const assignAlertToUsers = async (_req, res) => {
  res.status(501).json({
    error: 'Alert assignment is not supported in the current schema design',
  });
};
