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
    <div className="min-h-screen flex flex-col bg-[#FFF8ED] text-[#191820]">
      {/* Persistent High-Visibility India 112 Emergency Notice */}
      <div className="bg-[#191820] border-b-2 border-[#E65C52] px-4 py-2 text-center text-xs sm:text-sm text-[#FFF8ED]">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#E65C52] px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white">
            <PhoneCall className="w-3 h-3 shrink-0" />
            <span>Emergency 112</span>
          </span>
          <span>
            <strong className="text-[#FFF8ED]">Organiser Coordination Tool:</strong>{" "}
            <span className="text-[#FFF8ED]/90">
              Does not replace emergency services. For immediate life-threatening
              emergencies in India, call{" "}
            </span>
            <a
              href="tel:112"
              className="font-bold underline text-[#F5A623] hover:text-[#FFF8ED]"
            >
              112
            </a>{" "}
            <span className="text-[#FFF8ED]/90">directly.</span>
          </span>
        </div>
      </div>

      {/* Top Navigation — Deep Aubergine & Saffron */}
      <header className="bg-[#24142F] border-b border-[#3A234B] sticky top-0 z-30 shadow-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#F5A623] to-[#D98216] text-[#191820] shadow-sm">
              <ShieldAlert className="w-5 h-5" />
            </span>
            <div className="leading-tight">
              <span className="font-bold text-[#FFF8ED] tracking-tight text-base">
                FestiveSafe <span className="text-[#F5A623]">AI</span>
              </span>
              <span className="hidden sm:block text-[10px] text-[#B9A5D8] tracking-wide">
                Public Event Safety Platform
              </span>
            </div>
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
                      ? "bg-[#382148] text-[#F5A623] border border-[#F5A623]/30"
                      : "text-[#B9A5D8] hover:bg-[#321D40] hover:text-[#FFF8ED]"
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
              <div className="flex items-center gap-2.5">
                <div className="hidden sm:flex flex-col items-end text-right leading-tight">
                  <span className="text-xs font-semibold text-[#FFF8ED]">
                    {user.display_name}
                  </span>
                  <span className="text-[10px] font-medium text-[#F5A623]">
                    {user.role} ·{" "}
                    {user.auth_mode === "local_dev" ? "LOCAL_DEV" : "Cognito"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#B9A5D8]/35 bg-[#321D40] px-3 py-1.5 text-xs font-semibold text-[#FFF8ED] hover:bg-[#3F2650] transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#B9A5D8]/40 bg-[#321D40] px-3 py-1.5 text-xs font-semibold text-[#FFF8ED] hover:border-[#F5A623]/60 hover:text-[#F5A623] transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Staff Sign In</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="md:hidden p-2 rounded-lg text-[#B9A5D8] hover:bg-[#321D40] hover:text-[#FFF8ED]"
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
          <nav className="md:hidden border-t border-[#3A234B] bg-[#24142F] px-4 py-3 space-y-1">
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
                      ? "bg-[#382148] text-[#F5A623]"
                      : "text-[#B9A5D8] hover:bg-[#321D40] hover:text-[#FFF8ED]"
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

      <footer className="border-t border-[#3A234B] bg-[#191820] py-6 px-4 text-center text-xs text-[#B9A5D8]">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>
            <strong className="text-[#FFF8ED]">FestiveSafe AI</strong> · Public
            Attendee Reporting Requires No Account
          </span>
          <span>
            {user?.auth_mode === "cognito"
              ? "Amazon Cognito Staff Session"
              : "Local Development Mode (Mock AI & JSON Storage)"}
          </span>
        </div>
      </footer>
    </div>
  );
}
