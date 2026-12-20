"use client";

import { AlertCircle, Loader2, Lock, ShieldAlert } from "lucide-react";
import Link from "next/link";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  clearAuthToken,
  getAuthMe,
  getAuthToken,
  loginCognitoUser,
  loginLocalUser,
  setAuthToken,
} from "./api";
import type { AuthUser, AuthenticatedRole } from "./types";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  sessionExpired: boolean;
  loginLocal: (userId: string) => Promise<AuthUser>;
  loginCognito: (email: string, password: string) => Promise<AuthUser>;
  logout: () => void;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);

  const refreshSession = useCallback(async () => {
    const token = getAuthToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await getAuthMe();
      setUser(res.user);
      setSessionExpired(false);
    } catch {
      clearAuthToken();
      setUser(null);
      setSessionExpired(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const loginLocal = useCallback(async (userId: string) => {
    const res = await loginLocalUser(userId);
    setAuthToken(res.token);
    setUser(res.user);
    setSessionExpired(false);
    return res.user;
  }, []);

  const loginCognito = useCallback(async (email: string, password: string) => {
    const accessToken = await loginCognitoUser(email, password);
    setAuthToken(accessToken);
    const me = await getAuthMe();
    setUser(me.user);
    setSessionExpired(false);
    return me.user;
  }, []);

  const logout = useCallback(() => {
    clearAuthToken();
    setUser(null);
    setSessionExpired(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        sessionExpired,
        loginLocal,
        loginCognito,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}

export function RequireAuth({
  allowedRoles,
  children,
}: {
  allowedRoles: readonly AuthenticatedRole[];
  children: React.ReactNode;
}) {
  const { user, loading, sessionExpired } = useAuth();

  if (loading) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center text-sm text-[#756B78] flex items-center justify-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#D98216]" />
        <span>Verifying staff session...</span>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12">
        <div className="rounded-2xl border border-[#E7DCC8] bg-white p-8 text-center shadow-sm space-y-4">
          <div className="mx-auto w-12 h-12 rounded-xl bg-[#24142F] text-[#F5A623] flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-[#24142F]">
            {sessionExpired ? "Staff Session Expired" : "Staff Authentication Required"}
          </h1>
          <p className="text-sm text-[#756B78]">
            {sessionExpired
              ? "Your staff session has expired or is no longer valid. Please sign in again."
              : "This operations workspace is restricted to Event Administrators, Coordinators, and Responders. Event attendees can report incidents publicly without signing in."}
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            <Link
              href="/login"
              className="inline-flex items-center justify-center rounded-lg bg-[#F5A623] px-5 py-2.5 text-sm font-bold text-[#191820] hover:bg-[#D98216] transition-colors"
            >
              Staff Sign In
            </Link>
            <Link
              href="/report"
              className="inline-flex items-center justify-center rounded-lg border border-[#E7DCC8] bg-[#FFF8ED] px-4 py-2.5 text-sm font-semibold text-[#24142F] hover:bg-[#F5EBD8] transition-colors"
            >
              Public Attendee Report
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!allowedRoles.includes(user.role)) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12">
        <div className="rounded-2xl border border-[#E65C52]/40 bg-[#E65C52]/10 p-8 text-center shadow-sm space-y-3 text-[#191820]">
          <AlertCircle className="w-10 h-10 text-[#E65C52] mx-auto" />
          <h1 className="text-xl font-bold text-[#24142F]">Access Denied (403)</h1>
          <p className="text-sm text-[#191820]">
            Your signed-in role (<strong>{user.role}</strong>) is not
            authorized to view this page. Required role:{" "}
            <strong>{allowedRoles.join(" or ")}</strong>.
          </p>
          <div className="pt-2 flex justify-center gap-3">
            <Link
              href="/login"
              className="rounded-lg border border-[#24142F]/25 bg-white px-4 py-2 text-xs font-semibold text-[#24142F] hover:bg-[#FFF8ED]"
            >
              Switch Account
            </Link>
            <Link
              href="/"
              className="rounded-lg bg-[#24142F] px-4 py-2 text-xs font-semibold text-[#FFF8ED] hover:bg-[#382148]"
            >
              Return Home
            </Link>
          </div>
          <div className="text-[11px] text-[#756B78] flex items-center justify-center gap-1 pt-2">
            <ShieldAlert className="w-3.5 h-3.5 text-[#E65C52]" />
            <span>Authorization is also enforced server-side on every API call.</span>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
