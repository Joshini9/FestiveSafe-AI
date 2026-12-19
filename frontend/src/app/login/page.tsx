"use client";

import {
  AlertCircle,
  Loader2,
  LogIn,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { listLocalUsers } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { LocalDevUserOption } from "@/lib/types";

export default function LoginPage() {
  const router = useRouter();
  const { user, loginLocal, sessionExpired } = useAuth();
  const [localUsers, setLocalUsers] = useState<LocalDevUserOption[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [signingInId, setSigningInId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listLocalUsers()
      .then((res) => {
        setLocalUsers(res.users);
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : "Local development sign-in is unavailable"
        );
      })
      .finally(() => setLoadingUsers(false));
  }, []);

  async function handleLocalLogin(u: LocalDevUserOption) {
    setSigningInId(u.user_id);
    setError(null);
    try {
      const authed = await loginLocal(u.user_id);
      if (authed.role === "EVENT_ADMIN") {
        router.push("/events");
      } else if (authed.role === "COORDINATOR") {
        router.push("/coordinator");
      } else {
        router.push("/responder");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setSigningInId(null);
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <LogIn className="w-6 h-6 text-indigo-600" />
          <span>Sign In to FestiveSafe AI</span>
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Role-based access for Event Administrators, Safety Coordinators, and
          Responders. Attendees do not need an account to report issues.
        </p>
      </div>

      {sessionExpired && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          Your previous session expired. Please sign in again.
        </div>
      )}

      {/* Clear separation between Local Dev Auth and Amazon Cognito */}
      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950 flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div>
          <strong>Local Development Authentication (Not Cognito):</strong>{" "}
          Because AWS Cognito is not deployed yet, sign-in issues a signed
          local-dev session token (<code>fsdev.*</code>) restricted to
          development mode. Production deployments enforce Amazon Cognito RS256
          JWKS access tokens and reject local-dev tokens.
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {user && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          Currently signed in as <strong>{user.display_name}</strong> (
          <code>{user.role}</code>). Select another account below to switch
          roles.
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">
          Local Development Accounts
        </h2>

        {loadingUsers ? (
          <div className="py-8 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
            <span>Loading local accounts...</span>
          </div>
        ) : (
          <div className="space-y-2.5">
            {localUsers.map((u) => (
              <div
                key={u.user_id}
                className="rounded-lg border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-slate-900">
                      {u.display_name}
                    </span>
                    <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                      {u.role}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {u.email} · Events:{" "}
                    <code>{u.assigned_event_ids.join(", ") || "none"}</code>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={signingInId !== null}
                  onClick={() => handleLocalLogin(u)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {signingInId === u.user_id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <UserCheck className="w-3.5 h-3.5" />
                  )}
                  <span>Sign In</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
