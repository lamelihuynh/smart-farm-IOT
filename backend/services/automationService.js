import { executeThresholdActions } from './actionService.js';
import { logActivity } from './activityLogService.js';

const ACTIVE_THRESHOLD_STATUS = 'active';
const RESOLVED_ALERT_STATUS = 'resolved';

const hasCooldownElapsed = (lastTriggerAt, cooldownSec) => {
  if (!lastTriggerAt) return true;

  const elapsedMs = Date.now() - new Date(lastTriggerAt).getTime();
  return elapsedMs >= (Number(cooldownSec) || 0) * 1000;
};

const getViolation = (value, thresholdUp, thresholdDown) => {
  if (thresholdUp !== null && thresholdUp !== undefined && value > Number(thresholdUp)) {
    return 'upper';
  }

  if (thresholdDown !== null && thresholdDown !== undefined && value < Number(thresholdDown)) {
    return 'lower';
  }

  return null;
};

export const evaluateThresholdsForDevice = async (conn, deviceId, metricIds = []) => {
  const filters = ['tr.sensor_device_id = ?', 'tr.status = ?'];
  const params = [deviceId, ACTIVE_THRESHOLD_STATUS];

  if (metricIds.length > 0) {
    filters.push('tr.sensor_metric_id IN (?)');
    params.push(metricIds);
  }

  const [rules] = await conn.query(
    `
      SELECT
        tr.threshold_id,
        tr.zone_id,
        tr.name AS threshold_name,
        tr.sensor_metric_id,
        tr.threshold_up,
        tr.threshold_down,
        tr.alert_level,
        tr.cooldown_sec,
        tr.last_trigger_at,
        tr.current_alert_id,
        slv.latest_value,
        a.status AS current_alert_status
      FROM threshold_rule tr
      LEFT JOIN sensor_latest_value slv
        ON slv.device_id = tr.sensor_device_id
       AND slv.sensor_metric_id = tr.sensor_metric_id
      LEFT JOIN alert a
        ON a.alert_id = tr.current_alert_id
      WHERE ${filters.join(' AND ')}
    `,
    params
  );

  for (const rule of rules) {
    if (rule.latest_value === null || rule.latest_value === undefined) {
      continue;
    }

    const numericValue = Number(rule.latest_value);
    if (Number.isNaN(numericValue)) {
      continue;
    }

    const violatedBound = getViolation(numericValue, rule.threshold_up, rule.threshold_down);
    const hasOpenAlert = !!rule.current_alert_id && rule.current_alert_status !== RESOLVED_ALERT_STATUS;

    if (violatedBound) {
      if (hasOpenAlert) {
        await conn.query(
          `
            UPDATE alert
            SET sensor_value = ?, violated_bound = ?, alert_level = ?
            WHERE alert_id = ?
          `,
          [numericValue, violatedBound, rule.alert_level, rule.current_alert_id]
        );
        continue;
      }

      if (!hasCooldownElapsed(rule.last_trigger_at, rule.cooldown_sec)) {
        continue;
      }

      const [result] = await conn.query(
        `
          INSERT INTO alert (
            threshold_rule_id,
            sensor_value,
            violated_bound,
            alert_level,
            status,
            triggered_at
          )
          VALUES (?, ?, ?, ?, 'new', NOW())
        `,
        [rule.threshold_id, numericValue, violatedBound, rule.alert_level]
      );

      await conn.query(
        `
          UPDATE threshold_rule
          SET last_trigger_at = NOW(), current_alert_id = ?
          WHERE threshold_id = ?
        `,
        [result.insertId, rule.threshold_id]
      );

      await logActivity({
        conn,
        category: 'automation',
        actionKey: 'alert_triggered',
        entityType: 'alert',
        entityId: result.insertId,
        entityName: rule.threshold_name || `Threshold ${rule.threshold_id}`,
        description: `Nguong ${rule.threshold_name || rule.threshold_id} da kich hoat canh bao tu dong`,
        zoneId: rule.zone_id,
        alertId: result.insertId,
        thresholdId: rule.threshold_id,
        metadata: {
          sensor_metric_id: rule.sensor_metric_id,
          sensor_value: numericValue,
          violated_bound: violatedBound,
          alert_level: rule.alert_level,
        },
      });

      await executeThresholdActions(conn, rule.threshold_id, violatedBound);

      continue;
    }

    if (hasOpenAlert) {
      await conn.query(
        `
          UPDATE alert
          SET status = 'resolved', resolved_at = NOW()
          WHERE alert_id = ?
        `,
        [rule.current_alert_id]
      );

      await conn.query(
        `
          UPDATE threshold_rule
          SET current_alert_id = NULL
          WHERE threshold_id = ?
        `,
        [rule.threshold_id]
      );

      await logActivity({
        conn,
        category: 'automation',
        actionKey: 'alert_auto_resolved',
        entityType: 'alert',
        entityId: rule.current_alert_id,
        entityName: rule.threshold_name || `Threshold ${rule.threshold_id}`,
        description: `Canh bao cua nguong ${rule.threshold_name || rule.threshold_id} duoc tu dong dong lai`,
        zoneId: rule.zone_id,
        alertId: rule.current_alert_id,
        thresholdId: rule.threshold_id,
        metadata: {
          sensor_metric_id: rule.sensor_metric_id,
          sensor_value: numericValue,
        },
      });
    }
  }
};
