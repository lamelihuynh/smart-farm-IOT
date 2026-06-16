import pool from '../config/database.js';
import { getCommandSchemaCompat } from './schemaCompatService.js';
import { executeScheduleActions } from './actionService.js';
import { logActivity } from './activityLogService.js';

const DAY_LABELS = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 0,
};

const DEFAULT_INTERVAL_MS = Number(process.env.SCHEDULE_WORKER_INTERVAL_MS || 30000);
const executionCache = new Map();
let workerTimer = null;
let isTickRunning = false;

const pad2 = (value) => String(value).padStart(2, '0');

const formatDateStamp = (date) =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

const formatMinuteStamp = (date) =>
  `${formatDateStamp(date)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

const normalizeRepeatDay = (repeatDay) => {
  if (!repeatDay) return null;
  if (Array.isArray(repeatDay)) return repeatDay;

  try {
    return JSON.parse(repeatDay);
  } catch {
    return null;
  }
};

const normalizeSpecificDay = (specificDay) => {
  if (!specificDay) return null;

  if (specificDay instanceof Date && !Number.isNaN(specificDay.getTime())) {
    return formatDateStamp(specificDay);
  }

  return String(specificDay).slice(0, 10);
};

const isScheduleDueNow = (schedule, now = new Date()) => {
  if (schedule.status !== 'active' || !schedule.start_time) {
    return false;
  }

  const currentTime = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const startTime = String(schedule.start_time).slice(0, 5);
  if (currentTime !== startTime) {
    return false;
  }

  if (schedule.repeat_type === 'daily') {
    return true;
  }

  if (schedule.repeat_type === 'weekly') {
    const repeatDay = normalizeRepeatDay(schedule.repeat_day);
    return Array.isArray(repeatDay) && repeatDay.some((day) => {
      if (typeof day === 'number') {
        return day === now.getDay();
      }

      return DAY_LABELS[day] === now.getDay();
    });
  }

  if (schedule.repeat_type === 'specific_date') {
    return normalizeSpecificDay(schedule.specific_day) === formatDateStamp(now);
  }

  return false;
};

const isTimeDueNow = (timeValue, now = new Date()) => {
  if (!timeValue) {
    return false;
  }

  const currentTime = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  return String(timeValue).slice(0, 5) === currentTime;
};

const shouldTriggerStart = (schedule, now = new Date()) => isScheduleDueNow(schedule, now);

const shouldTriggerEnd = (schedule, now = new Date()) => {
  if (schedule.status !== 'active' || !schedule.end_time) {
    return false;
  }

  const startTime = schedule.start_time ? String(schedule.start_time).slice(0, 5) : null;
  const endTime = String(schedule.end_time).slice(0, 5);

  if (startTime && startTime === endTime) {
    return false;
  }

  if (!isTimeDueNow(schedule.end_time, now)) {
    return false;
  }

  if (schedule.repeat_type === 'daily') {
    return true;
  }

  if (schedule.repeat_type === 'weekly') {
    const repeatDay = normalizeRepeatDay(schedule.repeat_day);
    return Array.isArray(repeatDay) && repeatDay.some((day) => {
      if (typeof day === 'number') {
        return day === now.getDay();
      }

      return DAY_LABELS[day] === now.getDay();
    });
  }

  if (schedule.repeat_type === 'specific_date') {
    return normalizeSpecificDay(schedule.specific_day) === formatDateStamp(now);
  }

  return false;
};

const buildExecutionKey = (scheduleId, phase, now) => `${scheduleId}:${phase}:${formatMinuteStamp(now)}`;

const pruneExecutionCache = (now) => {
  const cutoff = now.getTime() - 24 * 60 * 60 * 1000;

  for (const [key, executedAt] of executionCache.entries()) {
    if (executedAt < cutoff) {
      executionCache.delete(key);
    }
  }
};

const fetchActiveSchedulesWithActions = async (conn) => {
  const { deviceTypeCommandIdColumn, actionControlCommandColumn } = await getCommandSchemaCompat(conn);

  const [schedules] = await conn.query(
    `
      SELECT
        s.schedule_id,
        s.zone_id,
        s.device_id,
        s.name,
        s.repeat_type,
        s.repeat_day,
        s.specific_day,
        s.start_time,
        s.end_time,
        s.status
      FROM schedule s
      WHERE s.status = 'active'
    `
  );

  if (schedules.length === 0) {
    return [];
  }

  const scheduleIds = schedules.map((item) => item.schedule_id);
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
      JOIN action a ON a.action_id = sa.action_id
      LEFT JOIN action_control ac ON ac.action_id = a.action_id
      LEFT JOIN device d ON d.device_id = ac.target_device_id
      LEFT JOIN device_type_command dtc
        ON dtc.${deviceTypeCommandIdColumn} = ac.${actionControlCommandColumn}
      WHERE sa.schedule_id IN (?)
      ORDER BY sa.schedule_id ASC, sa.action_order ASC, sa.action_id ASC
    `,
    [scheduleIds]
  );

  const actionMap = actions.reduce((acc, action) => {
    if (!acc[action.schedule_id]) acc[action.schedule_id] = [];
    acc[action.schedule_id].push(action);
    return acc;
  }, {});

  return schedules.map((schedule) => ({
    ...schedule,
    actions: actionMap[schedule.schedule_id] || [],
  }));
};

