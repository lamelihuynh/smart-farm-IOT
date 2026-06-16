import { useEffect, useMemo, useState } from 'react';
import { Badge } from '../components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Calendar, Filter, HardDrive, History, Loader2, MapPin, Search, Shield, TriangleAlert, User } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';

const API_BASE_URL = 'http://localhost:5001/api';

interface ActivityLogItem {
  activity_log_id: number;
  category: string;
  action_key: string;
  entity_type: string;
  entity_id?: string | null;
  entity_name?: string | null;
  description?: string | null;
  status: string;
  user_id?: number | null;
  user_name?: string | null;
  user_role?: string | null;
  zone_id?: number | null;
  zone_name?: string | null;
  device_id?: number | null;
  device_name?: string | null;
  alert_id?: number | null;
  threshold_id?: number | null;
  schedule_id?: number | null;
  ip_address?: string | null;
  user_agent?: string | null;
  metadata?: string | null;
  created_at: string;
}

interface ActivityResponse {
  logs: ActivityLogItem[];
  summary: {
    total: number;
    user_count: number;
    today_count: number;
    error_count: number;
  };
  filter_options: {
    categories: string[];
    entity_types: string[];
    action_keys: string[];
    statuses: string[];
  };
}

const actionLabelMap: Record<string, string> = {
  register: 'Đăng ký',
  login: 'Đăng nhập',
  logout: 'Đăng xuất',
  create: 'Tạo mới',
  update: 'Cập nhật',
  delete: 'Xóa',
  assign: 'Phân quyền',
  revoke: 'Thu hồi',
  revoke_all: 'Thu hồi tất cả',
  batch_assign: 'Gán hàng loạt',
  acknowledge: 'Đã xem',
  resolve: 'Đã xử lý',
  alert_triggered: 'Cảnh báo tự động',
  alert_auto_resolved: 'Tự động đóng cảnh báo',
  schedule_start: 'Schedule bắt đầu',
  schedule_end: 'Schedule kết thúc',
  update_read_interval: 'Sửa chu kỳ đọc',
  update_control_config: 'Sửa cấu hình điều khiển',
  create_channel_assignment: 'Tạo mapping kênh',
  update_channel_assignment: 'Sửa mapping kênh',
  delete_channel_assignment: 'Xóa mapping kênh',
};

const categoryLabelMap: Record<string, string> = {
  auth: 'Xác thực',
  user: 'Người dùng',
  zone: 'Khu vực',
  device: 'Thiết bị',
  device_config: 'Cấu hình thiết bị',
  permission: 'Phân quyền',
  schedule: 'Lịch trình',
  threshold: 'Ngưỡng',
  alert: 'Cảnh báo',
  automation: 'Tự động hóa',
  plant_type: 'Loại cây',
};

const entityLabelMap: Record<string, string> = {
  user: 'Người dùng',
  zone: 'Khu vực',
  device: 'Thiết bị',
  sensor_device: 'Sensor',
  control_device: 'Thiết bị điều khiển',
  channel_assignment: 'Kênh dữ liệu',
  zone_permission: 'Phân quyền zone',
  schedule: 'Lịch trình',
  threshold: 'Ngưỡng',
  alert: 'Cảnh báo',
  plant_type: 'Loại cây',
};

const formatDateTime = (value?: string | null) => {
  if (!value) return 'Chưa có';
  return new Date(value).toLocaleString('vi-VN');
};

const getStatusBadgeVariant = (status: string) => {
  if (status === 'error') return 'destructive' as const;
  if (status === 'warning') return 'default' as const;
  return 'secondary' as const;
};

const getActionColor = (actionKey: string) => {
  if (['create', 'register', 'assign', 'batch_assign'].includes(actionKey)) {
    return 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400';
  }

  if (['update', 'update_read_interval', 'update_control_config', 'update_channel_assignment'].includes(actionKey)) {
    return 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400';
  }

  if (['delete', 'revoke', 'revoke_all'].includes(actionKey)) {
    return 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400';
  }

  if (['alert_triggered', 'acknowledge', 'resolve', 'alert_auto_resolved'].includes(actionKey)) {
    return 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400';
  }

  return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
};

const getEntityIcon = (entityType: string) => {
  if (entityType.includes('user')) return <User className="h-4 w-4" />;
  if (entityType.includes('zone')) return <MapPin className="h-4 w-4" />;
  if (entityType.includes('device')) return <HardDrive className="h-4 w-4" />;
  if (entityType.includes('alert') || entityType.includes('threshold')) return <TriangleAlert className="h-4 w-4" />;
  return <History className="h-4 w-4" />;
};

