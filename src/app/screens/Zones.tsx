import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog';
import {
  Plus,
  Edit,
  MapPin,
  Loader2,
  Sprout,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import { useFarmData } from '../contexts/FarmDataContext';
import { TooltipProvider } from '../components/ui/tooltip';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { useNavigate } from 'react-router';
import { syncDevicesWithAdafruit } from '../lib/deviceRealtime';
import {
  buildPlantMetricSuggestions,
  formatMetricSuggestionRange,
  toNullableNumber,
} from '../lib/plantMetricPreferences';
import Devices from './Devices';
import Scheduling from './Scheduling';
import Thresholds from './Thresholds';
import FarmAlerts from './FarmAlerts';

const API_BASE_URL = 'http://localhost:5001/api';

type ZoneStatus = 'Active' | 'Warning' | 'Inactive';

interface PlantType {
  plant_type_id: number;
  plant_name: string;
  description?: string | null;
  min_temp?: number | null;
  max_temp?: number | null;
  min_humidity?: number | null;
  max_humidity?: number | null;
  min_soil?: number | null;
  max_soil?: number | null;
  min_light?: number | null;
  max_light?: number | null;
}

interface ApiZone {
  zone_id: number;
  name: string;
  plant_type_id: number | null;
  area_size?: number | string | null;
  description?: string | null;
  plant_name?: string | null;
  min_temp?: number | null;
  max_temp?: number | null;
  min_humid?: number | null;
  max_humid?: number | null;
  min_soil?: number | null;
  max_soil?: number | null;
  min_light?: number | null;
  max_light?: number | null;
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
  adafruit_topic?: string | null;
}

interface ChannelAssignment {
  assignment_id?: number;
  sensor_metric_id?: number;
  channel_number?: number | string;
  adafruit_feed_key?: string | null;
  adafruit_topic?: string | null;
  is_active?: boolean;
  metric_key?: string;
  display_name?: string;
  unit?: string;
}

interface ApiDevice {
  device_id: number;
  zone_id: number;
  name: string;
  connection_status?: string | null;
  device_category?: 'sensor' | 'control';
  channel_assignments?: ChannelAssignment[];
  latest_values?: LatestValue[];
}

interface ApiAlert {
  alert_id: number;
  zone_id: number;
  status?: string;
  alert_level?: 'info' | 'warning' | 'critical';
}

type ZoneCard = {
  id: string;
  zoneId: number;
  name: string;
  area: string;
  cropType: string;
  plantTypeId: number | null;
  status: ZoneStatus;
  deviceCount: number;
  onlineDeviceCount: number;
  temperature: number | null;
  humidity: number | null;
  soilMoisture: number | null;
  light: number | null;
  plantCount: number;
  plantTypes: string[];
  description?: string;
  activeAlertCount: number;
  criticalAlertCount: number;
  targetMetrics: {
    temperature: { min: number; max: number };
    humidity: { min: number; max: number };
    soilMoisture: { min: number; max: number };
    light: { min: number; max: number };
  };
};

const defaultMetricTargets = {
  temperature: { min: 18, max: 28 },
  humidity: { min: 60, max: 80 },
  soilMoisture: { min: 40, max: 70 },
  light: { min: 500, max: 1000 },
};

const getPlantTypeName = (plant: Record<string, unknown>) =>
  String(plant.plant_name ?? plant.name ?? '').trim();

const normalizePlantType = (plant: Record<string, unknown>): PlantType => ({
  plant_type_id: Number(plant.plant_type_id),
  plant_name: getPlantTypeName(plant),
  description: typeof plant.description === 'string' ? plant.description : null,
  min_temp: plant.min_temp !== undefined && plant.min_temp !== null ? Number(plant.min_temp) : null,
  max_temp: plant.max_temp !== undefined && plant.max_temp !== null ? Number(plant.max_temp) : null,
  min_humidity: plant.min_humidity !== undefined && plant.min_humidity !== null ? Number(plant.min_humidity) : null,
  max_humidity: plant.max_humidity !== undefined && plant.max_humidity !== null ? Number(plant.max_humidity) : null,
  min_soil: plant.min_soil !== undefined && plant.min_soil !== null ? Number(plant.min_soil) : null,
  max_soil: plant.max_soil !== undefined && plant.max_soil !== null ? Number(plant.max_soil) : null,
  min_light: plant.min_light !== undefined && plant.min_light !== null ? Number(plant.min_light) : null,
  max_light: plant.max_light !== undefined && plant.max_light !== null ? Number(plant.max_light) : null,
});

const normalizeStatus = (status?: string | null) => String(status || '').trim().toLowerCase();

const isOnline = (status?: string | null) => {
  const normalized = normalizeStatus(status);
  return normalized === 'online' || normalized === 'active' || normalized === 'connected';
};

const formatArea = (value?: number | string | null) => {
  if (value === undefined || value === null || value === '') {
    return '0 ha';
  }

  const numeric = Number(value);
  if (Number.isFinite(numeric)) {
    return `${numeric} ha`;
  }

  return String(value);
};

const detectMetricBucket = (latest: LatestValue): keyof typeof defaultMetricTargets | null => {
  const metricKey = String(latest.metric_key || '').toLowerCase();
  const displayName = String(latest.display_name || '').toLowerCase();

  if (metricKey.includes('temp') || displayName.includes('nhiệt') || displayName.includes('temp')) {
    return 'temperature';
  }

  if (
    metricKey.includes('soil') ||
    displayName.includes('đất') ||
    displayName.includes('dat')
  ) {
    return 'soilMoisture';
  }

  if (
    metricKey.includes('humid') ||
    displayName.includes('độ ẩm') ||
    displayName.includes('do am')
  ) {
    return 'humidity';
  }

  if (
    metricKey.includes('light') ||
    metricKey.includes('lux') ||
    displayName.includes('ánh sáng') ||
    displayName.includes('anh sang') ||
    displayName.includes('light')
  ) {
    return 'light';
  }

  return null;
};

const average = (values: number[]) => {
  if (!values.length) return null;
  return Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1));
};

