import { useEffect, useState } from 'react';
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
import { Checkbox } from '../components/ui/checkbox';
import { CalendarClock, Loader2, Pencil, Play, Plus, Power, Trash2, Zap } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';

const API_BASE_URL = 'http://localhost:5001/api';
const DAY_NAMES: Record<string, string> = {
  Mon: 'Thứ 2',
  Tue: 'Thứ 3',
  Wed: 'Thứ 4',
  Thu: 'Thứ 5',
  Fri: 'Thứ 6',
  Sat: 'Thứ 7',
  Sun: 'Chủ nhật',
};

interface Zone {
  zone_id: number;
  name?: string;
  zone_name?: string;
}

interface Command {
  device_type_command_id?: number;
  command_id?: number;
  command_key: string;
  display_name?: string;
}

interface Device {
  device_id: number;
  zone_id: number;
  name: string;
  device_category: string;
  commands?: Command[];
}

const hasValidId = (value: unknown) => value !== null && value !== undefined && value !== '';
const getCommandId = (command: Command) => command.device_type_command_id ?? command.command_id;

interface ScheduleAction {
  action_id: number;
  target_device_id: number;
  target_device_name: string;
  device_type_command_id: number;
  command_key: string;
  command_name: string;
  duration_minute: number | null;
}

interface Schedule {
  schedule_id: number;
  zone_id: number;
  zone_name: string;
  device_id: number | null;
  device_name: string | null;
  name: string;
  repeat_type: 'daily' | 'weekly' | 'specific_date';
  repeat_day: string[] | null;
  specific_day: string | null;
  start_time: string;
  end_time: string | null;
  status: 'active' | 'paused';
  is_active_now: boolean;
  actions: ScheduleAction[];
}

const getZoneLabel = (zone: Zone) => zone.name || zone.zone_name || `Zone ${zone.zone_id}`;

const formatRepeatText = (schedule: Schedule) => {
  if (schedule.repeat_type === 'daily') {
    return 'Mỗi ngày';
  }

  if (schedule.repeat_type === 'weekly') {
    const days = schedule.repeat_day?.map((day) => DAY_NAMES[day] || day).join(', ');
    return days ? `Mỗi tuần: ${days}` : 'Mỗi tuần';
  }

  return schedule.specific_day ? `Ngày ${schedule.specific_day}` : 'Ngày cụ thể';
};

const formatWindowText = (schedule: Schedule) => {
  return schedule.end_time
    ? `${schedule.start_time.slice(0, 5)} - ${schedule.end_time.slice(0, 5)}`
    : `${schedule.start_time.slice(0, 5)}`;
};

