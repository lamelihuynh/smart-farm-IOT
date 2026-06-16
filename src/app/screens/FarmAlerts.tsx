import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import { AlertTriangle, BellRing, Check, CheckCircle2, Clock3, Loader2, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';

const API_BASE_URL = 'http://localhost:5001/api';

interface AlertItem {
  alert_id: number;
  threshold_rule_id: number;
  zone_id: number;
  zone_name: string;
  device_name: string;
  metric_display_name: string;
  metric_key: string;
  unit: string;
  threshold_name: string;
  threshold_up: number | null;
  threshold_down: number | null;
  sensor_value: number;
  violated_bound: 'upper' | 'lower';
  alert_level: 'info' | 'warning' | 'critical';
  status: 'new' | 'viewed' | 'resolved';
  triggered_at: string;
  view_at: string | null;
  resolved_at: string | null;
}

const levelStyle: Record<string, string> = {
  critical: 'bg-red-600 text-white hover:bg-red-600',
  warning: 'bg-amber-500 text-white hover:bg-amber-500',
  info: 'bg-sky-600 text-white hover:bg-sky-600',
};

const statusText: Record<string, string> = {
  new: 'Mới',
  viewed: 'Đang theo dõi',
  resolved: 'Đã xử lý',
};

const formatDateTime = (value?: string | null) => {
  if (!value) return 'Chưa có';
  return new Date(value).toLocaleString('vi-VN');
};

export default function FarmAlerts({ zoneId }: { zoneId?: number }) {
  const { token } = useAuth();
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'new' | 'viewed' | 'resolved'>('all');
  const [levelFilter, setLevelFilter] = useState<'all' | 'info' | 'warning' | 'critical'>('all');

  const loadAlerts = async (silent = false) => {
    if (!token) return;

    try {
      if (!silent) setLoading(true);
      const params = new URLSearchParams();
      if (zoneId) params.set('zone_id', zoneId.toString());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (levelFilter !== 'all') params.set('alert_level', levelFilter);

      const response = await fetch(`${API_BASE_URL}/alerts?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (!response.ok) {
        throw new Error('Failed to load alerts');
      }

      const data = await response.json();
      setAlerts(data);
    } catch (error) {
      console.error('Load alerts error:', error);
      toast.error('Không tải được cảnh báo');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadAlerts();
  }, [token, zoneId, statusFilter, levelFilter]);

  useEffect(() => {
    if (!token) return undefined;

    const intervalId = window.setInterval(() => {
      loadAlerts(true);
    }, 10000);

    return () => window.clearInterval(intervalId);
  }, [token, zoneId, statusFilter, levelFilter]);

  const handleAcknowledge = async (alertId: number) => {
    try {
      setSubmitting(true);
      const response = await fetch(`${API_BASE_URL}/alerts/${alertId}/acknowledge`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to acknowledge alert');
      }

      toast.success('Đã xác nhận cảnh báo');
      await loadAlerts(true);
    } catch (error) {
      console.error('Acknowledge alert error:', error);
      toast.error(error instanceof Error ? error.message : 'Không xác nhận được cảnh báo');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolve = async (alertId: number) => {
    try {
      setSubmitting(true);
      const response = await fetch(`${API_BASE_URL}/alerts/${alertId}/resolve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to resolve alert');
      }

      toast.success('Đã đánh dấu cảnh báo là đã xử lý');
      await loadAlerts(true);
    } catch (error) {
      console.error('Resolve alert error:', error);
      toast.error(error instanceof Error ? error.message : 'Không xử lý được cảnh báo');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (alertId: number) => {
    if (!window.confirm('Xóa cảnh báo đã xử lý này?')) return;

    try {
      setSubmitting(true);
      const response = await fetch(`${API_BASE_URL}/alerts/${alertId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to delete alert');
      }

      toast.success('Đã xóa cảnh báo');
      await loadAlerts(true);
    } catch (error) {
      console.error('Delete alert error:', error);
      toast.error(error instanceof Error ? error.message : 'Không xóa được cảnh báo');
    } finally {
      setSubmitting(false);
    }
  };

  const totalAlerts = alerts.length;
  const newAlerts = alerts.filter((alert) => alert.status === 'new').length;
  const criticalAlerts = alerts.filter((alert) => alert.alert_level === 'critical' && alert.status !== 'resolved').length;
  const resolvedAlerts = alerts.filter((alert) => alert.status === 'resolved').length;

  if (loading) {
    return (
      <div className="flex items-center justify-center p-8">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Cảnh báo realtime của zone</h2>
          <p className="mt-1 text-sm text-slate-500">
            Alert được sinh tự động ngay sau khi gateway ghi dữ liệu sensor mới vào hệ thống.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Select value={statusFilter} onValueChange={(value: 'all' | 'new' | 'viewed' | 'resolved') => setStatusFilter(value)}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Trạng thái" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả trạng thái</SelectItem>
              <SelectItem value="new">Mới</SelectItem>
              <SelectItem value="viewed">Đang theo dõi</SelectItem>
              <SelectItem value="resolved">Đã xử lý</SelectItem>
            </SelectContent>
          </Select>
          <Select value={levelFilter} onValueChange={(value: 'all' | 'info' | 'warning' | 'critical') => setLevelFilter(value)}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder="Mức độ" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả mức độ</SelectItem>
              <SelectItem value="info">Info</SelectItem>
              <SelectItem value="warning">Warning</SelectItem>
              <SelectItem value="critical">Critical</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-slate-500">Tổng cảnh báo</p>
            <div className="mt-2 text-4xl font-bold text-slate-900">{totalAlerts}</div>
          </CardContent>
        </Card>
        <Card className="border-sky-100 bg-gradient-to-br from-sky-50 to-white">
          <CardContent className="pt-6">
            <p className="text-sm text-sky-700">Mới phát sinh</p>
            <div className="mt-2 text-4xl font-bold text-slate-900">{newAlerts}</div>
          </CardContent>
        </Card>
        <Card className="border-red-100 bg-gradient-to-br from-red-50 to-white">
          <CardContent className="pt-6">
            <p className="text-sm text-red-700">Critical đang mở</p>
            <div className="mt-2 text-4xl font-bold text-slate-900">{criticalAlerts}</div>
          </CardContent>
        </Card>
        <Card className="border-emerald-100 bg-gradient-to-br from-emerald-50 to-white">
          <CardContent className="pt-6">
            <p className="text-sm text-emerald-700">Đã xử lý</p>
            <div className="mt-2 text-4xl font-bold text-slate-900">{resolvedAlerts}</div>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-4">
        {alerts.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-16 text-center text-slate-500">
              <BellRing className="mb-4 h-10 w-10 opacity-40" />
              <p className="text-base font-medium text-slate-700">Không có cảnh báo phù hợp bộ lọc hiện tại</p>
              <p className="mt-2 max-w-md text-sm">
                Khi sensor vượt ngưỡng, cảnh báo sẽ xuất hiện tại đây gần như ngay lập tức.
              </p>
            </CardContent>
          </Card>
        ) : (
          alerts.map((alert) => (
            <Card key={alert.alert_id} className="overflow-hidden border-slate-200 shadow-sm">
              <CardHeader className="border-b border-slate-100 bg-slate-50/70 pb-4">
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="rounded-full border-slate-300 bg-white text-slate-700">
                        {alert.zone_name}
                      </Badge>
                      <Badge className={levelStyle[alert.alert_level]}>
                        {alert.alert_level.toUpperCase()}
                      </Badge>
                      <Badge variant="outline">{statusText[alert.status]}</Badge>
                    </div>
                    <CardTitle className="mt-3 text-xl text-slate-900">{alert.threshold_name}</CardTitle>
                    <p className="mt-1 text-sm text-slate-500">
                      {alert.device_name} · {alert.metric_display_name || alert.metric_key}
                    </p>
                  </div>
                  <div className="text-left md:text-right">
                    <p className="text-sm text-slate-500">Thời điểm kích hoạt</p>
                    <p className="mt-1 font-medium text-slate-900">{formatDateTime(alert.triggered_at)}</p>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-5 pt-6">
                <div className="rounded-2xl bg-slate-900 px-6 py-5 text-center text-white">
                  <p className="text-sm uppercase tracking-[0.2em] text-white/60">Giá trị vi phạm</p>
                  <div className="mt-2 text-4xl font-semibold">
                    {Number(alert.sensor_value).toFixed(1)} {alert.unit || ''}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-sm text-slate-500">Loại vi phạm</p>
                    <p className="mt-2 font-semibold text-slate-900">
                      {alert.violated_bound === 'upper' ? 'Vượt ngưỡng trên' : 'Thấp hơn ngưỡng dưới'}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-sm text-slate-500">Ngưỡng dưới</p>
                    <p className="mt-2 font-semibold text-slate-900">
                      {alert.threshold_down !== null ? `${alert.threshold_down} ${alert.unit || ''}` : 'Không dùng'}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-sm text-slate-500">Ngưỡng trên</p>
                    <p className="mt-2 font-semibold text-slate-900">
                      {alert.threshold_up !== null ? `${alert.threshold_up} ${alert.unit || ''}` : 'Không dùng'}
                    </p>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-sm text-slate-500">Đã xem lúc</p>
                    <p className="mt-2 font-semibold text-slate-900">{formatDateTime(alert.view_at)}</p>
                  </div>
                  <div className="rounded-2xl border border-slate-200 p-4">
                    <p className="text-sm text-slate-500">Đã xử lý lúc</p>
                    <p className="mt-2 font-semibold text-slate-900">{formatDateTime(alert.resolved_at)}</p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {alert.status === 'new' && (
                    <Button variant="outline" className="gap-2" onClick={() => handleAcknowledge(alert.alert_id)} disabled={submitting}>
                      <Clock3 className="h-4 w-4" />
                      Xác nhận
                    </Button>
                  )}
                  {(alert.status === 'new' || alert.status === 'viewed') && (
                    <Button className="gap-2 bg-emerald-600 hover:bg-emerald-700" onClick={() => handleResolve(alert.alert_id)} disabled={submitting}>
                      <Check className="h-4 w-4" />
                      Đánh dấu đã xử lý
                    </Button>
                  )}
                  {alert.status === 'resolved' && (
                    <Button variant="destructive" className="gap-2" onClick={() => handleDelete(alert.alert_id)} disabled={submitting}>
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
    </div>
  );
}