const buildZoneCard = (zone: ApiZone, devices: ApiDevice[], zoneAlerts: ApiAlert[]): ZoneCard => {
  const sensorValues: Record<keyof typeof defaultMetricTargets, number[]> = {
    temperature: [],
    humidity: [],
    soilMoisture: [],
    light: [],
  };

  devices.forEach((device) => {
    (device.latest_values || []).forEach((latest) => {
      const bucket = detectMetricBucket(latest);
      const numeric = Number(latest.latest_value);
      if (bucket && Number.isFinite(numeric)) {
        sensorValues[bucket].push(numeric);
      }
    });
  });

  const onlineDeviceCount = devices.filter((device) => isOnline(device.connection_status)).length;
  const unresolvedAlerts = zoneAlerts.filter((alert) => alert.status !== 'resolved');
  const criticalAlertCount = unresolvedAlerts.filter((alert) => alert.alert_level === 'critical').length;
  const activeAlertCount = unresolvedAlerts.length;

  let status: ZoneStatus = 'Active';
  if (activeAlertCount > 0) {
    status = 'Warning';
  } else if (devices.length === 0 || onlineDeviceCount === 0) {
    status = 'Inactive';
  }

  return {
    id: String(zone.zone_id),
    zoneId: zone.zone_id,
    name: zone.name,
    area: formatArea(zone.area_size),
    cropType: zone.plant_name || 'Chưa xác định',
    plantTypeId: zone.plant_type_id ?? null,
    status,
    deviceCount: devices.length,
    onlineDeviceCount,
    temperature: average(sensorValues.temperature),
    humidity: average(sensorValues.humidity),
    soilMoisture: average(sensorValues.soilMoisture),
    light: average(sensorValues.light),
    plantCount: 0,
    plantTypes: zone.plant_name ? [zone.plant_name] : [],
    description: zone.description || '',
    activeAlertCount,
    criticalAlertCount,
    targetMetrics: {
      temperature: {
        min: Number(zone.min_temp ?? defaultMetricTargets.temperature.min),
        max: Number(zone.max_temp ?? defaultMetricTargets.temperature.max),
      },
      humidity: {
        min: Number(zone.min_humid ?? defaultMetricTargets.humidity.min),
        max: Number(zone.max_humid ?? defaultMetricTargets.humidity.max),
      },
      soilMoisture: {
        min: Number(zone.min_soil ?? defaultMetricTargets.soilMoisture.min),
        max: Number(zone.max_soil ?? defaultMetricTargets.soilMoisture.max),
      },
      light: {
        min: Number(zone.min_light ?? defaultMetricTargets.light.min),
        max: Number(zone.max_light ?? defaultMetricTargets.light.max),
      },
    },
  };
};

const plantTypeTargets = (plant: PlantType | undefined) => ({
  temperature: {
    min: plant ? toNullableNumber(plant.min_temp) : defaultMetricTargets.temperature.min,
    max: plant ? toNullableNumber(plant.max_temp) : defaultMetricTargets.temperature.max,
  },
  humidity: {
    min: plant ? toNullableNumber(plant.min_humidity) : defaultMetricTargets.humidity.min,
    max: plant ? toNullableNumber(plant.max_humidity) : defaultMetricTargets.humidity.max,
  },
  soilMoisture: {
    min: plant ? toNullableNumber(plant.min_soil) : defaultMetricTargets.soilMoisture.min,
    max: plant ? toNullableNumber(plant.max_soil) : defaultMetricTargets.soilMoisture.max,
  },
  light: {
    min: plant ? toNullableNumber(plant.min_light) : defaultMetricTargets.light.min,
    max: plant ? toNullableNumber(plant.max_light) : defaultMetricTargets.light.max,
  },
});

