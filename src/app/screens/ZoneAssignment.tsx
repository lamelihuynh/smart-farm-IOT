import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Badge } from '../components/ui/badge';
import { UserCog, MapPin, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../contexts/AuthContext';

const API_BASE_URL = 'http://localhost:5001/api';

interface Operator {
  user_id: number;
  user_name: string;
  email: string;
  user_type: 'operator';
}

interface Zone {
  zone_id: number;
  name: string;
  area_size?: number | string | null;
  plant_name?: string | null;
}

export function ZoneAssignment() {
  const { user: currentUser, token } = useAuth();
  const [operators, setOperators] = useState<Operator[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [assignedZoneIds, setAssignedZoneIds] = useState<number[]>([]);
  const [selectedOperatorId, setSelectedOperatorId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const selectedOperator = useMemo(
    () => operators.find((item) => item.user_id === selectedOperatorId) || null,
    [operators, selectedOperatorId]
  );

  useEffect(() => {
    if (!token || currentUser?.user_type !== 'admin') {
      setLoading(false);
      return;
    }

    const fetchInitialData = async () => {
      try {
        setLoading(true);
        const [operatorsResponse, zonesResponse] = await Promise.all([
          fetch(`${API_BASE_URL}/permissions/operators`, {
            headers: { Authorization: `Bearer ${token}` },
            credentials: 'include',
          }),
          fetch(`${API_BASE_URL}/zones`, {
            headers: { Authorization: `Bearer ${token}` },
            credentials: 'include',
          }),
        ]);

        if (!operatorsResponse.ok || !zonesResponse.ok) {
          throw new Error('Không tải được dữ liệu phân công');
        }

        const [operatorsData, zonesData] = await Promise.all([
          operatorsResponse.json(),
          zonesResponse.json(),
        ]);

        setOperators(Array.isArray(operatorsData) ? operatorsData : []);
        setZones(Array.isArray(zonesData) ? zonesData : []);
      } catch (error) {
        console.error('Zone assignment load error:', error);
        toast.error('Không tải được dữ liệu phân công khu vực');
      } finally {
        setLoading(false);
      }
    };

    fetchInitialData();
  }, [currentUser?.user_type, token]);

  useEffect(() => {
    if (!token || !selectedOperatorId || currentUser?.user_type !== 'admin') {
      setAssignedZoneIds([]);
      return;
    }

    const fetchOperatorZones = async () => {
      try {
        const response = await fetch(
          `${API_BASE_URL}/permissions/operators/${selectedOperatorId}/zones`,
          {
            headers: { Authorization: `Bearer ${token}` },
            credentials: 'include',
          }
        );

        if (!response.ok) {
          throw new Error('Không tải được zone của operator');
        }

        const data = await response.json();
        setAssignedZoneIds(
          (Array.isArray(data) ? data : []).map((item: Zone) => Number(item.zone_id))
        );
      } catch (error) {
        console.error('Load operator zones error:', error);
        toast.error('Không tải được khu vực đã gán');
      }
    };

    fetchOperatorZones();
  }, [currentUser?.user_type, selectedOperatorId, token]);

  if (currentUser?.user_type !== 'admin') {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="py-12">
            <p className="text-center text-gray-500">
              Chỉ quản trị viên mới có thể phân công khu vực.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const handleZoneToggle = (zoneId: number) => {
    setAssignedZoneIds((prev) =>
      prev.includes(zoneId)
        ? prev.filter((id) => id !== zoneId)
        : [...prev, zoneId]
    );
  };

  const handleSave = async () => {
    if (!selectedOperatorId || !token) return;

    try {
      setSaving(true);
      const response = await fetch(
        `${API_BASE_URL}/permissions/operators/${selectedOperatorId}/zones/batch`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          credentials: 'include',
          body: JSON.stringify({ zoneIds: assignedZoneIds }),
        }
      );

      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || 'Không lưu được phân công khu vực');
      }

      toast.success('Đã cập nhật phân công khu vực');
    } catch (error) {
      console.error('Save zone assignment error:', error);
      toast.error(error instanceof Error ? error.message : 'Không lưu được phân công khu vực');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Phân công khu vực</h1>
        <p className="mt-1 text-gray-500">Gán các operator vào đúng khu vực họ được phép quản lý.</p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserCog className="h-5 w-5" />
              Operator
            </CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
              </div>
            ) : operators.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-500">Chưa có operator nào trong hệ thống.</p>
            ) : (
              <div className="space-y-2">
                {operators.map((operator) => (
                  <button
                    key={operator.user_id}
                    onClick={() => setSelectedOperatorId(operator.user_id)}
                    className={`w-full rounded-lg border p-4 text-left transition-colors ${
                      selectedOperatorId === operator.user_id
                        ? 'border-emerald-500 bg-emerald-50'
                        : 'border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-medium">{operator.user_name}</p>
                        <p className="text-sm text-gray-500">{operator.email}</p>
                        <Badge variant="secondary" className="mt-2">operator</Badge>
                      </div>
                      {selectedOperatorId === operator.user_id ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                      ) : null}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MapPin className="h-5 w-5" />
              Khu vực được phép truy cập
            </CardTitle>
          </CardHeader>
          <CardContent>
            {!selectedOperator ? (
              <p className="py-12 text-center text-gray-400">
                Chọn một operator để gán khu vực.
              </p>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-gray-600">
                  Chọn các khu vực mà <span className="font-medium">{selectedOperator.user_name}</span> được phép thao tác.
                </p>
                <div className="space-y-3">
                  {zones.map((zone) => (
                    <div
                      key={zone.zone_id}
                      className="flex items-start gap-3 rounded-lg border p-3 hover:bg-gray-50"
                    >
                      <Checkbox
                        checked={assignedZoneIds.includes(zone.zone_id)}
                        onCheckedChange={() => handleZoneToggle(zone.zone_id)}
                        id={`zone-${zone.zone_id}`}
                      />
                      <label htmlFor={`zone-${zone.zone_id}`} className="flex-1 cursor-pointer">
                        <p className="font-medium">{zone.name}</p>
                        <p className="text-sm text-gray-500">
                          {zone.plant_name || 'Chưa gán cây trồng'}
                          {zone.area_size ? ` • ${zone.area_size} ha` : ''}
                        </p>
                      </label>
                    </div>
                  ))}
                </div>
                <Button onClick={handleSave} className="w-full" disabled={saving}>
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Lưu phân công
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
