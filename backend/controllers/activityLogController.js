import pool from '../config/database.js';
import { ensureActivityLogSchema } from '../services/activityLogService.js';

const normalizeFilterArray = (value) => {
  if (Array.isArray(value)) {
    return value.filter(Boolean).sort();
  }

  if (!value) {
    return [];
  }

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter(Boolean).sort() : [];
  } catch {
    return [];
  }
};

const buildPermissionClause = (req) => {
  if (req.user.user_type === 'admin' || req.user.user_type === 'viewer') {
    return { clause: '', params: [] };
  }

  return {
    clause: `
      AND (
        al.user_id = ?
        OR al.zone_id IN (
          SELECT z.zone_id
          FROM zone z
          LEFT JOIN zone_permission zp
            ON zp.zone_id = z.zone_id
           AND zp.user_id = ?
          WHERE z.created_by = ? OR zp.user_id = ?
        )
      )
    `,
    params: [req.user.user_id, req.user.user_id, req.user.user_id, req.user.user_id],
  };
};

export const getActivityLogs = async (req, res) => {
  let conn;

  try {
    await ensureActivityLogSchema();
    conn = await pool.getConnection();

    const {
      category = 'all',
      entity_type = 'all',
      action_key = 'all',
      status = 'all',
      user_id = 'all',
      zone_id = 'all',
      search = '',
      date_from,
      date_to,
      limit = 100,
      offset = 0,
    } = req.query;

    const params = [];
    const filters = ['1 = 1'];
    const permission = buildPermissionClause(req);

    if (category !== 'all') {
      filters.push('al.category = ?');
      params.push(category);
    }

    if (entity_type !== 'all') {
      filters.push('al.entity_type = ?');
      params.push(entity_type);
    }

    if (action_key !== 'all') {
      filters.push('al.action_key = ?');
      params.push(action_key);
    }

    if (status !== 'all') {
      filters.push('al.status = ?');
      params.push(status);
    }

    if (user_id !== 'all') {
      filters.push('al.user_id = ?');
      params.push(Number(user_id));
    }

    if (zone_id !== 'all') {
      filters.push('al.zone_id = ?');
      params.push(Number(zone_id));
    }

    if (search && String(search).trim()) {
      filters.push(`
        (
          al.entity_name LIKE ?
          OR al.description LIKE ?
          OR al.user_name LIKE ?
          OR al.zone_name LIKE ?
          OR al.device_name LIKE ?
        )
      `);
      const keyword = `%${String(search).trim()}%`;
      params.push(keyword, keyword, keyword, keyword, keyword);
    }

    if (date_from) {
      filters.push('al.created_at >= ?');
      params.push(`${date_from} 00:00:00`);
    }

    if (date_to) {
      filters.push('al.created_at <= ?');
      params.push(`${date_to} 23:59:59`);
    }

    const baseWhere = `WHERE ${filters.join(' AND ')} ${permission.clause}`;
    const queryParams = [...params, ...permission.params];

    const [logs] = await conn.query(
      `
        SELECT
          al.activity_log_id,
          al.category,
          al.action_key,
          al.entity_type,
          al.entity_id,
          al.entity_name,
          al.description,
          al.status,
          al.user_id,
          al.user_name,
          al.user_role,
          al.zone_id,
          al.zone_name,
          al.device_id,
          al.device_name,
          al.alert_id,
          al.threshold_id,
          al.schedule_id,
          al.ip_address,
          al.user_agent,
          al.metadata,
          al.created_at
        FROM activity_log al
        ${baseWhere}
        ORDER BY al.created_at DESC, al.activity_log_id DESC
        LIMIT ? OFFSET ?
      `,
      [...queryParams, Number(limit), Number(offset)]
    );

    const [summaryRows] = await conn.query(
      `
        SELECT
          COUNT(*) AS total,
          COUNT(DISTINCT al.user_id) AS user_count,
          SUM(CASE WHEN DATE(al.created_at) = CURRENT_DATE() THEN 1 ELSE 0 END) AS today_count,
          SUM(CASE WHEN al.status = 'error' THEN 1 ELSE 0 END) AS error_count
        FROM activity_log al
        ${baseWhere}
      `,
      queryParams
    );

  const [filterRows] = await conn.query(
    `
      WITH filtered_logs AS (
        SELECT category, entity_type, action_key, status
        FROM activity_log al
        ${baseWhere}
      )
      SELECT
        (SELECT JSON_ARRAYAGG(category) FROM (SELECT DISTINCT category FROM filtered_logs WHERE category IS NOT NULL) t) AS categories,
        (SELECT JSON_ARRAYAGG(entity_type) FROM (SELECT DISTINCT entity_type FROM filtered_logs WHERE entity_type IS NOT NULL) t) AS entity_types,
        (SELECT JSON_ARRAYAGG(action_key) FROM (SELECT DISTINCT action_key FROM filtered_logs WHERE action_key IS NOT NULL) t) AS action_keys,
        (SELECT JSON_ARRAYAGG(status) FROM (SELECT DISTINCT status FROM filtered_logs WHERE status IS NOT NULL) t) AS statuses
    `,
    queryParams
  );


    conn.release();
    conn = null;

    const summary = summaryRows[0] || {};
    const filtersPayload = filterRows[0] || {};

    res.json({
      logs,
      summary: {
        total: Number(summary.total) || 0,
        user_count: Number(summary.user_count) || 0,
        today_count: Number(summary.today_count) || 0,
        error_count: Number(summary.error_count) || 0,
      },
      filter_options: {
        categories: normalizeFilterArray(filtersPayload.categories),
        entity_types: normalizeFilterArray(filtersPayload.entity_types),
        action_keys: normalizeFilterArray(filtersPayload.action_keys),
        statuses: normalizeFilterArray(filtersPayload.statuses),
      },
    });
  } catch (error) {
    if (conn) conn.release();
    console.error('Error fetching activity logs:', error);
    res.status(500).json({ error: 'Failed to fetch activity logs' });
  }
};
