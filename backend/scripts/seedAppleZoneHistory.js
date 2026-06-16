import mysql from 'mysql2/promise';

const SOCKET_PATH = '/private/tmp/mysql.sock';
const DB_CONFIG = {
  socketPath: SOCKET_PATH,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || 'nhatlinh123',
  database: process.env.DB_NAME || 'farm_db',
};

const DEVICE_ID = 19;
const TARGET_DATE = '2026-06-14';

const CHANNELS = [
  { assignmentId: 15, metricId: 1, key: 'temperature' },
  { assignmentId: 16, metricId: 2, key: 'humidity' },
  { assignmentId: 17, metricId: 6, key: 'soil' },
  { assignmentId: 18, metricId: 5, key: 'light' },
];

const roundInt = (value) => Math.round(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const buildTemperature = (hour, step) => {
  const dayWave = 3.8 * Math.sin(((hour - 7) / 24) * Math.PI * 2);
  const halfHourPulse = step % 2 === 0 ? -0.4 : 0.6;
  return roundInt(clamp(50 + dayWave + halfHourPulse, 44, 56));
};

const buildHumidity = (hour, step) => {
  const inverseWave = -4.6 * Math.sin(((hour - 8) / 24) * Math.PI * 2);
  const pulse = step % 3 === 0 ? 1 : -1;
  return roundInt(clamp(65 + inverseWave + pulse, 58, 74));
};

const buildSoil = (hour, step) => {
  const dryDown = hour < 18 ? -(hour * 0.35) : -6.3 + ((hour - 18) * 1.15);
  const pulse = step % 4 === 0 ? 0.5 : -0.2;
  return roundInt(clamp(42 + dryDown + pulse, 34, 45));
};

const buildLight = (hour, step) => {
  const daylight = Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI));
  const base = daylight * 108;
  const pulse = daylight > 0 ? (step % 2 === 0 ? -3 : 4) : 0;
  return roundInt(clamp(base + pulse, 0, 118));
};

const buildRows = () => {
  const rows = [];

  for (let step = 0; step < 48; step += 1) {
    const hour = step / 2;
    const hh = String(Math.floor(hour)).padStart(2, '0');
    const mm = step % 2 === 0 ? '00' : '30';
    const recordedAt = `${TARGET_DATE} ${hh}:${mm}:00`;

    const values = {
      temperature: buildTemperature(hour, step),
      humidity: buildHumidity(hour, step),
      soil: buildSoil(hour, step),
      light: buildLight(hour, step),
    };

    CHANNELS.forEach((channel) => {
      const numericValue = values[channel.key];
      rows.push([
        DEVICE_ID,
        channel.metricId,
        channel.assignmentId,
        String(numericValue),
        numericValue,
        recordedAt,
      ]);
    });
  }

  return rows;
};

async function main() {
  const connection = await mysql.createConnection(DB_CONFIG);

  try {
    const rows = buildRows();
    await connection.beginTransaction();

    await connection.query(
      'DELETE FROM sensor_data WHERE device_id = ? AND DATE(recorded_at) = ?',
      [DEVICE_ID, TARGET_DATE]
    );

    await connection.query(
      `
        INSERT INTO sensor_data
          (device_id, sensor_metric_id, assignment_id, raw_value, value, recorded_at)
        VALUES ?
      `,
      [rows]
    );

    await connection.commit();

    const [summary] = await connection.query(
      `
        SELECT
          sensor_metric_id,
          COUNT(*) AS points,
          MIN(value) AS min_value,
          MAX(value) AS max_value,
          MIN(recorded_at) AS first_point,
          MAX(recorded_at) AS last_point
        FROM sensor_data
        WHERE device_id = ? AND DATE(recorded_at) = ?
        GROUP BY sensor_metric_id
        ORDER BY sensor_metric_id ASC
      `,
      [DEVICE_ID, TARGET_DATE]
    );

    console.log(JSON.stringify({
      deviceId: DEVICE_ID,
      targetDate: TARGET_DATE,
      insertedRows: rows.length,
      metrics: summary,
    }, null, 2));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error('[seedAppleZoneHistory] Failed:', error);
  process.exit(1);
});
