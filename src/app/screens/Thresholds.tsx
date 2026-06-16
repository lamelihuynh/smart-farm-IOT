import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Activity, AlertTriangle, Gauge, Loader2, PauseCircle, Pencil, PlayCircle, Plus, Trash2, Zap } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import {
  buildPlantMetricSuggestions,
  formatMetricSuggestionRange,
  matchMetricToSuggestion,
} from '../lib/plantMetricPreferences';

const API_BASE_URL = 'http://localhost:5001/api';

interface Zone {
  zone_id: number;
  name?: string;
  zone_name?: string;
  plant_type_id?: number | null;
  plant_name?: string | null;
  min_temp?: number | null;
  max_temp?: number | null;
  min_humidity?: number | null;
  max_humidity?: number | null;
  min_humid?: number | null;
  max_humid?: number | null;
  min_soil?: number | null;
  max_soil?: number | null;
  min_light?: number | null;
  max_light?: number | null;
}

interface ChannelAssignment {
  assignment_id: number;
  sensor_metric_id: number;
  display_name?: string;
  metric_key?: string;
  unit?: string;
  channel_number?: string;
}

interface Device {
  device_id: number;
  zone_id: number;
  name: string;
  device_category: string;
  channel_assignments?: ChannelAssignment[];
  commands?: Array<{
    device_type_command_id?: number;
    command_id?: number;
    command_key: string;
    display_name?: string;
  }>;
}

interface ThresholdActionSummary {
  action_id: number;
  action_type: 'control' | 'notify' | 'set_value';
  action_name?: string;
  trigger_on: 'upper' | 'lower' | 'both';
  target_device_id?: number;
  target_device_name?: string;
  command_name?: string;
  command_key?: string;
  duration_minute?: number | null;
  message?: string | null;
}

interface Threshold {
  threshold_id: number;
  threshold_rule_id: number;
  zone_id: number;
  zone_name: string;
  sensor_device_id: number;
  sensor_metric_id: number;
  device_name: string;
  metric_name: string;
  metric_key: string;
  unit: string;
  name: string;
  threshold_up: number | null;
  threshold_down: number | null;
  alert_level: 'info' | 'warning' | 'critical';
  status: 'active' | 'paused';
  is_enabled: boolean;
  latest_value: number | null;
  latest_recorded_at: string | null;
  current_state: 'normal' | 'upper' | 'lower' | 'unknown';
  current_alert_status?: string | null;
  cooldown_sec: number;
  actions?: ThresholdActionSummary[];
}

interface ThresholdActionDraft {
  temp_id: string;
  target_device_id: string;
  device_type_command_id: string;
  trigger_on: 'upper' | 'lower' | 'both';
  duration_minute: string;
  name: string;
}

const hasValidId = (value: unknown) => value !== null && value !== undefined && value !== '';
const getCommandId = (command: { device_type_command_id?: number; command_id?: number }) =>
  command.device_type_command_id ?? command.command_id;

const getZoneLabel = (zone: Zone) => zone.name || zone.zone_name || `Zone ${zone.zone_id}`;

const getStateBadge = (threshold: Threshold) => {
  if (threshold.current_state === 'upper' || threshold.current_state === 'lower') {
    return 'bg-red-600 text-white hover:bg-red-600';
  }

  if (threshold.status === 'paused') {
    return 'bg-slate-200 text-slate-700 hover:bg-slate-200';
  }

  if (threshold.latest_value === null) {
    return 'bg-amber-500 text-white hover:bg-amber-500';
  }

  return 'bg-emerald-600 text-white hover:bg-emerald-600';
};

const getStateText = (threshold: Threshold) => {
  if (threshold.current_state === 'upper') return 'Vượt ngưỡng trên';
  if (threshold.current_state === 'lower') return 'Thấp hơn ngưỡng dưới';
  if (threshold.status === 'paused') return 'Tạm dừng';
  if (threshold.latest_value === null) return 'Chưa có dữ liệu';
  return 'Ổn định';
};

