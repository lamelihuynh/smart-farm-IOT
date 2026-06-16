import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  AlertTriangle,
  Cpu,
  Droplets,
  Lightbulb,
  MapPin,
  Radio,
  RefreshCw,
  Sprout,
  Thermometer,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { syncDevicesWithAdafruit } from '../lib/deviceRealtime';

const API_BASE_URL = 'http://localhost:5001/api';

interface ApiZone {
  zone_id: number;
  name: string;
  description?: string | null;
  plant_name?: string | null;
}

interface ChannelAssignment {
  assignment_id?: number;
  sensor_metric_id?: number;
  channel_number?: number | string;
  adafruit_feed_key?: string | null;
  metric_key?: string;
  display_name?: string;
  unit?: string;
}

interface LatestValue {
  assignment_id?: number;
  sensor_metric_id?: number;
  latest_value?: number | string;
  recorded_at?: string;
  metric_key?: string;
  display_name?: string;
  unit?: string;
  channel_number?: number | string;
  adafruit_feed_key?: string | null;
}

interface ApiDevice {
  device_id: number;
  zone_id: number;
  name: string;
  connection_status?: string | null;
  device_category?: 'sensor' | 'control';
  device_type_name?: string;
  last_seen_at?: string | null;
  control_config?: {
    control_channel?: string;
    control_params?: unknown;
    current_state?: string | null;
    last_value?: string | null;
    synced_at?: string | null;
  } | null;
  channel_assignments?: ChannelAssignment[];
  latest_values?: LatestValue[];
}

interface ApiAlert {
  alert_id: number;
  zone_id: number;
  zone_name?: string;
  threshold_name?: string;
  alert_level?: 'info' | 'warning' | 'critical';
  status?: string;
  sensor_value?: number;
  unit?: string;
  triggered_at?: string;
}

type MetricBucket = 'temperature' | 'humidity' | 'soilMoisture' | 'light';

type ZoneSummary = {
  zoneId: number;
  name: string;
  cropType: string;
  status: 'Active' | 'Warning' | 'Inactive';
  deviceCount: number;
  onlineDeviceCount: number;
  unresolvedAlerts: number;
  criticalAlerts: number;
  metrics: Record<MetricBucket, number | null>;
};

const metricMeta: Array<{
  key: MetricBucket;
  label: string;
  unit: string;
  icon: typeof Thermometer;
  accent: string;
  bgClass: string;
  textClass: string;
}> = [
  {
    key: 'temperature',
    label: 'Nhiệt độ trung bình',
    unit: '°C',
    icon: Thermometer,
    accent: 'border-orange-200',
    bgClass: 'bg-orange-100',
    textClass: 'text-orange-600',
  },
  {
    key: 'humidity',
    label: 'Độ ẩm không khí',
    unit: '%',
    icon: Droplets,
    accent: 'border-sky-200',
    bgClass: 'bg-sky-100',
    textClass: 'text-sky-600',
  },
  {
    key: 'soilMoisture',
    label: 'Độ ẩm đất',
    unit: '%',
    icon: Sprout,
    accent: 'border-emerald-200',
    bgClass: 'bg-emerald-100',
    textClass: 'text-emerald-600',
  },
  {
    key: 'light',
    label: 'Ánh sáng',
    unit: 'lux',
    icon: Lightbulb,
    accent: 'border-amber-200',
    bgClass: 'bg-amber-100',
    textClass: 'text-amber-600',
  },
];

const normalizeStatus = (status?: string | null) => String(status || '').trim().toLowerCase();

const isOnline = (status?: string | null) => {
  const normalized = normalizeStatus(status);
  return normalized === 'online' || normalized === 'active' || normalized === 'connected';
};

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

