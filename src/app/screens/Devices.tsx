import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  Activity,
  AlertCircle,
  Clock3,
  Loader2,
  Pencil,
  Plus,
  Power,
  PowerOff,
  Radio,
  Settings2,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AddDeviceDialog } from '../components/AddDeviceDialog';
import { toast } from 'sonner';
import { setFeedValue } from '../lib/adafruit';
import { syncDevicesWithAdafruit } from '../lib/deviceRealtime';

const API_BASE_URL = 'http://localhost:5001/api';

interface Zone {
  zone_id: number;
  name: string;
}

interface DeviceType {
  device_type_id: number;
  name: string;
  category: 'sensor' | 'control';
}

interface MetricOption {
  sensor_metric_id: number;
  metric_key: string;
  display_name?: string;
  unit?: string;
}

interface DeviceCommand {
  device_type_command_id: number;
  command_key: string;
  display_name?: string;
}

interface ChannelAssignment {
  assignment_id?: number;
  channel_number: number | string;
  sensor_metric_id: number;
  adafruit_feed_key?: string | null;
  adafruit_topic?: string | null;
  is_active?: boolean;
  metric_key?: string;
  display_name?: string;
  unit?: string;
}

interface LatestValue {
  assignment_id?: number;
  sensor_metric_id?: number;
  latest_value?: number | string;
  recorded_at?: string;
}

interface Device {
  device_id: number;
  zone_id: number;
  device_type_id: number;
  name: string;
  serial_number?: string | null;
  connection_status?: string | null;
  last_seen_at?: string | null;
  device_type_name?: string;
  device_category?: 'sensor' | 'control';
  metrics?: MetricOption[];
  commands?: DeviceCommand[];
  sensor_config?: {
    read_interval_sec?: number;
  } | null;
  control_config?: {
    control_channel?: string;
    control_params?: any;
    current_state?: string;
    last_value?: string | null;
    synced_at?: string | null;
  } | null;
  channel_assignments?: ChannelAssignment[];
  latest_values?: LatestValue[];
}

interface ChannelDraft {
  temp_id: string;
  assignment_id?: number;
  channel_number: number;
  sensor_metric_id: number | null;
  adafruit_feed_key: string;
  adafruit_topic: string;
  is_active: boolean;
}

const getStatusBadgeClass = (status: string) => {
  switch (String(status || '').toLowerCase()) {
    case 'online':
    case 'connected':
    case 'active':
      return 'bg-emerald-100 text-emerald-800';
    case 'error':
      return 'bg-red-100 text-red-800';
    default:
      return 'bg-slate-100 text-slate-700';
  }
};

const getEffectiveDeviceStatus = (device: Device) => {
  const normalizedStatus = String(device.connection_status || '').toLowerCase();

  if (device.device_category === 'control') {
    const hasLiveValue = device.control_config?.last_value !== undefined && device.control_config?.last_value !== null;
    if (hasLiveValue) {
      return 'online';
    }
  }

  if ((device.latest_values || []).length > 0) {
    return 'online';
  }

  if (normalizedStatus === 'connected' || normalizedStatus === 'active') {
    return 'online';
  }

  return normalizedStatus || 'offline';
};

const formatMetricValue = (value: unknown) => {
  if (value === null || value === undefined || value === '') return '--';
  const numeric = Number(value);
  if (Number.isNaN(numeric)) return String(value);
  return Number.isInteger(numeric) ? numeric.toString() : numeric.toFixed(1);
};

const formatRecordedAt = (value?: string) => {
  if (!value) return 'Chưa có dữ liệu';
  return new Date(value).toLocaleString('vi-VN');
};

const parseControlParams = (params: any) => {
  if (!params) return null;
  if (typeof params === 'string') {
    try {
      return JSON.parse(params);
    } catch {
      return null;
    }
  }
  return params;
};

const getControlFeedKey = (params: any) => {
  if (!params || typeof params !== 'object') return null;
  return params.feed_key || null;
};

const getControlRole = (params: any) => {
  if (!params || typeof params !== 'object') return null;
  return params.role || null;
};

