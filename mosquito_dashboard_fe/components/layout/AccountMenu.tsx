"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, LogOut, Settings, User } from "lucide-react";
import { useCurrentUser } from "@/hooks/authentication";
import LogoutModal from "@/components/auth/LogoutModal";

const roleLabel = (role?: string) =>
  role === "SUPER_ADMIN" ? "Super Admin" : role === "ADMIN" ? "Cluster Admin" : "User";

// Navbar avatar + dropdown (next to the notification bell). Same
// open/close behaviour as NotificationBell.
export default function AccountMenu() {
  const { data: user } = useCurrentUser();
  const [open, setOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();

  // Close on route change (render-phase adjustment — no effect needed).
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    if (open) setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); buttonRef.current?.focus(); }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const name = user ? [user.first_name, user.last_name].filter(Boolean).join(" ") || "User" : "";
  const initials = user
    ? [user.first_name?.[0], user.last_name?.[0]].filter(Boolean).join("").toUpperCase() || "?"
    : "";

  const item = "flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg transition-colors w-full text-left";

  return (
    <div ref={containerRef} className="relative shrink-0 font-raleway">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Account menu"
        aria-haspopup="true"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full bg-gray-100 p-1 pr-3 hover:bg-gray-200 transition-colors"
      >
        <span className="w-8 h-8 rounded-full bg-linear-to-r from-secondary to-primary text-white flex items-center justify-center text-xs font-bold shrink-0">
          {initials}
        </span>
        {/* Name + role beside the avatar; avatar only on small screens. */}
        <span className="hidden md:flex flex-col items-start leading-tight text-left max-w-40">
          <span className="text-[13px] font-semibold text-gray-900 truncate max-w-full">{name}</span>
          {user && <span className="text-[11px] text-gray-500">{roleLabel(user.role)}</span>}
        </span>
        <ChevronDown size={14} className={`text-gray-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-64 max-w-[calc(100vw-1rem)] rounded-xl border border-secondary/15 bg-white shadow-lg overflow-hidden">
          <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100">
            <span className="w-10 h-10 rounded-full bg-linear-to-r from-secondary to-primary text-white flex items-center justify-center text-sm font-bold shrink-0">
              {initials}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-900 truncate">{name}</p>
              <p className="text-xs text-gray-500 truncate">{user?.email}</p>
              {user && <p className="text-[11px] font-semibold text-primary mt-0.5">{roleLabel(user.role)}</p>}
            </div>
          </div>
          <div className="p-2 flex flex-col gap-0.5">
            <Link href="/profile" className={`${item} text-gray-700 hover:bg-gray-50`}>
              <User size={16} className="text-gray-400" /> My Profile
            </Link>
            <Link href="/settings" className={`${item} text-gray-700 hover:bg-gray-50`}>
              <Settings size={16} className="text-gray-400" /> Settings
            </Link>
            <div className="my-1 border-t border-gray-100" />
            <button type="button" onClick={() => { setOpen(false); setConfirmLogout(true); }}
              className={`${item} text-red-600 hover:bg-red-50`}>
              <LogOut size={16} /> Log out
            </button>
          </div>
        </div>
      )}

      <LogoutModal open={confirmLogout} onClose={() => setConfirmLogout(false)} />
    </div>
  );
}
