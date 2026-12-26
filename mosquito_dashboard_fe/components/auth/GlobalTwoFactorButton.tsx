"use client";

import React, { useId, useState } from "react";
import { Loader2, ShieldAlert, X } from "lucide-react";
import Modal from "@/components/modal/Modal";
import { useSecuritySettings, useSetSecuritySettings } from "@/hooks/authentication";
import { useRole } from "@/hooks/useRole";

// SUPER_ADMIN master switch: turns the email-code sign-in requirement on or
// off for the WHOLE app. Off = nobody is challenged; everyone's personal
// preference is kept and applies again when re-enabled. A button that shows
// the current state and asks to confirm in a modal. Renders null for
// everyone else.
export default function GlobalTwoFactorButton() {
  const { canManageSystem } = useRole();
  const { data, isLoading } = useSecuritySettings();
  const setSettings = useSetSecuritySettings();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const titleId = useId();

  if (!canManageSystem) return null;

  const enabled = Boolean(data?.two_factor_login_enabled);
  const pending = setSettings.isPending;
  const close = () => { if (!pending) { setOpen(false); setError(null); } };

  const confirm = () => {
    setError(null);
    setSettings.mutate(
      { two_factor_login_enabled: !enabled },
      {
        onSuccess: (res) => {
          if (!res.success) {
            setError(res.error);
            return;
          }
          setOpen(false);
          setNotice(res.two_factor_login_enabled
            ? "Sign-in codes are on for the whole app."
            : "Sign-in codes are off for the whole app.");
        },
      }
    );
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={isLoading}
        className={`flex items-center gap-2 self-end rounded-lg border px-3 py-2 text-[13px] font-semibold transition-colors disabled:opacity-50 ${
          enabled
            ? "border-green-300 bg-green-50 text-green-800 hover:bg-green-100"
            : "border-red-300 bg-red-50 text-red-700 hover:bg-red-100"
        }`}
      >
        <ShieldAlert size={15} />
        Sign-in codes for everyone
        <span className={`text-xs font-semibold rounded-full px-2 py-0.5 ${
          enabled ? "bg-green-600 text-white" : "bg-red-600 text-white"
        }`}>
          {isLoading ? "…" : enabled ? "On" : "Off"}
        </span>
      </button>
      <span role="status" className="sr-only">{notice}</span>

      <Modal open={open} onClose={close} dismissable={!pending} labelledBy={titleId}>
        <div className="font-raleway text-left">
          <div className="flex items-center justify-between px-6 pt-5">
            <h2 id={titleId} className="text-base font-semibold text-gray-900">
              Turn sign-in codes {enabled ? "off" : "on"} for everyone?
            </h2>
            <button type="button" onClick={close} disabled={pending} aria-label="Close"
              className="p-1 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 disabled:opacity-50">
              <X size={18} />
            </button>
          </div>
          <div className="px-6 py-4 flex flex-col gap-2 text-sm text-gray-600">
            {enabled ? (
              <p>No one will be asked for an email code when they sign in, across the whole dashboard.</p>
            ) : (
              <p>Users who have two-factor turned on will be asked for an email code when they sign in again.</p>
            )}
            <p className="text-xs text-gray-500">
              Each user&apos;s own preference is kept either way, and applies whenever this is on.
            </p>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          </div>
          <div className="flex justify-end gap-3 px-6 pb-5">
            <button type="button" onClick={close} disabled={pending}
              className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg disabled:opacity-50">
              Cancel
            </button>
            <button type="button" onClick={confirm} disabled={pending}
              className={`px-5 py-2 text-sm font-medium text-white rounded-lg flex items-center gap-2 disabled:opacity-50 ${
                enabled ? "bg-red-600 hover:bg-red-700" : "bg-primary hover:bg-primary/90"
              }`}>
              {pending && <Loader2 size={14} className="animate-spin" />}
              Turn {enabled ? "off" : "on"} for everyone
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
