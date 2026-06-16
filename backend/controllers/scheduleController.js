import pool from '../config/database.js';
import { getCommandSchemaCompat } from '../services/schemaCompatService.js';
import { logActivity } from '../services/activityLogService.js';

const DAY_LABELS = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 0,
};

const timeToMinutes = (timeString) => {
  if (!timeString) return null;
  const [hours, minutes] = timeString.split(':').map(Number);
  return hours * 60 + minutes;
};

const isScheduleRunningNow = (schedule) => {
  if (schedule.status !== 'active' || !schedule.start_time) {
    return false;
  }

  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = timeToMinutes(schedule.start_time);
  const endMinutes = schedule.end_time ? timeToMinutes(schedule.end_time) : startMinutes;

  if (startMinutes === null || endMinutes === null) {
    return false;
  }

  if (currentMinutes < startMinutes || currentMinutes > endMinutes) {
    return false;
  }

  if (schedule.repeat_type === 'daily') {
    return true;
  }

  if (schedule.repeat_type === 'weekly') {
    const dayIndex = now.getDay();
    return Array.isArray(schedule.repeat_day) && schedule.repeat_day.some((day) => DAY_LABELS[day] === dayIndex);
  }

  if (schedule.repeat_type === 'specific_date') {
    return schedule.specific_day === now.toISOString().slice(0, 10);
  }

  return false;
};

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

const cleanupOrphanActions = async (conn, actionIds) => {
  for (const actionId of actionIds) {
    const [[usage]] = await conn.query(
      `
        SELECT
          (SELECT COUNT(*) FROM schedule_action WHERE action_id = ?) AS schedule_count,
          (SELECT COUNT(*) FROM threshold_action WHERE action_id = ?) AS threshold_count
      `,
      [actionId, actionId]
    );

    if (usage.schedule_count === 0 && usage.threshold_count === 0) {
      await conn.query('DELETE FROM action_control WHERE action_id = ?', [actionId]);
      await conn.query('DELETE FROM action_set_value WHERE action_id = ?', [actionId]);
      await conn.query('DELETE FROM action_notify WHERE action_id = ?', [actionId]);
      await conn.query('DELETE FROM action WHERE action_id = ?', [actionId]);
    }
  }
};

const fetchScheduleActions = async (conn, scheduleIds) => {
  const { deviceTypeCommandIdColumn, actionControlCommandColumn } = await getCommandSchemaCompat(conn);

  if (scheduleIds.length === 0) {
    return [];
  }

  const [actions] = await conn.query(
    `
      SELECT
        sa.schedule_id,
        sa.action_id,
        sa.action_order,
        a.action_type,
        a.name AS action_name,
        ac.duration_minute,
        ac.target_device_id,
        ac.${actionControlCommandColumn} AS device_type_command_id,
        d.name AS target_device_name,
        dtc.command_key,
        dtc.display_name AS command_name,
        dtc.payload_on,
        dtc.payload_off,
        dtc.payload_template
      FROM schedule_action sa
      JOIN action a ON sa.action_id = a.action_id
      LEFT JOIN action_control ac ON ac.action_id = a.action_id
      LEFT JOIN device d ON ac.target_device_id = d.device_id
      LEFT JOIN device_type_command dtc ON ac.${actionControlCommandColumn} = dtc.${deviceTypeCommandIdColumn}
      WHERE sa.schedule_id IN (?)
      ORDER BY sa.schedule_id ASC, sa.action_order ASC
    `,
    [scheduleIds]
  );

  return actions;
};

