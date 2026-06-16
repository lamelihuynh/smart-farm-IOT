import { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Button } from '../components/ui/button';
import { Users, Search, Shield, Loader2, MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../contexts/AuthContext';

const API_BASE_URL = 'http://localhost:5001/api';

interface Operator {
  user_id: number;
  user_name: string;
  email: string;
  user_type: 'operator';
}

interface AssignedZone {
  zone_id: number;
  name: string;
}

interface OperatorWithZones extends Operator {
  zones: AssignedZone[];
}

export default function UserManagement() {
  const { user, token } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [operators, setOperators] = useState<OperatorWithZones[]>([]);

  useEffect(() => {
    if (!token || user?.user_type !== 'admin') {
      setLoading(false);
      return;
    }

    const fetchOperators = async () => {
      try {
        setLoading(true);
        const response = await fetch(`${API_BASE_URL}/permissions/operators`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include',
        });

        if (!response.ok) {
          throw new Error('Không tải được danh sách người dùng');
        }

        const operatorsData: Operator[] = await response.json();
        const operatorsWithZones = await Promise.all(
          operatorsData.map(async (operator) => {
            try {
              const zoneResponse = await fetch(
                `${API_BASE_URL}/permissions/operators/${operator.user_id}/zones`,
                {
                  headers: { Authorization: `Bearer ${token}` },
                  credentials: 'include',
                }
              );

              if (!zoneResponse.ok) {
                return { ...operator, zones: [] };
              }

              const zonesData: AssignedZone[] = await zoneResponse.json();
              return { ...operator, zones: Array.isArray(zonesData) ? zonesData : [] };
            } catch {
              return { ...operator, zones: [] };
            }
          })
        );

        setOperators(operatorsWithZones);
      } catch (error) {
        console.error('User management load error:', error);
        toast.error('Không tải được danh sách người dùng');
      } finally {
        setLoading(false);
      }
    };

    fetchOperators();
  }, [token, user?.user_type]);

  const filteredUsers = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();
    if (!keyword) return operators;

    return operators.filter((operator) =>
      operator.user_name.toLowerCase().includes(keyword)
      || operator.email.toLowerCase().includes(keyword)
    );
  }, [operators, searchQuery]);

  if (user?.user_type !== 'admin') {
    return (
      <div className="space-y-6">
        <Card>
          <CardContent className="py-12 text-center text-gray-500">
            Chỉ quản trị viên mới có thể truy cập màn quản lý người dùng.
          </CardContent>
        </Card>
      </div>
    );
  }

  const operatorCount = operators.length;
  const assignedOperatorCount = operators.filter((item) => item.zones.length > 0).length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">Quản lý người dùng</h2>
          <p className="text-gray-600">Theo dõi operator và các khu vực đang được phân công.</p>
        </div>
        <Button variant="outline" disabled>
          API tạo/sửa user sẽ bổ sung tiếp
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-600">Operator</p>
                <p className="mt-1 text-3xl font-bold">{operatorCount}</p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-blue-100">
                <Users className="h-6 w-6 text-blue-600" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-600">Đã được phân công</p>
                <p className="mt-1 text-3xl font-bold">{assignedOperatorCount}</p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-emerald-100">
                <MapPin className="h-6 w-6 text-emerald-600" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-gray-600">Tài khoản hiện tại</p>
                <p className="mt-1 text-lg font-bold">{user?.user_name}</p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-purple-100">
                <Shield className="h-6 w-6 text-purple-600" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="relative">
            <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              placeholder="Tìm theo tên hoặc email operator..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="pl-10"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Danh sách operator</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
            </div>
          ) : filteredUsers.length === 0 ? (
            <p className="py-12 text-center text-gray-500">Không có operator nào phù hợp bộ lọc.</p>
          ) : (
            <div className="space-y-3">
              {filteredUsers.map((operator) => (
                <div key={operator.user_id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <p className="font-semibold">{operator.user_name}</p>
                      <p className="text-sm text-slate-500">{operator.email}</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <Badge>operator</Badge>
                        <Badge variant="outline">{operator.zones.length} khu vực</Badge>
                      </div>
                    </div>
                    <div className="max-w-full text-sm text-slate-500 md:max-w-[50%] md:text-right">
                      {operator.zones.length > 0 ? (
                        <p className="break-words">
                          {operator.zones.map((zone) => zone.name).join(', ')}
                        </p>
                      ) : (
                        <p>Chưa được phân công khu vực nào</p>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