export default function Zones() {
  const { user, token } = useAuth();
  const { setZones: setZonesList } = useFarmData();
  const navigate = useNavigate();

  const [zones, setZones] = useState<ApiZone[]>([]);
  const [plantTypesList, setPlantTypesList] = useState<PlantType[]>([]);
  const [devices, setDevices] = useState<ApiDevice[]>([]);
  const [alerts, setAlerts] = useState<ApiAlert[]>([]);
  const [selectedZoneId, setSelectedZoneId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [isSubmittingZone, setIsSubmittingZone] = useState(false);
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);
  const [isSubmittingPlantType, setIsSubmittingPlantType] = useState(false);

  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isAddPlantTypeDialogOpen, setIsAddPlantTypeDialogOpen] = useState(false);

  const [newName, setNewName] = useState('');
  const [newArea, setNewArea] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [selectedPlantTypeId, setSelectedPlantTypeId] = useState<string>('');
  const [newCustomCrop, setNewCustomCrop] = useState('');
  const [newTempMin, setNewTempMin] = useState('18');
  const [newTempMax, setNewTempMax] = useState('28');
  const [newHumidMin, setNewHumidMin] = useState('60');
  const [newHumidMax, setNewHumidMax] = useState('80');
  const [newLightMin, setNewLightMin] = useState('500');
  const [newLightMax, setNewLightMax] = useState('1000');
  const [newSoilMin, setNewSoilMin] = useState('40');
  const [newSoilMax, setNewSoilMax] = useState('70');

  const [editZoneId, setEditZoneId] = useState('');
  const [editName, setEditName] = useState('');
  const [editArea, setEditArea] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editPlantTypeId, setEditPlantTypeId] = useState('');
  const [editTempMin, setEditTempMin] = useState('18');
  const [editTempMax, setEditTempMax] = useState('28');
  const [editHumidMin, setEditHumidMin] = useState('60');
  const [editHumidMax, setEditHumidMax] = useState('80');
  const [editLightMin, setEditLightMin] = useState('500');
  const [editLightMax, setEditLightMax] = useState('1000');
  const [editSoilMin, setEditSoilMin] = useState('40');
  const [editSoilMax, setEditSoilMax] = useState('70');

  const addPlantMetricSuggestions = useMemo(
    () =>
      buildPlantMetricSuggestions({
        min_temp: newTempMin,
        max_temp: newTempMax,
        min_humidity: newHumidMin,
        max_humidity: newHumidMax,
        min_soil: newSoilMin,
        max_soil: newSoilMax,
        min_light: newLightMin,
        max_light: newLightMax,
      }),
    [newHumidMax, newHumidMin, newLightMax, newLightMin, newSoilMax, newSoilMin, newTempMax, newTempMin]
  );

  const editPlantMetricSuggestions = useMemo(
    () =>
      buildPlantMetricSuggestions({
        min_temp: editTempMin,
        max_temp: editTempMax,
        min_humidity: editHumidMin,
        max_humidity: editHumidMax,
        min_soil: editSoilMin,
        max_soil: editSoilMax,
        min_light: editLightMin,
        max_light: editLightMax,
      }),
    [editHumidMax, editHumidMin, editLightMax, editLightMin, editSoilMax, editSoilMin, editTempMax, editTempMin]
  );

  const loadReferenceData = async (showLoader = true) => {
    if (!token) return;

    try {
      if (showLoader) {
        setLoading(true);
      }

      const [zonesResponse, plantTypesResponse, devicesResponse, alertsResponse] = await Promise.all([
        fetch(`${API_BASE_URL}/zones`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
        fetch(`${API_BASE_URL}/plant-types`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
        fetch(`${API_BASE_URL}/devices`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
        fetch(`${API_BASE_URL}/alerts?limit=200`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        }),
      ]);

      if (!zonesResponse.ok || !plantTypesResponse.ok || !devicesResponse.ok || !alertsResponse.ok) {
        throw new Error('Không tải được dữ liệu khu vực');
      }

      const [zonesData, plantTypesData, devicesData, alertsData] = await Promise.all([
        zonesResponse.json(),
        plantTypesResponse.json(),
        devicesResponse.json(),
        alertsResponse.json(),
      ]);

      const normalizedPlantTypes = (Array.isArray(plantTypesData) ? plantTypesData : [])
        .map((item) => normalizePlantType(item))
        .sort((a, b) => a.plant_name.localeCompare(b.plant_name, 'vi'));
      const liveDevices = await syncDevicesWithAdafruit(Array.isArray(devicesData) ? devicesData : []);

      setZones(Array.isArray(zonesData) ? zonesData : []);
      setPlantTypesList(normalizedPlantTypes);
      setDevices(liveDevices);
      setAlerts(Array.isArray(alertsData) ? alertsData : []);
    } catch (error) {
      console.error('Load zones error:', error);
      if (showLoader) {
        toast.error('Không tải được dữ liệu khu vực');
      }
    } finally {
      if (showLoader) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }

    loadReferenceData();
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;

    const intervalId = window.setInterval(() => {
      loadReferenceData(false);
    }, 8000);

    return () => window.clearInterval(intervalId);
  }, [token]);

  const zoneCards = useMemo(() => {
    const mapped = zones.map((zone) => {
      const zoneDevices = devices.filter((device) => Number(device.zone_id) === Number(zone.zone_id));
      const zoneAlerts = alerts.filter((alert) => Number(alert.zone_id) === Number(zone.zone_id));
      return buildZoneCard(zone, zoneDevices, zoneAlerts);
    });

    return mapped;
  }, [zones, devices, alerts]);

  useEffect(() => {
    setZonesList(zoneCards);
  }, [zoneCards, setZonesList]);

  const visibleZones = zoneCards;

  useEffect(() => {
    if (!visibleZones.length) {
      if (selectedZoneId) setSelectedZoneId('');
      return;
    }

    if (!selectedZoneId || !visibleZones.some((zone) => zone.id === selectedZoneId)) {
      setSelectedZoneId(visibleZones[0].id);
    }
  }, [visibleZones, selectedZoneId]);

  const selectedZone = useMemo(
    () => visibleZones.find((zone) => zone.id === selectedZoneId),
    [visibleZones, selectedZoneId]
  );

  const selectedZoneNumericId = selectedZone ? Number(selectedZone.id) : undefined;

  const zoneDevices = useMemo(
    () => (selectedZoneNumericId
      ? devices.filter((device) => Number(device.zone_id) === Number(selectedZoneNumericId))
      : []),
    [devices, selectedZoneNumericId]
  );

  const onlineDevices = zoneDevices.filter((device) => isOnline(device.connection_status)).length;

  const syncPlantTypeDefaults = (plantTypeId: string, isEdit = false) => {
    const plant = plantTypesList.find((item) => item.plant_type_id.toString() === plantTypeId);
    const metrics = plantTypeTargets(plant);

    if (isEdit) {
      setEditTempMin(metrics.temperature.min !== null ? metrics.temperature.min.toString() : '');
      setEditTempMax(metrics.temperature.max !== null ? metrics.temperature.max.toString() : '');
      setEditHumidMin(metrics.humidity.min !== null ? metrics.humidity.min.toString() : '');
      setEditHumidMax(metrics.humidity.max !== null ? metrics.humidity.max.toString() : '');
      setEditSoilMin(metrics.soilMoisture.min !== null ? metrics.soilMoisture.min.toString() : '');
      setEditSoilMax(metrics.soilMoisture.max !== null ? metrics.soilMoisture.max.toString() : '');
      setEditLightMin(metrics.light.min !== null ? metrics.light.min.toString() : '');
      setEditLightMax(metrics.light.max !== null ? metrics.light.max.toString() : '');
      return;
    }

    setNewTempMin(metrics.temperature.min !== null ? metrics.temperature.min.toString() : '');
    setNewTempMax(metrics.temperature.max !== null ? metrics.temperature.max.toString() : '');
    setNewHumidMin(metrics.humidity.min !== null ? metrics.humidity.min.toString() : '');
    setNewHumidMax(metrics.humidity.max !== null ? metrics.humidity.max.toString() : '');
    setNewSoilMin(metrics.soilMoisture.min !== null ? metrics.soilMoisture.min.toString() : '');
    setNewSoilMax(metrics.soilMoisture.max !== null ? metrics.soilMoisture.max.toString() : '');
    setNewLightMin(metrics.light.min !== null ? metrics.light.min.toString() : '');
    setNewLightMax(metrics.light.max !== null ? metrics.light.max.toString() : '');
  };

  const resetAddZoneForm = () => {
    setNewName('');
    setNewArea('');
    setNewDescription('');
    setSelectedPlantTypeId('');
  };

  const handleAddPlantType = async () => {
    if (!newCustomCrop.trim()) {
      toast.error('Vui lòng nhập tên loại cây');
      return;
    }

    setIsSubmittingPlantType(true);
    try {
      const payload = {
        name: newCustomCrop.trim(),
        min_temp: toNullableNumber(newTempMin),
        max_temp: toNullableNumber(newTempMax),
        min_humidity: toNullableNumber(newHumidMin),
        max_humidity: toNullableNumber(newHumidMax),
        min_soil: toNullableNumber(newSoilMin),
        max_soil: toNullableNumber(newSoilMax),
        min_light: toNullableNumber(newLightMin),
        max_light: toNullableNumber(newLightMax),
      };

      const response = await fetch(`${API_BASE_URL}/plant-types`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || 'Không thể tạo loại cây');
      }

      const result = await response.json();
      const createdPlant = normalizePlantType(result.plant_type || { ...payload, plant_type_id: result.plant_type_id });

      setPlantTypesList((current) =>
        [...current, createdPlant].sort((a, b) => a.plant_name.localeCompare(b.plant_name, 'vi'))
      );
      setSelectedPlantTypeId(createdPlant.plant_type_id.toString());
      syncPlantTypeDefaults(createdPlant.plant_type_id.toString(), false);
      setIsAddPlantTypeDialogOpen(false);
      setNewCustomCrop('');
      toast.success('Đã thêm loại cây mới');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Lỗi khi tạo loại cây');
    } finally {
      setIsSubmittingPlantType(false);
    }
  };

  const handleAddZone = async () => {
    if (!newName.trim() || !newArea.trim() || !selectedPlantTypeId) {
      toast.error('Vui lòng điền tên, diện tích và chọn loại cây');
      return;
    }

    setIsSubmittingZone(true);
    try {
      const response = await fetch(`${API_BASE_URL}/zones`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
        body: JSON.stringify({
          name: newName.trim(),
          area: newArea.trim(),
          plant_type_id: Number(selectedPlantTypeId),
          description: newDescription.trim(),
        }),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || 'Không thể tạo khu vực');
      }

      const createdZone = await response.json();
      setZones((current) => [...current, createdZone]);
      setSelectedZoneId(String(createdZone.zone_id));
      setIsAddDialogOpen(false);
      resetAddZoneForm();
      toast.success('Đã thêm khu vực mới');
    } catch (error) {
      console.error('Error create zone:', error);
      toast.error(error instanceof Error ? error.message : 'Có lỗi xảy ra khi tạo khu vực');
    } finally {
      setIsSubmittingZone(false);
    }
  };

  const handleOpenEditZone = (zone: ZoneCard) => {
    const plant = plantTypesList.find((item) => item.plant_type_id === zone.plantTypeId);
    const metrics = plantTypeTargets(plant);

    setEditZoneId(zone.id);
    setEditName(zone.name);
    setEditArea(zone.area.replace(/\s*ha$/i, '').trim());
    setEditDescription(zone.description || '');
    setEditPlantTypeId(zone.plantTypeId ? zone.plantTypeId.toString() : '');
    setEditTempMin(metrics.temperature.min !== null ? metrics.temperature.min.toString() : '');
    setEditTempMax(metrics.temperature.max !== null ? metrics.temperature.max.toString() : '');
    setEditHumidMin(metrics.humidity.min !== null ? metrics.humidity.min.toString() : '');
    setEditHumidMax(metrics.humidity.max !== null ? metrics.humidity.max.toString() : '');
    setEditSoilMin(metrics.soilMoisture.min !== null ? metrics.soilMoisture.min.toString() : '');
    setEditSoilMax(metrics.soilMoisture.max !== null ? metrics.soilMoisture.max.toString() : '');
    setEditLightMin(metrics.light.min !== null ? metrics.light.min.toString() : '');
    setEditLightMax(metrics.light.max !== null ? metrics.light.max.toString() : '');
    setIsEditDialogOpen(true);
  };

  const handleEditZone = async () => {
    if (!editZoneId || !editName.trim() || !editArea.trim() || !editPlantTypeId) {
      toast.error('Vui lòng điền đầy đủ tên, diện tích và loại cây');
      return;
    }

    setIsSubmittingEdit(true);
    try {
      const plantTypeResponse = await fetch(`${API_BASE_URL}/plant-types/${editPlantTypeId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
        body: JSON.stringify({
          min_temp: toNullableNumber(editTempMin),
          max_temp: toNullableNumber(editTempMax),
          min_humidity: toNullableNumber(editHumidMin),
          max_humidity: toNullableNumber(editHumidMax),
          min_soil: toNullableNumber(editSoilMin),
          max_soil: toNullableNumber(editSoilMax),
          min_light: toNullableNumber(editLightMin),
          max_light: toNullableNumber(editLightMax),
        }),
      });

      if (!plantTypeResponse.ok) {
        const error = await plantTypeResponse.json().catch(() => ({}));
        throw new Error(error.error || 'Không thể cập nhật thông số loại cây');
      }

      const response = await fetch(`${API_BASE_URL}/zones/${editZoneId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'include',
        body: JSON.stringify({
          name: editName.trim(),
          area_size: editArea.trim(),
          plant_type_id: Number(editPlantTypeId),
          description: editDescription.trim(),
        }),
      });

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || 'Không thể cập nhật khu vực');
      }

      const updatedZone = await response.json();
      const updatedPlantType = plantTypesList.find((plant) => plant.plant_type_id.toString() === editPlantTypeId);

      setPlantTypesList((current) =>
        current.map((plant) => (
          plant.plant_type_id.toString() === editPlantTypeId
            ? {
                ...plant,
                min_temp: toNullableNumber(editTempMin),
                max_temp: toNullableNumber(editTempMax),
                min_humidity: toNullableNumber(editHumidMin),
                max_humidity: toNullableNumber(editHumidMax),
                min_soil: toNullableNumber(editSoilMin),
                max_soil: toNullableNumber(editSoilMax),
                min_light: toNullableNumber(editLightMin),
                max_light: toNullableNumber(editLightMax),
                plant_name: updatedPlantType?.plant_name || plant.plant_name,
              }
            : plant
        ))
      );
      setZones((current) =>
        current.map((zone) => {
          const sharesPlantType = Number(zone.plant_type_id) === Number(editPlantTypeId);

          if (Number(zone.zone_id) === Number(updatedZone.zone_id)) {
            return updatedZone;
          }

          if (sharesPlantType) {
            return {
              ...zone,
              plant_name: updatedZone.plant_name,
              min_temp: toNullableNumber(editTempMin),
              max_temp: toNullableNumber(editTempMax),
              min_humid: toNullableNumber(editHumidMin),
              max_humid: toNullableNumber(editHumidMax),
              min_soil: toNullableNumber(editSoilMin),
              max_soil: toNullableNumber(editSoilMax),
              min_light: toNullableNumber(editLightMin),
              max_light: toNullableNumber(editLightMax),
            };
          }

          return zone;
        })
      );
      setIsEditDialogOpen(false);
      toast.success('Đã cập nhật khu vực');
    } catch (error) {
      console.error('Edit zone error:', error);
      toast.error(error instanceof Error ? error.message : 'Không thể cập nhật khu vực');
    } finally {
      setIsSubmittingEdit(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <TooltipProvider>
      <div className="space-y-8">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold">Quản lý khu vực</h2>
            <p className="mt-2 text-gray-600 dark:text-gray-400">Giám sát và điều khiển các khu vực trang trại</p>
          </div>
          {user?.user_type === 'admin' && (
            <Button className="h-10 gap-2 px-4" onClick={() => setIsAddDialogOpen(true)}>
              <Plus className="h-4 w-4" />
              Thêm khu vực
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
          {visibleZones.map((zone) => (
            <Card
              key={zone.id}
              className={`cursor-pointer transition-all hover:shadow-lg ${
                selectedZone?.id === zone.id ? 'ring-2 ring-green-500 shadow-lg' : ''
              }`}
              onClick={() => setSelectedZoneId(zone.id)}
            >
              <CardContent className="p-6">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-green-100 dark:bg-green-900/30">
                      <MapPin className="h-5 w-5 text-green-600 dark:text-green-400" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-sm font-semibold leading-tight">{zone.name}</h3>
                      <p className="mt-1 truncate text-xs text-gray-500">{zone.area}</p>
                    </div>
                  </div>
                  <Badge variant={zone.status === 'Active' ? 'default' : zone.status === 'Warning' ? 'destructive' : 'secondary'}>
                    {zone.status}
                  </Badge>
                </div>

                <div className="space-y-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-gray-600">Cây trồng:</span>
                    <span className="truncate text-right font-medium">{zone.cropType}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-gray-600">Thiết bị:</span>
                    <span className="font-medium">{zone.onlineDeviceCount}/{zone.deviceCount}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-gray-600">Cảnh báo mở:</span>
                    <span className={`font-medium ${zone.activeAlertCount > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                      {zone.activeAlertCount}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {selectedZone ? (
          <div className="space-y-6">
            <Card>
              <CardHeader className="pb-6">
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="text-2xl">{selectedZone.name}</CardTitle>
                    <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
                      {selectedZone.area} • {selectedZone.cropType}
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <Badge
                      variant={selectedZone.status === 'Active' ? 'default' : selectedZone.status === 'Warning' ? 'destructive' : 'secondary'}
                      className="h-8 px-4"
                    >
                      {selectedZone.status}
                    </Badge>
                    {user?.user_type === 'admin' && (
                      <Button variant="outline" size="sm" className="h-8 gap-2" onClick={() => handleOpenEditZone(selectedZone)}>
                        <Edit className="h-4 w-4" />
                        Chỉnh sửa
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                  <div className="rounded-lg bg-gray-50 p-4 dark:bg-gray-800">
                    <p className="mb-2 text-sm text-gray-600 dark:text-gray-400">Tổng diện tích</p>
                    <p className="text-xl font-bold">{selectedZone.area}</p>
                  </div>
                  <div className="rounded-lg bg-gray-50 p-4 dark:bg-gray-800">
                    <p className="mb-2 text-sm text-gray-600 dark:text-gray-400">Cây trồng</p>
                    <p className="text-xl font-bold">{selectedZone.cropType}</p>
                  </div>
                  <div className="rounded-lg bg-gray-50 p-4 dark:bg-gray-800">
                    <p className="mb-2 text-sm text-gray-600 dark:text-gray-400">Thiết bị</p>
                    <p className="text-xl font-bold">{zoneDevices.length}</p>
                    <p className="mt-1 text-xs text-green-600">{onlineDevices} hoạt động</p>
                  </div>
                  <div className="rounded-lg bg-gray-50 p-4 dark:bg-gray-800">
                    <p className="mb-2 text-sm text-gray-600 dark:text-gray-400">Cảnh báo đang mở</p>
                    <p className="text-xl font-bold">{selectedZone.activeAlertCount}</p>
                    <p className={`mt-1 text-xs ${selectedZone.criticalAlertCount > 0 ? 'text-red-600' : 'text-gray-500'}`}>
                      {selectedZone.criticalAlertCount > 0 ? `${selectedZone.criticalAlertCount} mức critical` : 'Không có critical'}
                    </p>
                  </div>
                </div>

                {user?.user_type === 'admin' ? (
                  <div className="grid gap-3 rounded-xl border border-dashed border-emerald-200 bg-emerald-50/70 p-4 md:grid-cols-2">
                    <Button variant="outline" className="justify-start" onClick={() => navigate('/zone-assignment')}>
                      Phân công khu vực
                    </Button>
                    <Button variant="outline" className="justify-start" onClick={() => navigate('/users')}>
                      Quản lý người dùng
                    </Button>
                  </div>
                ) : null}

                {selectedZone.plantTypes.length > 0 ? (
                  <div className="rounded-lg bg-green-50 p-4 dark:bg-green-900/20">
                    <p className="mb-3 text-sm font-medium">Loại cây trong khu vực:</p>
                    <div className="flex flex-wrap gap-2">
                      {selectedZone.plantTypes.map((plant, index) => (
                        <Badge key={`${plant}-${index}`} variant="outline" className="bg-white dark:bg-gray-800">
                          <Sprout className="mr-1 h-3 w-3" />
                          {plant}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Tabs defaultValue="devices" className="space-y-6">
              <TabsList className="inline-flex w-auto overflow-x-auto rounded-lg border bg-white p-1 dark:bg-gray-800">
                <TabsTrigger value="devices">Thiết bị</TabsTrigger>
                <TabsTrigger value="schedules">Lịch trình</TabsTrigger>
                <TabsTrigger value="thresholds">Ngưỡng</TabsTrigger>
                <TabsTrigger value="alerts">Cảnh báo</TabsTrigger>
              </TabsList>

              <TabsContent value="devices">
                <Devices zoneId={selectedZoneNumericId} />
              </TabsContent>

              <TabsContent value="schedules">
                <Scheduling zoneId={selectedZoneNumericId} />
              </TabsContent>

              <TabsContent value="thresholds">
                <Thresholds zoneId={selectedZoneNumericId} />
              </TabsContent>

              <TabsContent value="alerts">
                <FarmAlerts zoneId={selectedZoneNumericId} />
              </TabsContent>
            </Tabs>
          </div>
        ) : null}

        <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader className="pb-4">
              <DialogTitle>Thêm khu vực mới</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>Tên khu vực</Label>
                <Input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="VD: Khu A" className="h-10" />
              </div>

              <div className="space-y-2">
                <Label>Diện tích</Label>
                <Input value={newArea} onChange={(event) => setNewArea(event.target.value)} placeholder="VD: 2.5" className="h-10" />
              </div>

              <div className="space-y-2">
                <Label>Loại cây trồng</Label>
                <Select
                  value={selectedPlantTypeId}
                  onValueChange={(value) => {
                    if (value === 'create_new') {
                      setIsAddPlantTypeDialogOpen(true);
                      return;
                    }

                    setSelectedPlantTypeId(value);
                    syncPlantTypeDefaults(value, false);
                  }}
                >
                  <SelectTrigger className="h-10">
                    <SelectValue placeholder="Chọn loại cây trồng" />
                  </SelectTrigger>
                  <SelectContent>
                    {plantTypesList.map((plant) => (
                      <SelectItem key={plant.plant_type_id} value={plant.plant_type_id.toString()}>
                        {plant.plant_name}
                      </SelectItem>
                    ))}
                    <SelectItem value="create_new" className="font-medium text-blue-600">
                      + Tạo loại cây mới...
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Mô tả chi tiết</Label>
                <Input value={newDescription} onChange={(event) => setNewDescription(event.target.value)} className="h-10" />
              </div>
            </div>
            <div className="flex justify-end gap-3 border-t pt-4">
              <Button variant="outline" onClick={() => setIsAddDialogOpen(false)} disabled={isSubmittingZone}>
                Hủy
              </Button>
              <Button onClick={handleAddZone} disabled={isSubmittingZone}>
                {isSubmittingZone ? 'Đang lưu...' : 'Lưu khu vực'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={isAddPlantTypeDialogOpen} onOpenChange={setIsAddPlantTypeDialogOpen}>
          <DialogContent className="sm:max-w-[500px]">
            <DialogHeader className="pb-4">
              <DialogTitle>Tạo loại cây mới</DialogTitle>
              <DialogDescription>Thiết lập thông số môi trường lý tưởng cho loại cây này.</DialogDescription>
            </DialogHeader>
            <div className="max-h-[60vh] space-y-4 overflow-y-auto py-4">
              <div className="space-y-2">
                <Label>Tên loại cây</Label>
                <Input value={newCustomCrop} onChange={(event) => setNewCustomCrop(event.target.value)} placeholder="VD: Cà chua Cherry" className="h-10" />
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Nhiệt độ (°C)</Label>
                  <div className="flex items-center gap-2">
                    <Input type="number" placeholder="Min" value={newTempMin} onChange={(event) => setNewTempMin(event.target.value)} />
                    <span>-</span>
                    <Input type="number" placeholder="Max" value={newTempMax} onChange={(event) => setNewTempMax(event.target.value)} />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Độ ẩm không khí (%)</Label>
                  <div className="flex items-center gap-2">
                    <Input type="number" placeholder="Min" value={newHumidMin} onChange={(event) => setNewHumidMin(event.target.value)} />
                    <span>-</span>
                    <Input type="number" placeholder="Max" value={newHumidMax} onChange={(event) => setNewHumidMax(event.target.value)} />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Độ ẩm đất (%)</Label>
                  <div className="flex items-center gap-2">
                    <Input type="number" placeholder="Min" value={newSoilMin} onChange={(event) => setNewSoilMin(event.target.value)} />
                    <span>-</span>
                    <Input type="number" placeholder="Max" value={newSoilMax} onChange={(event) => setNewSoilMax(event.target.value)} />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Ánh sáng (Lux)</Label>
                  <div className="flex items-center gap-2">
                    <Input type="number" placeholder="Min" value={newLightMin} onChange={(event) => setNewLightMin(event.target.value)} />
                    <span>-</span>
                    <Input type="number" placeholder="Max" value={newLightMax} onChange={(event) => setNewLightMax(event.target.value)} />
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4">
                <p className="text-sm font-semibold text-emerald-900">Chỉ số sẽ được đề xuất khi tạo ngưỡng</p>
                <p className="mt-1 text-xs text-emerald-800/80">
                  Hệ thống dùng các khoảng tối ưu này để gợi ý metric phù hợp cho zone sử dụng loại cây này. Nếu không muốn ưu tiên một chỉ số, bạn có thể để trống cả Min và Max của nó.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {addPlantMetricSuggestions.length > 0 ? (
                    addPlantMetricSuggestions.map((suggestion) => (
                      <Badge key={suggestion.key} variant="outline" className="rounded-full border-emerald-200 bg-white px-3 py-1 text-emerald-900">
                        {suggestion.shortLabel}: {formatMetricSuggestionRange(suggestion)}
                      </Badge>
                    ))
                  ) : (
                    <Badge variant="outline" className="rounded-full border-slate-200 bg-white px-3 py-1 text-slate-600">
                      Chưa có chỉ số ưu tiên nào
                    </Badge>
                  )}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-3 border-t pt-4">
              <Button variant="outline" onClick={() => setIsAddPlantTypeDialogOpen(false)} disabled={isSubmittingPlantType}>
                Hủy
              </Button>
              <Button onClick={handleAddPlantType} disabled={isSubmittingPlantType}>
                {isSubmittingPlantType ? 'Đang tạo...' : 'Tạo loại cây'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader className="pb-4">
              <DialogTitle>Chỉnh sửa khu vực</DialogTitle>
              <DialogDescription className="mt-2">
                Cập nhật thông tin khu vực trang trại tại đây.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="editName">Tên khu vực</Label>
                  <Input id="editName" value={editName} onChange={(event) => setEditName(event.target.value)} className="h-10" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="editDescription">Mô tả chi tiết</Label>
                  <Input id="editDescription" value={editDescription} onChange={(event) => setEditDescription(event.target.value)} className="h-10" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="editArea">Diện tích</Label>
                  <Input id="editArea" value={editArea} onChange={(event) => setEditArea(event.target.value)} className="h-10" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="editPlantType">Loại cây</Label>
                  <Select
                    value={editPlantTypeId}
                    onValueChange={(value) => {
                      setEditPlantTypeId(value);
                      syncPlantTypeDefaults(value, true);
                    }}
                  >
                    <SelectTrigger className="h-10">
                      <SelectValue placeholder="Chọn loại cây trồng" />
                    </SelectTrigger>
                    <SelectContent>
                      {plantTypesList.map((plant) => (
                        <SelectItem key={plant.plant_type_id} value={plant.plant_type_id.toString()}>
                          {plant.plant_name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-4 border-t pt-4">
                <h4 className="font-medium">
                  Thông số tối ưu cho loại cây đã chọn
                </h4>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Nhiệt độ (°C)</Label>
                    <div className="flex items-center gap-2">
                      <Input type="number" placeholder="Min" value={editTempMin} onChange={(event) => setEditTempMin(event.target.value)} />
                      <span>-</span>
                      <Input type="number" placeholder="Max" value={editTempMax} onChange={(event) => setEditTempMax(event.target.value)} />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>Độ ẩm không khí (%)</Label>
                    <div className="flex items-center gap-2">
                      <Input type="number" placeholder="Min" value={editHumidMin} onChange={(event) => setEditHumidMin(event.target.value)} />
                      <span>-</span>
                      <Input type="number" placeholder="Max" value={editHumidMax} onChange={(event) => setEditHumidMax(event.target.value)} />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>Độ ẩm đất (%)</Label>
                    <div className="flex items-center gap-2">
                      <Input type="number" placeholder="Min" value={editSoilMin} onChange={(event) => setEditSoilMin(event.target.value)} />
                      <span>-</span>
                      <Input type="number" placeholder="Max" value={editSoilMax} onChange={(event) => setEditSoilMax(event.target.value)} />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label>Cường độ ánh sáng (Lux)</Label>
                    <div className="flex items-center gap-2">
                      <Input type="number" placeholder="Min" value={editLightMin} onChange={(event) => setEditLightMin(event.target.value)} />
                      <span>-</span>
                      <Input type="number" placeholder="Max" value={editLightMax} onChange={(event) => setEditLightMax(event.target.value)} />
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4">
                  <p className="text-sm font-semibold text-emerald-900">Metric sẽ được ưu tiên gợi ý ở màn hình Ngưỡng</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {editPlantMetricSuggestions.length > 0 ? (
                      editPlantMetricSuggestions.map((suggestion) => (
                        <Badge key={suggestion.key} variant="outline" className="rounded-full border-emerald-200 bg-white px-3 py-1 text-emerald-900">
                          {suggestion.shortLabel}: {formatMetricSuggestionRange(suggestion)}
                        </Badge>
                      ))
                    ) : (
                      <Badge variant="outline" className="rounded-full border-slate-200 bg-white px-3 py-1 text-slate-600">
                        Chưa có chỉ số ưu tiên nào
                      </Badge>
                    )}
                  </div>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-3 border-t pt-4">
              <Button type="button" variant="outline" onClick={() => setIsEditDialogOpen(false)} className="h-10 px-4" disabled={isSubmittingEdit}>
                Hủy
              </Button>
              <Button type="button" onClick={handleEditZone} className="h-10 px-4" disabled={isSubmittingEdit}>
                {isSubmittingEdit ? 'Đang lưu...' : 'Lưu khu vực'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </TooltipProvider>
  );
}