const inferControlKind = (device: ApiDevice) => {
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

const detectMetricBucket = (latest: LatestValue): MetricBucket | null => {
  const metricKey = String(latest.metric_key || '').toLowerCase();
  const displayName = String(latest.display_name || '').toLowerCase();
  const feedKey = String(latest.adafruit_feed_key || '').toLowerCase();
  const channelNumber = String(latest.channel_number || '').toLowerCase();
  const combined = `${metricKey} ${displayName} ${feedKey} ${channelNumber}`.trim();

  if (
    metricKey === 'temp' ||
    metricKey === 'temperature' ||
    metricKey.startsWith('temp') ||
    displayName.includes('nhiệt') ||
    displayName.includes('temp') ||
    combined.includes('temperature')
  ) {
    return 'temperature';
  }

  if (
    metricKey === 'soil' ||
    metricKey === 'soil_moisture' ||
    metricKey === 'soil-moisture' ||
    metricKey.startsWith('soil') ||
    metricKey.includes('moisture') ||
    displayName.includes('đất') ||
    displayName.includes('dat') ||
    displayName.includes('soil')
  ) {
    return 'soilMoisture';
  }

  if (
    metricKey === 'humidity' ||
    metricKey === 'humid' ||
    metricKey === 'hum' ||
    metricKey === 'humi' ||
    metricKey.startsWith('hum') ||
    (
      (displayName.includes('độ ẩm') ||
        displayName.includes('do am') ||
        displayName.includes('humidity') ||
        displayName.startsWith('hum')) &&
      !displayName.includes('đất') &&
      !displayName.includes('dat') &&
      !displayName.includes('soil')
    )
  ) {
    return 'humidity';
  }

  if (
    metricKey === 'light' ||
    metricKey === 'lux' ||
    metricKey.startsWith('light') ||
    metricKey.includes('lux') ||
    displayName.includes('ánh sáng') ||
    displayName.includes('anh sang') ||
    displayName.includes('light') ||
    displayName.includes('lux')
  ) {
    return 'light';
  }

  if (feedKey === 'sensor1' || channelNumber === '1' || channelNumber === 'v1') {
    return 'temperature';
  }

  if (feedKey === 'sensor2' || channelNumber === '2' || channelNumber === 'v2') {
    return 'humidity';
  }

  if (feedKey === 'sensor3' || channelNumber === '3' || channelNumber === 'v3') {
    return 'soilMoisture';
  }

  if (feedKey === 'sensor4' || channelNumber === '4' || channelNumber === 'v4') {
    return 'light';
  }

  return null;
};

const average = (values: number[]) => {
  if (!values.length) return null;
  return Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1));
};

const formatMetricValue = (value: number | null, unit = '') => {
  if (value === null || Number.isNaN(value)) {
    return '--';
  }

  return `${value}${unit}`;
};

const formatDateTime = (value?: string | null) => {
  if (!value) return 'Chưa có dữ liệu';
  return new Date(value).toLocaleString('vi-VN');
};

const getControlDisplayValue = (device: ApiDevice) => {
  const kind = inferControlKind(device);
  const state = String(device.control_config?.current_state || 'off').toLowerCase();
  const lastValue = device.control_config?.last_value || '';

  if (kind === 'rgb') {
    return /^#[0-9a-f]{6}$/i.test(lastValue) ? lastValue.toUpperCase() : '#000000';
  }

  if (kind === 'lcd') {
    return lastValue || 'Chưa có nội dung';
  }

  return state === 'on' ? 'Đang bật' : 'Đang tắt';
};

const getStatusBadgeClass = (status: ZoneSummary['status']) => {
  if (status === 'Warning') return 'bg-amber-100 text-amber-800';
  if (status === 'Inactive') return 'bg-slate-200 text-slate-700';
  return 'bg-emerald-100 text-emerald-800';
};

