import pool from '../config/database.js';

const DEFAULT_LIMIT_ALERTS = 500;
const DEFAULT_METRIC_GROUP_ORDER = ['temperature', 'humidity', 'soilMoisture', 'light'];
const DEFAULT_METRIC_COLORS = ['#f97316', '#2563eb', '#16a34a', '#ca8a04', '#db2777', '#7c3aed', '#0891b2', '#ea580c'];
const SUPPORTED_AGGREGATIONS = new Set(['avg', 'min', 'max', 'sum', 'latest']);
const SUPPORTED_BUCKETS = new Set(['auto', '30min', 'hour', '6hour', 'day', 'week']);

const metricGroupCaseSql = `
  CASE
    WHEN LOWER(COALESCE(sm.metric_key, '')) IN ('temp', 'temperature')
      OR LOWER(COALESCE(sm.display_name, '')) LIKE '%temp%'
      OR LOWER(COALESCE(sm.display_name, '')) LIKE '%nhiệt%'
    THEN 'temperature'
    WHEN LOWER(COALESCE(sm.metric_key, '')) IN ('humidity', 'humid')
      OR (
        (LOWER(COALESCE(sm.display_name, '')) LIKE '%humidity%' OR LOWER(COALESCE(sm.display_name, '')) LIKE '%độ ẩm%' OR LOWER(COALESCE(sm.display_name, '')) LIKE '%do am%')
        AND LOWER(COALESCE(sm.metric_key, '')) NOT LIKE '%soil%'
        AND LOWER(COALESCE(sm.display_name, '')) NOT LIKE '%đất%'
        AND LOWER(COALESCE(sm.display_name, '')) NOT LIKE '%dat%'
      )
    THEN 'humidity'
    WHEN LOWER(COALESCE(sm.metric_key, '')) IN ('soil', 'soil_moisture', 'soil-moisture')
      OR LOWER(COALESCE(sm.display_name, '')) LIKE '%soil%'
      OR LOWER(COALESCE(sm.display_name, '')) LIKE '%đất%'
      OR LOWER(COALESCE(sm.display_name, '')) LIKE '%dat%'
    THEN 'soilMoisture'
    WHEN LOWER(COALESCE(sm.metric_key, '')) IN ('light', 'lux')
      OR LOWER(COALESCE(sm.display_name, '')) LIKE '%light%'
      OR LOWER(COALESCE(sm.display_name, '')) LIKE '%ánh sáng%'
      OR LOWER(COALESCE(sm.display_name, '')) LIKE '%anh sang%'
    THEN 'light'
    ELSE NULL
  END
`;

const metricUnitMap = {
  temperature: '°C',
  humidity: '%',
  soilMoisture: '%',
  light: 'Lux',
};

const normalizeDeviceStatus = (status) => String(status || '').trim().toLowerCase();

const isDeviceOnline = (status) => {
  const normalized = normalizeDeviceStatus(status);
  return normalized === 'online' || normalized === 'active' || normalized === 'connected';
};

const severityRank = {
  critical: 3,
  warning: 2,
  info: 1,
};

const slugify = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-zA-Z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .toLowerCase();

const buildMetricDataKey = (metric) => `metric_${metric.sensor_metric_id}_${slugify(metric.metric_key || metric.display_name || 'value')}`;

const parseMetricIds = (value) => {
  if (!value) return [];

  return String(value)
    .split(',')
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isInteger(item) && item > 0);
};

const formatRangeLabel = (timeRange, startDate, endDate) => {
  if (timeRange === '24hours') return '24 giờ qua';
  if (timeRange === '7days') return '7 ngày qua';
  if (timeRange === '30days') return '30 ngày qua';

  if (startDate && endDate) {
    return `${startDate.toLocaleDateString('vi-VN')} - ${endDate.toLocaleDateString('vi-VN')}`;
  }

  return 'Tùy chỉnh';
};

const pad2 = (value) => String(value).padStart(2, '0');

const cloneDate = (value) => new Date(value.getTime());

const getIsoWeekParts = (date) => {
  const workingDate = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNumber = workingDate.getUTCDay() || 7;
  workingDate.setUTCDate(workingDate.getUTCDate() + 4 - dayNumber);
  const yearStart = new Date(Date.UTC(workingDate.getUTCFullYear(), 0, 1));
  const weekNumber = Math.ceil((((workingDate - yearStart) / 86400000) + 1) / 7);

  return {
    year: workingDate.getUTCFullYear(),
    week: weekNumber,
  };
};

