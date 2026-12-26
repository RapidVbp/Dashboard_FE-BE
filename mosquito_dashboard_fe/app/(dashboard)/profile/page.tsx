"use client";

import React, { Suspense, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, KeyRound, Mail, MapPin, Shield, UserRound } from "lucide-react";
import Skeleton from "react-loading-skeleton";
import { useChangePassword, useCurrentUser, useUpdateProfile } from "@/hooks/authentication";
import { useAuthStore } from "@/store/authStore";
import "react-loading-skeleton/dist/skeleton.css";

// Mirrors the registration/reset policy so errors surface before the request.
// Also drives the live checklist under "New password".
const PASSWORD_RULES = [
  { label: "At least 8 characters", test: (p: string) => p.length >= 8, error: "Password must be at least 8 characters." },
  { label: "A letter", test: (p: string) => /[a-zA-Z]/.test(p), error: "Password must contain at least one letter." },
  { label: "A number", test: (p: string) => /[0-9]/.test(p), error: "Password must contain at least one number." },
  { label: "An uppercase letter", test: (p: string) => /[A-Z]/.test(p), error: "Password must contain at least one uppercase letter." },
];

function validatePassword(password: string): string | null {
  return PASSWORD_RULES.find((r) => !r.test(password))?.error ?? null;
}

const TABS = [
  { id: "details", label: "Personal details", icon: UserRound },
  { id: "password", label: "Password", icon: KeyRound },
] as const;

const roleLabel = (role?: string) =>
  role === "SUPER_ADMIN" ? "Super Admin" : role === "ADMIN" ? "Cluster Admin" : "User";

const inputClass =
  "w-full py-2.5 px-3 border border-gray focus:ring-0 placeholder:text-sm text-sm focus:border-primary focus:outline-none rounded-md";

function Banner({ tone, children }: { tone: "error" | "success"; children: React.ReactNode }) {
  const styles =
    tone === "error"
      ? "bg-red-50 border-red-200 text-red-700"
      : "bg-green-50 border-green-200 text-green-700";
  // Errors are alerts (announced on insert); success is visual only, announced
  // through an always-mounted status region next to it.
  return (
    <div role={tone === "error" ? "alert" : undefined} aria-hidden={tone === "success" ? true : undefined}
      className={`rounded-md border text-sm px-3 py-2.5 ${styles}`}>{children}</div>
  );
}

