import React, { createContext, useContext, useState, ReactNode, useEffect } from 'react';

export type UserRole = 'admin'| 'operator'| 'viewer';

export interface User {
  user_id: string;
  user_name: string;
  email: string;
  user_type: UserRole;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isVerifying: boolean;
  login: (email: string, password: string) => Promise<boolean>;
  register: (email: string, user_name: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  isAuthenticated: boolean;
  loadUserZones: () => Promise<number[]>;
  canAccessZone: (zoneId: number | string) => Promise<boolean>;
  canEditZone: (zoneId: number | string) => Promise<boolean>;
  userAccessibleZones: number[];
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const API_BASE_URL = 'http://localhost:5001/api';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('token'));
  const [userAccessibleZones, setUserAccessibleZones] = useState<number[]>([]);
  const [isVerifying, setIsVerifying] = useState(true);

  // Verify session on app load - check cookie-based auth
  useEffect(() => {
    const verifySession = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/auth/verify`, {
          method: 'GET',
          credentials: 'include', // Include cookies
          headers: { 'Content-Type': 'application/json' }
        });
        
        if (response.ok) {
          const data = await response.json();
          const restoredToken = data.token || localStorage.getItem('token');
          setUser(data.user);
          if (restoredToken) {
            setToken(restoredToken);
            localStorage.setItem('token', restoredToken);
          }
          
          if (restoredToken) {
            await loadZonesForUser(data.user, restoredToken);
          }
        } else {
          setUser(null);
          setToken(null);
          setUserAccessibleZones([]);
          localStorage.removeItem('token');
        }
      } catch (error) {
        console.error('Session verification failed:', error);
        setUser(null);
        setToken(null);
        setUserAccessibleZones([]);
      } finally {
        setIsVerifying(false);
      }
    };
    
    verifySession();
  }, []);

  const loadOperatorZones = async (authToken: string, userId: string) => {
    try {
      const response = await fetch(
        `${API_BASE_URL}/permissions/operators/${userId}/zones`,
        {
          credentials: 'include',
          headers: { 'Authorization': `Bearer ${authToken}` }
        }
      );
      if (response.ok) {
        const zones = await response.json();
        const zoneIds = zones.map((z: any) => z.zone_id);
        setUserAccessibleZones(zoneIds);
      }
    } catch (error) {
      console.error('Failed to load operator zones:', error);
    }
  };

  const loadZonesForUser = async (currentUser: User, authToken: string) => {
    if (currentUser.user_type === 'admin') {
      try {
        const response = await fetch(`${API_BASE_URL}/zones`, {
          credentials: 'include',
          headers: { 'Authorization': `Bearer ${authToken}` }
        });
        if (response.ok) {
          const zones = await response.json();
          setUserAccessibleZones(zones.map((z: any) => z.zone_id));
        }
      } catch (error) {
        console.error('Failed to preload admin zones:', error);
      }
      return;
    }

    if (currentUser.user_type === 'operator') {
      await loadOperatorZones(authToken, currentUser.user_id);
      return;
    }

    setUserAccessibleZones([]);
  };

  const loadUserZones = async (): Promise<number[]> => {
    if (!token || !user) return [];
    
    if (user.user_type === 'admin') {
      // Admin can access all zones
      try {
        const response = await fetch(`${API_BASE_URL}/zones`, {
          credentials: 'include',
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (response.ok) {
          const zones = await response.json();
          const zoneIds = zones.map((z: any) => z.zone_id);
          setUserAccessibleZones(zoneIds);
          return zoneIds;
        }
      } catch (error) {
        console.error('Failed to load zones:', error);
      }
    } else if (user.user_type === 'operator') {
      // Load operator's assigned zones
      try {
        const response = await fetch(
          `${API_BASE_URL}/permissions/operators/${user.user_id}/zones`,
          {
            credentials: 'include',
            headers: { 'Authorization': `Bearer ${token}` }
          }
        );
        if (response.ok) {
          const zones = await response.json();
          const zoneIds = zones.map((z: any) => z.zone_id);
          setUserAccessibleZones(zoneIds);
          return zoneIds;
        }
      } catch (error) {
        console.error('Failed to load operator zones:', error);
      }
    }
    
    return [];
  };

  const canAccessZone = async (zoneId: number | string): Promise<boolean> => {
    if (!user || !token) return false;
    
    // Admin can access all zones
    if (user.user_type === 'admin') return true;
    
    // Viewer can access all zones (read-only)
    if (user.user_type === 'viewer') return true;
    
    // Operator can only access assigned zones
    if (user.user_type === 'operator') {
      const numZoneId = typeof zoneId === 'string' ? parseInt(zoneId) : zoneId;
      if (userAccessibleZones.includes(numZoneId)) return true;
      
      // If not cached, check with API
      try {
        const response = await fetch(
          `${API_BASE_URL}/zones/${zoneId}`,
          {
            credentials: 'include',
            headers: { 'Authorization': `Bearer ${token}` }
          }
        );
        return response.ok;
      } catch (error) {
        console.error('Failed to check zone access:', error);
        return false;
      }
    }
    
    return false;
  };

  const canEditZone = async (zoneId: number | string): Promise<boolean> => {
    if (!user || !token) return false;
    
    // Only admin and assigned operators can edit zones
    if (user.user_type === 'admin') return true;
    
    if (user.user_type === 'operator') {
      const numZoneId = typeof zoneId === 'string' ? parseInt(zoneId) : zoneId;
      return userAccessibleZones.includes(numZoneId);
    }
    
    return false;
  };

  const login = async (email: string, password: string): Promise<boolean> => {
    try {
      const response = await fetch(
        `${API_BASE_URL}/auth/login`, {
          method: 'POST',
          credentials: 'include', // Include cookies (auth_token will be set by server)
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        }
      );

      const data = await response.json();
      if (!response.ok) {
        console.error('Login failed:', data.error);
        return false;
      }

      // Save in state (token for Authorization header, user info)
      setToken(data.token);
      setUser(data.user);
      localStorage.setItem('token', data.token);
      
      await loadZonesForUser(data.user, data.token);

      return true;
    } catch (error) {
      console.error('Login error:', error);
      return false;
    }
  };

  const register = async (email: string, user_name: string, password: string): Promise<boolean> => {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/register`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, user_name, password, user_type: 'operator' }),
      });

      const data = await response.json();
      if (!response.ok) {
        console.error('Register failed:', data.error);
        return false;
      }

      return await login(email, password);
    } catch (error) {
      console.error('Register error:', error);
      return false;
    }
  };

  const logout = async () => {
    try {
      // Call logout API to clear server-side cookie
      await fetch(`${API_BASE_URL}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        }
      });
    } catch (error) {
      console.error('Logout API error:', error);
    } finally {
      // Clear local state regardless of API result
      setUser(null);
      setToken(null);
      setUserAccessibleZones([]);
      localStorage.removeItem('token');
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isVerifying,
        login,
        register,
        logout,
        isAuthenticated: !!user && !!token,
        loadUserZones,
        canAccessZone,
        canEditZone,
        userAccessibleZones,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
