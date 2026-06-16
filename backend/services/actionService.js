import pool from '../config/database.js';
import { getCommandSchemaCompat } from './schemaCompatService.js';

const ADAFRUIT_IO_USERNAME = process.env.ADAFRUIT_IO_USERNAME || 'xamnhach';
const ADAFRUIT_IO_KEY = process.env.ADAFRUIT_IO_KEY || process.env.AIO_KEY || '';
const ADAFRUIT_BASE_URL = `https://io.adafruit.com/api/v2/${ADAFRUIT_IO_USERNAME}`;
const autoOffTimers = new Map();

const parseJsonField = (value) => {
  if (!value) return null;
  if (typeof value === 'object') return value;

  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const resolveControlFeedKey = (controlParams) => {
  const parsed = parseJsonField(controlParams);
  if (!parsed || typeof parsed !== 'object') return null;
  return parsed.feed_key || parsed.feedKey || null;
};

const buildDefaultOffPayload = (command) => {
  if (command?.payload_off !== null && command?.payload_off !== undefined && command.payload_off !== '') {
    return String(command.payload_off);
  }

  return '0';
};

const inferCommandPayload = (command, currentState) => {
  const commandKey = String(command?.command_key || '').toLowerCase();
  const hasPayloadOn = command?.payload_on !== null && command?.payload_on !== undefined && command.payload_on !== '';
  const hasPayloadOff = command?.payload_off !== null && command?.payload_off !== undefined && command.payload_off !== '';

  if (commandKey.includes('toggle')) {
    const turningOn = currentState !== 'on';
    return {
      payload: turningOn
        ? String(hasPayloadOn ? command.payload_on : '1')
        : String(hasPayloadOff ? command.payload_off : '0'),
      nextState: turningOn ? 'on' : 'off',
      autoOffPayload: buildDefaultOffPayload(command),
    };
  }

  if (commandKey.includes('off') || commandKey.includes('stop') || commandKey.includes('disable')) {
    return {
      payload: String(hasPayloadOff ? command.payload_off : '0'),
      nextState: 'off',
      autoOffPayload: null,
    };
  }

  if (commandKey.includes('on') || commandKey.includes('start') || commandKey.includes('enable')) {
    return {
      payload: String(hasPayloadOn ? command.payload_on : '1'),
      nextState: 'on',
      autoOffPayload: buildDefaultOffPayload(command),
    };
  }

  if (hasPayloadOn) {
    return {
      payload: String(command.payload_on),
      nextState: 'on',
      autoOffPayload: buildDefaultOffPayload(command),
    };
  }

  if (hasPayloadOff) {
    return {
      payload: String(command.payload_off),
      nextState: 'off',
      autoOffPayload: null,
    };
  }

  return {
    payload: '1',
    nextState: 'on',
    autoOffPayload: '0',
  };
};

const publishToAdafruit = async (feedKey, value) => {
  if (!feedKey) {
    throw new Error('Control device is missing feed_key in control_params');
  }

  if (!ADAFRUIT_IO_KEY) {
    throw new Error('ADAFRUIT_IO_KEY is not configured');
  }

  const response = await fetch(`${ADAFRUIT_BASE_URL}/feeds/${feedKey}/data`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-AIO-Key': ADAFRUIT_IO_KEY,
    },
    body: JSON.stringify({ value: String(value) }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Adafruit publish failed [${response.status}]: ${body}`);
  }
};

const scheduleAutoOff = async (deviceId, feedKey, delayMinutes, payload) => {
  const delayMs = Number(delayMinutes) * 60 * 1000;
  if (!Number.isFinite(delayMs) || delayMs <= 0) {
    return;
  }

  if (autoOffTimers.has(deviceId)) {
    clearTimeout(autoOffTimers.get(deviceId));
  }

  const timer = setTimeout(async () => {
    try {
      await publishToAdafruit(feedKey, payload);
      await pool.query(
        'UPDATE control_device SET current_state = ?, manual_override_until = NULL WHERE device_id = ?',
        ['off', deviceId]
      );
    } catch (error) {
      console.error(`[ACTION] Auto-off failed for device ${deviceId}:`, error.message);
    } finally {
      autoOffTimers.delete(deviceId);
    }
  }, delayMs);

  autoOffTimers.set(deviceId, timer);
};

const clearAutoOffTimer = (deviceId) => {
  if (!autoOffTimers.has(deviceId)) {
    return;
  }

  clearTimeout(autoOffTimers.get(deviceId));
  autoOffTimers.delete(deviceId);
};

const executeControlActionRow = async (conn, action, sourceLabel = 'ACTION', options = {}) => {
  const [devices] = await conn.query(
    'SELECT control_params, current_state FROM control_device WHERE device_id = ?',
    [action.target_device_id]
  );

  if (devices.length === 0) {
    throw new Error(`Control device ${action.target_device_id} not found`);
  }

  const controlDevice = devices[0];
  const feedKey = resolveControlFeedKey(controlDevice.control_params);
  const commandPayload = options.forceState === 'off'
    ? {
        payload: buildDefaultOffPayload(action),
        nextState: 'off',
        autoOffPayload: null,
      }
    : inferCommandPayload(action, controlDevice.current_state);

  await publishToAdafruit(feedKey, commandPayload.payload);

  if (commandPayload.nextState === 'off') {
    clearAutoOffTimer(action.target_device_id);
  }

  if (commandPayload.nextState) {
    await conn.query(
      `
        UPDATE control_device
        SET current_state = ?, manual_override_until = ?
        WHERE device_id = ?
      `,
      [
        commandPayload.nextState,
        commandPayload.nextState === 'on' && action.duration_minute
          ? new Date(Date.now() + Number(action.duration_minute) * 60 * 1000)
          : null,
        action.target_device_id,
      ]
    );
  }

  if (
    commandPayload.nextState === 'on' &&
    action.duration_minute &&
    Number(action.duration_minute) > 0 &&
    commandPayload.autoOffPayload !== null
  ) {
    await scheduleAutoOff(
      action.target_device_id,
      feedKey,
      action.duration_minute,
      commandPayload.autoOffPayload
    );
  }

  console.log(
    `[${sourceLabel}] Executed control action ${action.action_id} -> device=${action.target_device_id} command=${action.command_key || action.command_name || 'unknown'} payload=${commandPayload.payload}${options.forceState === 'off' ? ' [auto-off]' : ''}`
  );
};

export const cleanupOrphanActions = async (conn, actionIds = []) => {
  const uniqueIds = [...new Set(actionIds.map(Number).filter(Boolean))];

  for (const actionId of uniqueIds) {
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

export const validateThresholdActions = async (conn, zoneId, actions = []) => {
  const { deviceTypeCommandIdColumn } = await getCommandSchemaCompat(conn);

  if (!Array.isArray(actions)) {
    throw new Error('actions must be an array');
  }

  for (const item of actions) {
    if (!item?.action_type) {
      throw new Error('Each threshold action requires action_type');
    }

    if (!['control', 'notify'].includes(item.action_type)) {
      throw new Error('Threshold action_type must be control or notify');
    }

    if (item.trigger_on && !['upper', 'lower', 'both'].includes(item.trigger_on)) {
      throw new Error('trigger_on must be upper, lower, or both');
    }

    if (item.action_type === 'control') {
      if (!item.target_device_id || !item.device_type_command_id) {
        throw new Error('Control threshold action requires target_device_id and device_type_command_id');
      }

      const [devices] = await conn.query(
        `
          SELECT d.device_id, d.zone_id, dt.category, cd.control_params
          FROM device d
          JOIN device_type dt ON dt.device_type_id = d.device_type_id
          JOIN control_device cd ON cd.device_id = d.device_id
          WHERE d.device_id = ?
        `,
        [item.target_device_id]
      );

      if (
        devices.length === 0 ||
        Number(devices[0].zone_id) !== Number(zoneId) ||
        devices[0].category !== 'control'
      ) {
        throw new Error('Threshold control action must target a control device inside the same zone');
      }

      const [commands] = await conn.query(
        `
          SELECT dtc.*
          FROM device_type_command dtc
          JOIN device d ON d.device_type_id = dtc.device_type_id
          WHERE d.device_id = ? AND dtc.${deviceTypeCommandIdColumn} = ?
        `,
        [item.target_device_id, item.device_type_command_id]
      );

      if (commands.length === 0) {
        throw new Error('Selected command does not belong to the target control device type');
      }
    }

    if (item.action_type === 'notify' && !item.message) {
      throw new Error('Notify threshold action requires message');
    }
  }
};

export const fetchThresholdActions = async (conn, thresholdIds = []) => {
  const { deviceTypeCommandIdColumn, actionControlCommandColumn } = await getCommandSchemaCompat(conn);
  const ids = [...new Set(thresholdIds.map(Number).filter(Boolean))];
  if (ids.length === 0) {
    return [];
  }

  const [rows] = await conn.query(
    `
      SELECT
        ta.threshold_id,
        ta.action_id,
        ta.action_order,
        ta.trigger_on,
        a.action_type,
        a.name AS action_name,
        ac.duration_minute,
        ac.target_device_id AS target_device_id,
        ac.${actionControlCommandColumn} AS device_type_command_id,
        an.message,
        an.notify_level,
        asv.brightness,
        asv.color_hex,
        asv.lcd_text,
        d.name AS target_device_name,
        dtc.command_key,
        dtc.display_name AS command_name,
        dtc.payload_on,
        dtc.payload_off,
        dtc.payload_template
      FROM threshold_action ta
      JOIN action a ON a.action_id = ta.action_id
      LEFT JOIN action_control ac ON ac.action_id = a.action_id
      LEFT JOIN action_notify an ON an.action_id = a.action_id
      LEFT JOIN action_set_value asv ON asv.action_id = a.action_id
      LEFT JOIN device d ON d.device_id = ac.target_device_id
      LEFT JOIN device_type_command dtc ON dtc.${deviceTypeCommandIdColumn} = ac.${actionControlCommandColumn}
      WHERE ta.threshold_id IN (?)
      ORDER BY ta.threshold_id ASC, ta.action_order ASC, ta.action_id ASC
    `,
    [ids]
  );

  return rows;
};

export const createThresholdActions = async (conn, thresholdId, thresholdName, createdBy, actions = []) => {
  const { actionControlCommandColumn } = await getCommandSchemaCompat(conn);

  if (!Array.isArray(actions) || actions.length === 0) {
    return [];
  }

  const createdActionIds = [];

  for (let index = 0; index < actions.length; index += 1) {
    const item = actions[index];
    const actionName = item.name || `${thresholdName} · Action ${index + 1}`;
    const triggerOn = item.trigger_on || 'both';

    if (item.action_type === 'control') {
      const [actionResult] = await conn.query(
        `
          INSERT INTO action (action_type, name, created_by)
          VALUES ('control', ?, ?)
        `,
        [actionName, createdBy]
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
          INSERT INTO threshold_action (threshold_id, action_id, action_order, trigger_on)
          VALUES (?, ?, ?, ?)
        `,
        [thresholdId, actionResult.insertId, item.action_order || index + 1, triggerOn]
      );

      createdActionIds.push(actionResult.insertId);
      continue;
    }

    if (item.action_type === 'notify') {
      const [actionResult] = await conn.query(
        `
          INSERT INTO action (action_type, name, created_by)
          VALUES ('notify', ?, ?)
        `,
        [actionName, createdBy]
      );

      await conn.query(
        `
          INSERT INTO action_notify (action_id, message, notify_level)
          VALUES (?, ?, ?)
        `,
        [actionResult.insertId, item.message, item.notify_level || 'warning']
      );

      await conn.query(
        `
          INSERT INTO threshold_action (threshold_id, action_id, action_order, trigger_on)
          VALUES (?, ?, ?, ?)
        `,
        [thresholdId, actionResult.insertId, item.action_order || index + 1, triggerOn]
      );

      createdActionIds.push(actionResult.insertId);
    }
  }

  return createdActionIds;
};