export default function FarmDashboard() {
  const { token } = useAuth();
  const navigate = useNavigate();
  const [zones, setZones] = useState<ApiZone[]>([]);
  const [devices, setDevices] = useState<ApiDevice[]>([]);
  const [alerts, setAlerts] = useState<ApiAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const fetchOverviewData = async (silent = false) => {
    if (!token) {
      setLoading(false);
      return;
    }

    try {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      const [zonesResponse, devicesResponse, alertsResponse] = await Promise.all([
        fetch(`${API_BASE_URL}/zones`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
        fetch(`${API_BASE_URL}/devices`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
        fetch(`${API_BASE_URL}/alerts?limit=20`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
      ]);

      if (!zonesResponse.ok || !devicesResponse.ok || !alertsResponse.ok) {
        throw new Error('Không tải được dữ liệu tổng quan');
      }

      const [zonesData, devicesData, alertsData] = await Promise.all([
        zonesResponse.json(),
        devicesResponse.json(),
        alertsResponse.json(),
      ]);

      const liveDevices = await syncDevicesWithAdafruit(Array.isArray(devicesData) ? devicesData : []);

      setZones(Array.isArray(zonesData) ? zonesData : []);
      setDevices(liveDevices);
      setAlerts(Array.isArray(alertsData) ? alertsData : []);
      setError(null);
      setLastUpdated(new Date());
    } catch (fetchError) {
      console.error('Dashboard load error:', fetchError);
      setError(fetchError instanceof Error ? fetchError.message : 'Không tải được dữ liệu tổng quan');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchOverviewData();
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;

    const intervalId = window.setInterval(() => {
      fetchOverviewData(true);
    }, 10000);

    return () => window.clearInterval(intervalId);
  }, [token]);

  const zoneSummaries = useMemo<ZoneSummary[]>(() => {
    return zones.map((zone) => {
      const zoneDevices = devices.filter((device) => Number(device.zone_id) === Number(zone.zone_id));
      const zoneAlerts = alerts.filter(
        (alert) => Number(alert.zone_id) === Number(zone.zone_id) && alert.status !== 'resolved'
      );

      const sensorValues: Record<MetricBucket, number[]> = {
        temperature: [],
        humidity: [],
        soilMoisture: [],
        light: [],
      };

      zoneDevices.forEach((device) => {
        (device.latest_values || []).forEach((latest) => {
          const bucket = detectMetricBucket(latest);
          const numericValue = Number(latest.latest_value);

          if (bucket && Number.isFinite(numericValue)) {
            sensorValues[bucket].push(numericValue);
          }
        });
      });

      const onlineDeviceCount = zoneDevices.filter((device) => isOnline(device.connection_status)).length;
      const criticalAlerts = zoneAlerts.filter((alert) => alert.alert_level === 'critical').length;

      let status: ZoneSummary['status'] = 'Active';
      if (zoneAlerts.length > 0) {
        status = 'Warning';
      } else if (zoneDevices.length === 0 || onlineDeviceCount === 0) {
        status = 'Inactive';
      }

      return {
        zoneId: zone.zone_id,
        name: zone.name,
        cropType: zone.plant_name || 'Chưa gán loại cây',
        status,
        deviceCount: zoneDevices.length,
        onlineDeviceCount,
        unresolvedAlerts: zoneAlerts.length,
        criticalAlerts,
        metrics: {
          temperature: average(sensorValues.temperature),
          humidity: average(sensorValues.humidity),
          soilMoisture: average(sensorValues.soilMoisture),
          light: average(sensorValues.light),
        },
      };
    });
  }, [alerts, devices, zones]);

  const globalMetrics = useMemo(() => {
    const sensorValues: Record<MetricBucket, number[]> = {
      temperature: [],
      humidity: [],
      soilMoisture: [],
      light: [],
    };

    devices.forEach((device) => {
      (device.latest_values || []).forEach((latest) => {
        const bucket = detectMetricBucket(latest);
        const numericValue = Number(latest.latest_value);

        if (bucket && Number.isFinite(numericValue)) {
          sensorValues[bucket].push(numericValue);
        }
      });
    });

    return {
      temperature: average(sensorValues.temperature),
      humidity: average(sensorValues.humidity),
      soilMoisture: average(sensorValues.soilMoisture),
      light: average(sensorValues.light),
    };
  }, [devices]);

  const unresolvedAlerts = useMemo(
    () => alerts.filter((alert) => alert.status !== 'resolved'),
    [alerts]
  );

  const recentAlerts = useMemo(
    () => [...unresolvedAlerts]
      .sort((left, right) => new Date(right.triggered_at || 0).getTime() - new Date(left.triggered_at || 0).getTime())
      .slice(0, 6),
    [unresolvedAlerts]
  );

  const controlDevices = useMemo(
    () => devices.filter((device) => device.device_category === 'control'),
    [devices]
  );

  const sensorAssignmentsCount = useMemo(
    () => devices.reduce((total, device) => total + (device.channel_assignments?.length || 0), 0),
    [devices]
  );

  const onlineDeviceCount = useMemo(
    () => devices.filter((device) => isOnline(device.connection_status)).length,
    [devices]
  );

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <RefreshCw className="h-8 w-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden border-emerald-200 shadow-sm">
        <CardContent className="bg-gradient-to-r from-emerald-50 via-white to-lime-50 p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-100">
                {error ? <WifiOff className="h-3.5 w-3.5" /> : <Wifi className="h-3.5 w-3.5" />}
                {error ? 'Dữ liệu đang lỗi đồng bộ' : 'Tổng quan realtime từ backend + Adafruit IO'}
              </div>
              <div>
                <h2 className="text-3xl font-bold tracking-tight text-slate-950">Trung tâm vận hành nông trại</h2>
                <p className="mt-2 max-w-3xl text-sm text-slate-600">
                  Trang này không còn dùng dữ liệu hard-code. Mọi thống kê bên dưới được dựng từ khu vực,
                  thiết bị, cảnh báo và snapshot feed hiện có trong hệ thống.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 lg:items-end">
              <Button
                type="button"
                onClick={() => fetchOverviewData(true)}
                className="gap-2 bg-emerald-600 hover:bg-emerald-700"
                disabled={refreshing}
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                Làm mới dữ liệu
              </Button>
              <p className="text-xs text-slate-500">
                {lastUpdated ? `Cập nhật ${lastUpdated.toLocaleTimeString('vi-VN')}` : 'Chưa có lần cập nhật'}
              </p>
            </div>
          </div>

          {error ? (
            <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm text-slate-500">Tổng khu vực</p>
                <p className="mt-2 text-3xl font-bold text-slate-950">{zones.length}</p>
                <p className="mt-2 text-xs text-slate-500">Số khu đang được quản lý trong hệ thống</p>
              </div>
              <div className="rounded-2xl bg-emerald-100 p-3 text-emerald-600">
                <MapPin className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm text-slate-500">Thiết bị đang đồng bộ</p>
                <p className="mt-2 text-3xl font-bold text-slate-950">{onlineDeviceCount}</p>
                <p className="mt-2 text-xs text-slate-500">Trên tổng số {devices.length} thiết bị đã khai báo</p>
              </div>
              <div className="rounded-2xl bg-sky-100 p-3 text-sky-600">
                <Cpu className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm text-slate-500">Channel sensor đã map</p>
                <p className="mt-2 text-3xl font-bold text-slate-950">{sensorAssignmentsCount}</p>
                <p className="mt-2 text-xs text-slate-500">Tổng số line đo đang nối từ sensor tới feed/topic</p>
              </div>
              <div className="rounded-2xl bg-violet-100 p-3 text-violet-600">
                <Radio className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm text-slate-500">Cảnh báo đang mở</p>
                <p className="mt-2 text-3xl font-bold text-slate-950">{unresolvedAlerts.length}</p>
                <p className="mt-2 text-xs text-slate-500">
                  {unresolvedAlerts.filter((alert) => alert.alert_level === 'critical').length} cảnh báo mức critical
                </p>
              </div>
              <div className="rounded-2xl bg-amber-100 p-3 text-amber-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {metricMeta.map(({ key, label, unit, icon: Icon, accent, bgClass, textClass }) => (
          <Card key={key} className={accent}>
            <CardContent className="p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm text-slate-500">{label}</p>
                  <p className="mt-2 text-3xl font-bold text-slate-950">
                    {formatMetricValue(globalMetrics[key], unit)}
                  </p>
                  <p className="mt-2 text-xs text-slate-500">
                    Giá trị trung bình từ các sensor đang có dữ liệu mới nhất
                  </p>
                </div>
                <div className={`rounded-2xl p-3 ${bgClass} ${textClass}`}>
                  <Icon className="h-5 w-5" />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.3fr_0.9fr]">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Khu vực vận hành</CardTitle>
              <p className="mt-1 text-sm text-slate-500">
                Mỗi thẻ phản ánh trực tiếp thiết bị, cảnh báo và giá trị đo mới nhất theo từng zone.
              </p>
            </div>
            <Button type="button" variant="outline" onClick={() => navigate('/zones')}>
              Mở trang khu vực
            </Button>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {zoneSummaries.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-sm text-slate-500">
                Chưa có khu vực nào để hiển thị.
              </div>
            ) : (
              zoneSummaries.map((zone) => (
                <button
                  key={zone.zoneId}
                  type="button"
                  onClick={() => navigate('/zones')}
                  className="rounded-3xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-emerald-300 hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-semibold text-slate-950">{zone.name}</h3>
                      <p className="mt-1 text-sm text-slate-500">{zone.cropType}</p>
                    </div>
                    <Badge className={getStatusBadgeClass(zone.status)}>{zone.status}</Badge>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-2xl bg-slate-50 p-3">
                      <p className="text-slate-500">Thiết bị</p>
                      <p className="mt-1 text-xl font-semibold text-slate-950">{zone.deviceCount}</p>
                      <p className="mt-1 text-xs text-emerald-600">{zone.onlineDeviceCount} đang online</p>
                    </div>
                    <div className="rounded-2xl bg-slate-50 p-3">
                      <p className="text-slate-500">Cảnh báo mở</p>
                      <p className="mt-1 text-xl font-semibold text-slate-950">{zone.unresolvedAlerts}</p>
                      <p className="mt-1 text-xs text-red-600">{zone.criticalAlerts} critical</p>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <p className="text-slate-500">Nhiệt độ</p>
                      <p className="mt-1 font-semibold text-slate-900">{formatMetricValue(zone.metrics.temperature, '°C')}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Độ ẩm KK</p>
                      <p className="mt-1 font-semibold text-slate-900">{formatMetricValue(zone.metrics.humidity, '%')}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Độ ẩm đất</p>
                      <p className="mt-1 font-semibold text-slate-900">{formatMetricValue(zone.metrics.soilMoisture, '%')}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Ánh sáng</p>
                      <p className="mt-1 font-semibold text-slate-900">{formatMetricValue(zone.metrics.light, ' lux')}</p>
                    </div>
                  </div>
                </button>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Thiết bị điều khiển đang có feed</CardTitle>
            <p className="text-sm text-slate-500">
              Trạng thái hiển thị theo giá trị đồng bộ cuối cùng trên feed điều khiển, không còn nhìn cứng từ dữ liệu mock.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            {controlDevices.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-sm text-slate-500">
                Chưa có thiết bị điều khiển nào.
              </div>
            ) : (
              controlDevices.map((device) => {
                const feedKey = getControlFeedKey(device.control_config?.control_params);
                const role = getControlRole(device.control_config?.control_params) || 'control';
                const displayValue = getControlDisplayValue(device);
                const zoneName = zones.find((zone) => zone.zone_id === device.zone_id)?.name || 'Không rõ khu vực';

                return (
                  <div key={device.device_id} className="rounded-2xl border border-slate-200 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-base font-semibold text-slate-950">{device.name}</p>
                        <p className="mt-1 text-sm text-slate-500">{zoneName}</p>
                      </div>
                      <Badge className={isOnline(device.connection_status) ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}>
                        {isOnline(device.connection_status) ? 'online' : 'offline'}
                      </Badge>
                    </div>

                    <div className="mt-4 space-y-2 text-sm">
                      <p>
                        <span className="text-slate-500">Vai trò:</span>{' '}
                        <span className="font-medium text-slate-900">{role}</span>
                      </p>
                      <p>
                        <span className="text-slate-500">Feed:</span>{' '}
                        <span className="font-medium text-slate-900">{feedKey || '--'}</span>
                      </p>
                      <p>
                        <span className="text-slate-500">Giá trị hiện tại:</span>{' '}
                        <span className="font-medium text-slate-900">{displayValue}</span>
                      </p>
                      <p>
                        <span className="text-slate-500">Lần đồng bộ:</span>{' '}
                        <span className="font-medium text-slate-900">
                          {formatDateTime(device.control_config?.synced_at || device.last_seen_at)}
                        </span>
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle>Cảnh báo gần đây</CardTitle>
            <p className="mt-1 text-sm text-slate-500">
              Danh sách này lấy trực tiếp từ bảng `alert` và ưu tiên cảnh báo chưa được resolve.
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => navigate('/zones')}>
            Xem chi tiết zone
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {recentAlerts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-sm text-slate-500">
              Hiện chưa có cảnh báo đang mở.
            </div>
          ) : (
            recentAlerts.map((alert) => (
              <div key={alert.alert_id} className="rounded-2xl border border-slate-200 p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        className={
                          alert.alert_level === 'critical'
                            ? 'bg-red-100 text-red-800'
                            : alert.alert_level === 'warning'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-sky-100 text-sky-800'
                        }
                      >
                        {String(alert.alert_level || 'info').toUpperCase()}
                      </Badge>
                      <Badge variant="outline">{alert.zone_name || `Zone ${alert.zone_id}`}</Badge>
                    </div>
                    <p className="mt-3 text-base font-semibold text-slate-950">
                      {alert.threshold_name || `Cảnh báo #${alert.alert_id}`}
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      Giá trị tại thời điểm kích hoạt:{' '}
                      {alert.sensor_value !== undefined && alert.sensor_value !== null
                        ? `${Number(alert.sensor_value).toFixed(1)} ${alert.unit || ''}`
                        : 'Không có'}
                    </p>
                  </div>

                  <div className="text-sm text-slate-500 lg:text-right">
                    <p className="font-medium text-slate-900">{formatDateTime(alert.triggered_at)}</p>
                    <p className="mt-1">Trạng thái: {alert.status || 'new'}</p>
                  </div>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
