import pool from '../config/database.js';

let schemaEnsured = false;

const isSingleColumnChannelIndex = (rows = []) => (
  rows.length === 1
  && String(rows[0].Column_name || '').toLowerCase() === 'channel_number'
  && Number(rows[0].Non_unique) === 0
);

export const ensureChannelAssignmentSchema = async () => {
  if (schemaEnsured) {
    return;
  }

  const conn = await pool.getConnection();

  try {
    const [tables] = await conn.query("SHOW TABLES LIKE 'channel_assignment'");
    if (!tables.length) {
      schemaEnsured = true;
      return;
    }

    const [indexes] = await conn.query('SHOW INDEX FROM channel_assignment');
    const indexMap = new Map();

    indexes.forEach((row) => {
      const keyName = row.Key_name;
      if (!indexMap.has(keyName)) {
        indexMap.set(keyName, []);
      }
      indexMap.get(keyName).push(row);
    });

    const legacyGlobalChannelIndex = indexMap.get('uq_ca_channel');
    if (legacyGlobalChannelIndex && isSingleColumnChannelIndex(legacyGlobalChannelIndex)) {
      await conn.query('ALTER TABLE channel_assignment DROP INDEX uq_ca_channel');
      indexMap.delete('uq_ca_channel');
      console.log('[channel-assignment] Dropped legacy global unique index uq_ca_channel');
    }

    const deviceChannelIndex = indexMap.get('uq_ca_device_channel');
    if (!deviceChannelIndex) {
      await conn.query(`
        ALTER TABLE channel_assignment
        ADD UNIQUE KEY uq_ca_device_channel (device_id, channel_number)
      `);
      console.log('[channel-assignment] Added unique index uq_ca_device_channel(device_id, channel_number)');
    }

    const deviceMetricIndex = indexMap.get('uq_ca_device_metric');
    if (!deviceMetricIndex) {
      await conn.query(`
        ALTER TABLE channel_assignment
        ADD UNIQUE KEY uq_ca_device_metric (device_id, sensor_metric_id)
      `);
      console.log('[channel-assignment] Added unique index uq_ca_device_metric(device_id, sensor_metric_id)');
    }

    schemaEnsured = true;
  } finally {
    conn.release();
  }
};
