"use client";

import {
  CalendarCog,
  ClipboardList,
  LogIn,
  LogOut,
  Menu,
  PhoneCall,
  QrCode,
  SearchCheck,
  ShieldAlert,
  UserCheck,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/lib/auth";
import type { AuthenticatedRole } from "@/lib/types";

interface NavItem {
  href: string;
  label: string;
  icon: typeof ShieldAlert;
  roles?: readonly AuthenticatedRole[];
}

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Overview", icon: ShieldAlert },
  {
    href: "/events",
    label: "Events & QR",
    icon: CalendarCog,
    roles: ["EVENT_ADMIN"],
  },
  { href: "/report", label: "Report Issue", icon: QrCode },
  { href: "/status", label: "Check Status", icon: SearchCheck },
  {
    href: "/coordinator",
    label: "Coordinator Queue",
    icon: ClipboardList,
    roles: ["COORDINATOR", "EVENT_ADMIN"],
  },
  {
    href: "/responder",
    label: "Responder",
    icon: UserCheck,
    roles: ["RESPONDER"],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleNav = NAV_ITEMS.filter((item) => {
    if (!item.roles) return true;
    return user ? item.roles.includes(user.role) : false;
  });

  function handleLogout() {
    logout();
    router.push("/login");
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Persistent India 112 Emergency Notice */}
      <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-center text-xs sm:text-sm text-amber-950">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <PhoneCall className="w-3.5 h-3.5 text-amber-700 shrink-0" />
          <span>
            <strong>Organiser Coordination Tool:</strong> FestiveSafe AI does
            not replace emergency services. For immediate life-threatening
            emergencies in India, call{" "}
            <a href="tel:112" className="font-bold underline">
              112
            </a>{" "}
            directly.
          </span>
        </span>
      </div>

      {/* Top Navigation */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
              <ShieldAlert className="w-5 h-5" />
            </span>
            <span className="font-bold text-slate-900 tracking-tight">
              FestiveSafe <span className="text-indigo-600">AI</span>
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                    active
                      ? "bg-indigo-50 text-indigo-700"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {user ? (
              <div className="flex items-center gap-2">
                <div className="hidden sm:flex flex-col items-end text-right leading-tight">
                  <span className="text-xs font-semibold text-slate-900">
                    {user.display_name}
                  </span>
                  <span className="text-[10px] font-medium text-indigo-700">
                    {user.role} ·{" "}
                    {user.auth_mode === "local_dev" ? "LOCAL_DEV" : "Cognito"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="md:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Toggle navigation menu"
            >
              {mobileOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <Menu className="w-5 h-5" />
              )}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <nav className="md:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium ${
                    active
                      ? "bg-indigo-50 text-indigo-700"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-slate-200 bg-white py-5 px-4 text-center text-xs text-slate-500">
        FestiveSafe AI · Event Safety Incident Coordination ·{" "}
        {user?.auth_mode === "cognito"
          ? "Amazon Cognito Authenticated"
          : "Local Development Mode (No AWS resources deployed)"}
      </footer>
    </div>
  );
}