const attachScheduleActions = async (conn, schedules) => {
  const scheduleIds = schedules.map((item) => item.schedule_id);
  const actions = await fetchScheduleActions(conn, scheduleIds);
  const actionMap = actions.reduce((acc, action) => {
    if (!acc[action.schedule_id]) acc[action.schedule_id] = [];
    acc[action.schedule_id].push(action);
    return acc;
  }, {});

  return schedules.map((schedule) => {
    const normalizedRepeatDay = schedule.repeat_day ? JSON.parse(schedule.repeat_day) : null;
    const normalized = {
      ...schedule,
      name: schedule.name,
      schedule_name: schedule.name,
      repeat_day: normalizedRepeatDay,
      is_enabled: schedule.status === 'active',
      actions: actionMap[schedule.schedule_id] || [],
    };

    return {
      ...normalized,
      is_active_now: isScheduleRunningNow(normalized),
    };
  });
};

const validateActionPayload = async (conn, zoneId, actions) => {
  const { deviceTypeCommandIdColumn } = await getCommandSchemaCompat(conn);

  if (!Array.isArray(actions) || actions.length === 0) {
    throw new Error('At least one control action is required');
  }

  for (const item of actions) {
    if (!item.target_device_id || !item.device_type_command_id) {
      throw new Error('Each action requires target_device_id and device_type_command_id');
    }

    const [targetDevices] = await conn.query(
      `
        SELECT d.device_id, d.zone_id, dt.category
        FROM device d
        JOIN device_type dt ON d.device_type_id = dt.device_type_id
        WHERE d.device_id = ?
      `,
      [item.target_device_id]
    );

    if (
      targetDevices.length === 0 ||
      Number(targetDevices[0].zone_id) !== Number(zoneId) ||
      targetDevices[0].category !== 'control'
    ) {
      throw new Error('Scheduled actions must target a control device inside the selected zone');
    }

    const [commands] = await conn.query(
      `SELECT * FROM device_type_command WHERE ${deviceTypeCommandIdColumn} = ?`,
      [item.device_type_command_id]
    );

    if (commands.length === 0) {
      throw new Error('Control command not found');
    }
  }
};

const createScheduleActions = async (conn, scheduleId, scheduleName, createdBy, actions) => {
  const { deviceTypeCommandIdColumn, actionControlCommandColumn } = await getCommandSchemaCompat(conn);
  let order = 1;

  for (const item of actions) {
    const [commands] = await conn.query(
      `SELECT * FROM device_type_command WHERE ${deviceTypeCommandIdColumn} = ?`,
      [item.device_type_command_id]
    );

    const [actionResult] = await conn.query(
      `
        INSERT INTO action (action_type, name, created_by)
        VALUES ('control', ?, ?)
      `,
      [
        item.name || `${scheduleName} · ${commands[0].display_name || commands[0].command_key}`,
        createdBy,
      ]
    );

    await conn.query(
      `
        INSERT INTO action_control (action_id, duration_minute, target_device_id, ${actionControlCommandColumn})
        VALUES (?, ?, ?, ?)
      `,
      [
        actionResult.insertId,
        item.duration_minute ?? null,
        item.target_device_id,
        item.device_type_command_id,
      ]
    );

    await conn.query(
      `
        INSERT INTO schedule_action (schedule_id, action_id, action_order)
        VALUES (?, ?, ?)
      `,
      [scheduleId, actionResult.insertId, item.action_order || order]
    );

    order += 1;
  }
};