const runScheduleTick = async () => {
  if (isTickRunning) {
    return;
  }

  let conn;
  const now = new Date();
  isTickRunning = true;

  try {
    pruneExecutionCache(now);
    conn = await pool.getConnection();
    const schedules = await fetchActiveSchedulesWithActions(conn);

    for (const schedule of schedules) {
      if (!schedule.actions.length) {
        continue;
      }

      if (shouldTriggerStart(schedule, now)) {
        const startExecutionKey = buildExecutionKey(schedule.schedule_id, 'start', now);

        if (!executionCache.has(startExecutionKey)) {
          executionCache.set(startExecutionKey, now.getTime());
          await executeScheduleActions(conn, schedule.schedule_id, schedule.actions, { phase: 'start' });
          await logActivity({
            conn,
            category: 'automation',
            actionKey: 'schedule_start',
            entityType: 'schedule',
            entityId: schedule.schedule_id,
            entityName: schedule.name,
            description: `Worker kich hoat bat dau lich trinh ${schedule.name}`,
            zoneId: schedule.zone_id,
            scheduleId: schedule.schedule_id,
            metadata: {
              phase: 'start',
              action_count: schedule.actions.length,
              executed_at: formatMinuteStamp(now),
            },
          });
          console.log(
            `[SCHEDULE WORKER] Executed start phase for schedule ${schedule.schedule_id} (${schedule.name}) at ${formatMinuteStamp(now)}`
          );
        }
      }

      if (shouldTriggerEnd(schedule, now)) {
        const endExecutionKey = buildExecutionKey(schedule.schedule_id, 'end', now);

        if (!executionCache.has(endExecutionKey)) {
          executionCache.set(endExecutionKey, now.getTime());
          await executeScheduleActions(conn, schedule.schedule_id, schedule.actions, {
            phase: 'end',
            forceState: 'off',
          });
          await logActivity({
            conn,
            category: 'automation',
            actionKey: 'schedule_end',
            entityType: 'schedule',
            entityId: schedule.schedule_id,
            entityName: schedule.name,
            description: `Worker kich hoat ket thuc lich trinh ${schedule.name}`,
            zoneId: schedule.zone_id,
            scheduleId: schedule.schedule_id,
            metadata: {
              phase: 'end',
              action_count: schedule.actions.length,
              executed_at: formatMinuteStamp(now),
              forceState: 'off',
            },
          });
          console.log(
            `[SCHEDULE WORKER] Executed end phase for schedule ${schedule.schedule_id} (${schedule.name}) at ${formatMinuteStamp(now)}`
          );
        }
      }
    }
  } catch (error) {
    console.error('[SCHEDULE WORKER] Tick failed:', error.message);
  } finally {
    if (conn) conn.release();
    isTickRunning = false;
  }
};

export const startScheduleWorker = () => {
  if (String(process.env.SCHEDULE_WORKER_ENABLED || 'true').toLowerCase() === 'false') {
    console.log('[SCHEDULE WORKER] Disabled by SCHEDULE_WORKER_ENABLED=false');
    return null;
  }

  if (workerTimer) {
    return workerTimer;
  }

  workerTimer = setInterval(runScheduleTick, DEFAULT_INTERVAL_MS);
  console.log(`[SCHEDULE WORKER] Started with interval ${DEFAULT_INTERVAL_MS}ms`);

  runScheduleTick().catch((error) => {
    console.error('[SCHEDULE WORKER] Initial tick failed:', error.message);
  });

  return workerTimer;
};

export const stopScheduleWorker = () => {
  if (!workerTimer) {
    return;
  }

  clearInterval(workerTimer);
  workerTimer = null;
};
