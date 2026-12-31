import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import api from '../services/api';
import { ApiError } from '../services/routes/core';
import { AreaSupervisor, AuthContextType, CithCentre, District, User } from '../types';

export interface AuthContextData extends AuthContextType {
  userCentre: CithCentre | null;
  userArea: AreaSupervisor | null;
  userDistrict: District | null;
  refreshUserContext: () => Promise<void>;
}
const AuthContext = createContext<AuthContextData | undefined>(undefined);

const SESSION_TIMEOUT = 30 * 60 * 1000;
const ACTIVITY_CHECK_INTERVAL = 60 * 1000;
const LAST_ACTIVITY_KEY = 'lastActivity';
const ACTIVITY_EVENTS = ['mousedown', 'mousemove', 'keypress', 'scroll', 'touchstart', 'click'];

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

const isSessionExpired = () => {
  const stored = localStorage.getItem(LAST_ACTIVITY_KEY);
  const last = stored ? parseInt(stored, 10) : Date.now();
  return Date.now() - last > SESSION_TIMEOUT;
};

const touchActivity = () => localStorage.setItem(LAST_ACTIVITY_KEY, Date.now().toString());

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [userCentre, setUserCentre] = useState<CithCentre | null>(null);
  const [userArea, setUserArea] = useState<AreaSupervisor | null>(null);
  const [userDistrict, setUserDistrict] = useState<District | null>(null);
  const tokenRef = useRef<string | null>(null);

  const clearUser = useCallback(() => {
    setUser(null);
    setUserCentre(null);
    setUserArea(null);
    setUserDistrict(null);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(LAST_ACTIVITY_KEY);
    tokenRef.current = null;
    setToken(null);
    clearUser();
    void supabase.auth.signOut();
  }, [clearUser]);

  const fetchUserProfile = useCallback(async () => {
    const response = await api.get('/auth/profile');
    const profile = response.data;
    if (!profile.isActive) {
      throw new ApiError(401, 'Account is deactivated');
    }
    setUser(profile);

    // Resolve the centre -> area -> district chain for the signed-in role.
    if (profile.cithCentreId) {
      setUserCentre(profile.cithCentreId);
      setUserArea(profile.cithCentreId.areaSupervisorId ?? null);
      setUserDistrict(profile.cithCentreId.areaSupervisorId?.districtId ?? null);
    } else if (profile.areaSupervisorId) {
      setUserArea(profile.areaSupervisorId);
      setUserDistrict(profile.areaSupervisorId.districtId ?? null);
    } else if (profile.districtId) {
      setUserDistrict(profile.districtId);
    }
  }, []);

  // Restore an existing Supabase session on mount.
  useEffect(() => {
    let cancelled = false;

    const initialise = async () => {
      const { data } = await supabase.auth.getSession();
      const session = data.session;
      if (session && !isSessionExpired()) {
        tokenRef.current = session.access_token;
        setToken(session.access_token);
        try {
          await fetchUserProfile();
          touchActivity();
        } catch (error) {
          console.error('Stored session is no longer valid, signing out');
          if (!cancelled) logout();
        }
      } else if (session) {
        console.log('Stored session expired, signing out...');
        if (!cancelled) logout();
      }
      if (!cancelled) setLoading(false);
    };

    void initialise();

    // Keep the exposed token fresh when Supabase refreshes it. Stay synchronous in this callback.
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      tokenRef.current = session?.access_token ?? null;
      setToken(session?.access_token ?? null);
      if (event === 'SIGNED_OUT') clearUser();
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, [fetchUserProfile, logout, clearUser]);

  // Inactivity timeout.
  useEffect(() => {
    if (!token) return;

    const onActivity = () => touchActivity();
    ACTIVITY_EVENTS.forEach((event) => document.addEventListener(event, onActivity, true));
    const intervalId = setInterval(() => {
      if (isSessionExpired()) {
        console.log('Session expired, logging out...');
        logout();
      }
    }, ACTIVITY_CHECK_INTERVAL);

    return () => {
      ACTIVITY_EVENTS.forEach((event) => document.removeEventListener(event, onActivity, true));
      clearInterval(intervalId);
    };
  }, [token, logout]);

  const refreshUserContext = async () => {
    if (tokenRef.current && !isSessionExpired()) {
      await fetchUserProfile();
      touchActivity();
    }
  };

  const login = async (email: string, password: string) => {
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (error || !data.session) {
        throw new ApiError(401, 'Invalid credentials');
      }
      touchActivity();
      tokenRef.current = data.session.access_token;
      setToken(data.session.access_token);
      try {
        await fetchUserProfile();
      } catch (profileError) {
        await supabase.auth.signOut();
        throw profileError;
      }
    } finally {
      setLoading(false);
    }
  };

  const register = async (userData: any) => {
    setLoading(true);
    try {
      const role: string = userData.role;
      const target: string | undefined = {
        district_pastor: userData.districtId,
        zonal_supervisor: userData.zonalSupervisorId,
        area_supervisor: userData.areaSupervisorId,
        cith_centre: userData.cithCentreId,
      }[role];

      if (!userData.email || !userData.password || !userData.name || !userData.phone || !role) {
        throw new ApiError(400, 'All fields are required');
      }
      if (!target) {
        throw new ApiError(400, 'Please select your position');
      }

      const available = await supabase.rpc('position_available', { p_role: role, p_target: target });
      if (available.error) throw new ApiError(400, available.error.message);
      if (!available.data) {
        throw new ApiError(
          400,
          role === 'cith_centre'
            ? 'This CITH centre already has the maximum number of leaders (2)'
            : 'This position already has someone assigned'
        );
      }

      const { data, error } = await supabase.auth.signUp({
        email: userData.email.trim().toLowerCase(),
        password: userData.password,
        options: {
          data: {
            name: userData.name,
            phone: userData.phone,
            role,
            district_id: userData.districtId || null,
            zonal_supervisor_id: userData.zonalSupervisorId || null,
            area_supervisor_id: userData.areaSupervisorId || null,
            cith_centre_id: userData.cithCentreId || null,
          },
        },
      });
      if (error) throw new ApiError(400, error.message);
      if (!data.session) {
        throw new ApiError(400, 'Account created. Please confirm your email address, then sign in.');
      }

      touchActivity();
      tokenRef.current = data.session.access_token;
      setToken(data.session.access_token);
      await fetchUserProfile();
    } finally {
      setLoading(false);
    }
  };

  const value: AuthContextData = {
    user,
    token,
    userCentre,
    userArea,
    userDistrict,
    login,
    register,
    logout,
    loading,
    refreshUserContext,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
