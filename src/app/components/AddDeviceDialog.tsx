/**
 * AddDeviceDialog.tsx
 * Dialog component for adding a new device with detailed configuration
 * Hỗ trợ cấu hình: Basic info + Sensor Config (channels) hoặc Control Config
 */

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from './ui/tabs';
import { Card, CardContent } from './ui/card';
import { Badge } from './ui/badge';
import { toast } from 'sonner';

interface Zone {
  zone_id: number;
  name: string;
}

interface DeviceType {
  device_type_id: number;
  name: string;
  category: 'sensor' | 'control';
  code: string;
}

interface SensorMetric {
  sensor_metric_id: number;
  metric_key: string;
  display_name: string;
  unit: string;
}

interface DeviceCommand {
  device_type_command_id: number;
  command_key: string;
  display_name: string;
}

interface ChannelAssignment {
  channel_number: number;
  sensor_metric_id: number | null;
  adafruit_feed_key: string;
  adafruit_topic: string;
  is_active: boolean;
  metric_key?: string;
  display_name?: string;
}

interface AddDeviceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  zones: Zone[];
  deviceTypes: DeviceType[];
  onSuccess: () => void;
  token: string;
  preSelectedZoneId?: number;
}

const API_BASE_URL = 'http://localhost:5001/api';

const inferControlPreset = (deviceType?: DeviceType | null) => {
  const code = String(deviceType?.code || '').toLowerCase();
  const name = String(deviceType?.name || '').toLowerCase();

  if (code.includes('rgb') || name.includes('rgb')) {
    return {
      controlChannel: 'rgb',
      controlParams: {
        role: 'rgb',
        feed_key: 'color-rgb',
        value_type: 'hex_color',
        format: '#RRGGBB',
      },
    };
  }

  if (code.includes('lcd') || name.includes('lcd')) {
    return {
      controlChannel: 'lcd',
      controlParams: {
        role: 'lcd',
        feed_key: 'lcd-display',
        value_type: 'text',
        max_length: 255,
      },
    };
  }

  return null;
};