export const getSchedules = async (req, res) => {
  let conn;

  try {
    const { zone_id, device_id, status, limit = 50, offset = 0 } = req.query;
    const userId = req.user.user_id;
    const userType = req.user.user_type;

    conn = await pool.getConnection();

    let query = `
      SELECT
        s.*,
        z.name AS zone_name,
        d.name AS device_name
      FROM schedule s
      JOIN zone z ON s.zone_id = z.zone_id
      LEFT JOIN device d ON s.device_id = d.device_id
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
      whereConditions.push('s.zone_id = ?');
      params.push(zone_id);
    }

    if (device_id) {
      whereConditions.push('s.device_id = ?');
      params.push(device_id);
    }

    if (status) {
      whereConditions.push('s.status = ?');
      params.push(status);
    }

    if (whereConditions.length > 0) {
      query += ` WHERE ${whereConditions.join(' AND ')}`;
    }

    query += ' ORDER BY s.start_time ASC, s.updated_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit, 10), parseInt(offset, 10));

    const [schedules] = await conn.query(query, params);
    const payload = await attachScheduleActions(conn, schedules);

    conn.release();
    conn = null;
    res.json(payload);
  } catch (error) {
    if (conn) conn.release();
    console.error('Error fetching schedules:', error);
    res.status(500).json({ error: 'Failed to fetch schedules' });
  }
};

export const getScheduleById = async (req, res) => {
  let conn;

  try {
    const { id } = req.params;

    conn = await pool.getConnection();
    const [schedules] = await conn.query(
      `
        SELECT
          s.*,
          z.name AS zone_name,
          d.name AS device_name
        FROM schedule s
        JOIN zone z ON s.zone_id = z.zone_id
        LEFT JOIN device d ON s.device_id = d.device_id
        WHERE s.schedule_id = ?
      `,
      [id]
    );

    if (schedules.length === 0) {
      conn.release();
      conn = null;
      return res.status(404).json({ error: 'Schedule not found' });
    }

    const payload = await attachScheduleActions(conn, schedules);
    conn.release();
    conn = null;
    res.json(payload[0]);
  } catch (error) {
    if (conn) conn.release();
    console.error('Error fetching schedule:', error);
    res.status(500).json({ error: 'Failed to fetch schedule' });
  }
};

export const createSchedule = async (req, res) => {
  let conn;

  try {
    const {
      zone_id,
      name,
      device_id,
      repeat_type,
      repeat_day,
      specific_day,
      start_time,
      end_time,
      status,
      actions = [],
    } = req.body;
    const userId = req.user.user_id;

    if (!zone_id || !name || !repeat_type || !start_time) {
      return res.status(400).json({
        error: 'zone_id, name, repeat_type, and start_time are required',
      });
    }

    if (!['daily', 'weekly', 'specific_date'].includes(repeat_type)) {
      return res.status(400).json({
        error: 'repeat_type must be one of: daily, weekly, specific_date',
      });
    }

    conn = await pool.getConnection();
    await conn.beginTransaction();

    const hasAccess = await canAccessZone(conn, req, zone_id);
    if (!hasAccess) {
      await conn.rollback();
      conn.release();
      conn = null;
      return res.status(403).json({ error: 'Access denied' });
    }

    const [zones] = await conn.query('SELECT zone_id, name FROM zone WHERE zone_id = ?', [zone_id]);
    if (zones.length === 0) {
      await conn.rollback();
      conn.release();
      conn = null;
      return res.status(404).json({ error: 'Zone not found' });
    }

    if (device_id) {
      const [devices] = await conn.query(
        'SELECT device_id, zone_id FROM device WHERE device_id = ?',
        [device_id]
      );

      if (devices.length === 0) {
        await conn.rollback();
        conn.release();
        conn = null;
        return res.status(404).json({ error: 'Device not found' });
      }

      if (Number(devices[0].zone_id) !== Number(zone_id)) {
        await conn.rollback();
        conn.release();
        conn = null;
        return res.status(400).json({ error: 'device_id does not belong to the selected zone' });
      }
    }

    const normalizedRepeatDay = Array.isArray(repeat_day)
      ? repeat_day
      : typeof repeat_day === 'string' && repeat_day
        ? JSON.parse(repeat_day)
        : null;

    try {
      await validateActionPayload(conn, zone_id, actions);
    } catch (validationError) {
      await conn.rollback();
      conn.release();
      conn = null;
      return res.status(400).json({ error: validationError.message });
    }

    const [result] = await conn.query(
      `
        INSERT INTO schedule (
          zone_id,
          device_id,
          name,
          repeat_type,
          repeat_day,
          specific_day,
          start_time,
          end_time,
          status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        zone_id,
        device_id || null,
        name,
        repeat_type,
        normalizedRepeatDay ? JSON.stringify(normalizedRepeatDay) : null,
        specific_day || null,
        start_time,
        end_time || null,
        status || 'active',
      ]
    );

    await createScheduleActions(conn, result.insertId, name, userId, actions);
    await conn.commit();

    await logActivity({
      req,
      conn,
      category: 'schedule',
      actionKey: 'create',
      entityType: 'schedule',
      entityId: result.insertId,
      entityName: name,
      description: `Tao lich trinh ${name}`,
      zoneId: Number(zone_id),
      zoneName: zones[0]?.name || null,
      scheduleId: result.insertId,
      metadata: {
        repeat_type,
        start_time,
        end_time: end_time || null,
        action_count: actions.length,
      },
    });

    conn.release();
    conn = null;

    res.status(201).json({
      message: 'Schedule created successfully',
      schedule_id: result.insertId,
    });
  } catch (error) {
    if (conn) {
      try {
        await conn.rollback();
      } finally {
        conn.release();
      }
    }
    console.error('Error creating schedule:', error);
    res.status(500).json({ error: 'Failed to create schedule' });
  }
};