export default function Scheduling({ zoneId }: { zoneId?: number }) {
  const { token, user } = useAuth();
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<Schedule | null>(null);

  const [formZoneId, setFormZoneId] = useState(zoneId?.toString() || '');
  const [formDeviceId, setFormDeviceId] = useState('');
  const [formCommandId, setFormCommandId] = useState('');
  const [formName, setFormName] = useState('');
  const [formRepeatType, setFormRepeatType] = useState<'daily' | 'weekly' | 'specific_date'>('daily');
  const [formRepeatDays, setFormRepeatDays] = useState<string[]>([]);
  const [formSpecificDay, setFormSpecificDay] = useState('');
  const [formStartTime, setFormStartTime] = useState('06:00');
  const [formEndTime, setFormEndTime] = useState('06:15');
  const [formDurationMinute, setFormDurationMinute] = useState('15');

  useEffect(() => {
    setFormZoneId(zoneId?.toString() || '');
    setFormDeviceId('');
    setFormCommandId('');
  }, [zoneId]);

  const loadData = async (silent = false) => {
    if (!token) return;

    try {
      if (!silent) setLoading(true);

      const scheduleQuery = zoneId ? `?zone_id=${zoneId}` : '';
      const [zonesRes, devicesRes, schedulesRes] = await Promise.all([
        fetch(`${API_BASE_URL}/zones`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
        fetch(`${API_BASE_URL}/devices`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
        fetch(`${API_BASE_URL}/schedules${scheduleQuery}`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
      ]);

      if (!zonesRes.ok || !devicesRes.ok || !schedulesRes.ok) {
        throw new Error('Failed to load schedule data');
      }

      const zonesData = await zonesRes.json();
      const devicesData = await devicesRes.json();
      const schedulesData = await schedulesRes.json();

      setZones(zonesData.filter((zone: Zone) => hasValidId(zone.zone_id)));
      setDevices(
        devicesData.filter(
          (device: Device) =>
            device.device_category === 'control' &&
            hasValidId(device.device_id) &&
            hasValidId(device.zone_id)
        )
      );
      setSchedules(schedulesData);
    } catch (error) {
      console.error('Error loading schedules:', error);
      toast.error('Không tải được lịch trình');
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
    }, 30000);

    return () => window.clearInterval(intervalId);
  }, [token, zoneId]);

  const resetForm = () => {
    setEditingSchedule(null);
    setFormZoneId(zoneId?.toString() || '');
    setFormDeviceId('');
    setFormCommandId('');
    setFormName('');
    setFormRepeatType('daily');
    setFormRepeatDays([]);
    setFormSpecificDay('');
    setFormStartTime('06:00');
    setFormEndTime('06:15');
    setFormDurationMinute('15');
  };

  const openCreateDialog = () => {
    resetForm();
    setIsDialogOpen(true);
  };

  const openEditDialog = (schedule: Schedule) => {
    if (schedule.actions.length > 1) {
      toast.error('Phiên bản hiện tại chỉ hỗ trợ sửa lịch có 1 hành động điều khiển.');
      return;
    }

    const primaryAction = schedule.actions[0];
    setEditingSchedule(schedule);
    setFormZoneId(String(schedule.zone_id));
    setFormDeviceId(String(primaryAction?.target_device_id ?? schedule.device_id ?? ''));
    setFormCommandId(String(primaryAction?.device_type_command_id ?? ''));
    setFormName(schedule.name || '');
    setFormRepeatType(schedule.repeat_type);
    setFormRepeatDays(schedule.repeat_day || []);
    setFormSpecificDay(schedule.specific_day || '');
    setFormStartTime(schedule.start_time?.slice(0, 5) || '06:00');
    setFormEndTime(schedule.end_time?.slice(0, 5) || '');
    setFormDurationMinute(primaryAction?.duration_minute ? String(primaryAction.duration_minute) : '');
    setIsDialogOpen(true);
  };

  const availableDevices = (formZoneId
    ? devices.filter((device) => Number(device.zone_id) === Number(formZoneId))
    : devices
  ).filter((device) => hasValidId(device.device_id));
  const selectedDevice = availableDevices.find((device) => device.device_id === Number(formDeviceId));
  const selectedCommands = (selectedDevice?.commands || []).filter((command) => hasValidId(getCommandId(command)));
  const selectedCommand = selectedCommands.find((command) => Number(getCommandId(command)) === Number(formCommandId));

  const activeSchedules = schedules.filter((schedule) => schedule.status === 'active').length;
  const runningSchedules = schedules.filter((schedule) => schedule.is_active_now).length;
  const automatedDevices = new Set(
    schedules.flatMap((schedule) => schedule.actions.map((action) => action.target_device_id))
  ).size;

  const toggleDay = (day: string) => {
    setFormRepeatDays((current) =>
      current.includes(day) ? current.filter((value) => value !== day) : [...current, day]
    );
  };

  const handleSaveSchedule = async () => {
    if (!formZoneId || !formDeviceId || !formCommandId || !formName) {
      toast.error('Vui lòng chọn khu vực, thiết bị, lệnh và tên lịch trình');
      return;
    }

    if (formRepeatType === 'weekly' && formRepeatDays.length === 0) {
      toast.error('Hãy chọn ít nhất một ngày trong tuần');
      return;
    }

    if (formRepeatType === 'specific_date' && !formSpecificDay) {
      toast.error('Hãy chọn ngày chạy cụ thể');
      return;
    }

    try {
      setSubmitting(true);
      const response = await fetch(
        editingSchedule ? `${API_BASE_URL}/schedules/${editingSchedule.schedule_id}` : `${API_BASE_URL}/schedules`,
        {
          method: editingSchedule ? 'PUT' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          credentials: 'include',
          body: JSON.stringify({
            zone_id: Number(formZoneId),
            device_id: Number(formDeviceId),
            name: formName,
            repeat_type: formRepeatType,
            repeat_day: formRepeatType === 'weekly' ? formRepeatDays : null,
            specific_day: formRepeatType === 'specific_date' ? formSpecificDay : null,
            start_time: formStartTime,
            end_time: formEndTime || null,
            status: editingSchedule?.status || 'active',
            actions: [
              {
                target_device_id: Number(formDeviceId),
                device_type_command_id: Number(formCommandId),
                duration_minute: formDurationMinute ? Number(formDurationMinute) : null,
                name: `${formName} · ${selectedCommand?.display_name || selectedCommand?.command_key || 'Control'}`,
              },
            ],
          }),
        }
      );

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Failed to save schedule');
      }

      toast.success(editingSchedule ? 'Đã cập nhật lịch trình' : 'Đã tạo lịch trình');
      setIsDialogOpen(false);
      resetForm();
      await loadData(true);
    } catch (error) {
      console.error('Save schedule error:', error);
      toast.error(error instanceof Error ? error.message : 'Không lưu được lịch trình');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleSchedule = async (schedule: Schedule) => {
    try {
      setSubmitting(true);
      const response = await fetch(`${API_BASE_URL}/schedules/${schedule.schedule_id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
        body: JSON.stringify({
          status: schedule.status === 'active' ? 'paused' : 'active',
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to update schedule');
      }

      toast.success(schedule.status === 'active' ? 'Đã tạm dừng lịch trình' : 'Đã kích hoạt lịch trình');
      await loadData(true);
    } catch (error) {
      console.error('Toggle schedule error:', error);
      toast.error(error instanceof Error ? error.message : 'Không cập nhật được lịch trình');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteSchedule = async (scheduleId: number) => {
    if (!window.confirm('Xóa lịch trình này?')) return;

    try {
      setSubmitting(true);
      const response = await fetch(`${API_BASE_URL}/schedules/${scheduleId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to delete schedule');
      }

      toast.success('Đã xóa lịch trình');
      await loadData(true);
    } catch (error) {
      console.error('Delete schedule error:', error);
      toast.error(error instanceof Error ? error.message : 'Không xóa được lịch trình');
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
          <h2 className="text-2xl font-bold text-slate-900">Lịch trình theo khu vực</h2>
          <p className="mt-1 text-sm text-slate-500">
            Mỗi lịch trình là một cửa sổ vận hành rõ ràng cho thiết bị control trong zone.
          </p>
        </div>
        {user?.user_type === 'admin' && (
          <Button className="gap-2 bg-emerald-600 hover:bg-emerald-700" onClick={openCreateDialog}>
            <Plus className="h-4 w-4" />
            Tạo lịch trình
          </Button>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border-emerald-100 bg-gradient-to-br from-emerald-50 to-white">
          <CardContent className="pt-6">
            <p className="text-sm font-medium text-emerald-700">Lịch đang bật</p>
            <div className="mt-3 text-4xl font-bold text-slate-900">{activeSchedules}</div>
          </CardContent>
        </Card>
        <Card className="border-amber-100 bg-gradient-to-br from-amber-50 to-white">
          <CardContent className="pt-6">
            <p className="text-sm font-medium text-amber-700">Đang chạy lúc này</p>
            <div className="mt-3 text-4xl font-bold text-slate-900">{runningSchedules}</div>
          </CardContent>
        </Card>
        <Card className="border-sky-100 bg-gradient-to-br from-sky-50 to-white">
          <CardContent className="pt-6">
            <p className="text-sm font-medium text-sky-700">Thiết bị được tự động hóa</p>
            <div className="mt-3 text-4xl font-bold text-slate-900">{automatedDevices}</div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {schedules.length === 0 ? (
          <Card className="lg:col-span-2">
            <CardContent className="flex flex-col items-center justify-center py-16 text-center text-slate-500">
              <CalendarClock className="mb-4 h-10 w-10 opacity-40" />
              <p className="text-base font-medium text-slate-700">Zone này chưa có lịch trình tự động</p>
              <p className="mt-2 max-w-md text-sm">
                Hãy tạo một lịch trình kiểu “06:00 bật bơm 15 phút” để bắt đầu tự động hóa.
              </p>
            </CardContent>
          </Card>
        ) : (
          schedules.map((schedule) => (
            <Card key={schedule.schedule_id} className="overflow-hidden border-slate-200 shadow-sm">
              <CardHeader className="border-b border-slate-100 bg-slate-50/80 pb-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <Badge variant="outline" className="rounded-full border-slate-300 bg-white text-slate-700">
                      {schedule.zone_name}
                    </Badge>
                    <CardTitle className="mt-3 text-xl text-slate-900">{schedule.name}</CardTitle>
                    <p className="mt-1 text-sm text-slate-500">{formatRepeatText(schedule)}</p>
                  </div>
                  <Badge
                    className={
                      schedule.is_active_now
                        ? 'bg-emerald-600 text-white hover:bg-emerald-600'
                        : schedule.status === 'active'
                          ? 'bg-amber-500 text-white hover:bg-amber-500'
                          : 'bg-slate-200 text-slate-700 hover:bg-slate-200'
                    }
                  >
                    {schedule.is_active_now ? 'Đang chạy' : schedule.status === 'active' ? 'Sẵn sàng' : 'Tạm dừng'}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-5 pt-6">
                <div className="rounded-2xl bg-slate-900 px-6 py-5 text-center text-white">
                  <p className="text-sm uppercase tracking-[0.2em] text-white/60">Khung giờ</p>
                  <div className="mt-2 text-4xl font-semibold">{formatWindowText(schedule)}</div>
                </div>

                <div className="space-y-3">
                  {schedule.actions.map((action) => (
                    <div key={action.action_id} className="rounded-2xl border border-slate-200 bg-white p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm text-slate-500">Thiết bị</p>
                          <p className="text-lg font-semibold text-slate-900">{action.target_device_name}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm text-slate-500">Lệnh</p>
                          <p className="text-base font-semibold text-emerald-700">{action.command_name || action.command_key}</p>
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
                        <span>Thời lượng</span>
                        <span>{action.duration_minute ? `${action.duration_minute} phút` : 'Không giới hạn'}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-2">
                  {user?.user_type !== 'viewer' && (
                    <Button
                      variant="outline"
                      className="gap-2"
                      onClick={() => openEditDialog(schedule)}
                      disabled={submitting}
                    >
                      <Pencil className="h-4 w-4" />
                      Sửa
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    className="gap-2"
                    onClick={() => handleToggleSchedule(schedule)}
                    disabled={submitting}
                  >
                    <Power className="h-4 w-4" />
                    {schedule.status === 'active' ? 'Tạm dừng' : 'Kích hoạt'}
                  </Button>
                  <Button
                    variant="destructive"
                    className="gap-2"
                    onClick={() => handleDeleteSchedule(schedule.schedule_id)}
                    disabled={submitting}
                  >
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
            <DialogTitle>{editingSchedule ? 'Chỉnh sửa lịch trình' : 'Tạo lịch trình theo zone'}</DialogTitle>
            <DialogDescription>
              {editingSchedule
                ? 'Cập nhật khung giờ, chu kỳ lặp và lệnh điều khiển cho lịch trình này.'
                : 'Chọn zone, thiết bị control và lệnh để tạo một cửa sổ vận hành rõ ràng.'}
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
              <Label>Tên lịch trình</Label>
              <Input
                value={formName}
                onChange={(event) => setFormName(event.target.value)}
                placeholder="VD: Tưới sớm khu B"
              />
            </div>

            <div className="space-y-2">
              <Label>Thiết bị control</Label>
              <Select
                value={formDeviceId}
                onValueChange={(value) => {
                  setFormDeviceId(value);
                  setFormCommandId('');
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Chọn thiết bị" />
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
              <Label>Lệnh</Label>
              <Select value={formCommandId} onValueChange={setFormCommandId} disabled={!selectedDevice}>
                <SelectTrigger>
                  <SelectValue placeholder="Chọn lệnh" />
                </SelectTrigger>
                <SelectContent>
                  {selectedCommands.map((command) => (
                    <SelectItem key={String(getCommandId(command))} value={String(getCommandId(command))}>
                      {command.display_name || command.command_key}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Chu kỳ lặp</Label>
              <Select value={formRepeatType} onValueChange={(value: 'daily' | 'weekly' | 'specific_date') => setFormRepeatType(value)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">Hàng ngày</SelectItem>
                  <SelectItem value="weekly">Theo tuần</SelectItem>
                  <SelectItem value="specific_date">Ngày cụ thể</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Thời lượng lệnh</Label>
              <Input
                type="number"
                min="1"
                value={formDurationMinute}
                onChange={(event) => setFormDurationMinute(event.target.value)}
                placeholder="15"
              />
            </div>

            {formRepeatType === 'weekly' && (
              <div className="space-y-3 md:col-span-2">
                <Label>Ngày chạy</Label>
                <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 p-4 md:grid-cols-4">
                  {Object.entries(DAY_NAMES).map(([value, label]) => (
                    <label key={value} className="flex items-center gap-2 text-sm text-slate-700">
                      <Checkbox
                        checked={formRepeatDays.includes(value)}
                        onCheckedChange={() => toggleDay(value)}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {formRepeatType === 'specific_date' && (
              <div className="space-y-2 md:col-span-2">
                <Label>Ngày chạy</Label>
                <Input type="date" value={formSpecificDay} onChange={(event) => setFormSpecificDay(event.target.value)} />
              </div>
            )}

            <div className="space-y-2">
              <Label>Giờ bắt đầu</Label>
              <Input type="time" value={formStartTime} onChange={(event) => setFormStartTime(event.target.value)} />
            </div>

            <div className="space-y-2">
              <Label>Giờ kết thúc</Label>
              <Input type="time" value={formEndTime} onChange={(event) => setFormEndTime(event.target.value)} />
            </div>
          </div>

          <div className="rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <div className="flex items-center gap-2 font-medium">
              <Zap className="h-4 w-4" />
              Xem nhanh
            </div>
            <p className="mt-2">
              {formName || 'Lịch trình mới'} sẽ chạy {formRepeatType === 'daily' ? 'mỗi ngày' : formRepeatType === 'weekly' ? 'theo các ngày đã chọn' : 'vào ngày đã chỉ định'} từ {formStartTime}
              {formEndTime ? ` đến ${formEndTime}` : ''} và gửi lệnh{' '}
              <strong>{selectedCommand?.display_name || selectedCommand?.command_key || '...'}</strong> tới{' '}
              <strong>{selectedDevice?.name || 'thiết bị'}</strong>.
            </p>
          </div>

          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setIsDialogOpen(false)} disabled={submitting}>
              Hủy
            </Button>
            <Button onClick={handleSaveSchedule} disabled={submitting} className="gap-2 bg-emerald-600 hover:bg-emerald-700">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              {editingSchedule ? 'Cập nhật lịch' : 'Tạo lịch'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
