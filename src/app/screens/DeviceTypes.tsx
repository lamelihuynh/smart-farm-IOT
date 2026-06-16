import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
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
import { Plus, Edit, Trash2, Cpu, Loader2, Code, Pencil } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';

const API_BASE_URL = 'http://localhost:5001/api';

interface DeviceType {
  device_type_id: number;
  name: string;
  code: string;
  category: 'sensor' | 'control';
  protocol: string;
  description: string;
}

interface SensorMetricItem {
  sensor_metric_id: number;
  display_name: string;
  metric_key: string;
  unit?: string | null;
  min_value?: number | null;
  max_value?: number | null;
}

interface DeviceTypeCommandItem {
  device_type_command_id: number;
  command_key: string;
  display_name?: string | null;
  payload_on?: string | null;
  payload_off?: string | null;
  payload_template?: string | null;
}

type ConfigItem = SensorMetricItem | DeviceTypeCommandItem;

const isSensorMetricItem = (item: ConfigItem): item is SensorMetricItem =>
  'sensor_metric_id' in item;

const parseOptionalNumber = (value: string) => {
  if (!value.trim()) return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
};

export default function DeviceTypes() {
  const { user, token } = useAuth();
  const [deviceTypes, setDeviceTypes] = useState<DeviceType[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [isTypeDialogOpen, setIsTypeDialogOpen] = useState(false);
  const [isConfigDialogOpen, setIsConfigDialogOpen] = useState(false);

  const [selectedType, setSelectedType] = useState<DeviceType | null>(null);
  const [editingType, setEditingType] = useState<DeviceType | null>(null);
  const [editingSubItemId, setEditingSubItemId] = useState<number | null>(null);

  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formCategory, setFormCategory] = useState<'sensor' | 'control'>('sensor');
  const [formProtocol, setFormProtocol] = useState('MQTT');
  const [formDescription, setFormDescription] = useState('');

  const [subItems, setSubItems] = useState<ConfigItem[]>([]);
  const [newMetricName, setNewMetricName] = useState('');
  const [newMetricKey, setNewMetricKey] = useState('');
  const [newMetricUnit, setNewMetricUnit] = useState('');
  const [newMetricMin, setNewMetricMin] = useState('');
  const [newMetricMax, setNewMetricMax] = useState('');
  const [newCommandPayloadOn, setNewCommandPayloadOn] = useState('');
  const [newCommandPayloadOff, setNewCommandPayloadOff] = useState('');
  const [newCommandTemplate, setNewCommandTemplate] = useState('');

  useEffect(() => {
    fetchDeviceTypes();
  }, [token]);

  const fetchDeviceTypes = async () => {
    if (!token) return;

    try {
      setLoading(true);
      const res = await fetch(`${API_BASE_URL}/device-types`, {
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (!res.ok) throw new Error('Failed to load device types');
      setDeviceTypes(await res.json());
    } catch (error) {
      console.error(error);
      toast.error('Lỗi khi tải danh sách loại thiết bị');
    } finally {
      setLoading(false);
    }
  };

  const resetTypeForm = () => {
    setEditingType(null);
    setFormName('');
    setFormCode('');
    setFormCategory('sensor');
    setFormProtocol('MQTT');
    setFormDescription('');
  };

  const resetSubItemForm = () => {
    setEditingSubItemId(null);
    setNewMetricName('');
    setNewMetricKey('');
    setNewMetricUnit('');
    setNewMetricMin('');
    setNewMetricMax('');
    setNewCommandPayloadOn('');
    setNewCommandPayloadOff('');
    setNewCommandTemplate('');
  };

  const openAddDialog = () => {
    resetTypeForm();
    setIsTypeDialogOpen(true);
  };

  const openEditDialog = (type: DeviceType) => {
    setEditingType(type);
    setFormName(type.name || '');
    setFormCode(type.code || '');
    setFormCategory(type.category || 'sensor');
    setFormProtocol(type.protocol || 'MQTT');
    setFormDescription(type.description || '');
    setIsTypeDialogOpen(true);
  };

  const handleSaveDeviceType = async () => {
    if (!formName.trim() || !formCode.trim() || !formCategory) {
      toast.error('Vui lòng nhập Tên, Mã định danh và Loại thiết bị');
      return;
    }

    try {
      setSubmitting(true);

      const response = await fetch(
        editingType
          ? `${API_BASE_URL}/device-types/${editingType.device_type_id}`
          : `${API_BASE_URL}/device-types`,
        {
          method: editingType ? 'PUT' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          credentials: 'include',
          body: JSON.stringify({
            name: formName.trim(),
            code: formCode.trim(),
            category: formCategory,
            protocol: formProtocol.trim() || 'MQTT',
            description: formDescription.trim() || null,
          }),
        }
      );

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Không thể lưu loại thiết bị');
      }

      toast.success(editingType ? 'Đã cập nhật loại thiết bị' : 'Đã thêm loại thiết bị thành công');
      setIsTypeDialogOpen(false);
      resetTypeForm();
      await fetchDeviceTypes();
    } catch (error: any) {
      toast.error(error.message || 'Không thể lưu loại thiết bị');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteDeviceType = async (id: number) => {
    if (!window.confirm('Bạn có chắc chắn muốn xóa loại thiết bị này?')) return;

    try {
      setSubmitting(true);
      const res = await fetch(`${API_BASE_URL}/device-types/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Failed to delete');
      }

      toast.success('Xóa loại thiết bị thành công');
      await fetchDeviceTypes();
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const openConfigDialog = async (type: DeviceType) => {
    setSelectedType(type);
    resetSubItemForm();
    setIsConfigDialogOpen(true);
    await loadSubItems(type);
  };

  const loadSubItems = async (type: DeviceType) => {
    try {
      const url =
        type.category === 'sensor'
          ? `${API_BASE_URL}/sensor-metrics?device_type_id=${type.device_type_id}`
          : `${API_BASE_URL}/device-type-commands?device_type_id=${type.device_type_id}`;

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (!res.ok) throw new Error('Không tải được cấu hình');
      setSubItems(await res.json());
    } catch (error) {
      console.error(error);
      toast.error('Lỗi tải cấu hình');
    }
  };

  const openEditSubItem = (item: ConfigItem) => {
    resetSubItemForm();

    if (isSensorMetricItem(item)) {
      setEditingSubItemId(item.sensor_metric_id);
      setNewMetricName(item.display_name || '');
      setNewMetricKey(item.metric_key || '');
      setNewMetricUnit(item.unit || '');
      setNewMetricMin(item.min_value !== null && item.min_value !== undefined ? String(item.min_value) : '');
      setNewMetricMax(item.max_value !== null && item.max_value !== undefined ? String(item.max_value) : '');
      return;
    }

    setEditingSubItemId(item.device_type_command_id);
    setNewMetricName(item.display_name || '');
    setNewMetricKey(item.command_key || '');
    setNewCommandPayloadOn(item.payload_on || '');
    setNewCommandPayloadOff(item.payload_off || '');
    setNewCommandTemplate(item.payload_template || '');
  };

  const handleSaveSubItem = async () => {
    if (!selectedType) return;
    if (!newMetricName.trim() || !newMetricKey.trim()) {
      toast.error('Vui lòng nhập tên và mã định danh hợp lệ');
      return;
    }

    try {
      setSubmitting(true);

      if (selectedType.category === 'sensor') {
        const url = editingSubItemId
          ? `${API_BASE_URL}/sensor-metrics/${editingSubItemId}`
          : `${API_BASE_URL}/sensor-metrics`;
        const method = editingSubItemId ? 'PUT' : 'POST';

        const res = await fetch(url, {
          method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          credentials: 'include',
          body: JSON.stringify({
            ...(editingSubItemId ? {} : { device_type_id: selectedType.device_type_id }),
            display_name: newMetricName.trim(),
            metric_key: newMetricKey.trim(),
            unit: newMetricUnit.trim() || null,
            min_value: parseOptionalNumber(newMetricMin),
            max_value: parseOptionalNumber(newMetricMax),
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Không thể lưu thông số');
        }
      } else {
        const url = editingSubItemId
          ? `${API_BASE_URL}/device-type-commands/${editingSubItemId}`
          : `${API_BASE_URL}/device-type-commands`;
        const method = editingSubItemId ? 'PUT' : 'POST';

        const res = await fetch(url, {
          method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          credentials: 'include',
          body: JSON.stringify({
            ...(editingSubItemId ? {} : { device_type_id: selectedType.device_type_id }),
            display_name: newMetricName.trim(),
            command_key: newMetricKey.trim(),
            payload_on: newCommandPayloadOn.trim() || null,
            payload_off: newCommandPayloadOff.trim() || null,
            payload_template: newCommandTemplate.trim() || null,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Không thể lưu lệnh');
        }
      }

      toast.success(editingSubItemId ? 'Đã cập nhật cấu hình' : 'Đã thêm cấu hình');
      resetSubItemForm();
      await loadSubItems(selectedType);
    } catch (error: any) {
      toast.error(error.message || 'Không thể lưu cấu hình');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteSubItem = async (id: number) => {
    if (!selectedType || !window.confirm('Xóa cấu hình này?')) return;

    try {
      setSubmitting(true);
      const url =
        selectedType.category === 'sensor'
          ? `${API_BASE_URL}/sensor-metrics/${id}`
          : `${API_BASE_URL}/device-type-commands/${id}`;

      const res = await fetch(url, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Xóa thất bại');
      }

      if (editingSubItemId === id) {
        resetSubItemForm();
      }

      await loadSubItems(selectedType);
      toast.success('Đã xóa thành công');
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center p-8">
        <Loader2 className="h-8 w-8 animate-spin text-green-500" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">Loại thiết bị</h2>
          <p className="text-gray-600">Quản lý kho các loại cảm biến và điều khiển</p>
        </div>
        {user?.user_type === 'admin' && (
          <Button onClick={openAddDialog} className="gap-2">
            <Plus className="h-4 w-4" />
            Thêm loại mới
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {deviceTypes.map((type) => (
          <Card key={type.device_type_id} className="relative overflow-hidden">
            <CardHeader className="border-b bg-gray-50/50 pb-3">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className={`rounded-lg p-2 ${type.category === 'sensor' ? 'bg-blue-100 text-blue-600' : 'bg-orange-100 text-orange-600'}`}>
                    <Cpu className="h-5 w-5" />
                  </div>
                  <div>
                    <CardTitle className="text-base">{type.name}</CardTitle>
                    <p className="text-xs capitalize text-gray-500">{type.category}</p>
                  </div>
                </div>
                <Badge variant="outline">{type.code}</Badge>
              </div>
            </CardHeader>

            <CardContent className="space-y-4 pt-4">
              <p className="line-clamp-2 text-sm text-gray-600">{type.description || 'Chưa có mô tả'}</p>

              <div className="flex items-center justify-between rounded bg-gray-50 p-2 text-sm">
                <span className="text-gray-500">Giao thức:</span>
                <span className="font-semibold">{type.protocol}</span>
              </div>

              {user?.user_type === 'admin' && (
                <div className="grid grid-cols-3 gap-2 pt-2">
                  <Button variant="outline" size="sm" className="gap-1" onClick={() => openEditDialog(type)}>
                    <Pencil className="h-3 w-3" />
                    Sửa
                  </Button>
                  <Button variant="secondary" size="sm" className="gap-1" onClick={() => openConfigDialog(type)}>
                    <Code className="h-3 w-3" />
                    Cấu hình
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => handleDeleteDeviceType(type.device_type_id)}>
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog
        open={isTypeDialogOpen}
        onOpenChange={(open) => {
          setIsTypeDialogOpen(open);
          if (!open) resetTypeForm();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingType ? 'Chỉnh sửa loại thiết bị' : 'Thêm Loại Thiết Bị Mới'}</DialogTitle>
            <DialogDescription>
              {editingType
                ? 'Cập nhật tên, mã, giao thức và mô tả của loại thiết bị.'
                : 'Đây là khuôn mẫu để khởi tạo thiết bị vào các khu vực thực tế.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Tên loại thiết bị</Label>
              <Input
                placeholder="VD: Cảm biến độ ẩm đất NPK"
                value={formName}
                onChange={(event) => setFormName(event.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Mã (Code)</Label>
                <Input
                  placeholder="VD: SOIL_NPK"
                  value={formCode}
                  onChange={(event) => setFormCode(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Giao thức kết nối</Label>
                <Input
                  placeholder="VD: MQTT, HTTP..."
                  value={formProtocol}
                  onChange={(event) => setFormProtocol(event.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Danh mục phân loại</Label>
              <Select value={formCategory} onValueChange={(value: 'sensor' | 'control') => setFormCategory(value)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="sensor">Thiết bị đo lường (Cảm biến)</SelectItem>
                  <SelectItem value="control">Thiết bị điều khiển (Máy bơm, Relay...)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Mô tả</Label>
              <Textarea
                placeholder="Giải thích loại thiết bị này dùng cho gì, hỗ trợ metric/command nào..."
                value={formDescription}
                onChange={(event) => setFormDescription(event.target.value)}
                rows={3}
              />
            </div>

            <Button className="w-full" onClick={handleSaveDeviceType} disabled={submitting}>
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {editingType ? 'Lưu cập nhật' : 'Lưu Loại Thiết Bị'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={isConfigDialogOpen}
        onOpenChange={(open) => {
          setIsConfigDialogOpen(open);
          if (!open) {
            resetSubItemForm();
            setSelectedType(null);
            setSubItems([]);
          }
        }}
      >
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Cấu hình: {selectedType?.name}</DialogTitle>
            <DialogDescription>
              {selectedType?.category === 'sensor'
                ? 'Thêm hoặc chỉnh sửa các đặc tính vật lý mà loại cảm biến này có thể gửi lên.'
                : 'Thêm hoặc chỉnh sửa các lệnh điều khiển như BẬT, TẮT, set giá trị, set màu.'}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-2 max-h-[70vh] space-y-4 overflow-y-auto pr-2">
            {subItems.length > 0 ? (
              <div className="space-y-2">
                {subItems.map((item) => (
                  <div
                    key={isSensorMetricItem(item) ? item.sensor_metric_id : item.device_type_command_id}
                    className="rounded-lg border bg-gray-50 p-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-sm">{item.display_name || 'Chưa đặt tên'}</p>
                        <p className="mt-0.5 text-xs font-mono text-gray-500">
                          {isSensorMetricItem(item) ? item.metric_key : item.command_key}
                          {isSensorMetricItem(item) && item.unit ? ` (${item.unit})` : ''}
                        </p>
                        {isSensorMetricItem(item) ? (
                          <p className="mt-1 text-xs text-gray-500">
                            Min: {item.min_value ?? '--'} · Max: {item.max_value ?? '--'}
                          </p>
                        ) : (
                          <p className="mt-1 text-xs text-gray-500">
                            On: {item.payload_on || '--'} · Off: {item.payload_off || '--'}
                            {item.payload_template ? ` · Template: ${item.payload_template}` : ''}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-slate-600 hover:text-slate-900"
                          onClick={() => openEditSubItem(item)}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-red-500 hover:text-red-700"
                          onClick={() => handleDeleteSubItem(isSensorMetricItem(item) ? item.sensor_metric_id : item.device_type_command_id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed bg-gray-50 p-4 text-center text-sm text-gray-500">
                Chưa có thông số hay lệnh nào được đăng ký
              </div>
            )}

            <div className="border-t pt-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h4 className="text-sm font-semibold">
                  {editingSubItemId
                    ? selectedType?.category === 'sensor'
                      ? 'Chỉnh sửa thông số'
                      : 'Chỉnh sửa lệnh'
                    : selectedType?.category === 'sensor'
                      ? 'Thêm thông số mới'
                      : 'Thêm lệnh mới'}
                </h4>

                {editingSubItemId ? (
                  <Button type="button" variant="outline" size="sm" onClick={resetSubItemForm}>
                    Hủy sửa
                  </Button>
                ) : null}
              </div>

              {selectedType?.category === 'sensor' ? (
                <div className="mb-3 grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <Label>Tên hiển thị</Label>
                    <Input
                      placeholder="VD: Nhiệt độ"
                      value={newMetricName}
                      onChange={(event) => setNewMetricName(event.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Mã định danh (Key API)</Label>
                    <Input
                      placeholder="VD: temp"
                      value={newMetricKey}
                      onChange={(event) => setNewMetricKey(event.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Đơn vị đo</Label>
                    <Input
                      placeholder="VD: °C, %, Lux"
                      value={newMetricUnit}
                      onChange={(event) => setNewMetricUnit(event.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Ngưỡng hợp lệ tham khảo</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        placeholder="Min"
                        value={newMetricMin}
                        onChange={(event) => setNewMetricMin(event.target.value)}
                      />
                      <span>-</span>
                      <Input
                        type="number"
                        placeholder="Max"
                        value={newMetricMax}
                        onChange={(event) => setNewMetricMax(event.target.value)}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mb-3 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-2">
                      <Label>Tên lệnh</Label>
                      <Input
                        placeholder="VD: Bật Máy Bơm"
                        value={newMetricName}
                        onChange={(event) => setNewMetricName(event.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Mã định danh (Key API)</Label>
                      <Input
                        placeholder="VD: pump_on"
                        value={newMetricKey}
                        onChange={(event) => setNewMetricKey(event.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    <div className="space-y-2">
                      <Label>Payload On</Label>
                      <Input
                        placeholder="VD: 1"
                        value={newCommandPayloadOn}
                        onChange={(event) => setNewCommandPayloadOn(event.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Payload Off</Label>
                      <Input
                        placeholder="VD: 0"
                        value={newCommandPayloadOff}
                        onChange={(event) => setNewCommandPayloadOff(event.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Payload Template</Label>
                      <Input
                        placeholder='VD: {"value":"{{value}}"}'
                        value={newCommandTemplate}
                        onChange={(event) => setNewCommandTemplate(event.target.value)}
                      />
                    </div>
                  </div>

                  <p className="text-xs text-gray-500">
                    Dùng `Payload On/Off` cho lệnh bật tắt. Dùng `Payload Template` cho lệnh set giá trị như độ sáng LED hoặc màu RGB.
                  </p>
                </div>
              )}

              <Button className="w-full" onClick={handleSaveSubItem} disabled={submitting}>
                {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                {editingSubItemId ? 'Lưu cập nhật cấu hình' : 'Thêm vào cấu hình'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