const formatValue = (value: number | null, unit?: string) => {
  if (value === null || value === undefined) return '--';
  return `${Number(value).toFixed(1)}${unit ? ` ${unit}` : ''}`;
};

export default function Thresholds({ zoneId }: { zoneId?: number }) {
  const { token, user } = useAuth();
  const [thresholds, setThresholds] = useState<Threshold[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingThreshold, setEditingThreshold] = useState<Threshold | null>(null);

  const [formZoneId, setFormZoneId] = useState(zoneId?.toString() || '');
  const [formDeviceId, setFormDeviceId] = useState('');
  const [formMetricId, setFormMetricId] = useState('');
  const [formName, setFormName] = useState('');
  const [formThresholdDown, setFormThresholdDown] = useState('');
  const [formThresholdUp, setFormThresholdUp] = useState('');
  const [formAlertLevel, setFormAlertLevel] = useState<'info' | 'warning' | 'critical'>('warning');
  const [formCooldown, setFormCooldown] = useState('300');
  const [formActions, setFormActions] = useState<ThresholdActionDraft[]>([]);

  useEffect(() => {
    setFormZoneId(zoneId?.toString() || '');
    setFormDeviceId('');
    setFormMetricId('');
    setFormActions([]);
  }, [zoneId]);

  const loadData = async (silent = false) => {
    if (!token) return;

    try {
      if (!silent) setLoading(true);
      const thresholdQuery = zoneId ? `?zone_id=${zoneId}` : '';
      const [zonesRes, devicesRes] = await Promise.all([
        fetch(`${API_BASE_URL}/zones`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
        fetch(`${API_BASE_URL}/devices`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
      ]);

      if (!zonesRes.ok || !devicesRes.ok) {
        throw new Error('Failed to load threshold base data');
      }

      const zonesData = await zonesRes.json();
      const devicesData = await devicesRes.json();

      setZones(zonesData.filter((zone: Zone) => hasValidId(zone.zone_id)));
      setDevices(
        devicesData.filter(
          (device: Device) => hasValidId(device.device_id) && hasValidId(device.zone_id)
        )
      );

      const thresholdsRes = await fetch(`${API_BASE_URL}/thresholds${thresholdQuery}`, {
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (!thresholdsRes.ok) {
        const errorText = await thresholdsRes.text();
        console.error('Threshold API error:', errorText);
        setThresholds([]);
        if (!silent) {
          toast.error('Không tải được danh sách ngưỡng, nhưng bạn vẫn có thể kiểm tra sensor và cấu hình.');
        }
        return;
      }

      const thresholdsData = await thresholdsRes.json();
      setThresholds(thresholdsData);
    } catch (error) {
      console.error('Error loading thresholds:', error);
      toast.error('Không tải được ngưỡng');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [token, zoneId]);

  useEffect(() => {
    if (!token) return undefined;

    const intervalId = window.setInterval(() => {
      loadData(true);
    }, 10000);

    return () => window.clearInterval(intervalId);
  }, [token, zoneId]);

  const resetForm = () => {
    setEditingThreshold(null);
    setFormZoneId(zoneId?.toString() || '');
    setFormDeviceId('');
    setFormMetricId('');
    setFormName('');
    setFormThresholdDown('');
    setFormThresholdUp('');
    setFormAlertLevel('warning');
    setFormCooldown('300');
    setFormActions([]);
  };

  const openCreateDialog = () => {
    resetForm();
    setIsDialogOpen(true);
  };

  const openEditDialog = (threshold: Threshold) => {
    setEditingThreshold(threshold);
    setFormZoneId(String(threshold.zone_id));
    setFormDeviceId(String(threshold.sensor_device_id));
    setFormMetricId(String(threshold.sensor_metric_id));
    setFormName(threshold.name || '');
    setFormThresholdDown(
      threshold.threshold_down !== null && threshold.threshold_down !== undefined
        ? String(threshold.threshold_down)
        : ''
    );
    setFormThresholdUp(
      threshold.threshold_up !== null && threshold.threshold_up !== undefined
        ? String(threshold.threshold_up)
        : ''
    );
    setFormAlertLevel(threshold.alert_level || 'warning');
    setFormCooldown(String(threshold.cooldown_sec || 300));
    setFormActions(
      (threshold.actions || []).map((action, index) => ({
        temp_id: `edit-action-${threshold.threshold_id}-${index + 1}`,
        target_device_id: action.target_device_id ? String(action.target_device_id) : '',
        device_type_command_id: action.device_type_command_id ? String(action.device_type_command_id) : '',
        trigger_on: action.trigger_on || 'both',
        duration_minute:
          action.duration_minute !== null && action.duration_minute !== undefined
            ? String(action.duration_minute)
            : '',
        name: action.action_name || '',
      }))
    );
    setIsDialogOpen(true);
  };

  const availableDevices = (formZoneId
    ? devices.filter((device) => Number(device.zone_id) === Number(formZoneId))
    : devices).filter((device) => device.device_category === 'sensor' && hasValidId(device.device_id));
  const availableControlDevices = (formZoneId
    ? devices.filter((device) => Number(device.zone_id) === Number(formZoneId))
    : devices).filter((device) => device.device_category === 'control' && hasValidId(device.device_id));
  const selectedZone = zones.find((zone) => Number(zone.zone_id) === Number(formZoneId));
  const selectedDevice = availableDevices.find((device) => device.device_id === Number(formDeviceId));
  const availableMetrics = (selectedDevice?.channel_assignments || []).filter(
    (metric) => hasValidId(metric.assignment_id) && hasValidId(metric.sensor_metric_id)
  );
  const recommendedMetrics = useMemo(
    () =>
      buildPlantMetricSuggestions({
        min_temp: selectedZone?.min_temp,
        max_temp: selectedZone?.max_temp,
        min_humidity: selectedZone?.min_humidity ?? selectedZone?.min_humid,
        max_humidity: selectedZone?.max_humidity ?? selectedZone?.max_humid,
        min_soil: selectedZone?.min_soil,
        max_soil: selectedZone?.max_soil,
        min_light: selectedZone?.min_light,
        max_light: selectedZone?.max_light,
      }),
    [selectedZone]
  );
  const recommendedMetricOptions = useMemo(
    () =>
      recommendedMetrics.map((suggestion) => ({
        suggestion,
        metric: availableMetrics.find((metric) => matchMetricToSuggestion(suggestion, metric)),
      })),
    [availableMetrics, recommendedMetrics]
  );

  const applySuggestedMetric = (suggestionKey: string) => {
    const suggested = recommendedMetricOptions.find((item) => item.suggestion.key === suggestionKey);
    if (!suggested) return;

    if (suggested.metric?.sensor_metric_id) {
      setFormMetricId(String(suggested.metric.sensor_metric_id));
    }

    setFormThresholdDown(
      suggested.suggestion.min !== null && suggested.suggestion.min !== undefined
        ? String(suggested.suggestion.min)
        : ''
    );
    setFormThresholdUp(
      suggested.suggestion.max !== null && suggested.suggestion.max !== undefined
        ? String(suggested.suggestion.max)
        : ''
    );

    if (!formName.trim()) {
      setFormName(
        `${suggested.suggestion.label} · ${selectedZone?.name || selectedZone?.zone_name || 'Zone'}`
      );
    }
  };

  const addActionDraft = () => {
    setFormActions((prev) => [
      ...prev,
      {
        temp_id: `action-${Date.now()}-${prev.length + 1}`,
        target_device_id: '',
        device_type_command_id: '',
        trigger_on: 'both',
        duration_minute: '',
        name: '',
      },
    ]);
  };

  const updateActionDraft = (tempId: string, patch: Partial<ThresholdActionDraft>) => {
    setFormActions((prev) => prev.map((item) => (item.temp_id === tempId ? { ...item, ...patch } : item)));
  };

  const removeActionDraft = (tempId: string) => {
    setFormActions((prev) => prev.filter((item) => item.temp_id !== tempId));
  };

  const totalRules = thresholds.length;
  const violatingRules = thresholds.filter((threshold) => threshold.current_state === 'upper' || threshold.current_state === 'lower').length;
  const normalRules = thresholds.filter((threshold) => threshold.current_state === 'normal').length;
  const openAlerts = thresholds.filter((threshold) => threshold.current_alert_status && threshold.current_alert_status !== 'resolved').length;

  const handleSaveThreshold = async () => {
    if (!formZoneId || !formDeviceId || !formMetricId) {
      toast.error('Hãy chọn zone, thiết bị và thông số');
      return;
    }

    if (!formThresholdDown && !formThresholdUp) {
      toast.error('Cần ít nhất một ngưỡng trên hoặc dưới');
      return;
    }

    const hasInvalidAction = formActions.some(
      (action) => !action.target_device_id || !action.device_type_command_id
    );

    if (hasInvalidAction) {
      toast.error('Mỗi hành động tự động cần chọn thiết bị điều khiển và lệnh');
      return;
    }

    try {
      setSubmitting(true);
      const response = await fetch(
        editingThreshold ? `${API_BASE_URL}/thresholds/${editingThreshold.threshold_id}` : `${API_BASE_URL}/thresholds`,
        {
          method: editingThreshold ? 'PUT' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          credentials: 'include',
          body: JSON.stringify({
            zone_id: Number(formZoneId),
            sensor_device_id: Number(formDeviceId),
            sensor_metric_id: Number(formMetricId),
            name: formName || undefined,
            threshold_down: formThresholdDown ? Number(formThresholdDown) : null,
            threshold_up: formThresholdUp ? Number(formThresholdUp) : null,
            alert_level: formAlertLevel,
            cooldown_sec: Number(formCooldown) || 300,
            status: editingThreshold?.status || 'active',
            actions: formActions.map((action, index) => ({
              action_type: 'control',
              action_order: index + 1,
              name: action.name || undefined,
              target_device_id: Number(action.target_device_id),
              device_type_command_id: Number(action.device_type_command_id),
              trigger_on: action.trigger_on,
              duration_minute: action.duration_minute ? Number(action.duration_minute) : null,
            })),
          }),
        }
      );

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to save threshold');
      }

      toast.success(editingThreshold ? 'Đã cập nhật ngưỡng giám sát' : 'Đã tạo ngưỡng giám sát');
      setIsDialogOpen(false);
      resetForm();
      await loadData(true);
    } catch (error) {
      console.error('Save threshold error:', error);
      toast.error(error instanceof Error ? error.message : 'Không lưu được ngưỡng');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleThreshold = async (threshold: Threshold) => {
    try {
      setSubmitting(true);
      const response = await fetch(`${API_BASE_URL}/thresholds/${threshold.threshold_id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
        body: JSON.stringify({
          status: threshold.status === 'active' ? 'paused' : 'active',
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to update threshold');
      }

      toast.success(threshold.status === 'active' ? 'Đã tạm dừng ngưỡng' : 'Đã kích hoạt lại ngưỡng');
      await loadData(true);
    } catch (error) {
      console.error('Toggle threshold error:', error);
      toast.error(error instanceof Error ? error.message : 'Không cập nhật được ngưỡng');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteThreshold = async (thresholdId: number) => {
    if (!window.confirm('Xóa ngưỡng này?')) return;

    try {
      setSubmitting(true);
      const response = await fetch(`${API_BASE_URL}/thresholds/${thresholdId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to delete threshold');
      }

      toast.success('Đã xóa ngưỡng');
      await loadData(true);
    } catch (error) {
      console.error('Delete threshold error:', error);
      toast.error(error instanceof Error ? error.message : 'Không xóa được ngưỡng');
    } finally {
      setSubmitting(false);
    }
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
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Ngưỡng và vùng an toàn</h2>
          <p className="mt-1 text-sm text-slate-500">
            Mỗi rule được buộc vào một metric thực tế của sensor trong zone và đọc realtime từ giá trị mới nhất.
          </p>
        </div>
        {user?.user_type === 'admin' && (
          <Button className="gap-2 bg-emerald-600 hover:bg-emerald-700" onClick={openCreateDialog}>
            <Plus className="h-4 w-4" />
            Thêm ngưỡng
          </Button>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Card className="border-slate-200 bg-white">
          <CardContent className="pt-6">
            <p className="text-sm text-slate-500">Tổng rule</p>
            <div className="mt-2 text-4xl font-bold text-slate-900">{totalRules}</div>
          </CardContent>
        </Card>
        <Card className="border-emerald-100 bg-gradient-to-br from-emerald-50 to-white">
          <CardContent className="pt-6">
            <p className="text-sm text-emerald-700">Ổn định</p>
            <div className="mt-2 text-4xl font-bold text-slate-900">{normalRules}</div>
          </CardContent>
        </Card>
        <Card className="border-red-100 bg-gradient-to-br from-red-50 to-white">
          <CardContent className="pt-6">
            <p className="text-sm text-red-700">Đang vi phạm</p>
            <div className="mt-2 text-4xl font-bold text-slate-900">{violatingRules}</div>
          </CardContent>
        </Card>
        <Card className="border-amber-100 bg-gradient-to-br from-amber-50 to-white">
          <CardContent className="pt-6">
            <p className="text-sm text-amber-700">Alert đang mở</p>
            <div className="mt-2 text-4xl font-bold text-slate-900">{openAlerts}</div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {thresholds.length === 0 ? (
          <Card className="lg:col-span-2">
            <CardContent className="flex flex-col items-center justify-center py-16 text-center text-slate-500">
              <Gauge className="mb-4 h-10 w-10 opacity-40" />
              <p className="text-base font-medium text-slate-700">Zone này chưa có ngưỡng giám sát</p>
              <p className="mt-2 max-w-md text-sm">
                Thêm rule cho nhiệt độ, độ ẩm, độ ẩm đất hoặc ánh sáng để hệ thống tự phát hiện bất thường.
              </p>
            </CardContent>
          </Card>
        ) : (
          thresholds.map((threshold) => (
            <Card key={threshold.threshold_id} className="overflow-hidden border-slate-200 shadow-sm">
              <CardHeader className="border-b border-slate-100 bg-slate-50/70 pb-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <Badge variant="outline" className="rounded-full border-slate-300 bg-white text-slate-700">
                      {threshold.zone_name}
                    </Badge>
                    <CardTitle className="mt-3 text-xl text-slate-900">{threshold.name}</CardTitle>
                    <p className="mt-1 text-sm text-slate-500">
                      {threshold.device_name} · {threshold.metric_name}
                    </p>
                  </div>
                  <Badge className={getStateBadge(threshold)}>{getStateText(threshold)}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-5 pt-6">
                <div className="rounded-2xl bg-slate-900 px-6 py-5 text-center text-white">
                  <p className="text-sm uppercase tracking-[0.2em] text-white/60">Giá trị hiện tại</p>
                  <div className="mt-2 text-4xl font-semibold">{formatValue(threshold.latest_value, threshold.unit)}</div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-sm text-slate-500">Ngưỡng dưới</p>
                    <p className="mt-2 text-2xl font-semibold text-slate-900">
                      {threshold.threshold_down !== null ? formatValue(threshold.threshold_down, threshold.unit) : 'Không dùng'}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-sm text-slate-500">Ngưỡng trên</p>
                    <p className="mt-2 text-2xl font-semibold text-slate-900">
                      {threshold.threshold_up !== null ? formatValue(threshold.threshold_up, threshold.unit) : 'Không dùng'}
                    </p>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-sm text-slate-500">Mức cảnh báo</p>
                    <p className="mt-2 font-semibold text-slate-900">{threshold.alert_level}</p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-sm text-slate-500">Cooldown</p>
                    <p className="mt-2 font-semibold text-slate-900">{threshold.cooldown_sec}s</p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-sm text-slate-500">Alert hiện tại</p>
                    <p className="mt-2 font-semibold text-slate-900">{threshold.current_alert_status || 'Không có'}</p>
                  </div>
                </div>

                {threshold.actions && threshold.actions.length > 0 && (
                  <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4">
                    <div className="flex items-center gap-2 text-sm font-medium text-emerald-800">
                      <Zap className="h-4 w-4" />
                      Hành động tự động
                    </div>
                    <div className="mt-3 space-y-2">
                      {threshold.actions.map((action) => (
                        <div key={action.action_id} className="rounded-xl border border-emerald-100 bg-white px-4 py-3">
                          <p className="font-medium text-slate-900">
                            {action.target_device_name || action.action_name || 'Automation'}
                          </p>
                          <p className="mt-1 text-sm text-slate-600">
                            {action.command_name || action.command_key || action.action_type} · Trigger: {action.trigger_on}
                            {action.duration_minute ? ` · ${action.duration_minute} phút` : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {user?.user_type !== 'viewer' && (
                    <Button
                      variant="outline"
                      className="gap-2"
                      onClick={() => openEditDialog(threshold)}
                      disabled={submitting}
                    >
                      <Pencil className="h-4 w-4" />
                      Sửa
                    </Button>
                  )}
                  <Button variant="outline" className="gap-2" onClick={() => handleToggleThreshold(threshold)} disabled={submitting}>
                    {threshold.status === 'active' ? <PauseCircle className="h-4 w-4" /> : <PlayCircle className="h-4 w-4" />}
                    {threshold.status === 'active' ? 'Tạm dừng' : 'Kích hoạt'}
                  </Button>
                  <Button variant="destructive" className="gap-2" onClick={() => handleDeleteThreshold(threshold.threshold_id)} disabled={submitting}>
                    <Trash2 className="h-4 w-4" />
                    Xóa
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      <Dialog
        open={isDialogOpen}
        onOpenChange={(open) => {
          setIsDialogOpen(open);
          if (!open) resetForm();
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingThreshold ? 'Chỉnh sửa ngưỡng' : 'Thêm ngưỡng cho zone'}</DialogTitle>
            <DialogDescription>
              {editingThreshold
                ? 'Cập nhật sensor metric, ngưỡng cảnh báo và hành động tự động cho rule này.'
                : 'Rule sẽ lấy dữ liệu realtime từ metric đã được map cho sensor trong zone đó.'}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4 md:grid-cols-2">
            {!zoneId && (
              <div className="space-y-2 md:col-span-2">
                <Label>Khu vực</Label>
                <Select value={formZoneId} onValueChange={setFormZoneId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn zone" />
                  </SelectTrigger>
                  <SelectContent>
                    {zones.map((zone) => (
                      <SelectItem key={zone.zone_id} value={zone.zone_id.toString()}>
                        {getZoneLabel(zone)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-2 md:col-span-2">
              <Label>Tên rule</Label>
              <Input
                value={formName}
                onChange={(event) => setFormName(event.target.value)}
                placeholder="VD: Soil moisture tối thiểu khu B"
              />
            </div>

            <div className="space-y-2">
              <Label>Thiết bị sensor</Label>
              <Select
                value={formDeviceId}
                onValueChange={(value) => {
                  setFormDeviceId(value);
                  setFormMetricId('');
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Chọn sensor" />
                </SelectTrigger>
                <SelectContent>
                  {availableDevices.map((device) => (
                    <SelectItem key={String(device.device_id)} value={String(device.device_id)}>
                      {device.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Thông số đo</Label>
              <Select value={formMetricId} onValueChange={setFormMetricId} disabled={!selectedDevice}>
                <SelectTrigger>
                  <SelectValue placeholder="Chọn metric" />
                </SelectTrigger>
                <SelectContent>
                  {availableMetrics.map((metric) => (
                    <SelectItem key={String(metric.assignment_id)} value={String(metric.sensor_metric_id)}>
                      {(metric.display_name || metric.metric_key || 'Metric')} {metric.channel_number ? `· V${metric.channel_number}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {selectedZone && (
              <div className="space-y-3 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4 md:col-span-2">
                <div>
                  <p className="text-sm font-semibold text-emerald-900">
                    Gợi ý theo loại cây {selectedZone.plant_name ? `· ${selectedZone.plant_name}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-emerald-800/80">
                    Bấm vào một chỉ số để tự điền ngưỡng tối ưu của plant type. Nếu sensor hiện tại đã map đúng metric, hệ thống cũng sẽ chọn sẵn thông số đo.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {recommendedMetricOptions.length > 0 ? (
                    recommendedMetricOptions.map(({ suggestion, metric }) => (
                      <Button
                        key={suggestion.key}
                        type="button"
                        variant="outline"
                        className="h-auto flex-col items-start gap-1 rounded-2xl border-emerald-200 bg-white px-4 py-3 text-left hover:bg-emerald-50"
                        onClick={() => applySuggestedMetric(suggestion.key)}
                        disabled={!metric && !!selectedDevice}
                      >
                        <span className="text-sm font-semibold text-slate-900">{suggestion.label}</span>
                        <span className="text-xs text-slate-600">{formatMetricSuggestionRange(suggestion)}</span>
                        <span className="text-[11px] text-emerald-800/80">
                          {metric
                            ? `Khớp với ${metric.display_name || metric.metric_key || 'metric'}`
                            : selectedDevice
                              ? 'Sensor này chưa map metric tương ứng'
                              : 'Chọn sensor để hệ thống dò metric tương ứng'}
                        </span>
                      </Button>
                    ))
                  ) : (
                    <Badge variant="outline" className="rounded-full border-slate-200 bg-white px-3 py-1 text-slate-600">
                      Plant type của zone này chưa có chỉ số ưu tiên
                    </Badge>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label>Ngưỡng dưới</Label>
              <Input
                type="number"
                value={formThresholdDown}
                onChange={(event) => setFormThresholdDown(event.target.value)}
                placeholder="VD: 35"
              />
            </div>

            <div className="space-y-2">
              <Label>Ngưỡng trên</Label>
              <Input
                type="number"
                value={formThresholdUp}
                onChange={(event) => setFormThresholdUp(event.target.value)}
                placeholder="VD: 80"
              />
            </div>

            <div className="space-y-2">
              <Label>Mức cảnh báo</Label>
              <Select value={formAlertLevel} onValueChange={(value: 'info' | 'warning' | 'critical') => setFormAlertLevel(value)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="info">Info</SelectItem>
                  <SelectItem value="warning">Warning</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Cooldown (giây)</Label>
              <Input
                type="number"
                value={formCooldown}
                onChange={(event) => setFormCooldown(event.target.value)}
                placeholder="300"
              />
            </div>
          </div>

          <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 font-medium text-emerald-800">
                  <Zap className="h-4 w-4" />
                  Hành động khi vượt ngưỡng
                </div>
                <p className="mt-1 text-sm text-emerald-900/80">
                  Ví dụ: độ ẩm đất thấp thì bật máy bơm trong 5 phút.
                </p>
              </div>
              <Button type="button" variant="outline" className="gap-2" onClick={addActionDraft}>
                <Plus className="h-4 w-4" />
                Thêm hành động
              </Button>
            </div>

            {formActions.length === 0 ? (
              <p className="mt-4 text-sm text-slate-600">
                Chưa cấu hình hành động tự động. Rule sẽ chỉ tạo alert khi vượt ngưỡng.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {formActions.map((action, index) => {
                  const targetDevice = availableControlDevices.find(
                    (device) => device.device_id === Number(action.target_device_id)
                  );
                  const availableCommands = targetDevice?.commands || [];

                  return (
                    <div key={action.temp_id} className="grid gap-3 rounded-2xl border border-emerald-100 bg-white p-4 md:grid-cols-2">
                      <div className="space-y-2 md:col-span-2">
                        <div className="flex items-center justify-between gap-3">
                          <Label>Hành động {index + 1}</Label>
                          <Button
                            type="button"
                            variant="ghost"
                            className="text-red-600 hover:text-red-700"
                            onClick={() => removeActionDraft(action.temp_id)}
                          >
                            <Trash2 className="mr-2 h-4 w-4" />
                            Xóa
                          </Button>
                        </div>
                        <Input
                          value={action.name}
                          onChange={(event) => updateActionDraft(action.temp_id, { name: event.target.value })}
                          placeholder="VD: Bật bơm cứu ẩm"
                        />
                      </div>

                      <div className="space-y-2">
                        <Label>Thiết bị điều khiển</Label>
                        <Select
                          value={action.target_device_id}
                          onValueChange={(value) =>
                            updateActionDraft(action.temp_id, {
                              target_device_id: value,
                              device_type_command_id: '',
                            })
                          }
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Chọn thiết bị control" />
                          </SelectTrigger>
                          <SelectContent>
                            {availableControlDevices.map((device) => (
                              <SelectItem key={String(device.device_id)} value={String(device.device_id)}>
                                {device.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label>Lệnh</Label>
                        <Select
                          value={action.device_type_command_id}
                          onValueChange={(value) => updateActionDraft(action.temp_id, { device_type_command_id: value })}
                          disabled={!targetDevice}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Chọn lệnh" />
                          </SelectTrigger>
                          <SelectContent>
                            {availableCommands
                              .filter((command) => hasValidId(getCommandId(command)))
                              .map((command) => (
                              <SelectItem
                                key={String(getCommandId(command))}
                                value={String(getCommandId(command))}
                              >
                                {command.display_name || command.command_key}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label>Khi nào kích hoạt</Label>
                        <Select
                          value={action.trigger_on}
                          onValueChange={(value: 'upper' | 'lower' | 'both') =>
                            updateActionDraft(action.temp_id, { trigger_on: value })
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="both">Cả trên và dưới</SelectItem>
                            <SelectItem value="lower">Chỉ khi thấp hơn ngưỡng dưới</SelectItem>
                            <SelectItem value="upper">Chỉ khi vượt ngưỡng trên</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label>Thời lượng chạy (phút)</Label>
                        <Input
                          type="number"
                          value={action.duration_minute}
                          onChange={(event) => updateActionDraft(action.temp_id, { duration_minute: event.target.value })}
                          placeholder="Để trống nếu không tự tắt"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-800">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4" />
              Logic hoạt động
            </div>
            <p className="mt-2">
              Khi dữ liệu sensor mới được gateway ghi vào `sensor_latest_value`, rule này sẽ được kiểm tra ngay và sinh alert nếu vượt ngưỡng.
            </p>
          </div>

          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setIsDialogOpen(false)} disabled={submitting}>
              Hủy
            </Button>
            <Button onClick={handleSaveThreshold} disabled={submitting} className="gap-2 bg-emerald-600 hover:bg-emerald-700">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Activity className="h-4 w-4" />}
              {editingThreshold ? 'Cập nhật ngưỡng' : 'Tạo ngưỡng'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
