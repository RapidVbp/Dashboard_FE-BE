"use client";

import React, { useLayoutEffect, useRef } from "react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  /** id of the dialog's heading, announced when it opens. */
  labelledBy: string;
  /** false = Escape and backdrop clicks do nothing (e.g. while a request is pending). */
  dismissable?: boolean;
  /** Width class, e.g. "max-w-md". */
  className?: string;
  children: React.ReactNode;
}

// Native <dialog> + showModal(): the browser traps focus, makes the page
// behind inert, handles Escape and puts focus back on close.
export default function Modal({
  open,
  onClose,
  labelledBy,
  dismissable = true,
  className = "max-w-md",
  children,
}: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  // Where the press started: a drag from inside the content that ends on the
  // backdrop also produces a click on the dialog, and must not close it.
  const pressedOnBackdrop = useRef(false);

  // Layout effect so close() runs before an unmount removes the node.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      // Escape closes the dialog natively, and a repeated Escape can't be
      // cancelled, so react to the close itself: if the parent still wants it
      // open, either ask to close or (not dismissable) reopen it.
      onClose={() => {
        if (!open) return;
        if (dismissable) onClose();
        else ref.current?.showModal();
      }}
      // A click on the dialog element itself (not its content) is the backdrop.
      onMouseDown={(e) => {
        pressedOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && pressedOnBackdrop.current && dismissable) onClose();
      }}
      className={`m-auto w-[calc(100%-2rem)] ${className} rounded-2xl bg-white shadow-2xl p-0 backdrop:bg-black/40 backdrop:backdrop-blur-sm`}
    >
      <div>{children}</div>
    </dialog>
  );
}