function ProfileTabs() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = params.get("tab") === "password" ? "password" : "details";
  const logout = useAuthStore((s) => s.logout);
  const { data: user, isLoading } = useCurrentUser();
  const updateProfile = useUpdateProfile();
  const changePassword = useChangePassword();

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [profileError, setProfileError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Seed the form once the user loads (and re-seed after an external refresh).
  // Adjusted during render, per https://react.dev/learn/you-might-not-need-an-effect.
  const [syncedUser, setSyncedUser] = useState<typeof user>(undefined);
  if (user !== syncedUser) {
    setSyncedUser(user);
    if (user) {
      setFirstName(user.first_name ?? "");
      setLastName(user.last_name ?? "");
    }
  }

  const initials = `${(user?.first_name ?? "?")[0] ?? ""}${(user?.last_name ?? "")[0] ?? ""}`.toUpperCase();
  const namesDirty =
    !!user && (firstName.trim() !== (user.first_name ?? "") || lastName.trim() !== (user.last_name ?? ""));

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    if (firstName.trim().length < 2 || lastName.trim().length < 2) {
      setProfileError("First and last name must each be at least 2 characters.");
      return;
    }
    updateProfile.mutate(
      { first_name: firstName.trim(), last_name: lastName.trim() },
      {
        onSuccess: (res) => {
          if (!res.success) {
            setProfileError(res.error);
          }
        },
        onError: () => setProfileError("Something went wrong. Please try again."),
      }
    );
  };

  const handleChangePassword = (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    const policyError = validatePassword(newPassword);
    if (policyError) {
      setPasswordError(policyError);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }
    changePassword.mutate(
      { current_password: currentPassword, new_password: newPassword },
      {
        onSuccess: (res) => {
          if (res.success) {
            // The backend invalidated every session — sign back in.
            logout();
            router.replace("/login");
          } else {
            setPasswordError(res.error);
          }
        },
        onError: () => setPasswordError("Something went wrong. Please try again."),
      }
    );
  };

  return (
    <div className="w-full flex flex-col bg-white font-raleway rounded-lg py-6 px-4 sm:py-8 sm:px-8 gap-6">
      <div>
        <h1 id="page-title" className="text-xl font-semibold text-gray-900">My Profile</h1>
        <p className="text-sm text-gray-500 mt-1">Your account details, name and password.</p>
      </div>

      {/* Identity card */}
      <div className="rounded-xl overflow-hidden border border-gray-200">
        {/* Same photo as the login page, framed on the mosquito; a light blue wash keeps the brand colour. */}
        <div className="relative h-32 bg-primary bg-cover bg-[position:40%_42%]"
          style={{ backgroundImage: "url('/images/loginimage.png')" }} aria-hidden="true">
          <div className="absolute inset-0 bg-linear-to-r from-secondary/40 to-primary/20" />
        </div>
        <div className="px-5 pb-5">
          <div className="relative flex items-end justify-between gap-3 -mt-8">
            <div className="w-16 h-16 rounded-full ring-4 ring-white bg-linear-to-r from-secondary to-primary text-white flex items-center justify-center text-xl font-bold shrink-0">
              {isLoading ? "…" : initials || "?"}
            </div>
            <span className="flex items-center gap-1.5 rounded-full bg-primary/10 text-primary text-xs font-semibold px-3 py-1">
              <Shield size={13} />
              {isLoading ? "…" : roleLabel(user?.role)}
            </span>
          </div>
          <p className="mt-3 text-base font-semibold text-gray-900 truncate">
            {isLoading ? <Skeleton width={160} /> : `${user?.first_name ?? ""} ${user?.last_name ?? ""}`}
          </p>
          <div className="flex flex-wrap gap-x-5 gap-y-1 mt-1 text-sm text-gray-500">
            <span className="flex items-center gap-1.5 min-w-0">
              <Mail size={14} className="shrink-0" />
              <span className="truncate">{isLoading ? <Skeleton width={140} /> : user?.email}</span>
            </span>
            {user?.cluster?.name && (
              <span className="flex items-center gap-1.5">
                <MapPin size={14} className="shrink-0" />
                {user.cluster.name}
              </span>
            )}
          </div>
        </div>
      </div>

      <div role="tablist" aria-label="Profile" className="flex self-start rounded-lg bg-gray-100 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => router.replace(t.id === "details" ? pathname : `${pathname}?tab=${t.id}`, { scroll: false })}
            className={`flex items-center gap-1.5 px-4 py-1.5 rounded-md text-[13px] font-semibold whitespace-nowrap transition ${
              tab === t.id ? "bg-linear-to-r from-secondary to-primary text-white shadow-sm" : "text-gray-500 hover:text-gray-700"
            }`}
          >
            <t.icon size={14} />
            {t.label}
          </button>
        ))}
      </div>

      <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="max-w-2xl">
        {tab === "details" ? (
          <form onSubmit={handleSaveProfile} className="flex flex-col gap-4">
            {profileError && <Banner tone="error">{profileError}</Banner>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="first_name" className="text-dark text-sm mb-2 font-medium block">First name</label>
                <input id="first_name" value={firstName} maxLength={50}
                       onChange={(e) => setFirstName(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label htmlFor="last_name" className="text-dark text-sm mb-2 font-medium block">Last name</label>
                <input id="last_name" value={lastName} maxLength={50}
                       onChange={(e) => setLastName(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label htmlFor="email" className="text-dark text-sm mb-2 font-medium block">Email</label>
                <input id="email" value={user?.email ?? ""} readOnly
                       className={`${inputClass} bg-gray-50 text-gray-500 cursor-not-allowed`} />
              </div>
              <div>
                <label htmlFor="role" className="text-dark text-sm mb-2 font-medium block">Role</label>
                <input id="role" value={user ? roleLabel(user.role) : ""} readOnly
                       className={`${inputClass} bg-gray-50 text-gray-500 cursor-not-allowed`} />
              </div>
            </div>
            <p className="text-xs text-gray-400 -mt-1">
              Email and role can only be changed by an administrator.
            </p>
            <div className="flex items-center gap-3 border-t border-gray-100 pt-4">
              <button
                type="submit"
                disabled={updateProfile.isPending || !namesDirty}
                className="py-2.5 px-4 flex items-center justify-center bg-linear-to-r from-secondary to-primary font-semibold text-white text-sm rounded-md disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {updateProfile.isPending ? <div className="spinner1" /> : "Save changes"}
              </button>
              {namesDirty && (
                <button type="button" onClick={() => { setFirstName(user?.first_name ?? ""); setLastName(user?.last_name ?? ""); setProfileError(null); }}
                  className="py-2.5 px-4 text-sm font-medium text-gray-600 hover:text-gray-800">
                  Discard
                </button>
              )}
            </div>
          </form>
        ) : (
          <form onSubmit={handleChangePassword} className="flex flex-col gap-4 max-w-md">
            {passwordError && <Banner tone="error">{passwordError}</Banner>}
            <div>
              <label htmlFor="current_password" className="text-dark text-sm mb-2 font-medium block">Current password</label>
              <input id="current_password" type="password" autoComplete="current-password"
                     value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)}
                     required className={inputClass} />
            </div>
            <div>
              <label htmlFor="new_password" className="text-dark text-sm mb-2 font-medium block">New password</label>
              <input id="new_password" type="password" autoComplete="new-password" aria-describedby="password_rules"
                     value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
                     required className={inputClass} />
              <ul id="password_rules" className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                {PASSWORD_RULES.map((r) => {
                  const ok = r.test(newPassword);
                  return (
                    <li key={r.label} className={`flex items-center gap-1.5 ${ok ? "text-green-600" : "text-gray-400"}`}>
                      <Check size={12} className={ok ? "" : "opacity-40"} />
                      {r.label}
                    </li>
                  );
                })}
              </ul>
            </div>
            <div>
              <label htmlFor="confirm_password" className="text-dark text-sm mb-2 font-medium block">Confirm new password</label>
              <input id="confirm_password" type="password" autoComplete="new-password"
                     value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}
                     required className={inputClass} />
              {confirmPassword && confirmPassword !== newPassword && (
                <p className="mt-1.5 text-xs text-red-500">Passwords don&apos;t match yet.</p>
              )}
            </div>
            <p className="text-xs text-gray-400 -mt-1">
              Changing your password signs you out everywhere.
            </p>
            <div className="border-t border-gray-100 pt-4">
              <button
                type="submit"
                disabled={changePassword.isPending || !currentPassword || !newPassword || !confirmPassword}
                className="py-2.5 px-4 flex items-center justify-center bg-linear-to-r from-secondary to-primary font-semibold text-white text-sm rounded-md disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {changePassword.isPending ? <div className="spinner1" /> : "Change password"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// ?tab=password opens the password tab.
export default function ProfilePage() {
  return (
    <Suspense>
      <ProfileTabs />
    </Suspense>
  );
}
