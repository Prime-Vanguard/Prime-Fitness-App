import { useEffect, useRef, useState } from "react";
import { appPath } from "@/lib/app-path";
import { rememberInstallPrompt, type InstallEvent } from "@/lib/install-prompt";
import { useI18n } from "@/lib/i18n";
import { Button } from "./ui/button";

export function PwaRegistration() {
  const { locale } = useI18n();
  const [updateReady, setUpdateReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [updating, setUpdating] = useState(false);
  const waitingRef = useRef<ServiceWorker | null>(null);
  const pendingRef = useRef(false);
  useEffect(() => {
    let disposed = false;
    let registration: ServiceWorkerRegistration | undefined;
    let installing: ServiceWorker | null = null;
    const prompt = (event: Event) => {
      event.preventDefault();
      rememberInstallPrompt(event as InstallEvent);
    };
    const checkWaiting = () => {
      if (disposed) return;
      waitingRef.current =
        registration?.waiting ?? (installing?.state === "installed" ? installing : null);
      const ready = !!navigator.serviceWorker.controller && !!waitingRef.current;
      // Sticky: the worker leaves "waiting" as it activates, before controllerchange fires.
      if (ready) pendingRef.current = true;
      setUpdateReady(ready);
    };
    // Once any tab activates the update, reload so no page runs old code against new assets.
    const onControllerChange = () => {
      if (pendingRef.current) window.location.reload();
      else checkWaiting();
    };
    const observeInstall = () => {
      installing?.removeEventListener("statechange", checkWaiting);
      installing = registration?.installing ?? null;
      installing?.addEventListener("statechange", checkWaiting);
      checkWaiting();
    };
    window.addEventListener("beforeinstallprompt", prompt);
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
      void navigator.serviceWorker
        .register(appPath("sw.js"), { scope: appPath(""), updateViaCache: "none" })
        .then((registered) => {
          if (disposed) return;
          registration = registered;
          registration.addEventListener("updatefound", observeInstall);
          observeInstall();
        })
        .catch(console.error);
    }
    return () => {
      disposed = true;
      window.removeEventListener("beforeinstallprompt", prompt);
      navigator.serviceWorker?.removeEventListener("controllerchange", onControllerChange);
      registration?.removeEventListener("updatefound", observeInstall);
      installing?.removeEventListener("statechange", checkWaiting);
    };
  }, []);
  if (!updateReady || dismissed) return null;
  const arabic = locale === "ar";
  return (
    <aside className="fixed inset-x-3 bottom-20 z-40 mx-auto flex max-w-lg items-center gap-2 rounded-xl border border-border bg-card p-3 shadow-lg md:bottom-4">
      <p className="grow text-sm" role="status">
        <strong>{arabic ? "تحديث التطبيق جاهز." : "App update ready."}</strong>{" "}
        {arabic ? "احفظ أي تعديلات مفتوحة الأول." : "Save any open forms first."}
      </p>
      <Button
        size="sm"
        disabled={updating}
        onClick={() => {
          setUpdating(true);
          waitingRef.current?.postMessage({ type: "SKIP_WAITING" });
        }}
      >
        {arabic ? "حدّث دلوقتي" : "Update now"}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setDismissed(true)}>
        {arabic ? "إخفاء" : "Dismiss"}
      </Button>
    </aside>
  );
}
