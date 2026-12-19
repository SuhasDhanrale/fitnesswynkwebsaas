'use client';

import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback } from 'react';
import { logAuditAction } from '@/lib/actions';
import { fetchCurrentSession } from '@/lib/queries';
import { queryClient } from '@/lib/queryClient';

export type StaffRole = 'owner' | 'admin';

interface AuthContextValue {
  currentUser: string | null;
  role: StaffRole | null;
  /** Shorthand for role === 'owner'. Only decides what to DRAW — the server enforces. */
  isOwner: boolean;
  login: (name: string, role: StaffRole) => void;
  logout: () => void;
  logAction: (action: string, details?: Record<string, unknown>) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const SESSION_KEY = 'guddy_current_user';
const ROLE_KEY = 'guddy_current_role';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const [role, setRole] = useState<StaffRole | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const clearLocal = useCallback(() => {
    // Drop every cached query: an owner's earnings fetched earlier must not
    // still be on screen when an admin logs in on the same tablet.
    queryClient.clear();
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(ROLE_KEY);
    setCurrentUser(null);
    setRole(null);
  }, []);

  useEffect(() => {
    let cancelled = false;

    // The signed cookie is the truth about who is logged in. Ask the server
    // rather than trusting what the browser remembered: this also sends anyone
    // holding an old-style (pre-roles) login back to the picker once.
    (async () => {
      const stored = sessionStorage.getItem(SESSION_KEY);
      if (stored) {
        const session = await fetchCurrentSession().catch(() => null);
        if (cancelled) return;
        if (session) {
          sessionStorage.setItem(SESSION_KEY, session.name);
          sessionStorage.setItem(ROLE_KEY, session.role);
          setCurrentUser(session.name);
          setRole(session.role);
        } else {
          clearLocal();
        }
      }
      if (!cancelled) setHydrated(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [clearLocal]);

  const login = useCallback((name: string, newRole: StaffRole) => {
    queryClient.clear();
    sessionStorage.setItem(SESSION_KEY, name);
    sessionStorage.setItem(ROLE_KEY, newRole);
    setCurrentUser(name);
    setRole(newRole);
  }, []);

  const logout = useCallback(() => {
    fetch('/api/logout', { method: 'POST' }).catch(() => {});
    clearLocal();
  }, [clearLocal]);

  const logAction = useCallback(async (action: string, details?: Record<string, unknown>) => {
    const user = sessionStorage.getItem(SESSION_KEY) ?? 'Unknown';
    await logAuditAction(user, action, details);
  }, []);

  // Don't render until hydrated to avoid SSR mismatch
  if (!hydrated) return null;

  return (
    <AuthContext.Provider
      value={{ currentUser, role, isOwner: role === 'owner', login, logout, logAction }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
