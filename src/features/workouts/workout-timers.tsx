import { NativeSelect } from "@/components/ui/native-select";
import { formatDuration } from "@/lib/duration";
import { useState, useEffect, useRef } from "react";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { restSound, primeAudio } from "@/lib/device-feedback";
import { celebrationLevel } from "@/lib/celebrate";
import { RestAlertSettings } from "./rest-alert-settings";
import { toast } from "sonner";
import { Hourglass } from "lucide-react";
import { inputNumber } from "@/lib/numeric-input";
function useClock() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}
export function SessionTime({ started }: { started: string }) {
  const now = useClock();
  return (
    <span className="tabular-nums">
      {String(Math.floor(Math.max(0, now - new Date(started).getTime()) / 60000)).padStart(2, "0")}:
      {String(Math.floor(Math.max(0, now - new Date(started).getTime()) / 1000) % 60).padStart(
        2,
        "0",
      )}
    </span>
  );
}
export function HoldTimer({ started, onToggle }: { started: number | null; onToggle: () => void }) {
  const now = useClock();
  const { locale } = useI18n();
  return (
    <Button variant="outline" className="mt-3 w-full" onClick={onToggle}>
      {started
        ? `${locale === "ar" ? "إنهاء الثبات" : "Stop hold"} · ${formatDuration((now - started) / 1000)}`
        : locale === "ar"
          ? "بدء الثبات"
          : "Start hold"}
    </Button>
  );
}
export function RestTimer({
  end,
  seconds,
  locked,
  canStart,
  onChange,
  onDuration,
  ready,
}: {
  end: number;
  seconds: number;
  locked: boolean;
  /** Manual rest only makes sense once a set is logged. */
  canStart: boolean;
  onChange: (end: number) => void;
  onDuration: (n: number) => Promise<void>;
  ready: boolean;
}) {
  const now = useClock(),
    done = useRef(0),
    dock = useRef<HTMLDivElement>(null);
  const { locale, t } = useI18n();
  const [settings, setSettings] = useState(false),
    [custom, setCustom] = useState(String(seconds)),
    [saving, setSaving] = useState(false),
    [preferenceError, setPreferenceError] = useState("");
  const remaining = Math.max(0, Math.ceil((end - now) / 1000));
  // The ring measures against the length this rest started with. Only ±15 keeps that total
  // (it records the end it expects, which may arrive a render later); any other new end, such
  // as the next logged set, restarts it.
  const [rest, setRest] = useState<{ end: number; total: number; next?: number }>({
    end,
    total: remaining,
  });
  if (rest.end !== end) setRest({ end, total: end === rest.next ? rest.total : remaining });
  const adjust = (next: number) => {
    setRest({ ...rest, next });
    onChange(next);
  };
  useEffect(() => {
    if (end && now >= end && done.current !== end) {
      done.current = end;
      onChange(0);
      restSound();
      toast.success(t("restDone"));
      if (celebrationLevel() !== "off")
        dock.current?.animate([{ offset: 0, backgroundColor: "rgb(212 175 55 / 0.35)" }], {
          duration: 700,
          easing: "ease-out",
        });
    }
  }, [end, now, onChange, t]);
  if (locked) return null;
  return (
    <>
      <div
        ref={dock}
        data-rest-dock
        className="fixed inset-x-0 bottom-0 z-30 bg-card px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] md:inset-x-auto md:end-6 md:bottom-4 md:w-[min(48rem,calc(100%-8rem))] md:rounded-xl"
      >
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
          <label className={`text-xs text-muted-foreground ${remaining > 0 ? "hidden" : ""}`}>
            <span className="sr-only">{locale === "ar" ? "الراحة" : "Rest"}</span>
            <NativeSelect
              value={seconds}
              disabled={!ready || saving}
              onChange={(e) => {
                void onDuration(Number(e.target.value)).catch((e: Error) =>
                  setPreferenceError(e.message),
                );
              }}
            >
              {[
                30,
                60,
                90,
                120,
                180,
                ...(![30, 60, 90, 120, 180].includes(seconds) ? [seconds] : []),
              ].map((s) => (
                <option key={s} value={s}>
                  {formatDuration(s)}
                </option>
              ))}
            </NativeSelect>
          </label>
          <Button
            variant="ghost"
            size="icon"
            disabled={!ready || saving}
            aria-label={locale === "ar" ? "إعداد الراحة" : "Rest settings"}
            title={locale === "ar" ? "إعداد الراحة" : "Rest settings"}
            onClick={() => {
              setCustom(String(seconds));
              setPreferenceError("");
              setSettings(true);
            }}
          >
            <Hourglass className="text-gold" />
          </Button>
          {remaining > 0 ? (
            <>
              <div
                className="me-auto flex items-center gap-3"
                data-rest-final={remaining <= 10 || undefined}
              >
                {/* The ring empties as rest runs down; extended rest starts it full again. */}
                <svg aria-hidden viewBox="0 0 36 36" className="size-11 shrink-0 -rotate-90">
                  <circle
                    cx="18"
                    cy="18"
                    r="15.5"
                    fill="none"
                    strokeWidth="3"
                    className="stroke-raised"
                  />
                  <circle
                    cx="18"
                    cy="18"
                    r="15.5"
                    fill="none"
                    strokeWidth="3"
                    strokeLinecap="round"
                    pathLength={100}
                    strokeDasharray={`${Math.min(100, (remaining / Math.max(rest.total, remaining, 1)) * 100)} 100`}
                    className="stroke-gold transition-[stroke-dasharray] duration-1000 ease-linear motion-reduce:transition-none"
                  />
                </svg>
                <span>
                  <span className="block text-xs text-muted-foreground">
                    {locale === "ar" ? "راحة" : "Rest"}
                  </span>
                  <strong
                    dir="ltr"
                    className={`font-display text-3xl font-bold leading-8 tabular-nums transition-colors ${remaining <= 10 ? "text-gold" : "text-foreground"}`}
                  >
                    {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, "0")}
                  </strong>
                </span>
              </div>
              <div className="flex gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  className="border-transparent bg-background text-muted-foreground"
                  aria-label={locale === "ar" ? "تقليل الراحة 15 ثانية" : "Shorten rest 15 seconds"}
                  onClick={() => adjust(Math.max(now, end - 15000))}
                >
                  <bdi dir="ltr">−15</bdi>
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="border-transparent bg-background text-muted-foreground"
                  aria-label={locale === "ar" ? "زيادة الراحة 15 ثانية" : "Extend rest 15 seconds"}
                  onClick={() => adjust(end + 15000)}
                >
                  <bdi dir="ltr">+15</bdi>
                </Button>
                <Button variant="ghost" className="bg-raised px-2" onClick={() => onChange(0)}>
                  {t("skip")}
                </Button>
              </div>
            </>
          ) : (
            canStart && (
              <Button
                variant="outline"
                onClick={() => {
                  primeAudio();
                  onChange(Date.now() + seconds * 1000);
                }}
              >
                {locale === "ar" ? "بدء الراحة" : "Start rest"}
              </Button>
            )
          )}
        </div>
        {preferenceError && (
          <p role="alert" className="text-xs text-destructive">
            {preferenceError}
          </p>
        )}
      </div>
      <Sheet open={settings} onOpenChange={setSettings}>
        <SheetContent side="bottom" className="rounded-t-2xl p-5">
          <div className="mx-auto max-w-lg space-y-4">
            <SheetTitle>
              {locale === "ar" ? "راحة هذا التمرين" : "Rest for this exercise slot"}
            </SheetTitle>
            <SheetDescription>
              {locale === "ar"
                ? "يُحفظ لهذا العضو وهذه الخانة. لا تتغير بقية التمارين. المدة من 15 إلى 600 ثانية."
                : "Saved for this member and slot. Other exercises keep their settings. Choose 15–600 seconds."}
            </SheetDescription>
            <label className="block text-sm">
              {locale === "ar" ? "الثواني" : "Seconds"}
              <Input
                inputMode="numeric"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
              />
            </label>
            <RestAlertSettings />
            {preferenceError && (
              <p role="alert" className="text-sm text-destructive">
                {preferenceError}
              </p>
            )}
            <Button
              disabled={saving}
              className="w-full"
              onClick={() => {
                setSaving(true);
                setPreferenceError("");
                void Promise.resolve()
                  .then(async () => {
                    const value = inputNumber(custom, {
                      label: "Rest seconds",
                      min: 15,
                      max: 600,
                      integer: true,
                    });
                    if (value == null) throw new Error("Enter rest seconds.");
                    await onDuration(value);
                    setSettings(false);
                  })
                  .catch((e: Error) => setPreferenceError(e.message))
                  .finally(() => setSaving(false));
              }}
            >
              {t("save")}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