const inferControlKind = (device: Device) => {
  const params = parseControlParams(device.control_config?.control_params);
  const role = String(getControlRole(params) || '').toLowerCase();
  const feedKey = String(getControlFeedKey(params) || '').toLowerCase();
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

const buildChannelDrafts = (device: Device): ChannelDraft[] =>
  (device.channel_assignments || []).map((assignment, index) => ({
    temp_id: `${device.device_id}-${assignment.assignment_id || index}`,
    assignment_id: assignment.assignment_id,
    channel_number: Number(assignment.channel_number),
    sensor_metric_id: assignment.sensor_metric_id,
    adafruit_feed_key: assignment.adafruit_feed_key || '',
    adafruit_topic: assignment.adafruit_topic || '',
    is_active: assignment.is_active !== false,
  }));

const getLatestValueForAssignment = (device: Device, assignmentId?: number, metricId?: number) => {
  const values = device.latest_values || [];
  return values.find((item) => item.assignment_id === assignmentId || item.sensor_metric_id === metricId) || null;
};

const getSensorReadings = (device: Device) =>
  (device.channel_assignments || [])
    .map((assignment) => ({
      assignment,
      latest: getLatestValueForAssignment(device, assignment.assignment_id, assignment.sensor_metric_id),
      numericChannel: Number(assignment.channel_number),
    }))
    .sort((left, right) => left.numericChannel - right.numericChannel);

const getMostRecentRecordedAt = (device: Device) => {
  const timestamps = (device.latest_values || [])
    .map((item) => item.recorded_at)
    .filter(Boolean)
    .map((value) => new Date(value as string).getTime())
    .filter((value) => Number.isFinite(value));

  if (!timestamps.length) {
    return null;
  }

  return new Date(Math.max(...timestamps)).toISOString();
};

export default function Devices({ zoneId }: { zoneId?: number }) {
  const { user, token } = useAuth();
  const [devices, setDevices] = useState<Device[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [deviceTypes, setDeviceTypes] = useState<DeviceType[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [controlBusyId, setControlBusyId] = useState<number | null>(null);
  const [rgbDrafts, setRgbDrafts] = useState<Record<number, string>>({});
  const [lcdDrafts, setLcdDrafts] = useState<Record<number, string>>({});

  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<Device | null>(null);
  const [deletedChannels, setDeletedChannels] = useState<number[]>([]);

  const [editName, setEditName] = useState('');
  const [editSerial, setEditSerial] = useState('');
  const [editReadInterval, setEditReadInterval] = useState('30');
  const [editControlChannel, setEditControlChannel] = useState('1');
  const [editControlParams, setEditControlParams] = useState('{}');
  const [editChannelDrafts, setEditChannelDrafts] = useState<ChannelDraft[]>([]);

  useEffect(() => {
    fetchInitialData();
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;

    const intervalId = window.setInterval(() => {
      refreshDeviceSnapshot();
    }, 8000);

    return () => window.clearInterval(intervalId);
  }, [token, zoneId]);

  const hydrateLiveDevices = async (devicesData: Device[]) => {
    const mergedDevices = await syncDevicesWithAdafruit(devicesData);
    const rgbInitial: Record<number, string> = {};
    const lcdInitial: Record<number, string> = {};

    mergedDevices.forEach((device) => {
      if (device.device_category !== 'control') return;
      const kind = inferControlKind(device);
      const lastValue = device.control_config?.last_value || '';

      if (kind === 'rgb') {
        rgbInitial[device.device_id] = /^#[0-9a-f]{6}$/i.test(lastValue) ? lastValue : '#22c55e';
      }

      if (kind === 'lcd') {
        lcdInitial[device.device_id] = lastValue || 'Smart Farm ready';
      }
    });

    setRgbDrafts((prev) => ({ ...prev, ...rgbInitial }));
    setLcdDrafts((prev) => ({ ...prev, ...lcdInitial }));
    setDevices(mergedDevices);
  };

  const fetchInitialData = async () => {
    try {
      setLoading(true);
      const [zonesRes, devicesRes, typesRes] = await Promise.all([
        fetch(`${API_BASE_URL}/zones`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
        fetch(`${API_BASE_URL}/devices`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
        fetch(`${API_BASE_URL}/device-types`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
      ]);

      if (!zonesRes.ok || !devicesRes.ok || !typesRes.ok) {
        throw new Error('Failed to fetch data');
      }

      const zonesData = await zonesRes.json();
      const devicesData: Device[] = await devicesRes.json();
      const typesData = await typesRes.json();

      setZones(zonesData);
      setDeviceTypes(typesData);
      await hydrateLiveDevices(devicesData);
    } catch (error) {
      console.error('Error fetching data:', error);
      toast.error('Không tải được danh sách thiết bị');
    } finally {
      setLoading(false);
    }
  };

  const refreshDeviceSnapshot = async () => {
    if (!token) return;

    try {
      const response = await fetch(`${API_BASE_URL}/devices`, {
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Failed to refresh devices');
      }

      const devicesData: Device[] = await response.json();
      await hydrateLiveDevices(devicesData);
    } catch (error) {
      console.error('Error refreshing devices:', error);
    }
  };

  const filteredDevices = zoneId
    ? devices.filter((device) => device.zone_id === zoneId)
    : devices;

  const getZoneName = (zoneValue: number) => zones.find((zone) => zone.zone_id === zoneValue)?.name || 'Unknown';
  const getDeviceTypeName = (typeId: number) => deviceTypes.find((type) => type.device_type_id === typeId)?.name || 'Unknown';

  const resetEditState = () => {
    setSelectedDevice(null);
    setEditName('');
    setEditSerial('');
    setEditReadInterval('30');
    setEditControlChannel('1');
    setEditControlParams('{}');
    setEditChannelDrafts([]);
    setDeletedChannels([]);
  };

  const openEditDialog = (device: Device) => {
    setSelectedDevice(device);
    setEditName(device.name);
    setEditSerial(device.serial_number || '');
    setEditReadInterval(String(device.sensor_config?.read_interval_sec || 30));
    setEditControlChannel(device.control_config?.control_channel || '1');
    setEditControlParams(
      JSON.stringify(parseControlParams(device.control_config?.control_params) || {}, null, 2)
    );
    setEditChannelDrafts(buildChannelDrafts(device));
    setDeletedChannels([]);
    setIsEditDialogOpen(true);
  };

  const handleDeleteDevice = async (deviceId: number) => {
    if (!window.confirm('Xác nhận xóa thiết bị này?')) return;

    try {
      setSubmitting(true);
      const response = await fetch(`${API_BASE_URL}/devices/${deviceId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Failed to delete device');
      }

      toast.success('Thiết bị đã được xóa');
      await fetchInitialData();
    } catch (error) {
      console.error('Error deleting device:', error);
      toast.error('Không xóa được thiết bị');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleControlDevice = async (device: Device, nextState: 'on' | 'off') => {
    const parsedParams = parseControlParams(device.control_config?.control_params);
    const feedKey = getControlFeedKey(parsedParams);

    if (!feedKey) {
      toast.error('Thiết bị chưa có feed_key trong control_params');
      return;
    }

    try {
      setControlBusyId(device.device_id);

      await setFeedValue(feedKey, nextState === 'on' ? '1' : '0');
      await fetch(`${API_BASE_URL}/device-config/devices/${device.device_id}/control-config`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
        body: JSON.stringify({
          control_channel: device.control_config?.control_channel || '1',
          control_params: parsedParams || {},
          current_state: nextState,
        }),
      });

      setDevices((prev) =>
        prev.map((item) =>
          item.device_id === device.device_id
            ? {
                ...item,
                control_config: {
                  ...item.control_config,
                  current_state: nextState,
                  last_value: nextState === 'on' ? '1' : '0',
                },
              }
            : item
        )
      );

      const role = getControlRole(parsedParams);
      toast.success(`${role === 'pump' ? 'Máy bơm' : device.name} đã ${nextState === 'on' ? 'BẬT' : 'TẮT'}`);
    } catch (error) {
      console.error('Error toggling control device:', error);
      toast.error('Không gửi được lệnh điều khiển');
    } finally {
      setControlBusyId(null);
    }
  };

  const handleSendControlValue = async (device: Device, value: string) => {
    const parsedParams = parseControlParams(device.control_config?.control_params);
    const feedKey = getControlFeedKey(parsedParams);

    if (!feedKey) {
      toast.error('Thiết bị chưa có feed_key trong control_params');
      return;
    }

    try {
      setControlBusyId(device.device_id);
      await setFeedValue(feedKey, value);

      await fetch(`${API_BASE_URL}/device-config/devices/${device.device_id}/control-config`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
        body: JSON.stringify({
          control_channel: device.control_config?.control_channel || '1',
          control_params: parsedParams || {},
          current_state: 'on',
        }),
      });

      setDevices((prev) =>
        prev.map((item) =>
          item.device_id === device.device_id
            ? {
                ...item,
                control_config: {
                  ...item.control_config,
                  current_state: 'on',
                  last_value: value,
                },
              }
            : item
        )
      );

      toast.success(`Đã gửi giá trị mới cho ${device.name}`);
    } catch (error) {
      console.error('Error sending control value:', error);
      toast.error('Không gửi được giá trị điều khiển');
    } finally {
      setControlBusyId(null);
    }
  };

  const updateChannelDraft = (tempId: string, patch: Partial<ChannelDraft>) => {
    setEditChannelDrafts((prev) =>
      prev.map((draft) => (draft.temp_id === tempId ? { ...draft, ...patch } : draft))
    );
  };

  const removeChannelDraft = (tempId: string) => {
    setEditChannelDrafts((prev) => {
      const draft = prev.find((item) => item.temp_id === tempId);
      if (draft?.assignment_id) {
        setDeletedChannels((current) => [...current, draft.channel_number]);
      }
      return prev.filter((item) => item.temp_id !== tempId);
    });
  };

  const addChannelDraft = () => {
    const usedChannels = new Set(editChannelDrafts.map((draft) => draft.channel_number));
    const nextChannel = Array.from({ length: 20 }, (_, index) => index + 1).find((value) => !usedChannels.has(value));

    if (!nextChannel) {
      toast.error('Thiết bị đã dùng hết 20 channel');
      return;
    }

    setEditChannelDrafts((prev) => [
      ...prev,
      {
        temp_id: `new-${Date.now()}`,
        channel_number: nextChannel,
        sensor_metric_id: null,
        adafruit_feed_key: '',
        adafruit_topic: '',
        is_active: true,
      },
    ]);
  };

  const handleSaveDevice = async () => {
    if (!selectedDevice) return;

    try {
      setSubmitting(true);

      const deviceResponse = await fetch(`${API_BASE_URL}/devices/${selectedDevice.device_id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
        body: JSON.stringify({
          name: editName,
          serial_number: editSerial || null,
        }),
      });

      if (!deviceResponse.ok) {
        const error = await deviceResponse.json();
        throw new Error(error.error || 'Không cập nhật được thiết bị');
      }

      if (selectedDevice.device_category === 'sensor') {
        const intervalResponse = await fetch(
          `${API_BASE_URL}/device-config/devices/${selectedDevice.device_id}/sensor-config/read-interval`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            credentials: 'include',
            body: JSON.stringify({
              read_interval_sec: Number(editReadInterval),
            }),
          }
        );

        if (!intervalResponse.ok) {
          const error = await intervalResponse.json();
          throw new Error(error.error || 'Không cập nhật được chu kỳ đọc');
        }

        for (const channelNumber of deletedChannels) {
          await fetch(
            `${API_BASE_URL}/device-config/devices/${selectedDevice.device_id}/channel-assignments/${channelNumber}`,
            {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${token}` },
              credentials: 'include',
            }
          );
        }

        for (const draft of editChannelDrafts) {
          if (!draft.sensor_metric_id) continue;
          const response = await fetch(
            `${API_BASE_URL}/device-config/devices/${selectedDevice.device_id}/channel-assignments`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              credentials: 'include',
              body: JSON.stringify({
                channel_number: draft.channel_number,
                sensor_metric_id: draft.sensor_metric_id,
                adafruit_feed_key: draft.adafruit_feed_key || null,
                adafruit_topic: draft.adafruit_topic || null,
                is_active: draft.is_active,
              }),
            }
          );

          if (!response.ok) {
            const error = await response.json();
            throw new Error(error.error || `Không cập nhật được channel V${draft.channel_number}`);
          }
        }
      }

      if (selectedDevice.device_category === 'control') {
        let controlParamsObject;
        try {
          controlParamsObject = editControlParams ? JSON.parse(editControlParams) : {};
        } catch {
          throw new Error('Control params phải là JSON hợp lệ');
        }

        const controlResponse = await fetch(
          `${API_BASE_URL}/device-config/devices/${selectedDevice.device_id}/control-config`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            credentials: 'include',
            body: JSON.stringify({
              control_channel: editControlChannel,
              control_params: controlParamsObject,
            }),
          }
        );

        if (!controlResponse.ok) {
          const error = await controlResponse.json();
          throw new Error(error.error || 'Không cập nhật được cấu hình control');
        }
      }

      toast.success('Đã cập nhật thiết bị');
      setIsEditDialogOpen(false);
      resetEditState();
      await fetchInitialData();
    } catch (error) {
      console.error('Error saving device:', error);
      toast.error(error instanceof Error ? error.message : 'Không lưu được thiết bị');
    } finally {
      setSubmitting(false);
    }
  };

  const renderSensorCard = (device: Device) => {
    const sensorReadings = getSensorReadings(device);
    const activeCount = sensorReadings.filter((item) => item.assignment.is_active !== false).length;
    const latestSyncAt = getMostRecentRecordedAt(device);
    const feedsConfigured = sensorReadings.filter((item) => item.assignment.adafruit_feed_key).length;

    return (
      <>
        <div className="rounded-3xl border border-emerald-100 bg-gradient-to-br from-emerald-50 via-white to-lime-50 p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.18em] text-emerald-700">Bảng giá trị realtime</p>
              <p className="mt-2 text-sm text-slate-600">
                {sensorReadings.length > 0
                  ? `${sensorReadings.length} chỉ số đang được theo dõi trên thiết bị này`
                  : 'Thiết bị chưa có channel mapping'}
              </p>
            </div>
            <div className="rounded-2xl bg-white/90 px-4 py-3 text-left shadow-sm ring-1 ring-emerald-100 sm:text-right">
              <p className="text-[11px] uppercase tracking-[0.16em] text-slate-400">Lần đồng bộ mới nhất</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">
                {latestSyncAt ? formatRecordedAt(latestSyncAt) : 'Chưa có dữ liệu'}
              </p>
            </div>
          </div>

          {sensorReadings.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-dashed border-emerald-200 bg-white/70 p-5 text-sm text-slate-500">
              Chưa có metric nào được gán cho thiết bị này.
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {sensorReadings.map(({ assignment, latest }) => (
                <div
                  key={`${device.device_id}-${assignment.assignment_id}`}
                  className="rounded-2xl border border-white/80 bg-white/90 p-4 shadow-sm ring-1 ring-slate-100"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {assignment.display_name || assignment.metric_key || 'Chưa gán metric'}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Feed {assignment.adafruit_feed_key || 'auto'} • V{assignment.channel_number}
                      </p>
                    </div>
                    <Badge variant={assignment.is_active ? 'default' : 'secondary'} className="shrink-0 text-[10px]">
                      {assignment.is_active ? 'Active' : 'Off'}
                    </Badge>
                  </div>

                  <div className="mt-4 flex items-end gap-2">
                    <span className="text-3xl font-bold leading-none text-slate-950">
                      {latest ? formatMetricValue(latest.latest_value) : '--'}
                    </span>
                    <span className="pb-1 text-sm font-medium text-slate-500">{assignment.unit || ''}</span>
                  </div>

                  <p className="mt-3 text-xs text-slate-500">
                    {latest ? formatRecordedAt(latest.recorded_at) : 'Chưa có dữ liệu gần nhất'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-slate-500">
              <Clock3 className="h-3.5 w-3.5" />
              Chu kỳ
            </div>
            <p className="mt-2 text-lg font-semibold text-slate-900">{device.sensor_config?.read_interval_sec || 30}s</p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-slate-500">
              <Radio className="h-3.5 w-3.5" />
              Feed đã gán
            </div>
            <p className="mt-2 truncate text-lg font-semibold text-slate-900">
              {feedsConfigured}/{sensorReadings.length}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-slate-500">
              <Settings2 className="h-3.5 w-3.5" />
              Mapping
            </div>
            <p className="mt-2 text-lg font-semibold text-slate-900">{sensorReadings.length}</p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-slate-500">
              <Activity className="h-3.5 w-3.5" />
              Kênh hoạt động
            </div>
            <p className="mt-2 text-lg font-semibold text-slate-900">{activeCount}</p>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">Cấu hình channel</p>
          {sensorReadings.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-sm text-slate-400">
              Chưa có channel mapping
            </div>
          ) : (
            sensorReadings.map(({ assignment, latest }) => {
              return (
                <div
                  key={`${device.device_id}-${assignment.assignment_id}`}
                  className="grid gap-3 rounded-2xl border border-slate-200 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto]"
                >
                  <div className="min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                        V{assignment.channel_number}
                      </span>
                      <Badge variant={assignment.is_active ? 'default' : 'secondary'} className="text-[10px]">
                        {assignment.is_active ? 'Active' : 'Off'}
                      </Badge>
                      {assignment.unit ? (
                        <Badge variant="outline" className="text-[10px]">
                          {assignment.unit}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="truncate text-sm font-medium text-slate-900">
                      {assignment.display_name || assignment.metric_key || 'Chưa gán metric'}
                    </p>
                    <div className="space-y-1 text-xs text-slate-500">
                      <p className="truncate">Feed: {assignment.adafruit_feed_key || 'auto'}</p>
                      <p className="truncate">Topic: {assignment.adafruit_topic || `device/${device.device_id}/V${assignment.channel_number}`}</p>
                    </div>
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="text-2xl font-semibold text-slate-900">
                      {latest ? formatMetricValue(latest.latest_value) : '--'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {latest ? formatRecordedAt(latest.recorded_at) : 'Chưa có dữ liệu'}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </>
    );
  };

  const renderControlCard = (device: Device) => {
    const controlParams = parseControlParams(device.control_config?.control_params);
    const feedKey = getControlFeedKey(controlParams);
    const role = getControlRole(controlParams);
    const controlKind = inferControlKind(device);
    const lastValue = device.control_config?.last_value || '--';
    const syncedAt = device.control_config?.synced_at || device.last_seen_at;

    return (
      <>
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-slate-500">
                {controlKind === 'rgb' ? 'Màu đang hiển thị' : controlKind === 'lcd' ? 'Nội dung hiện tại' : 'Trạng thái thiết bị'}
              </p>
              {controlKind === 'rgb' ? (
                <div className="mt-3 flex items-center gap-3">
                  <span
                    className="h-12 w-12 rounded-2xl border border-white shadow-sm ring-1 ring-slate-200"
                    style={{ backgroundColor: /^#[0-9a-f]{6}$/i.test(lastValue) ? lastValue : '#e2e8f0' }}
                  />
                  <p className="text-3xl font-bold uppercase text-slate-900">{lastValue}</p>
                </div>
              ) : controlKind === 'lcd' ? (
                <p className="mt-3 line-clamp-3 text-lg font-semibold text-slate-900">{lastValue}</p>
              ) : (
                <p className="mt-3 text-4xl font-bold capitalize text-slate-900">
                  {device.control_config?.current_state || 'off'}
                </p>
              )}
              <p className="mt-2 text-sm text-slate-500">Feed {feedKey || 'chưa cấu hình'}</p>
              <p className="mt-1 text-xs text-slate-500">
                {syncedAt ? `Đồng bộ ${formatRecordedAt(syncedAt)}` : 'Chưa nhận được phản hồi feed gần nhất'}
              </p>
            </div>
            <div className="rounded-2xl bg-white px-4 py-3 text-right shadow-sm ring-1 ring-slate-200">
              <p className="text-[11px] uppercase tracking-[0.16em] text-slate-400">Role</p>
              <p className="mt-1 text-lg font-bold text-amber-700">{role || 'control'}</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-slate-500">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Channel
            </div>
            <p className="mt-2 text-lg font-semibold text-slate-900">{device.control_config?.control_channel || '1'}</p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-slate-500">
              <Power className="h-3.5 w-3.5" />
              Feed key
            </div>
            <p className="mt-2 truncate text-lg font-semibold text-slate-900">{feedKey || '--'}</p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-slate-500">
              <Settings2 className="h-3.5 w-3.5" />
              Giá trị cuối
            </div>
            <p className="mt-2 truncate text-lg font-semibold text-slate-900">{lastValue}</p>
          </div>
        </div>

        {controlKind === 'rgb' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-5 gap-2">
              {['#22c55e', '#f97316', '#ef4444', '#3b82f6', '#a855f7'].map((color) => (
                <button
                  key={color}
                  type="button"
                  className="h-11 rounded-2xl border border-white shadow-sm ring-1 ring-slate-200"
                  style={{ backgroundColor: color }}
                  onClick={() => {
                    setRgbDrafts((prev) => ({ ...prev, [device.device_id]: color }));
                    handleSendControlValue(device, color);
                  }}
                  disabled={controlBusyId === device.device_id || !feedKey}
                />
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                value={rgbDrafts[device.device_id] || '#22c55e'}
                onChange={(event) => setRgbDrafts((prev) => ({ ...prev, [device.device_id]: event.target.value }))}
                placeholder="#22c55e"
              />
              <Button
                type="button"
                className="gap-2 bg-emerald-600 hover:bg-emerald-700"
                disabled={
                  controlBusyId === device.device_id
                  || !feedKey
                  || !/^#[0-9a-f]{6}$/i.test(rgbDrafts[device.device_id] || '')
                }
                onClick={() => handleSendControlValue(device, rgbDrafts[device.device_id] || '#22c55e')}
              >
                {controlBusyId === device.device_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
                Gửi màu
              </Button>
            </div>
          </div>
        ) : controlKind === 'lcd' ? (
          <div className="space-y-3">
            <Textarea
              value={lcdDrafts[device.device_id] || ''}
              onChange={(event) => setLcdDrafts((prev) => ({ ...prev, [device.device_id]: event.target.value }))}
              className="min-h-[110px] border-slate-200"
              placeholder="Nhập nội dung hiển thị cho LCD"
            />
            <div className="flex flex-wrap gap-2">
              {['Gateway: Online', 'Pump: ON', 'Soil is dry', 'Smart Farm ready'].map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  variant="outline"
                  className="border-slate-300"
                  onClick={() => setLcdDrafts((prev) => ({ ...prev, [device.device_id]: preset }))}
                >
                  {preset}
                </Button>
              ))}
            </div>
            <Button
              type="button"
              className="gap-2 bg-emerald-600 hover:bg-emerald-700"
              disabled={controlBusyId === device.device_id || !feedKey || !(lcdDrafts[device.device_id] || '').trim()}
              onClick={() => handleSendControlValue(device, (lcdDrafts[device.device_id] || '').trim())}
            >
              {controlBusyId === device.device_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
              Gửi nội dung
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Button
              type="button"
              className="gap-2 bg-emerald-600 hover:bg-emerald-700"
              disabled={controlBusyId === device.device_id || !feedKey}
              onClick={() => handleToggleControlDevice(device, 'on')}
            >
              {controlBusyId === device.device_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
              Bật
            </Button>
            <Button
              type="button"
              variant="outline"
              className="gap-2 border-slate-300"
              disabled={controlBusyId === device.device_id || !feedKey}
              onClick={() => handleToggleControlDevice(device, 'off')}
            >
              {controlBusyId === device.device_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <PowerOff className="h-4 w-4" />}
              Tắt
            </Button>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-slate-500">Control params</p>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words text-xs text-slate-700">
            {JSON.stringify(controlParams || {}, null, 2)}
          </pre>
        </div>
      </>
    );
  };

  const availableMetricsForDraft = (draft: ChannelDraft) => {
    if (!selectedDevice?.metrics) return [];
    const usedMetricIds = new Set(
      editChannelDrafts
        .filter((item) => item.temp_id !== draft.temp_id && item.sensor_metric_id !== null)
        .map((item) => item.sensor_metric_id)
    );

    return selectedDevice.metrics.filter(
      (metric) => !usedMetricIds.has(metric.sensor_metric_id) || metric.sensor_metric_id === draft.sensor_metric_id
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Quản lý thiết bị</h2>
          <p className="mt-2 text-sm text-slate-500">
            {zoneId ? 'Thiết bị trong khu vực' : 'Tất cả thiết bị'}
          </p>
        </div>
        {user?.user_type === 'admin' && (
          <Button onClick={() => setIsAddDialogOpen(true)} className="gap-2 bg-emerald-600 hover:bg-emerald-700">
            <Plus className="h-4 w-4" />
            Thêm thiết bị
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {filteredDevices.length === 0 ? (
          <Card className="md:col-span-2 xl:col-span-3">
            <CardContent className="pt-10">
              <div className="text-center text-slate-500">
                <AlertCircle className="mx-auto mb-2 h-8 w-8 opacity-50" />
                <p>Không có thiết bị nào</p>
              </div>
            </CardContent>
          </Card>
        ) : (
          filteredDevices.map((device) => (
            <Card key={device.device_id} className="overflow-hidden border-slate-200 shadow-sm">
              <CardHeader className="border-b border-slate-100 bg-white pb-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="truncate text-lg text-slate-900">{device.name}</CardTitle>
                    <p className="mt-1 text-sm text-slate-500">{getZoneName(device.zone_id)}</p>
                  </div>
                  <Badge className={getStatusBadgeClass(getEffectiveDeviceStatus(device))}>
                    {getEffectiveDeviceStatus(device)}
                  </Badge>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge variant="outline" className="border-slate-300 text-slate-700">
                    {getDeviceTypeName(device.device_type_id)}
                  </Badge>
                  {device.serial_number && (
                    <Badge variant="outline" className="border-slate-300 text-slate-700">
                      SN: {device.serial_number}
                    </Badge>
                  )}
                </div>
              </CardHeader>

              <CardContent className="space-y-4 pt-5">
                {device.device_category === 'sensor' ? renderSensorCard(device) : renderControlCard(device)}

                <div className="grid grid-cols-2 gap-3 pt-1">
                  {user?.user_type !== 'viewer' && (
                    <Button
                      type="button"
                      variant="outline"
                      className="gap-2 border-slate-300"
                      onClick={() => openEditDialog(device)}
                    >
                      <Pencil className="h-4 w-4" />
                      Sửa
                    </Button>
                  )}
                  {user?.user_type === 'admin' && (
                    <Button
                      type="button"
                      variant="destructive"
                      className="gap-2"
                      onClick={() => handleDeleteDevice(device.device_id)}
                      disabled={submitting}
                    >
                      <Trash2 className="h-4 w-4" />
                      Xóa
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      <Dialog
        open={isEditDialogOpen}
        onOpenChange={(open) => {
          setIsEditDialogOpen(open);
          if (!open) resetEditState();
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Chỉnh sửa thiết bị</DialogTitle>
            <DialogDescription>
              Cập nhật thông tin và cấu hình trực tiếp cho thiết bị đang chọn.
            </DialogDescription>
          </DialogHeader>

          {selectedDevice && (
            <div className="space-y-6 py-2">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Tên thiết bị</Label>
                  <Input value={editName} onChange={(event) => setEditName(event.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Serial number</Label>
                  <Input value={editSerial} onChange={(event) => setEditSerial(event.target.value)} />
                </div>
              </div>

              {selectedDevice.device_category === 'sensor' && (
                <div className="space-y-5">
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <Label>Chu kỳ đọc dữ liệu</Label>
                    <Input
                      className="mt-2"
                      type="number"
                      min="1"
                      max="3600"
                      value={editReadInterval}
                      onChange={(event) => setEditReadInterval(event.target.value)}
                    />
                  </div>

                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">Channel mapping</p>
                        <p className="text-xs text-slate-500">Sửa metric, feed và topic cho từng channel của sensor.</p>
                      </div>
                      <Button type="button" variant="outline" className="gap-2" onClick={addChannelDraft}>
                        <Plus className="h-4 w-4" />
                        Thêm channel
                      </Button>
                    </div>

                    {editChannelDrafts.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-sm text-slate-400">
                        Thiết bị này chưa có mapping nào.
                      </div>
                    ) : (
                      editChannelDrafts.map((draft) => (
                        <div key={draft.temp_id} className="space-y-3 rounded-2xl border border-slate-200 p-4">
                          <div className="flex items-center justify-between">
                            <p className="text-sm font-semibold text-slate-900">Channel V{draft.channel_number}</p>
                            <div className="flex items-center gap-2">
                              <Select
                                value={draft.is_active ? 'active' : 'inactive'}
                                onValueChange={(value) => updateChannelDraft(draft.temp_id, { is_active: value === 'active' })}
                              >
                                <SelectTrigger className="h-8 w-[120px]">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="active">Active</SelectItem>
                                  <SelectItem value="inactive">Inactive</SelectItem>
                                </SelectContent>
                              </Select>
                              <Button type="button" variant="ghost" size="sm" onClick={() => removeChannelDraft(draft.temp_id)}>
                                <Trash2 className="h-4 w-4 text-red-500" />
                              </Button>
                            </div>
                          </div>

                          <div className="grid gap-3 md:grid-cols-3">
                            <div className="space-y-2">
                              <Label>Metric</Label>
                              <Select
                                value={draft.sensor_metric_id?.toString() || ''}
                                onValueChange={(value) => updateChannelDraft(draft.temp_id, { sensor_metric_id: Number(value) })}
                              >
                                <SelectTrigger>
                                  <SelectValue placeholder="Chọn metric" />
                                </SelectTrigger>
                                <SelectContent>
                                  {availableMetricsForDraft(draft).map((metric) => (
                                    <SelectItem key={metric.sensor_metric_id} value={metric.sensor_metric_id.toString()}>
                                      {metric.display_name || metric.metric_key} {metric.unit ? `(${metric.unit})` : ''}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>

                            <div className="space-y-2">
                              <Label>Feed key</Label>
                              <Input
                                value={draft.adafruit_feed_key}
                                onChange={(event) => updateChannelDraft(draft.temp_id, { adafruit_feed_key: event.target.value })}
                                placeholder="sensor1"
                              />
                            </div>

                            <div className="space-y-2">
                              <Label>Topic</Label>
                              <Input
                                value={draft.adafruit_topic}
                                onChange={(event) => updateChannelDraft(draft.temp_id, { adafruit_topic: event.target.value })}
                                placeholder="device/1/V1"
                              />
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {selectedDevice.device_category === 'control' && (
                <div className="space-y-5">
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <Label>Control channel</Label>
                    <Input
                      className="mt-2"
                      value={editControlChannel}
                      onChange={(event) => setEditControlChannel(event.target.value)}
                    />
                  </div>
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <Label>Control params (JSON)</Label>
                    <Textarea
                      className="mt-2 min-h-[180px] font-mono text-sm"
                      value={editControlParams}
                      onChange={(event) => setEditControlParams(event.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-3">
                <Button variant="outline" onClick={() => setIsEditDialogOpen(false)} disabled={submitting}>
                  Hủy
                </Button>
                <Button onClick={handleSaveDevice} disabled={submitting} className="gap-2 bg-emerald-600 hover:bg-emerald-700">
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Pencil className="h-4 w-4" />}
                  Lưu thay đổi
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AddDeviceDialog
        open={isAddDialogOpen}
        onOpenChange={setIsAddDialogOpen}
        zones={zones}
        deviceTypes={deviceTypes}
        onSuccess={fetchInitialData}
        token={token}
        preSelectedZoneId={zoneId}
      />
    </div>
  );
}