export function AddDeviceDialog({
  open,
  onOpenChange,
  zones,
  deviceTypes,
  onSuccess,
  token,
  preSelectedZoneId,
}: AddDeviceDialogProps) {
  const [step, setStep] = useState(1); // 1: Basic, 2: Config
  const [submitting, setSubmitting] = useState(false);

  // Basic info
  const [formZoneId, setFormZoneId] = useState<string>(preSelectedZoneId?.toString() || '');
  const [formDeviceTypeId, setFormDeviceTypeId] = useState('');
  const [formName, setFormName] = useState('');
  const [formSerialNumber, setFormSerialNumber] = useState('');

  // Sensor config
  const [readInterval, setReadInterval] = useState('30');
  const [sensorMetrics, setSensorMetrics] = useState<SensorMetric[]>([]);
  const [channelAssignments, setChannelAssignments] = useState<ChannelAssignment[]>([]);

  // Control config
  const [controlChannel, setControlChannel] = useState('1');
  const [controlParams, setControlParams] = useState('{}');
  const [deviceCommands, setDeviceCommands] = useState<DeviceCommand[]>([]);

  const selectedDeviceType = deviceTypes.find(dt => dt.device_type_id.toString() === formDeviceTypeId);
  const isControlType = selectedDeviceType?.category === 'control';
  const isSensorType = selectedDeviceType?.category === 'sensor';

  // ==================== Handlers ====================

  const handleDeviceTypeChange = async (typeId: string) => {
    setFormDeviceTypeId(typeId);
    setSensorMetrics([]);
    setDeviceCommands([]);
    setChannelAssignments([]);
    setControlChannel('1');
    setControlParams('{}');
    setReadInterval('30');

    if (!typeId) return;

    // Fetch metrics or commands for selected type
    try {
      if (typeId) {
        const selected = deviceTypes.find(dt => dt.device_type_id.toString() === typeId);
        const preset = inferControlPreset(selected);
        if (preset) {
          setControlChannel(preset.controlChannel);
          setControlParams(JSON.stringify(preset.controlParams, null, 2));
        }

        if (selected?.category === 'sensor') {
          // Preload channel slots immediately so the UI stays usable even if the API call fails.
          setChannelAssignments(
            Array.from({ length: 20 }, (_, i) => ({
              channel_number: i + 1,
              sensor_metric_id: null,
              adafruit_feed_key: '',
              adafruit_topic: '',
              is_active: true,
            }))
          );
          const res = await fetch(`${API_BASE_URL}/sensor-metrics?device_type_id=${typeId}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            const data = await res.json();
            setSensorMetrics(data);
          }
        } else if (selected?.category === 'control') {
          const res = await fetch(`${API_BASE_URL}/device-type-commands?device_type_id=${typeId}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            const data = await res.json();
            setDeviceCommands(data);
          }
        }
      }
    } catch (error) {
      console.error('Error fetching device config options:', error);
    }
  };

  const handleAssignChannel = (channelNumber: number, metricId: number | null) => {
    setChannelAssignments(prev => {
      const mapped = prev.map(ca =>
        ca.channel_number === channelNumber
          ? { ...ca, sensor_metric_id: metricId }
          : ca
      );

      if (!metricId) return mapped;

      return mapped.map(ca =>
        ca.channel_number !== channelNumber && ca.sensor_metric_id === metricId
          ? { ...ca, sensor_metric_id: null }
          : ca
      );
    });
  };

  const handleChannelMetaChange = (
    channelNumber: number,
    field: 'adafruit_feed_key' | 'adafruit_topic' | 'is_active',
    value: string | boolean
  ) => {
    setChannelAssignments(prev =>
      prev.map(ca =>
        ca.channel_number === channelNumber
          ? field === 'adafruit_feed_key'
            ? { ...ca, adafruit_feed_key: value as string }
            : field === 'adafruit_topic'
              ? { ...ca, adafruit_topic: value as string }
              : { ...ca, is_active: value as boolean }
          : ca
      )
    );
  };

  const handleContinue = () => {
    if (!formZoneId || !formDeviceTypeId || !formName) {
      toast.error('Vui lòng điền: Khu vực, Loại thiết bị, Tên thiết bị');
      return;
    }
    setStep(2);
  };

  const handleBack = () => {
    setStep(1);
  };

  const applyControlPreset = (presetKey: 'pump' | 'relay' | 'rgb' | 'lcd') => {
    const presets = {
      pump: {
        controlChannel: '1',
        controlParams: {
          role: 'pump',
          feed_key: 'button1',
          value_type: 'binary',
        },
      },
      relay: {
        controlChannel: '2',
        controlParams: {
          role: 'relay',
          feed_key: 'button2',
          value_type: 'binary',
        },
      },
      rgb: {
        controlChannel: 'rgb',
        controlParams: {
          role: 'rgb',
          feed_key: 'color-rgb',
          value_type: 'hex_color',
          format: '#RRGGBB',
        },
      },
      lcd: {
        controlChannel: 'lcd',
        controlParams: {
          role: 'lcd',
          feed_key: 'lcd-display',
          value_type: 'text',
          max_length: 255,
        },
      },
    };

    const preset = presets[presetKey];
    setControlChannel(preset.controlChannel);
    setControlParams(JSON.stringify(preset.controlParams, null, 2));
  };

  const handleAddDevice = async () => {
    if (!formZoneId || !formDeviceTypeId || !formName) {
      toast.error('Thiết bị chưa được cấu hình đầy đủ');
      return;
    }

    // Validate sensor config if sensor type
    if (isSensorType) {
      const hasAssignments = channelAssignments.some(ca => ca.sensor_metric_id !== null);
      if (!hasAssignments) {
        toast.error('Vui lòng ánh xạ ít nhất một channel cho sensor');
        return;
      }
    }

    try {
      setSubmitting(true);

      // 1. Create device
      const deviceRes = await fetch(`${API_BASE_URL}/devices`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
        body: JSON.stringify({
          zone_id: parseInt(formZoneId),
          device_type_id: parseInt(formDeviceTypeId),
          name: formName,
          serial_number: formSerialNumber || null,
        }),
      });

      if (!deviceRes.ok) {
        throw new Error('Failed to create device');
      }

      const deviceData = await deviceRes.json();
      const deviceId = deviceData.device_id;

      // 2. Configure sensor if needed
      if (isSensorType && deviceId) {
        // Update read interval
        if (readInterval && readInterval !== '30') {
          await fetch(`${API_BASE_URL}/device-config/devices/${deviceId}/sensor-config/read-interval`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ read_interval_sec: parseInt(readInterval) }),
          }).catch(e => console.error('Error updating read interval:', e));
        }

        // Create channel assignments
        for (const assignment of channelAssignments) {
          if (assignment.sensor_metric_id !== null) {
            await fetch(`${API_BASE_URL}/device-config/devices/${deviceId}/channel-assignments`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                channel_number: assignment.channel_number,
                sensor_metric_id: assignment.sensor_metric_id,
                adafruit_feed_key: assignment.adafruit_feed_key || null,
                adafruit_topic: assignment.adafruit_topic || null,
                is_active: assignment.is_active,
              }),
            }).catch(e => console.error('Error creating channel assignment:', e));
          }
        }
      }

      // 3. Configure control if needed
      if (isControlType && deviceId) {
        await fetch(`${API_BASE_URL}/device-config/devices/${deviceId}/control-config`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            control_channel: controlChannel,
            control_params: controlParams ? JSON.parse(controlParams) : {},
          }),
        }).catch(e => console.error('Error updating control config:', e));
      }

      toast.success('Thiết bị được thêm và cấu hình thành công!');
      resetForm();
      onOpenChange(false);
      onSuccess();
    } catch (error) {
      console.error('Error adding device:', error);
      toast.error(error instanceof Error ? error.message : 'Lỗi khi thêm thiết bị');
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setStep(1);
    setFormZoneId(preSelectedZoneId?.toString() || '');
    setFormDeviceTypeId('');
    setFormName('');
    setFormSerialNumber('');
    setReadInterval('30');
    setControlChannel('1');
    setControlParams('{}');
    setChannelAssignments([]);
    setSensorMetrics([]);
  };

  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      resetForm();
    }
    onOpenChange(newOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {step === 1 ? 'Thêm Thiết Bị Mới' : 'Cấu Hình Thiết Bị'}
          </DialogTitle>
          <DialogDescription>
            {step === 1
              ? 'Nhập thông tin cơ bản của thiết bị'
              : 'Cấu hình chi tiết theo loại thiết bị'}
          </DialogDescription>
        </DialogHeader>

        {step === 1 ? (
          // ==================== STEP 1: BASIC INFO ====================
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="zone">Khu vực *</Label>
                <Select value={formZoneId} onValueChange={setFormZoneId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn khu vực" />
                  </SelectTrigger>
                  <SelectContent>
                    {zones.map(zone => (
                      <SelectItem key={zone.zone_id} value={zone.zone_id.toString()}>
                        {zone.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="deviceType">Loại thiết bị *</Label>
                <Select value={formDeviceTypeId} onValueChange={handleDeviceTypeChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn loại thiết bị" />
                  </SelectTrigger>
                  <SelectContent>
                    {deviceTypes.map(type => (
                      <SelectItem key={type.device_type_id} value={type.device_type_id.toString()}>
                        {type.name} ({type.category})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="name">Tên thiết bị *</Label>
              <Input
                id="name"
                value={formName}
                onChange={e => setFormName(e.target.value)}
                placeholder="Ví dụ: OhStem V1 Khu A"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="serial">Serial Number</Label>
              <Input
                id="serial"
                value={formSerialNumber}
                onChange={e => setFormSerialNumber(e.target.value)}
                placeholder="Ví dụ: ADF-001"
              />
            </div>

            {selectedDeviceType && (
              <Card className="bg-blue-50 border-blue-200">
                <CardContent className="pt-4">
                  <p className="text-sm text-blue-900">
                    <strong>Loại:</strong> {selectedDeviceType.category === 'sensor' ? 'Cảm biến' : 'Điều khiển'}
                  </p>
                  {selectedDeviceType.category === 'sensor' && (
                    <p className="text-xs text-blue-700 mt-1">
                      {sensorMetrics.length} thông số sẽ được cấu hình tại bước tiếp theo
                    </p>
                  )}
                </CardContent>
              </Card>
            )}

            <div className="flex justify-end gap-2 pt-4">
              <Button variant="outline" onClick={() => handleOpenChange(false)}>
                Hủy
              </Button>
              <Button onClick={handleContinue} disabled={!formZoneId || !formDeviceTypeId || !formName}>
                Tiếp tục →
              </Button>
            </div>
          </div>
        ) : (
          // ==================== STEP 2: CONFIGURATION ====================
          <div className="space-y-4">
            {isSensorType ? (
              <Tabs defaultValue="channels" className="w-full">
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="channels">Cấu hình Channel</TabsTrigger>
                  <TabsTrigger value="interval">Chu kỳ đọc</TabsTrigger>
                </TabsList>

                {/* Channel Configuration */}
                <TabsContent value="channels" className="space-y-4">
                  <div className="bg-amber-50 p-3 rounded text-sm text-amber-900 border border-amber-200">
                    Đi theo thứ tự channel: mỗi dòng là một V1-V20, rồi mới chọn metric và feed Adafruit tương ứng.
                  </div>
                  <div className="bg-slate-50 p-3 rounded text-xs text-slate-700 border border-slate-200">
                    Debug nhanh: nếu để trống feed, backend sẽ tự gán `sensor1`, `sensor2`, ... theo channel.
                    Nếu muốn bám đúng dashboard đang chạy tốt, hãy nhập:
                    `sensor1` cho V1, `sensor2` cho V2, `sensor3` cho V3, `sensor4` cho V4.
                  </div>

                  <div className="space-y-3 max-h-[350px] overflow-y-auto">
                    {channelAssignments.length > 0 ? (
                      channelAssignments.map(assignment => (
                        <Card key={assignment.channel_number}>
                          <CardContent className="pt-4 space-y-4">
                            <div className="flex items-center justify-between">
                              <div>
                                <p className="font-semibold">Channel V{assignment.channel_number}</p>
                                <p className="text-xs text-gray-500">
                                  Gắn metric và feed cho đúng channel vật lý
                                </p>
                              </div>
                              <Badge variant={assignment.is_active ? 'default' : 'secondary'}>
                                {assignment.is_active ? 'Active' : 'Disabled'}
                              </Badge>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                              <div className="space-y-2">
                                <Label>Thông số đo</Label>
                                <Select
                                  value={assignment.sensor_metric_id?.toString() || 'none'}
                                  onValueChange={value =>
                                    handleAssignChannel(
                                      assignment.channel_number,
                                      value === 'none' ? null : parseInt(value, 10)
                                    )
                                  }
                                >
                                  <SelectTrigger>
                                    <SelectValue placeholder="Chọn metric" />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="none">Không ánh xạ</SelectItem>
                                    {sensorMetrics.map(metric => (
                                      <SelectItem key={metric.sensor_metric_id} value={metric.sensor_metric_id.toString()}>
                                        {metric.display_name} ({metric.unit})
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                                <p className="text-xs text-gray-500">Key: {assignment.sensor_metric_id ? sensorMetrics.find(m => m.sensor_metric_id === assignment.sensor_metric_id)?.metric_key || 'n/a' : 'n/a'}</p>
                              </div>

                              <div className="space-y-2">
                                <Label>Feed Adafruit</Label>
                                <Input
                                  value={assignment.adafruit_feed_key}
                                  onChange={e => handleChannelMetaChange(assignment.channel_number, 'adafruit_feed_key', e.target.value)}
                                  placeholder="humidity"
                                />
                                <p className="text-xs text-gray-500">
                                  Tên feed trên Adafruit IO. Có thể để trống nếu backend tự suy ra.
                                </p>
                              </div>
                            </div>

                            <div className="space-y-2">
                              <Label>Topic / ghi chú transport</Label>
                              <Input
                                value={assignment.adafruit_topic}
                                onChange={e => handleChannelMetaChange(assignment.channel_number, 'adafruit_topic', e.target.value)}
                                placeholder="farm/zone-a/sensor"
                              />
                            </div>
                          </CardContent>
                        </Card>
                      ))
                    ) : (
                      <p className="text-sm text-gray-500 p-4">Không có thông số đo lường nào</p>
                    )}
                  </div>
                </TabsContent>

                {/* Read Interval */}
                <TabsContent value="interval" className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="interval">Chu kỳ đọc dữ liệu (giây)</Label>
                    <Input
                      id="interval"
                      type="number"
                      min="1"
                      max="3600"
                      value={readInterval}
                      onChange={e => setReadInterval(e.target.value)}
                    />
                    <p className="text-xs text-gray-500">
                      Mặc định: 30 giây. Phạm vi: 1-3600 giây
                    </p>
                  </div>
                </TabsContent>
              </Tabs>
            ) : isControlType ? (
              // Control Configuration
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label>Preset cấu hình nhanh</Label>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" onClick={() => applyControlPreset('pump')}>
                      Pump
                    </Button>
                    <Button type="button" variant="outline" onClick={() => applyControlPreset('relay')}>
                      Relay
                    </Button>
                    <Button type="button" variant="outline" onClick={() => applyControlPreset('rgb')}>
                      RGB
                    </Button>
                    <Button type="button" variant="outline" onClick={() => applyControlPreset('lcd')}>
                      LCD
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="controlChannel">Channel Điều khiển</Label>
                  <Input
                    id="controlChannel"
                    value={controlChannel}
                    onChange={e => setControlChannel(e.target.value)}
                    placeholder="Ví dụ: 1"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="controlParams">Tham số JSON (Tùy chọn)</Label>
                  <textarea
                    id="controlParams"
                    value={controlParams}
                    onChange={e => setControlParams(e.target.value)}
                    className="w-full p-2 border rounded text-sm font-mono"
                    rows={4}
                    placeholder='{"key": "value"}'
                  />
                  <p className="text-xs text-gray-500">
                    Debug nhanh: với dashboard hiện tại, `pump` dùng `button1`, `relay` dùng `button2`,
                    `lcd` dùng `lcd-display`, `rgb` dùng `color-rgb`.
                  </p>
                </div>

                {deviceCommands.length > 0 && (
                  <div className="space-y-2">
                    <Label>Các lệnh có sẵn:</Label>
                    <div className="space-y-1">
                      {deviceCommands.map(cmd => (
                        <div key={cmd.device_type_command_id} className="text-xs p-2 bg-gray-100 rounded">
                          <strong>{cmd.display_name}</strong> ({cmd.command_key})
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            <div className="flex justify-between gap-2 pt-4">
              <Button variant="outline" onClick={handleBack}>
                ← Quay lại
              </Button>
              <Button onClick={handleAddDevice} disabled={submitting}>
                {submitting ? 'Đang thêm...' : 'Thêm Thiết Bị'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
