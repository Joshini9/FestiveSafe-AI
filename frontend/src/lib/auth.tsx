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
  loginLocalUser,
  setAuthToken,
} from "./api";
import type { AuthUser, AuthenticatedRole } from "./types";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  sessionExpired: boolean;
  loginLocal: (userId: string) => Promise<AuthUser>;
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
      <div className="max-w-xl mx-auto px-4 py-16 text-center text-sm text-slate-600 flex items-center justify-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
        <span>Verifying session...</span>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm space-y-4">
          <Lock className="w-10 h-10 text-indigo-600 mx-auto" />
          <h1 className="text-xl font-bold text-slate-900">
            {sessionExpired ? "Session Expired" : "Authentication Required"}
          </h1>
          <p className="text-sm text-slate-600">
            {sessionExpired
              ? "Your session has expired or is no longer valid. Please sign in again."
              : "Please sign in with an authorized account to access this section."}
          </p>
          <Link
            href="/login"
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Go to Sign In
          </Link>
        </div>
      </div>
    );
  }

  if (!allowedRoles.includes(user.role)) {
    return (
      <div className="max-w-xl mx-auto px-4 py-12">
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center shadow-sm space-y-3 text-rose-900">
          <AlertCircle className="w-10 h-10 text-rose-600 mx-auto" />
          <h1 className="text-xl font-bold">Access Denied (403)</h1>
          <p className="text-sm">
            Your signed-in role (<strong>{user.role}</strong>) is not
            authorized to view this page. Required role:{" "}
            <strong>{allowedRoles.join(" or ")}</strong>.
          </p>
          <div className="pt-2 flex justify-center gap-3">
            <Link
              href="/login"
              className="rounded-lg border border-rose-300 bg-white px-4 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
            >
              Switch Account
            </Link>
            <Link
              href="/"
              className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Return Home
            </Link>
          </div>
          <div className="text-[11px] text-rose-700 flex items-center justify-center gap-1 pt-2">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Authorization is also enforced server-side on every API call.</span>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
