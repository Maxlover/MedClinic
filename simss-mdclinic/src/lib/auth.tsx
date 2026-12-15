'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiFetch, refreshSession, tokens, ApiError } from './api';

export type Role = 'CLINIC_ADMIN' | 'DOCTOR' | 'NURSE' | 'HR_OFFICER' | 'EMPLOYEE' | 'PATIENT';

export interface SessionUser {
  userId: string;
  username: string;
  email: string;
  fullName: string;
  role: Role;
  mustChangePassword: boolean;
}

interface AuthState {
  user: SessionUser | null;
  loading: boolean;
  signIn(username: string, password: string): Promise<SessionUser>;
  signOut(): Promise<void>;
  changePassword(currentPassword: string, newPassword: string): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  // On first load, try to resume an existing session.
  useEffect(() => {
    let cancelled = false;

    async function restoreSession() {
      try {
        if (tokens.refresh && await refreshSession()) {
          try {
            const restoredUser = await apiFetch<SessionUser>('/auth/me');
            if (!cancelled) setUser(restoredUser);
          } catch (error) {
            if (error instanceof ApiError && error.status === 401) {
              tokens.clear();
            }
            console.warn('Could not restore the clinic session.');
          }
        }
      } catch {
        console.warn('Could not reach the clinic API while restoring the session.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void restoreSession();
    return () => {
      cancelled = true;
    };
  }, []);

  async function signIn(username: string, password: string): Promise<SessionUser> {
    const data = await apiFetch<{ accessToken: string; refreshToken: string; user: SessionUser }>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify({ username, password }) },
    );
    tokens.set(data.accessToken, data.refreshToken);
    setUser(data.user);
    return data.user;
  }

  async function signOut() {
    try {
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken: tokens.refresh }),
      });
    } catch { /* revoking is best-effort; the local session ends either way */ }
    tokens.clear();
    setUser(null);
  }

  async function changePassword(currentPassword: string, newPassword: string) {
    await apiFetch('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    // The API revokes every session on a password change, so this one is done.
    tokens.clear();
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, signIn, signOut, changePassword }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