export const updateSchedule = async (req, res) => {
  let conn;

  try {
    const { id } = req.params;
    const {
      zone_id,
      name,
      device_id,
      repeat_type,
      repeat_day,
      specific_day,
      start_time,
      end_time,
      status,
      actions,
    } = req.body;

    conn = await pool.getConnection();
    const [schedules] = await conn.query(
      'SELECT * FROM schedule WHERE schedule_id = ?',
      [id]
    );

    if (schedules.length === 0) {
      conn.release();
      conn = null;
      return res.status(404).json({ error: 'Schedule not found' });
    }

    const schedule = schedules[0];
    const resolvedZoneId = zone_id || schedule.zone_id;
    const hasAccess = await canAccessZone(conn, req, resolvedZoneId);
    if (!hasAccess) {
      conn.release();
      conn = null;
      return res.status(403).json({ error: 'Access denied' });
    }

    const updates = [];
    const params = [];

    if (zone_id !== undefined) {
      updates.push('zone_id = ?');
      params.push(zone_id);
    }
    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (device_id !== undefined) {
      updates.push('device_id = ?');
      params.push(device_id || null);
    }
    if (repeat_type !== undefined) {
      if (!['daily', 'weekly', 'specific_date'].includes(repeat_type)) {
        conn.release();
        conn = null;
        return res.status(400).json({
          error: 'repeat_type must be one of: daily, weekly, specific_date',
        });
      }
      updates.push('repeat_type = ?');
      params.push(repeat_type);
    }
    if (repeat_day !== undefined) {
      const normalizedRepeatDay = Array.isArray(repeat_day)
        ? repeat_day
        : typeof repeat_day === 'string' && repeat_day
          ? JSON.parse(repeat_day)
          : null;
      updates.push('repeat_day = ?');
      params.push(normalizedRepeatDay ? JSON.stringify(normalizedRepeatDay) : null);
    }
    if (specific_day !== undefined) {
      updates.push('specific_day = ?');
      params.push(specific_day);
    }
    if (start_time !== undefined) {
      updates.push('start_time = ?');
      params.push(start_time);
    }
    if (end_time !== undefined) {
      updates.push('end_time = ?');
      params.push(end_time);
    }
    if (status !== undefined) {
      updates.push('status = ?');
      params.push(status);
    }

    if (updates.length === 0 && actions === undefined) {
      conn.release();
      conn = null;
      return res.status(400).json({ error: 'No updates provided' });
    }

    await conn.beginTransaction();

    if (updates.length > 0) {
      params.push(id);
      await conn.query(
        `UPDATE schedule SET ${updates.join(', ')} WHERE schedule_id = ?`,
        params
      );
    }

    if (actions !== undefined) {
      try {
        await validateActionPayload(conn, resolvedZoneId, actions);
      } catch (validationError) {
        await conn.rollback();
        conn.release();
        conn = null;
        return res.status(400).json({ error: validationError.message });
      }

      const [existingActionRows] = await conn.query(
        'SELECT action_id FROM schedule_action WHERE schedule_id = ?',
        [id]
      );
      const existingActionIds = existingActionRows.map((item) => item.action_id);

      await conn.query('DELETE FROM schedule_action WHERE schedule_id = ?', [id]);
      await createScheduleActions(
        conn,
        Number(id),
        name || schedule.name,
        req.user.user_id,
        actions
      );
      await cleanupOrphanActions(conn, existingActionIds);
    }

    await conn.commit();

    await logActivity({
      req,
      conn,
      category: 'schedule',
      actionKey: 'update',
      entityType: 'schedule',
      entityId: id,
      entityName: name || schedule.name,
      description: `Cap nhat lich trinh ${name || schedule.name}`,
      zoneId: Number(resolvedZoneId),
      scheduleId: Number(id),
      metadata: {
        before: {
          name: schedule.name,
          repeat_type: schedule.repeat_type,
          start_time: schedule.start_time,
          end_time: schedule.end_time,
          status: schedule.status,
        },
        after: {
          name: name ?? schedule.name,
          repeat_type: repeat_type ?? schedule.repeat_type,
          start_time: start_time ?? schedule.start_time,
          end_time: end_time ?? schedule.end_time,
          status: status ?? schedule.status,
          action_count: Array.isArray(actions) ? actions.length : undefined,
        },
      },
    });

    conn.release();
    conn = null;

    res.json({ message: 'Schedule updated successfully' });
  } catch (error) {
    if (conn) {
      try {
        await conn.rollback();
      } finally {
        conn.release();
      }
    }
    console.error('Error updating schedule:', error);
    res.status(500).json({ error: 'Failed to update schedule' });
  }
};

