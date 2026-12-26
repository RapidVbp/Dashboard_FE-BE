"use client";

import React, { useId } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import Modal from "@/components/modal/Modal";
import { useAuthStore } from "@/store/authStore";
import { useUiStore } from "@/store/uiStore";

// "Are you sure?" before signing out. Used by the navbar account menu and
// the sidebar account flyout.
export default function LogoutModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const titleId = useId();
  const router = useRouter();
  const logout = useAuthStore((s) => s.logout);
  const closeSidebar = useUiStore((s) => s.closeSidebar);

  const confirm = () => {
    onClose();
    closeSidebar();
    logout();
    router.push("/login");
  };

  return (
    <Modal open={open} onClose={onClose} labelledBy={titleId} className="max-w-sm">
      <div className="font-raleway text-left p-6 flex flex-col items-center text-center gap-3">
        <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center">
          <LogOut size={22} />
        </div>
        <h2 id={titleId} className="text-base font-semibold text-gray-900">Log out?</h2>
        <p className="text-sm text-gray-500">You&apos;ll need to sign in again to use the dashboard.</p>
        <div className="flex w-full gap-3 mt-2">
          <button type="button" onClick={onClose} autoFocus
            className="flex-1 px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg">
            Cancel
          </button>
          <button type="button" onClick={confirm}
            className="flex-1 px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg">
            Log out
          </button>
        </div>
      </div>
    </Modal>
  );
}