export function ActivityHistory() {
  const { token, user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [summary, setSummary] = useState<ActivityResponse['summary']>({
    total: 0,
    user_count: 0,
    today_count: 0,
    error_count: 0,
  });
  const [filterOptions, setFilterOptions] = useState<ActivityResponse['filter_options']>({
    categories: [],
    entity_types: [],
    action_keys: [],
    statuses: [],
  });

  const [category, setCategory] = useState('all');
  const [entityType, setEntityType] = useState('all');
  const [actionKey, setActionKey] = useState('all');
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    params.set('category', category);
    params.set('entity_type', entityType);
    params.set('action_key', actionKey);
    params.set('status', status);
    if (search.trim()) params.set('search', search.trim());
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);
    return params.toString();
  }, [actionKey, category, dateFrom, dateTo, entityType, search, status]);

  useEffect(() => {
    if (!token) return;

    const loadLogs = async () => {
      try {
        setLoading(true);
        const response = await fetch(`${API_BASE_URL}/activity-logs?${queryString}`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        });

        if (!response.ok) {
          const error = await response.json().catch(() => ({}));
          throw new Error(error.error || 'Không tải được activity log');
        }

        const data: ActivityResponse = await response.json();
        setLogs(data.logs || []);
        setSummary(data.summary);
        setFilterOptions(data.filter_options);
      } catch (error) {
        console.error('Load activity logs error:', error);
        toast.error(error instanceof Error ? error.message : 'Không tải được activity log');
      } finally {
        setLoading(false);
      }
    };

    loadLogs();
  }, [queryString, token]);

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-3xl font-bold">Lịch sử hoạt động</h1>
        <p className="mt-1 text-gray-500">
          {user?.user_type === 'admin'
            ? 'Theo dõi toàn bộ thay đổi, thao tác người dùng và hành động tự động của hệ thống.'
            : 'Theo dõi hoạt động liên quan tới tài khoản và các khu vực bạn được phép truy cập.'}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <Card className="bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-900/20 dark:to-blue-800/20">
          <CardContent className="pt-6">
            <div className="text-center">
              <p className="text-sm text-gray-600">Tổng hoạt động</p>
              <p className="mt-1 text-3xl font-bold">{summary.total}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="bg-gradient-to-br from-green-50 to-green-100 dark:from-green-900/20 dark:to-green-800/20">
          <CardContent className="pt-6">
            <div className="text-center">
              <p className="text-sm text-gray-600">Người dùng xuất hiện</p>
              <p className="mt-1 text-3xl font-bold text-green-600">{summary.user_count}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="bg-gradient-to-br from-orange-50 to-orange-100 dark:from-orange-900/20 dark:to-orange-800/20">
          <CardContent className="pt-6">
            <div className="text-center">
              <p className="text-sm text-gray-600">Hôm nay</p>
              <p className="mt-1 text-3xl font-bold text-orange-600">{summary.today_count}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="bg-gradient-to-br from-red-50 to-red-100 dark:from-red-900/20 dark:to-red-800/20">
          <CardContent className="pt-6">
            <div className="text-center">
              <p className="text-sm text-gray-600">Log lỗi</p>
              <p className="mt-1 text-3xl font-bold text-red-600">{summary.error_count}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Filter className="h-5 w-5" />
            Bộ lọc audit log
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
            <div className="space-y-2">
              <label className="text-sm font-medium">Nhóm log</label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả</SelectItem>
                  {filterOptions.categories.map((item) => (
                    <SelectItem key={item} value={item}>
                      {categoryLabelMap[item] || item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Đối tượng</label>
              <Select value={entityType} onValueChange={setEntityType}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả</SelectItem>
                  {filterOptions.entity_types.map((item) => (
                    <SelectItem key={item} value={item}>
                      {entityLabelMap[item] || item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Hành động</label>
              <Select value={actionKey} onValueChange={setActionKey}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả</SelectItem>
                  {filterOptions.action_keys.map((item) => (
                    <SelectItem key={item} value={item}>
                      {actionLabelMap[item] || item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Trạng thái</label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả</SelectItem>
                  {filterOptions.statuses.map((item) => (
                    <SelectItem key={item} value={item}>
                      {item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Từ khóa</label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input value={search} onChange={(event) => setSearch(event.target.value)} className="pl-9" placeholder="Zone, user, device..." />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <label className="text-sm font-medium">Từ ngày</label>
              <Input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium">Đến ngày</label>
              <Input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="h-5 w-5" />
            Nhật ký hoạt động ({logs.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {logs.length === 0 ? (
              <p className="py-8 text-center text-gray-400">Không tìm thấy hoạt động nào</p>
            ) : (
              logs.map((log) => (
                <div
                  key={log.activity_log_id}
                  className="flex items-start gap-4 rounded-xl border p-4 transition-colors hover:bg-gray-50 dark:hover:bg-gray-800"
                >
                  <div className="mt-1 rounded-full bg-gray-100 p-2 dark:bg-gray-800">
                    {getEntityIcon(log.entity_type)}
                  </div>

                  <div className="flex-1 space-y-3">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{log.entity_name || `${entityLabelMap[log.entity_type] || log.entity_type} #${log.entity_id}`}</p>
                          <Badge variant="outline" className="text-xs">
                            {entityLabelMap[log.entity_type] || log.entity_type}
                          </Badge>
                          <Badge variant="secondary" className="text-xs">
                            {categoryLabelMap[log.category] || log.category}
                          </Badge>
                          <Badge variant={getStatusBadgeVariant(log.status)} className="text-xs">
                            {log.status}
                          </Badge>
                        </div>
                        <p className="text-sm text-gray-600">{log.description || 'Không có mô tả chi tiết'}</p>
                        <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500">
                          {log.zone_name ? (
                            <span className="flex items-center gap-1">
                              <MapPin className="h-3 w-3" />
                              {log.zone_name}
                            </span>
                          ) : null}
                          {log.device_name ? (
                            <span className="flex items-center gap-1">
                              <HardDrive className="h-3 w-3" />
                              {log.device_name}
                            </span>
                          ) : null}
                          {log.ip_address ? <span>{log.ip_address}</span> : null}
                        </div>
                      </div>

                      <span className={`rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap ${getActionColor(log.action_key)}`}>
                        {actionLabelMap[log.action_key] || log.action_key}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 border-t pt-2 text-xs text-gray-400">
                      <span className="flex items-center gap-1">
                        <User className="h-3 w-3" />
                        <span className="font-medium">{log.user_name || 'System'}</span>
                        {log.user_role ? (
                          <Badge variant="outline" className="ml-1 text-xs">
                            <Shield className="mr-1 h-2 w-2" />
                            {log.user_role}
                          </Badge>
                        ) : null}
                      </span>
                      <span className="flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {formatDateTime(log.created_at)}
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
