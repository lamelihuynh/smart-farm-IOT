import pool from '../config/database.js';
import { evaluateThresholdsForDevice } from '../services/automationService.js';

/**
 * GET Adafruit Feed Mapping
 * Trả về mapping: Channel → Adafruit Feed Key
 */
export const getAdafruitFeedMapping = async (req, res) => {
  try {
    const { deviceId } = req.params;
    const conn = await pool.getConnection();

    // Query: Channel Assignment + Feed Mapping
    const [assignments] = await conn.query(`
      SELECT 
        ca.channel_number,
        ca.adafruit_feed_key,
        ca.adafruit_topic,
        ca.is_active,
        sm.metric_key,
        sm.display_name,
        sm.unit
      FROM channel_assignment ca
      LEFT JOIN sensor_metric sm ON ca.sensor_metric_id = sm.sensor_metric_id
      WHERE ca.device_id = ?
      ORDER BY ca.channel_number ASC
    `, [deviceId]);

    conn.release();

    // Build mapping: V1→sensor1, V2→sensor2, etc
    const feedMapping = {};
    assignments.forEach(a => {
      feedMapping[`V${a.channel_number}`] = {
        feed_key: a.adafruit_feed_key || null,
        topic: a.adafruit_topic || null,
        metric_key: a.metric_key || null,
        display_name: a.display_name || null,
        unit: a.unit || null,
        is_active: !!a.is_active,
      };
    });

    res.json({
      device_id: deviceId,
      adafruit_feeds: feedMapping,
      assignments: assignments
    });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ error: 'Failed to fetch feed mapping' });
  }
};

/**
 * POST Sensor Data
 * Nhận dữ liệu từ IoT gateway và store vào database
 */
export const recordSensorData = async (req, res) => {
  let conn;
  try {
    const { deviceId } = req.params;
    const { data } = req.body; // { V1: 25.5, V2: 65, V3: 8500 }

    if (!data || typeof data !== 'object') {
      return res.status(400).json({ error: 'data payload is required' });
    }

    conn = await pool.getConnection();
    await conn.beginTransaction();

    // Get channel → metric mapping
    const [assignments] = await conn.query(`
      SELECT ca.assignment_id, ca.channel_number, ca.sensor_metric_id
      FROM channel_assignment ca
      WHERE ca.device_id = ?
    `, [deviceId]);

    const channelToMetric = {};
    const channelToAssignment = {};
    assignments.forEach(a => {
      channelToMetric[`V${a.channel_number}`] = a.sensor_metric_id;
      channelToAssignment[`V${a.channel_number}`] = a.assignment_id;
    });

    let insertedCount = 0;
    const ignoredChannels = [];
    const changedMetricIds = [];

    // Insert each data point
    for (const [channel, value] of Object.entries(data)) {
      const metricId = channelToMetric[channel];
      if (!metricId) {
        ignoredChannels.push(channel);
        continue;
      }
      const assignmentId = channelToAssignment[channel] || null;
      const numericValue = typeof value === 'number' ? value : parseFloat(value);
      const rawValue = value === undefined || value === null ? null : String(value);

      if (rawValue === null || Number.isNaN(numericValue)) {
        ignoredChannels.push(channel);
        continue;
      }

      await conn.query(
        `INSERT INTO sensor_data (device_id, sensor_metric_id, assignment_id, raw_value, value, recorded_at)
         VALUES (?, ?, ?, ?, ?, NOW())`,
        [deviceId, metricId, assignmentId, rawValue, numericValue]
      );

      // UPSERT latest value
      await conn.query(
        `INSERT INTO sensor_latest_value (device_id, sensor_metric_id, assignment_id, raw_value, latest_value, recorded_at)
         VALUES (?, ?, ?, ?, ?, NOW())
         ON DUPLICATE KEY UPDATE
           assignment_id = VALUES(assignment_id),
           raw_value = VALUES(raw_value),
           latest_value = VALUES(latest_value),
           recorded_at = VALUES(recorded_at)`,
        [deviceId, metricId, assignmentId, rawValue, numericValue]
      );

      insertedCount += 1;
      changedMetricIds.push(metricId);
    }

    if (insertedCount === 0) {
      await conn.rollback();
      conn.release();
      conn = null;
      return res.status(400).json({
        error: 'No valid sensor values were mapped for this device',
        ignored_channels: ignoredChannels,
        expected_channels: Object.keys(channelToMetric),
      });
    }

    await conn.query(
      `UPDATE device
       SET connection_status = 'online', last_seen_at = NOW()
       WHERE device_id = ?`,
      [deviceId]
    );

    await evaluateThresholdsForDevice(conn, deviceId, changedMetricIds);

    await conn.commit();
    conn.release();
    conn = null;

    res.status(201).json({
      message: 'Data recorded successfully',
      inserted_count: insertedCount,
      ignored_channels: ignoredChannels,
    });
  } catch (error) {
    if (conn) {
      try {
        await conn.rollback();
      } finally {
        conn.release();
      }
    }
    console.error('Error:', error);
    res.status(500).json({ error: error.message });
  }
};