export const replaceThresholdActions = async (conn, thresholdId, thresholdName, createdBy, actions = []) => {
  const [existing] = await conn.query(
    'SELECT action_id FROM threshold_action WHERE threshold_id = ?',
    [thresholdId]
  );
  const existingIds = existing.map((item) => item.action_id);

  await conn.query('DELETE FROM threshold_action WHERE threshold_id = ?', [thresholdId]);
  await cleanupOrphanActions(conn, existingIds);

  return createThresholdActions(conn, thresholdId, thresholdName, createdBy, actions);
};

export const executeThresholdActions = async (conn, thresholdId, violatedBound) => {
  const actions = await fetchThresholdActions(conn, [thresholdId]);

  for (const action of actions) {
    if (action.trigger_on !== 'both' && action.trigger_on !== violatedBound) {
      continue;
    }

    try {
      if (action.action_type === 'notify') {
        console.log(
          `[THRESHOLD ACTION][notify] threshold=${thresholdId} level=${action.notify_level || 'warning'} message=${action.message || action.action_name}`
        );
        continue;
      }

      if (action.action_type !== 'control') {
        console.log(`[THRESHOLD ACTION] Unsupported action type "${action.action_type}" for threshold ${thresholdId}`);
        continue;
      }

      await executeControlActionRow(conn, action, 'THRESHOLD ACTION');
    } catch (error) {
      console.error(
        `[THRESHOLD ACTION] Failed to execute action ${action.action_id} for threshold ${thresholdId}:`,
        error.message
      );
    }
  }
};

export const executeScheduleActions = async (conn, scheduleId, actions = [], options = {}) => {
  for (const action of actions) {
    try {
      if (action.action_type !== 'control') {
        console.log(`[SCHEDULE ACTION] Unsupported action type "${action.action_type}" for schedule ${scheduleId}`);
        continue;
      }

      await executeControlActionRow(
        conn,
        action,
        options.phase === 'end' ? 'SCHEDULE END ACTION' : 'SCHEDULE ACTION',
        options.forceState === 'off' ? { forceState: 'off' } : {}
      );
    } catch (error) {
      console.error(
        `[SCHEDULE ACTION] Failed to execute action ${action.action_id} for schedule ${scheduleId}${options.phase ? ` (${options.phase})` : ''}:`,
        error.message
      );
    }
  }
};
