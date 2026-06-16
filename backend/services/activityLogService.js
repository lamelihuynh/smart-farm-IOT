import pool from '../config/database.js';

const ACTIVITY_LOG_CREATE_SQL = `
  CREATE TABLE IF NOT EXISTS activity_log (
    activity_log_id BIGINT NOT NULL AUTO_INCREMENT,
    category VARCHAR(50) NOT NULL,
    action_key VARCHAR(50) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id VARCHAR(100) NULL,
    entity_name VARCHAR(150) NULL,
    description TEXT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'success',
    user_id INT NULL,
    user_name VARCHAR(150) NULL,
    user_role VARCHAR(30) NULL,
    zone_id INT NULL,
    zone_name VARCHAR(100) NULL,
    device_id INT NULL,
    device_name VARCHAR(150) NULL,
    alert_id INT NULL,
    threshold_id INT NULL,
    schedule_id INT NULL,
    ip_address VARCHAR(64) NULL,
    user_agent VARCHAR(255) NULL,
    metadata JSON NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (activity_log_id),
    INDEX idx_activity_created_at (created_at),
    INDEX idx_activity_category_action (category, action_key),
    INDEX idx_activity_entity (entity_type, entity_id),
    INDEX idx_activity_user (user_id),
    INDEX idx_activity_zone (zone_id),
    INDEX idx_activity_device (device_id),
    INDEX idx_activity_alert (alert_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`;

let schemaEnsured = false;

const safeJsonStringify = (value) => {
  if (value === undefined) return null;
  if (value === null) return null;

  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
};

const extractIpAddress = (req) => {
  if (!req) return null;

  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }

  return req.ip || req.socket?.remoteAddress || null;
};

const resolveActorSnapshot = async (conn, req, overrides = {}) => {
  const actor = {
    userId: overrides.userId ?? req?.user?.user_id ?? null,
    userName: overrides.userName ?? req?.user?.user_name ?? null,
    userRole: overrides.userRole ?? req?.user?.user_type ?? null,
  };

  if (!actor.userId || (actor.userName && actor.userRole)) {
    return actor;
  }

  const [rows] = await conn.query(
    'SELECT user_name, user_type FROM user WHERE user_id = ? LIMIT 1',
    [actor.userId]
  );

  if (rows.length > 0) {
    actor.userName = actor.userName || rows[0].user_name || null;
    actor.userRole = actor.userRole || rows[0].user_type || null;
  }

  return actor;
};

export const ensureActivityLogSchema = async () => {
  if (schemaEnsured) {
    return;
  }

  const conn = await pool.getConnection();
  try {
    await conn.query(ACTIVITY_LOG_CREATE_SQL);
    schemaEnsured = true;
  } finally {
    conn.release();
  }
};

export const logActivity = async (entry = {}) => {
  const externalConn = entry.conn || null;
  const conn = externalConn || await pool.getConnection();

  try {
    if (!schemaEnsured) {
      await conn.query(ACTIVITY_LOG_CREATE_SQL);
      schemaEnsured = true;
    }

    const actor = await resolveActorSnapshot(conn, entry.req, entry);
    await conn.query(
      `
        INSERT INTO activity_log (
          category,
          action_key,
          entity_type,
          entity_id,
          entity_name,
          description,
          status,
          user_id,
          user_name,
          user_role,
          zone_id,
          zone_name,
          device_id,
          device_name,
          alert_id,
          threshold_id,
          schedule_id,
          ip_address,
          user_agent,
          metadata
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        entry.category || 'system',
        entry.actionKey || 'unknown',
        entry.entityType || 'system',
        entry.entityId !== undefined && entry.entityId !== null ? String(entry.entityId) : null,
        entry.entityName || null,
        entry.description || null,
        entry.status || 'success',
        actor.userId,
        actor.userName,
        actor.userRole,
        entry.zoneId ?? null,
        entry.zoneName || null,
        entry.deviceId ?? null,
        entry.deviceName || null,
        entry.alertId ?? null,
        entry.thresholdId ?? null,
        entry.scheduleId ?? null,
        entry.ipAddress || extractIpAddress(entry.req),
        entry.userAgent || entry.req?.headers?.['user-agent'] || null,
        safeJsonStringify(entry.metadata),
      ]
    );
  } catch (error) {
    console.error('[activity-log] Failed to write activity log:', error.message);
  } finally {
    if (!externalConn) {
      conn.release();
    }
  }
};
