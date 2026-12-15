'use client';

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useMsal } from '@azure/msal-react';
import { notifications } from '@mantine/notifications';
import { User, UserRole, CourseInstanceRole, StaffCourseAssignment } from '@/types/user.types';
import { authService } from '@/services/auth.service';
import { getPostLoginRedirect } from '@/utils/auth-redirect';
import { usePresenceHeartbeat } from '@/hooks/use-presence-heartbeat';
import { useQueryClient } from '@tanstack/react-query';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  googleLogin: (token: string) => Promise<User>;
  logout: () => void;
  isAuthenticated: boolean;
  isStaff: boolean;
  isAdmin: boolean;
  isAssignedStaff: boolean;
  hasCourseInstanceRole: (courseInstanceId: number, roles: CourseInstanceRole[]) => boolean;
  selectedCourseAssignment: StaffCourseAssignment | null;
  setSelectedCourseAssignment: (courseInstanceId: number | null) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedCourseInstanceId, setSelectedCourseInstanceId] = useState<number | null>(null);
  const { instance } = useMsal();
  const router = useRouter();

  useEffect(() => {
    const init = async () => {
      // Microsoft sign-in uses a full-page redirect (not a popup) — after Microsoft
      // sends the user back, this is where the response is picked up, regardless of
      // which page they land on, since the redirect URI is the site's origin.
      try {
        // MsalProvider also calls initialize() itself, but as a child component
        // this effect can run before that one — initialize() is idempotent and
        // required before handleRedirectPromise() will work reliably.
        await instance.initialize();
        // navigateToLoginRequestUrl: false — otherwise MSAL first navigates back to
        // whatever page initiated the login (e.g. /login) before this code runs its
        // own role-based redirect, producing a visible flash of the login screen.
        const redirectResult = await instance.handleRedirectPromise({
          navigateToLoginRequestUrl: false,
        });
        if (redirectResult?.idToken) {
          const response = await authService.microsoftLogin(redirectResult.idToken);
          authService.setToken(response.access_token);
          const currentUser = await authService.getCurrentUser();
          setUser(currentUser);
          router.push(getPostLoginRedirect(currentUser.role));
          setLoading(false);
          return;
        }
      } catch (err: unknown) {
        const errorCode = (err as { errorCode?: string }).errorCode;
        // The user declining consent / cancelling on Microsoft's page — not an error.
        if (errorCode !== 'access_denied' && errorCode !== 'user_cancelled') {
          console.error('Microsoft sign-in failed:', err);
          const axiosErr = err as { response?: { data?: { detail?: string } } };
          notifications.show({
            color: 'red',
            title: 'Microsoft sign-in failed',
            message:
              axiosErr.response?.data?.detail ??
              'Contact your administrator to get access.',
          });
        }
      }

      const token = authService.getToken();
      if (token) {
        try {
          const currentUser = await authService.getCurrentUser();
          setUser(currentUser);
        } catch {
          authService.removeToken();
        }
      }
      setLoading(false);
    };

    init();
    // Only ever run once on mount — the redirect response (if any) is only present
    // on the very first load after returning from Microsoft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keeps this user counted on the staff dashboard's active-user card while
  // their tab is open, and drops them from it when the tab goes away.
  usePresenceHeartbeat(!!user);

  // Restore a prior selection only if it still belongs to this user's current
  // active assignments. The backend remains authoritative for all permissions.
  useEffect(() => {
    if (!user || user.role !== UserRole.STAFF) {
      setSelectedCourseInstanceId(null);
      return;
    }

    const availableIds = new Set(user.course_assignments.map((item) => item.course_instance_id));
    const storageKey = `selected-course-instance:${user.id}`;
    const storedId = typeof window !== 'undefined'
      ? Number(window.localStorage.getItem(storageKey))
      : NaN;
    const nextId = availableIds.has(storedId)
      ? storedId
      : user.course_assignments[0]?.course_instance_id ?? null;

    setSelectedCourseInstanceId(nextId);
    if (nextId === null) window.localStorage.removeItem(storageKey);
    else window.localStorage.setItem(storageKey, String(nextId));
  }, [user]);

  const googleLogin = async (token: string): Promise<User> => {
    const response = await authService.googleLogin(token);
    authService.setToken(response.access_token);
    const currentUser = await authService.getCurrentUser();
    setUser(currentUser);
    return currentUser;
  };

  const logout = () => {
    queryClient.clear();
    authService.logout();
    setUser(null);
  };

  const isAdmin = user?.role == UserRole.ADMIN;
  const isAssignedStaff = user?.role === UserRole.STAFF && user?.course_assignments.length > 0;
  const selectedCourseAssignment = user?.course_assignments.find(
    (assignment) => assignment.course_instance_id === selectedCourseInstanceId,
  ) ?? null;

  const setSelectedCourseAssignment = (courseInstanceId: number | null) => {
    const isAssigned = user?.course_assignments.some(
      (assignment) => assignment.course_instance_id === courseInstanceId,
    );
    const nextId = isAssigned && courseInstanceId !== null ? courseInstanceId : null;
    setSelectedCourseInstanceId(nextId);
    if (user && typeof window !== 'undefined') {
      const storageKey = `selected-course-instance:${user.id}`;
      if (nextId === null) window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, String(nextId));
    }
  };

  const hasCourseInstanceRole = (
    courseInstanceId: number,
    roles: CourseInstanceRole[],
  ): boolean => {
    if (isAdmin) return true;
    if (user?.role !== UserRole.STAFF) return false;

    return user.course_assignments.some(
      (assignment) => 
        assignment.course_instance_id === courseInstanceId && roles.includes(assignment.course_role),
    );
  };


  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        googleLogin,
        logout,
        isAuthenticated: !!user,
        isStaff: user?.role === UserRole.STAFF || user?.role === UserRole.ADMIN,
        isAdmin: user?.role === UserRole.ADMIN, 
        // isAdmin: user?.role === UserRole.ADMIN,
        // isStaff: isAssignedStaff || isAdmin,
        isAssignedStaff,
        hasCourseInstanceRole,
        selectedCourseAssignment,
        setSelectedCourseAssignment,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
