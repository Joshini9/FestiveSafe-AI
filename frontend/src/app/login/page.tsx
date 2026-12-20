"use client";

import {
  AlertCircle,
  Loader2,
  LogIn,
  QrCode,
  SearchCheck,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { listLocalUsers } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { LocalDevUserOption } from "@/lib/types";

export default function LoginPage() {
  const router = useRouter();
  const { user, loginLocal, loginCognito, sessionExpired } = useAuth();
  const [localUsers, setLocalUsers] = useState<LocalDevUserOption[]>([]);
  const [localDisabled, setLocalDisabled] = useState(false);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [signingInId, setSigningInId] = useState<string | null>(null);
  const [cognitoEmail, setCognitoEmail] = useState("");
  const [cognitoPassword, setCognitoPassword] = useState("");
  const [cognitoLoading, setCognitoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cognitoConfigured = Boolean(process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID);

  useEffect(() => {
    listLocalUsers()
      .then((res) => {
        setLocalUsers(res.users);
        setLocalDisabled(false);
      })
      .catch(() => {
        setLocalDisabled(true);
      })
      .finally(() => setLoadingUsers(false));
  }, []);

  function redirectByRole(role: string) {
    if (role === "EVENT_ADMIN") {
      router.push("/events");
    } else if (role === "COORDINATOR") {
      router.push("/coordinator");
    } else {
      router.push("/responder");
    }
  }

  async function handleLocalLogin(u: LocalDevUserOption) {
    setSigningInId(u.user_id);
    setError(null);
    try {
      const authed = await loginLocal(u.user_id);
      redirectByRole(authed.role);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setSigningInId(null);
    }
  }

  async function handleCognitoLogin(e: React.FormEvent) {
    e.preventDefault();
    setCognitoLoading(true);
    setError(null);
    try {
      const authed = await loginCognito(cognitoEmail, cognitoPassword);
      redirectByRole(authed.role);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cognito sign-in failed");
    } finally {
      setCognitoLoading(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 space-y-6">
      <div className="rounded-2xl bg-[#24142F] p-6 text-[#FFF8ED] shadow-md border border-[#3B234A]">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#F5A623] text-[#191820]">
            <LogIn className="w-5 h-5" />
          </span>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold">
              Staff &amp; Organiser Sign In
            </h1>
            <p className="text-xs sm:text-sm text-[#B9A5D8]">
              Restricted to Event Administrators, Safety Coordinators, and Field
              Responders.
            </p>
          </div>
        </div>
      </div>

      {/* Explicit Attendee Public Access Clarification */}
      <div className="rounded-2xl border border-[#16866A]/35 bg-[#16866A]/10 p-4 text-xs sm:text-sm text-[#191820] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <strong className="text-[#16866A]">
            Event Attendee? No login is required.
          </strong>{" "}
          You can submit an incident report or check your reference code
          publicly right away.
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <Link
            href="/report"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5A623] px-3 py-1.5 text-xs font-bold text-[#191820] hover:bg-[#D98216]"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Report Issue</span>
          </Link>
          <Link
            href="/status"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#24142F]/25 bg-white px-3 py-1.5 text-xs font-semibold text-[#24142F] hover:bg-[#FFF8ED]"
          >
            <SearchCheck className="w-3.5 h-3.5" />
            <span>Track Status</span>
          </Link>
        </div>
      </div>

      {sessionExpired && (
        <div className="rounded-xl border border-[#D98216]/40 bg-[#F5A623]/15 p-4 text-sm text-[#191820]">
          Your previous staff session expired. Please sign in again.
        </div>
      )}

      {/* Clear separation between Local Dev Auth and Amazon Cognito */}
      {!localDisabled && (
        <div className="rounded-xl border border-[#E7DCC8] bg-white p-4 text-xs text-[#756B78] flex items-start gap-2.5 shadow-sm">
          <ShieldAlert className="w-4 h-4 text-[#D98216] shrink-0 mt-0.5" />
          <div>
            <strong className="text-[#24142F]">
              Local Development Authentication (Not Cognito):
            </strong>{" "}
            Sign-in issues a signed local-dev token (<code>fsdev.*</code>)
            restricted to development mode. Production deployments enforce Amazon
            Cognito RS256 JWKS access tokens and reject local-dev tokens.
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#E65C52]/40 bg-[#E65C52]/10 p-4 text-sm text-[#191820] flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-[#E65C52] mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {user && (
        <div className="rounded-xl border border-[#16866A]/40 bg-[#16866A]/10 p-4 text-sm text-[#191820]">
          Currently signed in as <strong>{user.display_name}</strong> (
          <code className="font-semibold text-[#16866A]">{user.role}</code>).
          Select another staff account below to switch roles.
        </div>
      )}

      {(cognitoConfigured || localDisabled) && (
        <form
          onSubmit={handleCognitoLogin}
          className="rounded-2xl border border-[#E7DCC8] bg-white p-6 shadow-sm space-y-4"
        >
          <h2 className="text-sm font-bold text-[#24142F]">
            Amazon Cognito Staff Sign In
          </h2>
          <div>
            <label className="block text-xs font-semibold text-[#24142F] mb-1">
              Email
            </label>
            <input
              type="email"
              required
              value={cognitoEmail}
              onChange={(e) => setCognitoEmail(e.target.value)}
              placeholder="name@organization.org"
              className="w-full rounded-lg border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-2 text-sm focus:border-[#D98216] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#24142F] mb-1">
              Password
            </label>
            <input
              type="password"
              required
              value={cognitoPassword}
              onChange={(e) => setCognitoPassword(e.target.value)}
              placeholder="Enter Cognito password"
              className="w-full rounded-lg border border-[#E7DCC8] bg-[#FFF8ED]/40 px-3 py-2 text-sm focus:border-[#D98216] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={cognitoLoading || !cognitoConfigured}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5A623] px-4 py-2 text-xs font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-50"
          >
            {cognitoLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <LogIn className="w-3.5 h-3.5" />
            )}
            <span>
              {cognitoConfigured
                ? "Sign In with Cognito"
                : "Cognito Not Configured"}
            </span>
          </button>
        </form>
      )}

      {!localDisabled && (
        <div className="rounded-2xl border border-[#E7DCC8] bg-white p-6 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-[#24142F]">
            Local Development Staff Accounts
          </h2>

          {loadingUsers ? (
            <div className="py-8 text-center text-sm text-[#756B78] flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#D98216]" />
              <span>Loading local accounts...</span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {localUsers.map((u) => (
                <div
                  key={u.user_id}
                  className="rounded-xl border border-[#E7DCC8] bg-[#FFF8ED]/50 p-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#FFF8ED]"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-[#24142F]">
                        {u.display_name}
                      </span>
                      <span className="rounded-full bg-[#24142F] px-2.5 py-0.5 text-[10px] font-bold text-[#F5A623]">
                        {u.role}
                      </span>
                    </div>
                    <div className="text-xs text-[#756B78] mt-0.5">
                      {u.email} · Events:{" "}
                      <code>{u.assigned_event_ids.join(", ") || "none"}</code>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={signingInId !== null}
                    onClick={() => handleLocalLogin(u)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5A623] px-3.5 py-2 text-xs font-bold text-[#191820] hover:bg-[#D98216] disabled:opacity-50 transition-colors"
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
      )}
    </div>
  );
}
