"use client";

import React, { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import GlobalTwoFactorButton from "@/components/auth/GlobalTwoFactorButton";
import TwoFactorCard from "@/components/auth/TwoFactorCard";
import NotificationPreferencesCard from "@/components/notifications/NotificationPreferences";
import AlertSettingsCard from "@/components/notifications/AlertSettingsCard";
import { useRole } from "@/hooks/useRole";
import PageTabs from '@/components/ui/PageTabs'

// Settings = sign-in security (per-user 2FA) + how the system talks to you
// (and, for super admins, when it alerts everyone). Identity and password
// live on /profile. Same pill tabs as Historical Data; ?tab=notifications
// opens the second tab.
const TABS = [
  { id: "security", label: "Security", hint: "Two-factor sign-in for your account." },
  { id: "notifications", label: "Notifications", hint: "Which alerts you receive and how they reach you." },
  // Super admins only: system-wide thresholds that alert everyone.
  { id: "thresholds", label: "System Alert Thresholds", hint: "When the system raises alerts for everyone." },
] as const;

function SettingsTabs() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { canManageSystem } = useRole();
  const tabs = canManageSystem ? TABS : TABS.filter((t) => t.id !== "thresholds");
  const current = tabs.find((t) => t.id === params.get("tab")) ?? tabs[0];
  const active = current.id;

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-6">
      <div className="flex flex-col gap-4">
        <div>
          <h1 id="page-title" className="text-xl font-semibold text-gray-900">Settings</h1>
          <p className="text-sm text-gray-500 mt-1">{current.hint}</p>
        </div>

        <PageTabs tabs={tabs} active={active} onChange={(id) => router.replace(id === "security" ? pathname : `${pathname}?tab=${id}`, { scroll: false })} label="Settings" />
      </div>

      <div id={`panel-${active}`} role="tabpanel" aria-labelledby={`tab-${active}`} className="flex flex-col gap-6">
        {active === "security" ? (
          <>
            {/* SUPER_ADMIN only — renders null for everyone else */}
            <GlobalTwoFactorButton />
            <TwoFactorCard />
          </>
        ) : active === "notifications" ? (
          <NotificationPreferencesCard />
        ) : (
          <AlertSettingsCard />
        )}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense>
      <SettingsTabs />
    </Suspense>
  );
}
