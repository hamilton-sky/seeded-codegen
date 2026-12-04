// The Toaster the pages share: shows the toasts of toast-store.ts through the UI kit's Toaster, and takes each away after
// TOAST_MS unless the pointer or the keyboard is on the stack. Mounted once, by main.tsx.
// Copied as is into every --ui app (src/web/runtime/toast.tsx).
import { useEffect, useState, useSyncExternalStore } from "react";
import { Toaster } from "../ui/index.tsx";
import { dismissToast, subscribeToasts, TOAST_MS, toastsSnapshot } from "./toast-store.ts";

export function ToastHost() {
  const toasts = useSyncExternalStore(subscribeToasts, toastsSnapshot, toastsSnapshot);
  const [held, setHeld] = useState(false);
  const ids = toasts.map((t) => t.id).join(",");
  useEffect(() => {
    if (held || ids === "") return undefined;
    const timers = ids.split(",").map((id) => setTimeout(() => dismissToast(id), TOAST_MS));
    return () => timers.forEach(clearTimeout);
  }, [held, ids]);
  return (
    <div
      onBlur={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      style={{ display: "contents" }}
    >
      <Toaster onDismiss={dismissToast} toasts={toasts} />
    </div>
  );
}
