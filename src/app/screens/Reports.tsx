import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Checkbox } from '../components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select';
import {
  Download,
  FileText,
  Filter,
  Loader2,
  MapPin,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Wifi,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';
import { useAuth } from '../contexts/AuthContext';

const API_BASE_URL = 'http://localhost:5001/api';

type SeverityFilter = 'all' | 'critical' | 'warning' | 'info';
type ReportType = 'all' | 'daily' | 'weekly' | 'monthly' | 'custom';
type TimeRange = '24hours' | '7days' | '30days' | 'custom';
type ReportSeverity = 'High' | 'Medium' | 'Low';
type ChartType = 'line' | 'bar' | 'area';
type AggregationType = 'avg' | 'min' | 'max' | 'sum' | 'latest';
type BucketType = 'auto' | '30min' | 'hour' | '6hour' | 'day' | 'week';

interface ZoneItem {
  zone_id: number;
  name: string;
  area_size?: number | string | null;
  plant_name?: string | null;
}

interface ReportRow {
  id: string;
  title: string;
  type: Exclude<ReportType, 'all'>;
  severity: ReportSeverity;
  dateRange: string;
  alertCount: number;
  deviceIssues: number;
  generatedBy: string;
}

interface ZoneCardItem {
  zone_id: number;
  name: string;
  area_size?: number | string | null;
  plant_name?: string | null;
  online_devices: number;
  total_devices: number;
  sensor_count: number;
  control_count: number;
  alert_count: number;
  critical_count: number;
  warning_count: number;
  status: 'critical' | 'warning' | 'stable';
}

interface MetricStats {
  average: number;
  min: number;
  max: number;
  last: number;
  totalSamples: number;
  unit: string;
  label?: string;
  metric_group?: string | null;
}

interface ReportMetricItem {
  sensor_metric_id: number;
  metric_key: string;
  display_name: string;
  unit: string;
  device_type_name?: string | null;
  metric_group?: string | null;
  device_count: number;
  last_recorded_at?: string | null;
  color: string;
  data_key: string;
}

interface DynamicChartRow {
  time: string;
  [key: string]: string | number | null;
}

interface DynamicChartMeta {
  aggregation: AggregationType;
  bucket: Exclude<BucketType, 'auto'>;
  bucket_label: string;
  total_buckets: number;
  filled_buckets: number;
  empty_buckets: number;
  range_start: string | null;
  range_end: string | null;
}

interface DynamicChartResponse {
  rows: DynamicChartRow[];
  series: ReportMetricItem[];
  stats: Record<string, MetricStats>;
  meta: DynamicChartMeta;
}

interface ReportSummaryResponse {
  filters: {
    zone_id: number | null;
    severity: SeverityFilter;
    time_range: TimeRange;
    report_type: Exclude<ReportType, 'all'>;
    time_label: string;
    start_date: string | null;
    end_date: string | null;
    metric_ids: number[];
    aggregation: AggregationType;
    bucket: Exclude<BucketType, 'auto'>;
  };
  generated_at: string;
  available_zones: ZoneItem[];
  filtered_zones: ZoneItem[];
  available_metrics: ReportMetricItem[];
  selected_metrics: ReportMetricItem[];
  summary_cards: {
    report_count: number;
    online_devices: number;
    total_devices: number;
    alert_count: number;
    realtime: {
      temperature: number;
      humidity: number;
      soilMoisture: number;
      light: number;
    };
    last_sensor_update: string | null;
  };
  zone_cards: ZoneCardItem[];
  report_rows: ReportRow[];
  dynamic_chart: DynamicChartResponse;
}

const severityBadgeVariant: Record<ReportSeverity, 'destructive' | 'default' | 'secondary'> = {
  High: 'destructive',
  Medium: 'default',
  Low: 'secondary',
};

const metricGroupLabelMap: Record<string, string> = {
  temperature: 'Nhiệt độ',
  humidity: 'Độ ẩm',
  soilMoisture: 'Độ ẩm đất',
  light: 'Ánh sáng',
};

const arraysEqual = (left: string[], right: string[]) =>
  left.length === right.length && left.every((value, index) => value === right[index]);

const formatDateTime = (value?: string | null) => {
  if (!value) return 'Chưa cập nhật';
  return new Date(value).toLocaleString('vi-VN');
};

const formatNumber = (value?: number | null) => {
  if (value === undefined || value === null || Number.isNaN(value)) return '0';
  return Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
};

const aggregationLabelMap: Record<AggregationType, string> = {
  avg: 'trung bình',
  min: 'thấp nhất',
  max: 'cao nhất',
  sum: 'tổng cộng',
  latest: 'giá trị cuối mỗi mốc',
};

const bucketLabelMap: Record<BucketType, string> = {
  auto: 'tự động',
  '30min': 'mỗi 30 phút',
  hour: 'theo giờ',
  '6hour': 'mỗi 6 giờ',
  day: 'theo ngày',
  week: 'theo tuần',
};

const formatAxisLabel = (label: string, bucket: Exclude<BucketType, 'auto'>) => {
  if (bucket === '30min' || bucket === 'hour' || bucket === '6hour') {
    const parts = label.split(' ');
    return parts[1] || label;
  }

  return label;
};

const pickDefaultMetricIds = (metrics: ReportMetricItem[]) => {
  const picked: string[] = [];
  const seenGroups = new Set<string>();

  metrics.forEach((metric) => {
    if (metric.metric_group && !seenGroups.has(metric.metric_group) && picked.length < 4) {
      picked.push(metric.sensor_metric_id.toString());
      seenGroups.add(metric.metric_group);
    }
  });

  metrics.forEach((metric) => {
    if (picked.length >= 4) return;
    const metricId = metric.sensor_metric_id.toString();
    if (!picked.includes(metricId)) {
      picked.push(metricId);
    }
  });

  return picked;
};

export default function Reports() {
  const { token } = useAuth();
  const reportContentRef = useRef<HTMLDivElement | null>(null);
  const [timeRange, setTimeRange] = useState<TimeRange>('7days');
  const [reportType, setReportType] = useState<ReportType>('all');
  const [selectedZone, setSelectedZone] = useState('all');
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [chartType, setChartType] = useState<ChartType>('line');
  const [aggregation, setAggregation] = useState<AggregationType>('avg');
  const [bucket, setBucket] = useState<BucketType>('auto');
  const [selectedMetricIds, setSelectedMetricIds] = useState<string[]>([]);
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<ReportSummaryResponse | null>(null);

  const summaryParams = useMemo(() => {
    const params = new URLSearchParams();
    params.set('time_range', timeRange);
    params.set('report_type', reportType);
    params.set('severity', severityFilter);
    params.set('aggregation', aggregation);
    params.set('bucket', bucket);

    if (selectedZone !== 'all') {
      params.set('zone_id', selectedZone);
    }

    if (selectedMetricIds.length > 0) {
      params.set('metric_ids', selectedMetricIds.join(','));
    }

    if (timeRange === 'custom') {
      if (customStartDate) params.set('start_date', customStartDate);
      if (customEndDate) params.set('end_date', customEndDate);
    }

    return params;
  }, [aggregation, bucket, customEndDate, customStartDate, reportType, selectedMetricIds, selectedZone, severityFilter, timeRange]);

  const loadReportData = async (silent = false) => {
    if (!token) return;

    try {
      if (!silent) setLoading(true);
      const response = await fetch(`${API_BASE_URL}/reports/summary?${summaryParams.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || 'Không tải được dữ liệu báo cáo');
      }

      const data = await response.json();
      setSummary(data);
    } catch (error) {
      console.error('Load report summary error:', error);
      if (!silent) {
        toast.error(error instanceof Error ? error.message : 'Không tải được dữ liệu báo cáo');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadReportData();
  }, [token, summaryParams]);

  useEffect(() => {
    if (!token) return undefined;

    const intervalId = window.setInterval(() => {
      loadReportData(true);
    }, 15000);

    return () => window.clearInterval(intervalId);
  }, [token, summaryParams]);

  useEffect(() => {
    if (!summary) return;

    const availableIds = new Set(summary.available_metrics.map((metric) => metric.sensor_metric_id.toString()));
    const sanitizedLocal = selectedMetricIds.filter((metricId) => availableIds.has(metricId));
    const serverMetricIds = summary.filters.metric_ids.map((metricId) => metricId.toString());

    if (!selectedMetricIds.length && serverMetricIds.length) {
      setSelectedMetricIds(serverMetricIds);
      return;
    }

    if (!arraysEqual(sanitizedLocal, selectedMetricIds)) {
      setSelectedMetricIds(sanitizedLocal.length ? sanitizedLocal : serverMetricIds);
    }
  }, [selectedMetricIds, summary]);

  const selectedMetricObjects = useMemo(() => {
    if (!summary) return [];
    const selectedSet = new Set(selectedMetricIds);
    return summary.available_metrics.filter((metric) => selectedSet.has(metric.sensor_metric_id.toString()));
  }, [selectedMetricIds, summary]);

  const handleToggleMetric = (metricId: string) => {
    setSelectedMetricIds((current) => {
      if (current.includes(metricId)) {
        if (current.length === 1) {
          toast.error('Cần giữ ít nhất 1 chỉ số để vẽ biểu đồ');
          return current;
        }
        return current.filter((item) => item !== metricId);
      }

      return [...current, metricId];
    });
  };

  const handleSelectAllMetrics = () => {
    if (!summary) return;
    setSelectedMetricIds(summary.available_metrics.map((metric) => metric.sensor_metric_id.toString()));
  };

  const handleSelectDefaultMetrics = () => {
    if (!summary) return;
    setSelectedMetricIds(pickDefaultMetricIds(summary.available_metrics));
  };

  const handleExportCSV = async () => {
    if (!token) return;

    try {
      const response = await fetch(`${API_BASE_URL}/reports/export?format=csv&${summaryParams.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || 'Không xuất được báo cáo CSV');
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'farm-report.csv';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success('Đã xuất báo cáo CSV');
    } catch (error) {
      console.error('Export report error:', error);
      toast.error(error instanceof Error ? error.message : 'Không xuất được báo cáo');
    }
  };

  const handleExportPDF = () => {
    const content = reportContentRef.current;
    if (!content) {
      toast.error('Không tìm thấy nội dung báo cáo để xuất PDF');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=1280,height=900');
    if (!printWindow) {
      toast.error('Trình duyệt đang chặn cửa sổ in PDF');
      return;
    }

    const styles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
      .map((node) => node.outerHTML)
      .join('\n');

    const filterSummary = [
      `Khu vực: ${selectedZone === 'all'
        ? 'Tất cả khu vực'
        : summary.available_zones.find((zone) => zone.zone_id.toString() === selectedZone)?.name || 'Theo khu vực đã chọn'}`,
      `Thời gian: ${summary.filters.time_label}`,
      `Nhóm thời gian: ${summary.dynamic_chart.meta.bucket_label}`,
      `Phép gộp: ${aggregationLabelMap[summary.dynamic_chart.meta.aggregation]}`,
      `Chỉ số: ${selectedMetricObjects.map((metric) => metric.display_name).join(', ') || 'Chưa chọn'}`,
    ].join(' | ');

    printWindow.document.open();
    printWindow.document.write(`
      <!doctype html>
      <html lang="vi">
        <head>
          <meta charset="utf-8" />
          <title>Bao cao nong trai</title>
          ${styles}
          <style>
            @page {
              size: A4 portrait;
              margin: 14mm;
            }

            body {
              background: #ffffff;
              color: #0f172a;
              font-family: Arial, sans-serif;
            }

            .print-shell {
              padding: 12px 16px 24px;
            }

            .print-head {
              margin-bottom: 20px;
              border-bottom: 1px solid #e2e8f0;
              padding-bottom: 12px;
            }

            .print-head h1 {
              margin: 0 0 8px;
              font-size: 26px;
            }

            .print-head p {
              margin: 4px 0;
              font-size: 13px;
              color: #475569;
            }

            .report-print-section {
              break-inside: avoid;
              page-break-inside: avoid;
            }

            .report-print-page-break {
              break-before: page;
              page-break-before: always;
            }

            svg {
              max-width: 100%;
              height: auto;
            }
          </style>
        </head>
        <body>
          <div class="print-shell">
            <div class="print-head">
              <h1>Báo cáo nông trại</h1>
              <p>${filterSummary}</p>
              <p>Xuất lúc: ${formatDateTime(summary.generated_at)}</p>
            </div>
            ${content.innerHTML}
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();

    window.setTimeout(() => {
      printWindow.focus();
      printWindow.print();
    }, 450);

    toast.success('Đã mở bản in nhiều trang để xuất PDF');
  };

  const renderDynamicChart = () => {
    if (!summary || summary.dynamic_chart.rows.length === 0 || selectedMetricObjects.length === 0) {
      return (
        <div className="flex h-80 items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50 text-center text-sm text-slate-500">
          Không có dữ liệu lịch sử phù hợp với bộ lọc hiện tại.
        </div>
      );
    }

    const sharedProps = {
      data: summary.dynamic_chart.rows,
      margin: { top: 8, right: 12, left: 0, bottom: 0 },
    };

    if (chartType === 'bar') {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart {...sharedProps}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis
              dataKey="time"
              minTickGap={24}
              interval="preserveStartEnd"
              tickFormatter={(value) => formatAxisLabel(String(value), summary.dynamic_chart.meta.bucket)}
            />
            <YAxis />
            <Tooltip labelFormatter={(value) => `Mốc thời gian: ${value}`} />
            <Legend />
            {selectedMetricObjects.map((metric) => (
              <Bar
                key={metric.data_key}
                dataKey={metric.data_key}
                name={`${metric.display_name}${metric.unit ? ` (${metric.unit})` : ''}`}
                fill={metric.color}
                radius={[6, 6, 0, 0]}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      );
    }

    if (chartType === 'area') {
      return (
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart {...sharedProps}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis
              dataKey="time"
              minTickGap={24}
              interval="preserveStartEnd"
              tickFormatter={(value) => formatAxisLabel(String(value), summary.dynamic_chart.meta.bucket)}
            />
            <YAxis />
            <Tooltip labelFormatter={(value) => `Mốc thời gian: ${value}`} />
            <Legend />
            {selectedMetricObjects.map((metric) => (
              <Area
                key={metric.data_key}
                type="monotone"
                dataKey={metric.data_key}
                name={`${metric.display_name}${metric.unit ? ` (${metric.unit})` : ''}`}
                stroke={metric.color}
                fill={metric.color}
                fillOpacity={0.2}
                strokeWidth={2}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      );
    }

    return (
      <ResponsiveContainer width="100%" height="100%">
        <LineChart {...sharedProps}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis
            dataKey="time"
            minTickGap={24}
            interval="preserveStartEnd"
            tickFormatter={(value) => formatAxisLabel(String(value), summary.dynamic_chart.meta.bucket)}
          />
          <YAxis />
          <Tooltip labelFormatter={(value) => `Mốc thời gian: ${value}`} />
          <Legend />
          {selectedMetricObjects.map((metric) => (
            <Line
              key={metric.data_key}
              type="monotone"
              dataKey={metric.data_key}
              name={`${metric.display_name}${metric.unit ? ` (${metric.unit})` : ''}`}
              stroke={metric.color}
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 5 }}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    );
  };

  if (loading || !summary) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <div ref={reportContentRef} className="space-y-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-2xl font-bold">Báo cáo & Phân tích</h2>
          <p className="mt-2 text-gray-600 dark:text-gray-400">
            Tạo báo cáo động theo khu vực, nhiều chỉ số sensor, kiểu biểu đồ, phép gộp dữ liệu và thời gian phân tích.
          </p>
        </div>
        <div className="text-sm text-slate-500">
          <div>Tạo báo cáo lúc: {formatDateTime(summary.generated_at)}</div>
          <div>Dữ liệu sensor mới nhất: {formatDateTime(summary.summary_cards.last_sensor_update)}</div>
        </div>
      </div>

      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-2">
            <Filter className="h-5 w-5" />
            <CardTitle>Bộ lọc báo cáo động</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-6">
            <div className="space-y-2">
              <label className="text-sm font-medium">Khu vực</label>
              <Select value={selectedZone} onValueChange={setSelectedZone}>
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả khu vực</SelectItem>
                  {summary.available_zones.map((zone) => (
                    <SelectItem key={zone.zone_id} value={zone.zone_id.toString()}>
                      {zone.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Mẫu báo cáo tổng hợp</label>
              <Select value={reportType} onValueChange={(value: ReportType) => setReportType(value)}>
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả</SelectItem>
                  <SelectItem value="daily">Hàng ngày</SelectItem>
                  <SelectItem value="weekly">Hàng tuần</SelectItem>
                  <SelectItem value="monthly">Hàng tháng</SelectItem>
                  <SelectItem value="custom">Tùy chỉnh</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Cảnh báo</label>
              <Select value={severityFilter} onValueChange={(value: SeverityFilter) => setSeverityFilter(value)}>
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                  <SelectItem value="warning">Warning</SelectItem>
                  <SelectItem value="info">Info</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Khoảng thời gian</label>
              <Select value={timeRange} onValueChange={(value: TimeRange) => setTimeRange(value)}>
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="24hours">24 giờ qua</SelectItem>
                  <SelectItem value="7days">7 ngày qua</SelectItem>
                  <SelectItem value="30days">30 ngày qua</SelectItem>
                  <SelectItem value="custom">Tùy chỉnh</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Phép gộp</label>
              <Select value={aggregation} onValueChange={(value: AggregationType) => setAggregation(value)}>
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="avg">Trung bình</SelectItem>
                  <SelectItem value="min">Thấp nhất</SelectItem>
                  <SelectItem value="max">Cao nhất</SelectItem>
                  <SelectItem value="sum">Tổng cộng</SelectItem>
                  <SelectItem value="latest">Giá trị cuối mỗi mốc</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">Nhóm thời gian</label>
              <Select value={bucket} onValueChange={(value: BucketType) => setBucket(value)}>
                <SelectTrigger className="h-10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Tự động</SelectItem>
                  <SelectItem value="30min">Mỗi 30 phút</SelectItem>
                  <SelectItem value="hour">Theo giờ</SelectItem>
                  <SelectItem value="6hour">Mỗi 6 giờ</SelectItem>
                  <SelectItem value="day">Theo ngày</SelectItem>
                  <SelectItem value="week">Theo tuần</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4 text-sm text-emerald-950">
            <p className="font-semibold">Logic lọc đang áp dụng</p>
            <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-4">
              <div>
                <span className="text-emerald-700">Phạm vi</span>
                <p>{selectedZone === 'all'
                  ? 'Tất cả khu vực'
                  : summary.filtered_zones[0]?.name || 'Khu vực đã chọn'}</p>
              </div>
              <div>
                <span className="text-emerald-700">Khoảng dữ liệu</span>
                <p>{summary.filters.time_label}</p>
              </div>
              <div>
                <span className="text-emerald-700">Cách tính</span>
                <p>{aggregationLabelMap[summary.dynamic_chart.meta.aggregation]} theo {summary.dynamic_chart.meta.bucket_label.toLowerCase()}</p>
              </div>
              <div>
                <span className="text-emerald-700">Độ phủ dữ liệu</span>
                <p>{summary.dynamic_chart.meta.filled_buckets}/{summary.dynamic_chart.meta.total_buckets} mốc có dữ liệu</p>
              </div>
            </div>
            <p className="mt-3 text-xs text-emerald-800/80">
              Nếu bạn muốn biểu đồ chi tiết hơn trong thời gian ngắn, hãy đổi "Nhóm thời gian" sang {bucketLabelMap['30min']} hoặc {bucketLabelMap.hour}.
            </p>
          </div>

          {timeRange === 'custom' ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <label className="text-sm font-medium">Từ ngày</label>
                <Input type="date" value={customStartDate} onChange={(event) => setCustomStartDate(event.target.value)} />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Đến ngày</label>
                <Input type="date" value={customEndDate} onChange={(event) => setCustomEndDate(event.target.value)} />
              </div>
            </div>
          ) : null}

          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="text-sm font-semibold">Chọn chỉ số hiển thị</p>
                <p className="text-xs text-slate-500">
                  Có thể chọn đồng thời nhiều số đo để so sánh trên cùng một biểu đồ.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" variant="outline" onClick={handleSelectDefaultMetrics}>
                  Mặc định thông minh
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={handleSelectAllMetrics}>
                  Chọn tất cả
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {summary.available_metrics.map((metric) => {
                const checked = selectedMetricIds.includes(metric.sensor_metric_id.toString());

                return (
                  <label
                    key={metric.sensor_metric_id}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition ${
                      checked ? 'border-emerald-400 bg-white shadow-sm' : 'border-slate-200 bg-white/60 hover:border-slate-300'
                    }`}
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => handleToggleMetric(metric.sensor_metric_id.toString())}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: metric.color }} />
                        <p className="truncate text-sm font-semibold">{metric.display_name}</p>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-2 text-xs text-slate-500">
                        {metric.metric_group ? (
                          <Badge variant="secondary">{metricGroupLabelMap[metric.metric_group] || metric.metric_group}</Badge>
                        ) : null}
                        {metric.unit ? <Badge variant="outline">{metric.unit}</Badge> : null}
                        {metric.device_type_name ? <Badge variant="outline">{metric.device_type_name}</Badge> : null}
                      </div>
                      <p className="mt-2 text-xs text-slate-500">
                        {metric.device_count} thiết bị • cập nhật cuối {formatDateTime(metric.last_recorded_at)}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-slate-200 p-4 md:flex-row md:items-center md:justify-between">
            <div className="space-y-1">
              <p className="text-sm font-semibold">Thiết lập biểu đồ</p>
              <p className="text-xs text-slate-500">
                {summary.dynamic_chart.meta.bucket_label} • phép gộp {aggregationLabelMap[summary.dynamic_chart.meta.aggregation]} • {selectedMetricObjects.length} chỉ số được chọn
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="min-w-[180px] space-y-2">
                <label className="text-sm font-medium">Kiểu biểu đồ</label>
                <Select value={chartType} onValueChange={(value: ChartType) => setChartType(value)}>
                  <SelectTrigger className="h-10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="line">Line chart</SelectItem>
                    <SelectItem value="bar">Bar chart</SelectItem>
                    <SelectItem value="area">Area chart</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-[220px] space-y-2">
                <label className="text-sm font-medium">Xuất báo cáo</label>
                <div className="flex gap-2">
                  <Button className="h-10 flex-1 gap-2" onClick={handleExportPDF}>
                    <Download className="h-4 w-4" />
                    PDF
                  </Button>
                  <Button variant="outline" className="h-10 flex-1 gap-2" onClick={handleExportCSV}>
                    <Download className="h-4 w-4" />
                    CSV
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="bg-gradient-to-br from-green-50 to-green-100 dark:from-green-900/20 dark:to-green-800/20">
          <CardContent className="p-6">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm text-gray-600 dark:text-gray-400">Mẫu báo cáo đang hiển thị</span>
              <FileText className="h-5 w-5 text-green-600" />
            </div>
            <p className="mb-2 text-3xl font-bold">{summary.summary_cards.report_count}</p>
            <div className="flex items-center gap-1 text-sm text-green-600">
              <TrendingUp className="h-4 w-4" />
              <span>{summary.filters.time_label}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-900/20 dark:to-blue-800/20">
          <CardContent className="p-6">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm text-gray-600 dark:text-gray-400">Thiết bị đang online</span>
              <Wifi className="h-5 w-5 text-blue-600" />
            </div>
            <p className="mb-2 text-3xl font-bold">{summary.summary_cards.online_devices}</p>
            <div className="flex items-center gap-1 text-sm text-blue-600">
              <TrendingUp className="h-4 w-4" />
              <span>/ {summary.summary_cards.total_devices} thiết bị</span>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-orange-50 to-orange-100 dark:from-orange-900/20 dark:to-orange-800/20">
          <CardContent className="p-6">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm text-gray-600 dark:text-gray-400">Cảnh báo trong kỳ</span>
              <ShieldAlert className="h-5 w-5 text-orange-600" />
            </div>
            <p className="mb-2 text-3xl font-bold">{summary.summary_cards.alert_count}</p>
            <div className="flex items-center gap-1 text-sm text-orange-600">
              <TrendingDown className="h-4 w-4" />
              <span>{severityFilter === 'all' ? 'Tất cả mức độ' : severityFilter}</span>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-gradient-to-br from-slate-50 to-slate-100 dark:from-slate-900/20 dark:to-slate-800/20">
          <CardContent className="p-6">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-sm text-gray-600 dark:text-gray-400">Realtime hiện tại</span>
              <MapPin className="h-5 w-5 text-slate-700" />
            </div>
            <p className="mb-2 text-3xl font-bold">{summary.summary_cards.realtime.temperature.toFixed(1)}°C</p>
            <div className="flex items-center gap-3 text-sm text-slate-600">
              <span>H {summary.summary_cards.realtime.humidity}%</span>
              <span>S {summary.summary_cards.realtime.soilMoisture}%</span>
              <span>L {summary.summary_cards.realtime.light}</span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-6">
          <CardTitle>Tổng quan hiệu suất theo khu vực</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
            {summary.zone_cards.map((zone) => (
              <Card key={zone.zone_id} className="overflow-hidden border-slate-200">
                <CardContent className="p-6">
                  <div className="mb-5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-lg font-semibold">{zone.name}</h3>
                      <p className="mt-1 text-sm text-slate-500">
                        {zone.plant_name || 'Chưa gán cây trồng'}
                      </p>
                    </div>
                    <Badge variant={zone.status === 'critical' ? 'destructive' : zone.status === 'warning' ? 'default' : 'secondary'}>
                      {zone.status === 'critical' ? 'Critical' : zone.status === 'warning' ? 'Warning' : 'Ổn định'}
                    </Badge>
                  </div>

                  <div className="space-y-3 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-slate-500">Diện tích</span>
                      <span className="font-medium">{zone.area_size || 'Chưa cập nhật'}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-slate-500">Thiết bị online</span>
                      <span className="font-medium">{zone.online_devices}/{zone.total_devices}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-slate-500">Sensor / Control</span>
                      <span className="font-medium">{zone.sensor_count} / {zone.control_count}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-slate-500">Cảnh báo trong kỳ</span>
                      <Badge variant={zone.alert_count > 0 ? 'destructive' : 'secondary'}>
                        {zone.alert_count}
                      </Badge>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="overflow-hidden border-slate-200">
        <CardHeader className="border-b bg-slate-50/70 pb-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <CardTitle>Biểu đồ động nhiều chỉ số</CardTitle>
              <p className="mt-1 text-sm text-slate-500">
                So sánh các metric đã chọn theo {summary.dynamic_chart.meta.bucket_label.toLowerCase()} với phép gộp {aggregationLabelMap[summary.dynamic_chart.meta.aggregation]}.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {selectedMetricObjects.map((metric) => (
                <Badge key={metric.sensor_metric_id} variant="outline" className="gap-2 bg-white">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: metric.color }} />
                  {metric.display_name}
                </Badge>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6 p-6">
          <div className="h-96">
            {renderDynamicChart()}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 text-sm text-slate-700">
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
              <p>
                Biểu đồ đang hiển thị <strong>{summary.dynamic_chart.meta.total_buckets}</strong> mốc thời gian từ{' '}
                <strong>{formatDateTime(summary.dynamic_chart.meta.range_start)}</strong> đến{' '}
                <strong>{formatDateTime(summary.dynamic_chart.meta.range_end)}</strong>.
              </p>
              <p>
                Có <strong>{summary.dynamic_chart.meta.filled_buckets}</strong> mốc có dữ liệu và{' '}
                <strong>{summary.dynamic_chart.meta.empty_buckets}</strong> mốc trống.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2 2xl:grid-cols-3">
            {selectedMetricObjects.map((metric) => {
              const stats = summary.dynamic_chart.stats[metric.data_key];

              return (
                <div key={metric.sensor_metric_id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: metric.color }} />
                        <p className="font-semibold">{metric.display_name}</p>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {metric.device_type_name || 'Sensor'} {metric.unit ? `• ${metric.unit}` : ''}
                      </p>
                    </div>
                    {metric.metric_group ? (
                      <Badge variant="secondary">
                        {metricGroupLabelMap[metric.metric_group] || metric.metric_group}
                      </Badge>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Trung bình</p>
                      <p className="mt-1 text-lg font-semibold">{formatNumber(stats?.average)}{stats?.unit}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Giá trị cuối</p>
                      <p className="mt-1 text-lg font-semibold">{formatNumber(stats?.last)}{stats?.unit}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Thấp nhất</p>
                      <p className="mt-1 text-lg font-semibold">{formatNumber(stats?.min)}{stats?.unit}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">Cao nhất</p>
                      <p className="mt-1 text-lg font-semibold">{formatNumber(stats?.max)}{stats?.unit}</p>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                    <span>{stats?.totalSamples || 0} mốc dữ liệu</span>
                    <span>{metric.device_count} thiết bị</span>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-6">
          <CardTitle>Danh sách báo cáo sinh từ backend</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b">
                  <th className="px-4 py-4 text-left font-medium">Tiêu đề</th>
                  <th className="px-4 py-4 text-left font-medium">Loại</th>
                  <th className="px-4 py-4 text-left font-medium">Mức độ</th>
                  <th className="px-4 py-4 text-left font-medium">Khoảng thời gian</th>
                  <th className="px-4 py-4 text-center font-medium">Cảnh báo</th>
                  <th className="px-4 py-4 text-center font-medium">Sự cố thiết bị</th>
                  <th className="px-4 py-4 text-left font-medium">Người tạo</th>
                  <th className="px-4 py-4 text-center font-medium">Xuất</th>
                </tr>
              </thead>
              <tbody>
                {summary.report_rows.map((report) => (
                  <tr key={report.id} className="border-b hover:bg-gray-50 dark:hover:bg-gray-800">
                    <td className="px-4 py-4 font-medium">{report.title}</td>
                    <td className="px-4 py-4">
                      <Badge variant="outline">{report.type}</Badge>
                    </td>
                    <td className="px-4 py-4">
                      <Badge variant={severityBadgeVariant[report.severity]}>
                        {report.severity === 'High' ? 'Cao' : report.severity === 'Medium' ? 'Trung bình' : 'Thấp'}
                      </Badge>
                    </td>
                    <td className="px-4 py-4 text-sm">{report.dateRange}</td>
                    <td className="px-4 py-4 text-center">{report.alertCount}</td>
                    <td className="px-4 py-4 text-center">{report.deviceIssues}</td>
                    <td className="px-4 py-4 text-sm">{report.generatedBy}</td>
                    <td className="px-4 py-4">
                      <div className="flex justify-center">
                        <Button size="sm" variant="outline" className="h-8 w-8 p-0" onClick={handleExportCSV}>
                          <Download className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {summary.report_rows.length === 0 ? (
            <div className="py-12 text-center text-gray-500">
              <FileText className="mx-auto mb-4 h-12 w-12 opacity-50" />
              <p>Không có dữ liệu báo cáo phù hợp với bộ lọc hiện tại</p>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