const floorToBucket = (inputDate, bucket) => {
  const date = cloneDate(inputDate);
  date.setSeconds(0, 0);

  if (bucket === '30min') {
    date.setMinutes(date.getMinutes() < 30 ? 0 : 30);
    return date;
  }

  if (bucket === 'hour') {
    date.setMinutes(0, 0, 0);
    return date;
  }

  if (bucket === '6hour') {
    date.setMinutes(0, 0, 0);
    date.setHours(Math.floor(date.getHours() / 6) * 6);
    return date;
  }

  if (bucket === 'week') {
    date.setHours(0, 0, 0, 0);
    const day = date.getDay() || 7;
    date.setDate(date.getDate() - day + 1);
    return date;
  }

  date.setHours(0, 0, 0, 0);
  return date;
};

const incrementBucket = (inputDate, bucket) => {
  const date = cloneDate(inputDate);

  if (bucket === '30min') {
    date.setMinutes(date.getMinutes() + 30);
    return date;
  }

  if (bucket === 'hour') {
    date.setHours(date.getHours() + 1);
    return date;
  }

  if (bucket === '6hour') {
    date.setHours(date.getHours() + 6);
    return date;
  }

  if (bucket === 'week') {
    date.setDate(date.getDate() + 7);
    return date;
  }

  date.setDate(date.getDate() + 1);
  return date;
};

const getBucketKeyFromDate = (date, bucket) => {
  if (bucket === 'week') {
    const isoParts = getIsoWeekParts(date);
    return `${isoParts.year}-${pad2(isoParts.week)}`;
  }

  const year = date.getFullYear();
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());

  if (bucket === 'day') {
    return `${year}-${month}-${day}`;
  }

  const hour = pad2(date.getHours());
  const minute = pad2(date.getMinutes());
  return `${year}-${month}-${day} ${hour}:${minute}:00`;
};

