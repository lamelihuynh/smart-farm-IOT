import { getFeedLastData } from './adafruit';

type DeviceCategory = 'sensor' | 'control';

interface RealtimeControlConfig {
  control_params?: unknown;
  current_state?: string | null;
  last_value?: string | null;
  synced_at?: string | null;
}

interface RealtimeAssignment {
  assignment_id?: number;
  sensor_metric_id?: number;
  channel_number?: number | string;
  adafruit_feed_key?: string | null;
  adafruit_topic?: string | null;
  metric_key?: string;
  display_name?: string;
  unit?: string;
}

interface RealtimeLatestValue {
  assignment_id?: number;
  sensor_metric_id?: number;
  latest_value?: number | string;
  recorded_at?: string;
  metric_key?: string;
  display_name?: string;
  unit?: string;
  channel_number?: number | string;
  adafruit_feed_key?: string | null;
  adafruit_topic?: string | null;
}

export interface RealtimeDevice {
  device_id: number;
  name: string;
  device_category?: DeviceCategory;
  device_type_name?: string;
  connection_status?: string | null;
  last_seen_at?: string | null;
  control_config?: RealtimeControlConfig | null;
  channel_assignments?: RealtimeAssignment[];
  latest_values?: RealtimeLatestValue[];
}

const parseControlParams = (params: unknown) => {
  if (!params) return null;
  if (typeof params === 'string') {
    try {
      return JSON.parse(params);
    } catch {
      return null;
    }
  }
  return typeof params === 'object' ? params : null;
};

const getControlFeedKey = (params: unknown) => {
  const parsed = parseControlParams(params);
  if (!parsed || typeof parsed !== 'object') return null;
  return 'feed_key' in parsed ? String((parsed as { feed_key?: string }).feed_key || '') || null : null;
};

const getControlRole = (params: unknown) => {
  const parsed = parseControlParams(params);
  if (!parsed || typeof parsed !== 'object') return null;
  return 'role' in parsed ? String((parsed as { role?: string }).role || '') || null : null;
};

const inferControlKind = (device: RealtimeDevice) => {
  const role = String(getControlRole(device.control_config?.control_params) || '').toLowerCase();
  const feedKey = String(getControlFeedKey(device.control_config?.control_params) || '').toLowerCase();
  const typeName = String(device.device_type_name || '').toLowerCase();
  const deviceName = String(device.name || '').toLowerCase();

  if (role === 'rgb' || feedKey.includes('color-rgb') || typeName.includes('rgb') || deviceName.includes('rgb')) {
    return 'rgb';
  }

  if (role === 'lcd' || feedKey.includes('lcd-display') || typeName.includes('lcd') || deviceName.includes('lcd')) {
    return 'lcd';
  }

  return 'binary';
};

const buildFeedKeySet = (devices: RealtimeDevice[]) => {
  const keys = new Set<string>();

  devices.forEach((device) => {
    if (device.device_category === 'control') {
      const controlFeedKey = getControlFeedKey(device.control_config?.control_params);
      if (controlFeedKey) {
        keys.add(controlFeedKey);
      }
    }

    if (device.device_category === 'sensor') {
      (device.channel_assignments || []).forEach((assignment) => {
        if (assignment.adafruit_feed_key) {
          keys.add(assignment.adafruit_feed_key);
        }
      });
    }
  });

  return Array.from(keys);
};

export async function syncDevicesWithAdafruit<T extends RealtimeDevice>(devices: T[]): Promise<T[]> {
  const feedKeys = buildFeedKeySet(devices);

  if (!feedKeys.length) {
    return devices;
  }

  const snapshots = await Promise.all(
    feedKeys.map(async (feedKey) => {
      try {
        const snapshot = await getFeedLastData(feedKey);
        return [feedKey, snapshot] as const;
      } catch (error) {
        console.error(`[adafruit] Failed to fetch live snapshot for ${feedKey}:`, error);
        return [feedKey, null] as const;
      }
    })
  );

  const snapshotMap = new Map(snapshots);

  return devices.map((device) => {
    if (device.device_category === 'control') {
      const feedKey = getControlFeedKey(device.control_config?.control_params);
      const snapshot = feedKey ? snapshotMap.get(feedKey) : null;

      if (!snapshot) {
        return device;
      }

      const controlKind = inferControlKind(device);
      return {
        ...device,
        connection_status: 'online',
        last_seen_at: snapshot.created_at || device.last_seen_at || null,
        control_config: {
          ...device.control_config,
          current_state:
            controlKind === 'binary'
              ? (snapshot.value === '1' ? 'on' : 'off')
              : (device.control_config?.current_state || 'on'),
          last_value: snapshot.value,
          synced_at: snapshot.created_at || null,
        },
      };
    }

    if (device.device_category === 'sensor') {
      const currentValues = [...(device.latest_values || [])];
      const valueIndexMap = new Map<string, number>();
      let latestSensorTimestamp = device.last_seen_at || null;

      currentValues.forEach((value, index) => {
        if (value.assignment_id !== undefined && value.assignment_id !== null) {
          valueIndexMap.set(`assignment:${value.assignment_id}`, index);
        }
        if (value.sensor_metric_id !== undefined && value.sensor_metric_id !== null) {
          valueIndexMap.set(`metric:${value.sensor_metric_id}`, index);
        }
      });

      (device.channel_assignments || []).forEach((assignment) => {
        if (!assignment.adafruit_feed_key) {
          return;
        }

        const snapshot = snapshotMap.get(assignment.adafruit_feed_key);
        if (!snapshot) {
          return;
        }

        const assignmentKey =
          assignment.assignment_id !== undefined && assignment.assignment_id !== null
            ? `assignment:${assignment.assignment_id}`
            : assignment.sensor_metric_id !== undefined && assignment.sensor_metric_id !== null
              ? `metric:${assignment.sensor_metric_id}`
              : null;

        const nextValue: RealtimeLatestValue = {
          assignment_id: assignment.assignment_id,
          sensor_metric_id: assignment.sensor_metric_id,
          latest_value: snapshot.value,
          recorded_at: snapshot.created_at || new Date().toISOString(),
          metric_key: assignment.metric_key,
          display_name: assignment.display_name,
          unit: assignment.unit,
          channel_number: assignment.channel_number,
          adafruit_feed_key: assignment.adafruit_feed_key,
          adafruit_topic: assignment.adafruit_topic,
        };

        if (nextValue.recorded_at) {
          if (!latestSensorTimestamp) {
            latestSensorTimestamp = nextValue.recorded_at;
          } else {
            const previousTime = new Date(latestSensorTimestamp).getTime();
            const nextTime = new Date(nextValue.recorded_at).getTime();
            if (nextTime > previousTime) {
              latestSensorTimestamp = nextValue.recorded_at;
            }
          }
        }

        if (assignmentKey && valueIndexMap.has(assignmentKey)) {
          const index = valueIndexMap.get(assignmentKey);
          if (index !== undefined) {
            currentValues[index] = {
              ...currentValues[index],
              ...nextValue,
            };
          }
          return;
        }

        currentValues.push(nextValue);
      });

      return {
        ...device,
        connection_status: currentValues.length > 0 ? 'online' : device.connection_status,
        last_seen_at: latestSensorTimestamp,
        latest_values: currentValues,
      };
    }

    return device;
  });
}
