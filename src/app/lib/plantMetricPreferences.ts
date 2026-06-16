export type PlantMetricKey = 'temperature' | 'humidity' | 'soilMoisture' | 'light';

export type PlantMetricSuggestion = {
  key: PlantMetricKey;
  label: string;
  shortLabel: string;
  unit: string;
  min: number | null;
  max: number | null;
  description: string;
};

type MetricSource = {
  min_temp?: unknown;
  max_temp?: unknown;
  min_humidity?: unknown;
  max_humidity?: unknown;
  min_humid?: unknown;
  max_humid?: unknown;
  min_soil?: unknown;
  max_soil?: unknown;
  min_light?: unknown;
  max_light?: unknown;
};

type MetricCandidate = {
  metric_key?: string;
  display_name?: string;
  channel_number?: string | number;
  adafruit_feed_key?: string | null;
};

const METRIC_SPECS: Array<{
  key: PlantMetricKey;
  label: string;
  shortLabel: string;
  unit: string;
  description: string;
  minField: keyof MetricSource;
  maxField: keyof MetricSource;
  aliases: string[];
  defaultChannels: string[];
  defaultFeeds: string[];
}> = [
  {
    key: 'temperature',
    label: 'Nhiệt độ',
    shortLabel: 'Nhiệt độ',
    unit: '°C',
    description: 'Phù hợp cho các rule cảnh báo quá nóng hoặc quá lạnh.',
    minField: 'min_temp',
    maxField: 'max_temp',
    aliases: ['temp', 'temperature', 'nhiệt', 'nhiet'],
    defaultChannels: ['1', 'v1'],
    defaultFeeds: ['sensor1', 'temperature'],
  },
  {
    key: 'humidity',
    label: 'Độ ẩm không khí',
    shortLabel: 'Độ ẩm KK',
    unit: '%',
    description: 'Hữu ích khi cây nhạy với độ ẩm môi trường.',
    minField: 'min_humidity',
    maxField: 'max_humidity',
    aliases: ['humid', 'humidity', 'độ ẩm', 'do am', 'air'],
    defaultChannels: ['2', 'v2'],
    defaultFeeds: ['sensor2', 'humidity'],
  },
  {
    key: 'soilMoisture',
    label: 'Độ ẩm đất',
    shortLabel: 'Độ ẩm đất',
    unit: '%',
    description: 'Thường dùng để gắn với hành động bật/tắt máy bơm.',
    minField: 'min_soil',
    maxField: 'max_soil',
    aliases: ['soil', 'moisture', 'đất', 'dat'],
    defaultChannels: ['3', 'v3'],
    defaultFeeds: ['sensor3', 'soil-moisture'],
  },
  {
    key: 'light',
    label: 'Ánh sáng',
    shortLabel: 'Ánh sáng',
    unit: 'Lux',
    description: 'Phù hợp cho cây cần giám sát cường độ chiếu sáng.',
    minField: 'min_light',
    maxField: 'max_light',
    aliases: ['light', 'lux', 'ánh sáng', 'anh sang'],
    defaultChannels: ['4', 'v4'],
    defaultFeeds: ['sensor4', 'light'],
  },
];

export const toNullableNumber = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;

  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

export const buildPlantMetricSuggestions = (source?: MetricSource | null): PlantMetricSuggestion[] => {
  if (!source) return [];

  return METRIC_SPECS.map((spec) => {
    const min =
      spec.minField === 'min_humidity'
        ? toNullableNumber(source.min_humidity ?? source.min_humid)
        : toNullableNumber(source[spec.minField]);
    const max =
      spec.maxField === 'max_humidity'
        ? toNullableNumber(source.max_humidity ?? source.max_humid)
        : toNullableNumber(source[spec.maxField]);

    return {
      key: spec.key,
      label: spec.label,
      shortLabel: spec.shortLabel,
      unit: spec.unit,
      min,
      max,
      description: spec.description,
    };
  }).filter((item) => item.min !== null || item.max !== null);
};

export const formatMetricSuggestionRange = (suggestion: PlantMetricSuggestion) => {
  if (suggestion.min !== null && suggestion.max !== null) {
    return `${suggestion.min}-${suggestion.max} ${suggestion.unit}`;
  }

  if (suggestion.min !== null) {
    return `>= ${suggestion.min} ${suggestion.unit}`;
  }

  if (suggestion.max !== null) {
    return `<= ${suggestion.max} ${suggestion.unit}`;
  }

  return `Chưa cấu hình ${suggestion.unit}`;
};

export const matchMetricToSuggestion = (
  suggestion: PlantMetricSuggestion,
  candidate?: MetricCandidate | null
) => {
  if (!candidate) return false;

  const spec = METRIC_SPECS.find((item) => item.key === suggestion.key);
  if (!spec) return false;

  const metricKey = String(candidate.metric_key || '').toLowerCase();
  const displayName = String(candidate.display_name || '').toLowerCase();
  const channel = String(candidate.channel_number || '').toLowerCase();
  const feedKey = String(candidate.adafruit_feed_key || '').toLowerCase();

  return (
    spec.aliases.some((alias) => metricKey.includes(alias) || displayName.includes(alias)) ||
    spec.defaultChannels.includes(channel) ||
    spec.defaultFeeds.includes(feedKey)
  );
};