export const deleteSchedule = async (req, res) => {
  let conn;

  try {
    const { id } = req.params;

    conn = await pool.getConnection();
    const [schedules] = await conn.query(
      'SELECT * FROM schedule WHERE schedule_id = ?',
      [id]
    );

    if (schedules.length === 0) {
      conn.release();
      conn = null;
      return res.status(404).json({ error: 'Schedule not found' });
    }

    const hasAccess = await canAccessZone(conn, req, schedules[0].zone_id);
    if (!hasAccess) {
      conn.release();
      conn = null;
      return res.status(403).json({ error: 'Access denied' });
    }

    await conn.beginTransaction();

    const [actionRows] = await conn.query(
      'SELECT action_id FROM schedule_action WHERE schedule_id = ?',
      [id]
    );
    const actionIds = actionRows.map((item) => item.action_id);

    await conn.query('DELETE FROM schedule_action WHERE schedule_id = ?', [id]);
    await conn.query('DELETE FROM schedule WHERE schedule_id = ?', [id]);
    await cleanupOrphanActions(conn, actionIds);

    await conn.commit();

    await logActivity({
      req,
      conn,
      category: 'schedule',
      actionKey: 'delete',
      entityType: 'schedule',
      entityId: id,
      entityName: schedules[0].name,
      description: `Xoa lich trinh ${schedules[0].name}`,
      zoneId: schedules[0].zone_id,
      scheduleId: Number(id),
      metadata: {
        action_count: actionIds.length,
      },
    });

    conn.release();
    conn = null;

    res.json({ message: 'Schedule deleted successfully' });
  } catch (error) {
    if (conn) {
      try {
        await conn.rollback();
      } finally {
        conn.release();
      }
    }
    console.error('Error deleting schedule:', error);
    res.status(500).json({ error: 'Failed to delete schedule' });
  }
};