const getBucketLabelFromDate = (date, bucket) => {
  if (bucket === 'week') {
    const isoParts = getIsoWeekParts(date);
    return `Tuần ${pad2(isoParts.week)}/${isoParts.year}`;
  }

  const day = pad2(date.getDate());
  const month = pad2(date.getMonth() + 1);

  if (bucket === 'day') {
    return `${day}/${month}`;
  }

  return `${day}/${month} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
};

const buildBucketTimeline = (bucket, startDate, endDate) => {
  if (!startDate || !endDate || endDate < startDate) return [];

  const rows = [];
  let cursor = floorToBucket(startDate, bucket);
  const limit = 5000;
  let count = 0;

  while (cursor <= endDate && count < limit) {
    rows.push({
      bucket_key: getBucketKeyFromDate(cursor, bucket),
      label: getBucketLabelFromDate(cursor, bucket),
    });
    cursor = incrementBucket(cursor, bucket);
    count += 1;
  }

  return rows;
};

const inferReportType = (timeRange, requestedType) => {
  if (requestedType && requestedType !== 'all') {
    return requestedType;
  }

  if (timeRange === '24hours') return 'daily';
  if (timeRange === '7days') return 'weekly';
  if (timeRange === '30days') return 'monthly';
  return 'custom';
};

const computeStats = (points = []) => {
  if (!points.length) {
    return { average: 0, min: 0, max: 0, last: 0, totalSamples: 0 };
  }

  const values = points
    .map((point) => Number(point.value))
    .filter((value) => Number.isFinite(value));

  if (!values.length) {
    return { average: 0, min: 0, max: 0, last: 0, totalSamples: 0 };
  }

  const total = values.reduce((sum, value) => sum + value, 0);

  return {
    average: Number((total / values.length).toFixed(2)),
    min: Number(Math.min(...values).toFixed(2)),
    max: Number(Math.max(...values).toFixed(2)),
    last: Number(values[values.length - 1].toFixed(2)),
    totalSamples: values.length,
  };
};

const buildScopeClause = (user, zoneAlias = 'z') => {
  if (user.user_type === 'admin' || user.user_type === 'viewer') {
    return { joinClause: '', whereClause: '', params: [] };
  }

  return {
    joinClause: `
      LEFT JOIN zone_permission zp
        ON zp.zone_id = ${zoneAlias}.zone_id
       AND zp.user_id = ?
    `,
    whereClause: `(${zoneAlias}.created_by = ? OR zp.user_id = ?)`,
    params: [user.user_id, user.user_id, user.user_id],
  };
};

const resolveTimeWindow = (query) => {
  const { time_range = '7days', start_date, end_date } = query;
  const now = new Date();

  if (time_range === '24hours') {
    const start = new Date(now);
    start.setHours(now.getHours() - 24);
    return { timeRange: '24hours', startDate: start, endDate: now };
  }

  if (time_range === '7days') {
    const start = new Date(now);
    start.setDate(now.getDate() - 7);
    return { timeRange: '7days', startDate: start, endDate: now };
  }

  if (time_range === '30days') {
    const start = new Date(now);
    start.setDate(now.getDate() - 30);
    return { timeRange: '30days', startDate: start, endDate: now };
  }

  if (start_date || end_date) {
    const start = start_date ? new Date(`${start_date}T00:00:00`) : null;
    const end = end_date ? new Date(`${end_date}T23:59:59`) : now;
    return { timeRange: 'custom', startDate: start, endDate: end };
  }

  const fallbackStart = new Date(now);
  fallbackStart.setDate(now.getDate() - 30);
  return { timeRange: 'custom', startDate: fallbackStart, endDate: now };
};

const resolveBucket = (timeRange, requestedBucket = 'auto', startDate = null, endDate = null) => {
  if (requestedBucket && requestedBucket !== 'auto' && SUPPORTED_BUCKETS.has(requestedBucket)) {
    return requestedBucket;
  }

  if (timeRange === '24hours') return 'hour';
  if (timeRange === '7days') return 'day';
  if (timeRange === '30days') return 'day';

  if (startDate && endDate) {
    const diffMs = Math.max(endDate.getTime() - startDate.getTime(), 0);
    const diffHours = diffMs / (1000 * 60 * 60);
    const diffDays = diffHours / 24;

    if (diffHours <= 12) return '30min';
    if (diffHours <= 72) return 'hour';
    if (diffDays <= 14) return '6hour';
    if (diffDays <= 90) return 'day';
    return 'week';
  }

  return 'day';
};

const getBucketConfig = (bucket) => {
  if (bucket === '30min') {
    return {
      bucketKeySql: `CONCAT(DATE_FORMAT(sd.recorded_at, '%Y-%m-%d %H:'), IF(MINUTE(sd.recorded_at) < 30, '00:00', '30:00'))`,
      labelSql: `CONCAT(DATE_FORMAT(sd.recorded_at, '%d/%m %H:'), IF(MINUTE(sd.recorded_at) < 30, '00', '30'))`,
      label: 'Mỗi 30 phút',
    };
  }

  if (bucket === 'hour') {
    return {
      bucketKeySql: `DATE_FORMAT(sd.recorded_at, '%Y-%m-%d %H:00:00')`,
      labelSql: `DATE_FORMAT(sd.recorded_at, '%d/%m %H:00')`,
      label: 'Theo giờ',
    };
  }

  if (bucket === '6hour') {
    return {
      bucketKeySql: `CONCAT(DATE_FORMAT(sd.recorded_at, '%Y-%m-%d '), LPAD(FLOOR(HOUR(sd.recorded_at) / 6) * 6, 2, '0'), ':00:00')`,
      labelSql: `CONCAT(DATE_FORMAT(sd.recorded_at, '%d/%m '), LPAD(FLOOR(HOUR(sd.recorded_at) / 6) * 6, 2, '0'), ':00')`,
      label: 'Mỗi 6 giờ',
    };
  }

  if (bucket === 'week') {
    return {
      bucketKeySql: `CONCAT(YEAR(sd.recorded_at), '-', LPAD(WEEK(sd.recorded_at, 1), 2, '0'))`,
      labelSql: `CONCAT('Tuần ', LPAD(WEEK(sd.recorded_at, 1), 2, '0'), '/', YEAR(sd.recorded_at))`,
      label: 'Theo tuần',
    };
  }

  return {
    bucketKeySql: `DATE_FORMAT(sd.recorded_at, '%Y-%m-%d')`,
    labelSql: `DATE_FORMAT(sd.recorded_at, '%d/%m')`,
    label: 'Theo ngày',
  };
};

const getAvailableMetricsForZones = async (conn, zoneIds = []) => {
  if (!zoneIds.length) return [];

  const [rows] = await conn.query(
    `
      SELECT
        sm.sensor_metric_id,
        sm.metric_key,
        COALESCE(sm.display_name, sm.metric_key) AS display_name,
        COALESCE(sm.unit, '') AS unit,
        dt.name AS device_type_name,
        ${metricGroupCaseSql} AS metric_group,
        COUNT(DISTINCT d.device_id) AS device_count,
        MAX(sd.recorded_at) AS last_recorded_at
      FROM device d
      JOIN sensor_device sdev ON sdev.device_id = d.device_id
      LEFT JOIN channel_assignment ca
        ON ca.device_id = d.device_id
       AND ca.is_active = 1
      LEFT JOIN sensor_metric sm ON sm.sensor_metric_id = ca.sensor_metric_id
      LEFT JOIN device_type dt ON dt.device_type_id = sm.device_type_id
      LEFT JOIN sensor_data sd
        ON sd.device_id = d.device_id
       AND sd.sensor_metric_id = sm.sensor_metric_id
      WHERE d.zone_id IN (?)
        AND sm.sensor_metric_id IS NOT NULL
      GROUP BY
        sm.sensor_metric_id,
        sm.metric_key,
        display_name,
        unit,
        dt.name,
        metric_group
      ORDER BY
        FIELD(metric_group, 'temperature', 'humidity', 'soilMoisture', 'light') DESC,
        display_name ASC
    `,
    [zoneIds]
  );

  return rows.map((row, index) => ({
    sensor_metric_id: Number(row.sensor_metric_id),
    metric_key: row.metric_key,
    display_name: row.display_name,
    unit: row.unit || '',
    device_type_name: row.device_type_name || null,
    metric_group: row.metric_group || null,
    device_count: Number(row.device_count) || 0,
    last_recorded_at: row.last_recorded_at || null,
    color: DEFAULT_METRIC_COLORS[index % DEFAULT_METRIC_COLORS.length],
    data_key: buildMetricDataKey(row),
  }));
};

const resolveSelectedMetrics = (availableMetrics = [], requestedMetricIds = []) => {
  if (!availableMetrics.length) return [];

  const metricMap = new Map(availableMetrics.map((metric) => [Number(metric.sensor_metric_id), metric]));

  const requested = requestedMetricIds
    .map((metricId) => metricMap.get(Number(metricId)))
    .filter(Boolean);

  if (requested.length) {
    return requested;
  }

  const defaults = [];
  const pickedIds = new Set();

  DEFAULT_METRIC_GROUP_ORDER.forEach((group) => {
    const match = availableMetrics.find((metric) => metric.metric_group === group && !pickedIds.has(metric.sensor_metric_id));
    if (match) {
      defaults.push(match);
      pickedIds.add(match.sensor_metric_id);
    }
  });

  availableMetrics.forEach((metric) => {
    if (defaults.length >= 4 || pickedIds.has(metric.sensor_metric_id)) return;
    defaults.push(metric);
    pickedIds.add(metric.sensor_metric_id);
  });

  return defaults.length ? defaults : availableMetrics.slice(0, 4);
};

const getDevicesForZones = async (conn, zoneIds = []) => {
  if (!zoneIds.length) return [];

  const [devices] = await conn.query(
    `
      SELECT
        d.device_id,
        d.zone_id,
        d.name,
        d.connection_status,
        d.last_seen_at,
        dt.category AS device_category
      FROM device d
      LEFT JOIN device_type dt ON dt.device_type_id = d.device_type_id
      WHERE d.zone_id IN (?)
      ORDER BY d.zone_id ASC, d.name ASC
    `,
    [zoneIds]
  );

  return devices;
};

const getAlertsForZones = async (conn, zoneIds = [], options = {}) => {
  if (!zoneIds.length) return [];

  const { severity = 'all', startDate = null, endDate = null, limit = DEFAULT_LIMIT_ALERTS } = options;
  const whereConditions = ['tr.zone_id IN (?)'];
  const params = [zoneIds];

  if (severity && severity !== 'all') {
    whereConditions.push('a.alert_level = ?');
    params.push(severity);
  }

  if (startDate) {
    whereConditions.push('a.triggered_at >= ?');
    params.push(startDate);
  }

  if (endDate) {
    whereConditions.push('a.triggered_at <= ?');
    params.push(endDate);
  }

  params.push(Number(limit));

  const [alerts] = await conn.query(
    `
      SELECT
        a.alert_id,
        tr.zone_id,
        z.name AS zone_name,
        a.alert_level,
        a.status,
        a.triggered_at
      FROM alert a
      JOIN threshold_rule tr ON tr.threshold_id = a.threshold_rule_id
      JOIN zone z ON z.zone_id = tr.zone_id
      WHERE ${whereConditions.join(' AND ')}
      ORDER BY a.triggered_at DESC
      LIMIT ?
    `,
    params
  );

  return alerts;
};

const getCurrentMetricsForZones = async (conn, zoneIds = []) => {
  if (!zoneIds.length) {
    return { metrics: {}, lastSensorUpdate: null };
  }

  const [rows] = await conn.query(
    `
      SELECT
        ${metricGroupCaseSql} AS metric_group,
        ROUND(AVG(slv.latest_value), 2) AS metric_value,
        MAX(slv.recorded_at) AS last_recorded_at
      FROM sensor_latest_value slv
      JOIN sensor_metric sm ON sm.sensor_metric_id = slv.sensor_metric_id
      JOIN device d ON d.device_id = slv.device_id
      WHERE d.zone_id IN (?)
      GROUP BY metric_group
      HAVING metric_group IS NOT NULL
    `,
    [zoneIds]
  );

  const metrics = {};
  let lastSensorUpdate = null;

  rows.forEach((row) => {
    metrics[row.metric_group] = Number(row.metric_value) || 0;
    if (!lastSensorUpdate || new Date(row.last_recorded_at) > new Date(lastSensorUpdate)) {
      lastSensorUpdate = row.last_recorded_at;
    }
  });

  return { metrics, lastSensorUpdate };
};

const getDynamicChartForZones = async (
  conn,
  zoneIds = [],
  selectedMetrics = [],
  bucket = 'day',
  aggregation = 'avg',
  startDate = null,
  endDate = null
) => {
  if (!zoneIds.length || !selectedMetrics.length || !startDate) {
    return { rows: [], series: [], stats: {} };
  }

  const metricIds = selectedMetrics.map((metric) => Number(metric.sensor_metric_id));
  const { bucketKeySql, labelSql, label } = getBucketConfig(bucket);
  const resolvedAggregation = SUPPORTED_AGGREGATIONS.has(aggregation) ? aggregation : 'avg';
  const params = [zoneIds, metricIds, startDate];
  let endClause = '';

  if (endDate) {
    endClause = 'AND sd.recorded_at <= ?';
    params.push(endDate);
  }

  let query = '';

  if (resolvedAggregation === 'latest') {
    query = `
      SELECT
        ranked.bucket_key,
        ranked.label,
        ranked.sensor_metric_id,
        ranked.metric_key,
        ranked.display_name,
        ranked.unit,
        ranked.metric_group,
        ROUND(ranked.metric_value, 2) AS metric_value
      FROM (
        SELECT
          ${bucketKeySql} AS bucket_key,
          ${labelSql} AS label,
          sm.sensor_metric_id,
          sm.metric_key,
          COALESCE(sm.display_name, sm.metric_key) AS display_name,
          COALESCE(sm.unit, '') AS unit,
          ${metricGroupCaseSql} AS metric_group,
          sd.value AS metric_value,
          ROW_NUMBER() OVER (
            PARTITION BY ${bucketKeySql}, sm.sensor_metric_id
            ORDER BY sd.recorded_at DESC, sd.data_id DESC
          ) AS row_num
        FROM sensor_data sd
        JOIN sensor_metric sm ON sm.sensor_metric_id = sd.sensor_metric_id
        JOIN device d ON d.device_id = sd.device_id
        WHERE d.zone_id IN (?)
          AND sd.sensor_metric_id IN (?)
          AND sd.recorded_at >= ?
          ${endClause}
      ) ranked
      WHERE ranked.row_num = 1
      ORDER BY ranked.bucket_key ASC, ranked.sensor_metric_id ASC
    `;
  } else {
    const aggregateSql = {
      avg: 'AVG(sd.value)',
      min: 'MIN(sd.value)',
      max: 'MAX(sd.value)',
      sum: 'SUM(sd.value)',
    }[resolvedAggregation] || 'AVG(sd.value)';

    query = `
      SELECT
        ${bucketKeySql} AS bucket_key,
        ${labelSql} AS label,
        sm.sensor_metric_id,
        sm.metric_key,
        COALESCE(sm.display_name, sm.metric_key) AS display_name,
        COALESCE(sm.unit, '') AS unit,
        ${metricGroupCaseSql} AS metric_group,
        ROUND(${aggregateSql}, 2) AS metric_value
      FROM sensor_data sd
      JOIN sensor_metric sm ON sm.sensor_metric_id = sd.sensor_metric_id
      JOIN device d ON d.device_id = sd.device_id
      WHERE d.zone_id IN (?)
        AND sd.sensor_metric_id IN (?)
        AND sd.recorded_at >= ?
        ${endClause}
      GROUP BY
        bucket_key,
        label,
        sm.sensor_metric_id,
        sm.metric_key,
        display_name,
        unit,
        metric_group
      ORDER BY bucket_key ASC, sm.sensor_metric_id ASC
    `;
  }

  const [rows] = await conn.query(query, params);
  const series = selectedMetrics.map((metric) => ({
    ...metric,
    bucket_label: label,
  }));
  const seriesMap = new Map(series.map((metric) => [Number(metric.sensor_metric_id), metric]));
  const chartRowsMap = new Map();
  const pointMap = new Map(series.map((metric) => [metric.data_key, []]));

  rows.forEach((row) => {
    const metric = seriesMap.get(Number(row.sensor_metric_id));
    if (!metric) return;

    const numericValue = Number(row.metric_value);
    const dataKey = metric.data_key;
    const bucketKey = row.bucket_key;

    if (!chartRowsMap.has(bucketKey)) {
      chartRowsMap.set(bucketKey, { time: row.label });
    }

    chartRowsMap.get(bucketKey)[dataKey] = Number.isFinite(numericValue) ? numericValue : null;

    if (Number.isFinite(numericValue)) {
      pointMap.get(dataKey).push({
        time: row.label,
        value: numericValue,
      });
    }
  });

  const timelineRows = buildBucketTimeline(bucket, startDate, endDate || new Date());
  timelineRows.forEach((timelineRow) => {
    if (!chartRowsMap.has(timelineRow.bucket_key)) {
      chartRowsMap.set(timelineRow.bucket_key, { time: timelineRow.label });
    }
  });

  const mergedRows = timelineRows.length
    ? timelineRows.map((timelineRow) => chartRowsMap.get(timelineRow.bucket_key) || { time: timelineRow.label })
    : Array.from(chartRowsMap.values());
  const stats = {};
  const filledBuckets = mergedRows.filter((row) => series.some((metric) => Number.isFinite(Number(row[metric.data_key])))).length;

  series.forEach((metric) => {
    const points = pointMap.get(metric.data_key) || [];
    stats[metric.data_key] = {
      ...computeStats(points),
      unit: metric.unit || '',
      label: metric.display_name,
      metric_group: metric.metric_group,
    };
  });

  return {
    rows: mergedRows,
    series,
    stats,
    meta: {
      aggregation: resolvedAggregation,
      bucket,
      bucket_label: label,
      total_buckets: mergedRows.length,
      filled_buckets: filledBuckets,
      empty_buckets: Math.max(mergedRows.length - filledBuckets, 0),
      range_start: startDate ? startDate.toISOString() : null,
      range_end: endDate ? endDate.toISOString() : null,
    },
  };
};

const buildLegacyChartSeries = (dynamicChart = { rows: [], series: [] }) => {
  const fallback = {
    temperature: [],
    humidity: [],
    soilMoisture: [],
    light: [],
  };

  DEFAULT_METRIC_GROUP_ORDER.forEach((group) => {
    const metric = dynamicChart.series.find((item) => item.metric_group === group);
    if (!metric) return;

    fallback[group] = dynamicChart.rows
      .map((row) => ({
        time: row.time,
        value: Number(row[metric.data_key]),
      }))
      .filter((row) => Number.isFinite(row.value));
  });

  return fallback;
};

const buildZoneCards = (zones = [], devices = [], alerts = []) => {
  return zones.map((zone) => {
    const zoneDevices = devices.filter((device) => Number(device.zone_id) === Number(zone.zone_id));
    const zoneAlerts = alerts.filter((alert) => Number(alert.zone_id) === Number(zone.zone_id));
    const onlineDevices = zoneDevices.filter((device) => isDeviceOnline(device.connection_status));
    const criticalCount = zoneAlerts.filter((alert) => alert.alert_level === 'critical').length;
    const warningCount = zoneAlerts.filter((alert) => alert.alert_level === 'warning').length;

    return {
      zone_id: zone.zone_id,
      name: zone.name,
      area_size: zone.area_size,
      plant_name: zone.plant_name,
      online_devices: onlineDevices.length,
      total_devices: zoneDevices.length,
      sensor_count: zoneDevices.filter((device) => device.device_category === 'sensor').length,
      control_count: zoneDevices.filter((device) => device.device_category === 'control').length,
      alert_count: zoneAlerts.length,
      critical_count: criticalCount,
      warning_count: warningCount,
      status: criticalCount > 0 ? 'critical' : warningCount > 0 ? 'warning' : 'stable',
    };
  });
};

const buildReportRows = ({
  filteredZones = [],
  devices = [],
  alerts = [],
  timeRange,
  reportType,
  generatedBy,
  startDate,
  endDate,
}) => {
  const label = formatRangeLabel(timeRange, startDate, endDate);
  const resolvedType = inferReportType(timeRange, reportType);
  const rows = [];
  const totalOffline = devices.filter((device) => !isDeviceOnline(device.connection_status)).length;
  const highestOverallSeverity = alerts.reduce((maxLevel, alert) => (
    severityRank[alert.alert_level] > severityRank[maxLevel] ? alert.alert_level : maxLevel
  ), 'info');

  rows.push({
    id: `overall-${resolvedType}`,
    title: 'Báo cáo tổng hợp nông trại',
    type: resolvedType,
    severity: highestOverallSeverity === 'critical' ? 'High' : highestOverallSeverity === 'warning' ? 'Medium' : 'Low',
    dateRange: label,
    alertCount: alerts.length,
    deviceIssues: totalOffline,
    generatedBy,
  });

  filteredZones.forEach((zone) => {
    const zoneAlerts = alerts.filter((alert) => Number(alert.zone_id) === Number(zone.zone_id));
    const zoneDevices = devices.filter((device) => Number(device.zone_id) === Number(zone.zone_id));
    const zoneOffline = zoneDevices.filter((device) => !isDeviceOnline(device.connection_status)).length;
    const highestZoneSeverity = zoneAlerts.reduce((maxLevel, alert) => (
      severityRank[alert.alert_level] > severityRank[maxLevel] ? alert.alert_level : maxLevel
    ), 'info');

    rows.push({
      id: `zone-${zone.zone_id}`,
      title: `Hiệu suất ${zone.name}`,
      type: resolvedType,
      severity: highestZoneSeverity === 'critical' ? 'High' : highestZoneSeverity === 'warning' ? 'Medium' : 'Low',
      dateRange: label,
      alertCount: zoneAlerts.length,
      deviceIssues: zoneOffline,
      generatedBy,
    });
  });

  return rows;
};

const getAccessibleZones = async (conn, user, selectedZoneId = null) => {
  const scope = buildScopeClause(user, 'z');
  let query = `
    SELECT DISTINCT
      z.zone_id,
      z.name,
      z.area_size,
      p.name AS plant_name
    FROM zone z
    LEFT JOIN plant_type p ON p.plant_type_id = z.plant_type_id
    ${scope.joinClause}
  `;

  const whereConditions = [];
  const params = [...scope.params];

  if (scope.whereClause) {
    whereConditions.push(scope.whereClause);
  }

  if (selectedZoneId) {
    whereConditions.push('z.zone_id = ?');
    params.push(Number(selectedZoneId));
  }

  if (whereConditions.length > 0) {
    query += ` WHERE ${whereConditions.join(' AND ')}`;
  }

  query += ' ORDER BY z.name ASC';
  const [zones] = await conn.query(query, params);
  return zones;
};

const buildSummaryPayload = async (conn, req, options = {}) => {
  const {
    zone_id,
    time_range = '7days',
    severity = 'all',
    report_type = 'all',
    start_date,
    end_date,
    metric_ids,
    aggregation = 'avg',
    bucket = 'auto',
  } = options;

  const availableZones = await getAccessibleZones(conn, req.user);
  const availableZoneIds = availableZones.map((zone) => Number(zone.zone_id));

  if (zone_id && !availableZoneIds.includes(Number(zone_id))) {
    const error = new Error('Access denied');
    error.statusCode = 403;
    throw error;
  }

  const filteredZones = zone_id
    ? availableZones.filter((zone) => Number(zone.zone_id) === Number(zone_id))
    : availableZones;
  const filteredZoneIds = filteredZones.map((zone) => Number(zone.zone_id));

  const { timeRange, startDate, endDate } = resolveTimeWindow({
    time_range,
    start_date,
    end_date,
  });

  const availableMetrics = await getAvailableMetricsForZones(conn, filteredZoneIds);
  const selectedMetrics = resolveSelectedMetrics(availableMetrics, parseMetricIds(metric_ids));
  const resolvedBucket = resolveBucket(timeRange, bucket, startDate, endDate);
  const resolvedAggregation = SUPPORTED_AGGREGATIONS.has(aggregation) ? aggregation : 'avg';

  const [devices, alerts, currentMetrics, dynamicChart, users] = await Promise.all([
    getDevicesForZones(conn, filteredZoneIds),
    getAlertsForZones(conn, filteredZoneIds, { severity, startDate, endDate }),
    getCurrentMetricsForZones(conn, filteredZoneIds),
    getDynamicChartForZones(conn, filteredZoneIds, selectedMetrics, resolvedBucket, resolvedAggregation, startDate, endDate),
    conn.query('SELECT user_name, email FROM user WHERE user_id = ? LIMIT 1', [req.user.user_id]),
  ]);

  const userRows = users[0] || [];
  const generatedBy = userRows[0]?.user_name || userRows[0]?.email || req.user.email || 'Hệ thống';
  const zoneCards = buildZoneCards(filteredZones, devices, alerts);
  const reportRows = buildReportRows({
    filteredZones,
    devices,
    alerts,
    timeRange,
    reportType: report_type,
    generatedBy,
    startDate,
    endDate,
  });
  const legacySeries = buildLegacyChartSeries(dynamicChart);

  return {
    filters: {
      zone_id: zone_id ? Number(zone_id) : null,
      severity,
      time_range: timeRange,
      report_type: inferReportType(timeRange, report_type),
      start_date: startDate ? startDate.toISOString() : null,
      end_date: endDate ? endDate.toISOString() : null,
      time_label: formatRangeLabel(timeRange, startDate, endDate),
      metric_ids: selectedMetrics.map((metric) => metric.sensor_metric_id),
      aggregation: resolvedAggregation,
      bucket: resolvedBucket,
    },
    generated_at: new Date().toISOString(),
    available_zones: availableZones,
    filtered_zones: filteredZones,
    available_metrics: availableMetrics,
    selected_metrics: selectedMetrics,
    summary_cards: {
      report_count: reportRows.length,
      online_devices: devices.filter((device) => isDeviceOnline(device.connection_status)).length,
      total_devices: devices.length,
      alert_count: alerts.length,
      realtime: {
        temperature: currentMetrics.metrics.temperature || 0,
        humidity: currentMetrics.metrics.humidity || 0,
        soilMoisture: currentMetrics.metrics.soilMoisture || 0,
        light: currentMetrics.metrics.light || 0,
      },
      last_sensor_update: currentMetrics.lastSensorUpdate,
    },
    zone_cards: zoneCards,
    report_rows: reportRows,
    alerts,
    dynamic_chart: dynamicChart,
    chart_series: legacySeries,
    chart_stats: {
      temperature: { ...computeStats(legacySeries.temperature), unit: metricUnitMap.temperature },
      humidity: { ...computeStats(legacySeries.humidity), unit: metricUnitMap.humidity },
      soilMoisture: { ...computeStats(legacySeries.soilMoisture), unit: metricUnitMap.soilMoisture },
      light: { ...computeStats(legacySeries.light), unit: metricUnitMap.light },
    },
  };
};

const buildCsvFromRows = (rows = []) => {
  const header = [
    'Tieu de',
    'Loai',
    'Muc do',
    'Khoang thoi gian',
    'Canh bao',
    'Su co thiet bi',
    'Nguoi tao',
  ];

  const lines = [header, ...rows.map((row) => [
    row.title,
    row.type,
    row.severity,
    row.dateRange,
    row.alertCount,
    row.deviceIssues,
    row.generatedBy,
  ])];

  return `\uFEFF${lines
    .map((line) => line.map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(','))
    .join('\n')}`;
};

export const getReportSummary = async (req, res) => {
  let conn;

  try {
    conn = await pool.getConnection();
    const payload = await buildSummaryPayload(conn, req, req.query);
    conn.release();
    conn = null;
    res.json(payload);
  } catch (error) {
    if (conn) conn.release();
    console.error('Error generating report summary:', error);

    if (error.statusCode === 403) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.status(500).json({ error: 'Failed to generate report summary' });
  }
};

export const exportReport = async (req, res) => {
  let conn;

  try {
    const { format = 'csv' } = req.query;
    if (format !== 'csv') {
      return res.status(400).json({ error: 'Only csv export is currently supported' });
    }

    conn = await pool.getConnection();
    const payload = await buildSummaryPayload(conn, req, req.query);
    const csv = buildCsvFromRows(payload.report_rows);
    conn.release();
    conn = null;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="farm-report.csv"');
    res.status(200).send(csv);
  } catch (error) {
    if (conn) conn.release();
    console.error('Error exporting report:', error);

    if (error.statusCode === 403) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.status(500).json({ error: 'Failed to export report' });
  }
};
