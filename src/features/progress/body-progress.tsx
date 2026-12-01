import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useUnits } from "@/hooks/use-units";
import { useTrainingFeatures } from "@/hooks/use-training-features";
import { useMemberData, retainMemberRows, beginMemberRead } from "@/hooks/use-member-data";
import { useActivityDay } from "@/hooks/use-activity-day";
import { useI18n } from "@/lib/i18n";
import { queueMemberWrites, syncMemberEntries } from "@/features/offline/member-store";
import { bodyInput } from "@/lib/numeric-input";
import { displayWeight, displayLength, weightUnit, lengthUnit, formatMeasure } from "@/lib/units";
import { overlayPendingRecords } from "@/features/offline/member-records";
import { validActivityDate } from "@/features/programs/training-search";
import { fetchAll } from "@/lib/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { DeferredProgressChart } from "@/features/progress/deferred-progress-chart";
import { saveNativeMeasurement } from "@/features/progress/measurement-write";
import { RecordComparison } from "@/features/progress/record-comparison";
import { LoadingPlaceholder } from "@/components/loading-placeholder";

export function BodyProgress({ userId }: { userId: string }) {
  const { t, locale } = useI18n(),
    ar = locale === "ar",
    l = (en: string, arabic: string) => (ar ? arabic : en);
  const units = useUnits(userId),
    today = useActivityDay(),
    qc = useQueryClient();
  const { data: features } = useTrainingFeatures(userId),
    { state: local } = useMemberData(userId);
  const [open, setOpen] = useState(false),
    [day, setDay] = useState(today),
    [entryUnits, setEntryUnits] = useState(units),
    [f, setF] = useState({ weight_kg: "", waist_cm: "", body_fat_pct: "" }),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false),
    [metric, setMetric] = useState<"weight_kg" | "waist_cm" | "body_fat_pct">("weight_kg"),
    [saved, setSaved] = useState("");
  const lock = useRef(false),
    dirty = Object.values(f).some((value) => value !== "");
  const key = ["body", userId];
  const draftIdentity = useRef<{ signature: string; id: string } | null>(null);
  const query = useQuery({
    queryKey: [...key, !!features?.offline],
    enabled: !features?.offline || navigator.onLine,
    queryFn: async () => {
      const cacheToken = features?.offline ? await beginMemberRead(userId) : {};
      const rows = await fetchAll(
        (from, to) =>
          supabase
            .from("body_measurements")
            .select("*")
            .eq("member_id", userId)
            .order("measured_on")
            .order("id")
            .range(from, to),
        (r) => r.id,
      );
      if (features?.offline) await retainMemberRows(userId, "body_measurements", rows, cacheToken);
      return rows;
    },
  });
  const cached = (local.records.body_measurements ?? []) as NonNullable<typeof query.data>;
  const rows = features?.offline
    ? navigator.onLine && query.data
      ? overlayPendingRecords(
          query.data,
          cached,
          local.queue.filter((m) => m.entity === "body_measurements"),
        )
      : cached
    : (query.data ?? []);
  const ordered = rows
    .slice()
    .sort((a, b) => b.measured_on.localeCompare(a.measured_on) || b.id.localeCompare(a.id));
  // A device cache can contain only recent or pending entries, so missing values
  // are definitive only after a successful online history read.
  const completeHistory = navigator.onLine && query.data !== undefined && !query.error;
  const loadingHistory = !ordered.length && query.data === undefined && query.isFetching;
  const pending = new Map(
    local.queue.filter((m) => m.entity === "body_measurements").map((m) => [m.record_id, m.status]),
  );
  const unit =
    metric === "body_fat_pct"
      ? "%"
      : metric === "weight_kg"
        ? weightUnit(units)
        : lengthUnit(units);
  const label =
    metric === "weight_kg" ? t("weight") : metric === "waist_cm" ? t("waist") : t("bodyFat");
  const value = (row: (typeof ordered)[number], field: typeof metric) =>
    row[field] == null
      ? null
      : formatMeasure(
          field === "weight_kg"
            ? displayWeight(Number(row[field]), units)
            : field === "waist_cm"
              ? displayLength(Number(row[field]), units)
              : Number(row[field]),
        );
  const series = ordered
    .filter((row) => row[metric] != null)
    .slice()
    .reverse()
    .map((row) => ({ date: row.measured_on, value: value(row, metric)! }));
  function begin() {
    if (!dirty) {
      setDay(today);
      setEntryUnits(units);
    }
    setSaved("");
    setOpen(true);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    setError("");
    try {
      if (!validActivityDate(day) || day > today)
        throw new Error(
          l(
            "Choose a valid measurement date, today or earlier.",
            "اختر تاريخ قياس صحيحًا لا يتجاوز اليوم.",
          ),
        );
      const values = bodyInput(f, entryUnits),
        signature = JSON.stringify({ member_id: userId, measured_on: day, ...values });
      if (draftIdentity.current?.signature !== signature)
        draftIdentity.current = { signature, id: crypto.randomUUID() };
      const payload = {
        id: draftIdentity.current.id,
        member_id: userId,
        measured_on: day,
        ...values,
      };
      if (features?.offline) {
        await queueMemberWrites(userId, [
          { entity: "body_measurements", op: "put", record: payload },
        ]);
        void syncMemberEntries(userId).catch(() => {});
      } else {
        await saveNativeMeasurement(userId, payload);
      }
      setF({ weight_kg: "", waist_cm: "", body_fat_pct: "" });
      draftIdentity.current = null;
      setOpen(false);
      setSaved(l("Measurement saved", "تم حفظ القياس"));
      await qc.invalidateQueries({ queryKey: key });
    } catch (cause) {
      setError(
        (cause as { message?: string } | null)?.message ??
          l("Could not save the measurement.", "تعذر حفظ القياس."),
      );
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  return (
    <section className="mt-6 space-y-4" data-stitch-body-workspace>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold">{t("body")}</h2>
        <Button onClick={begin}>{l("Add measurements", "إضافة قياسات")}</Button>
      </div>
      {loadingHistory ? (
        <LoadingPlaceholder label={l("Loading measurements…", "جارٍ تحميل القياسات…")} />
      ) : (
        <dl
          className="grid grid-cols-3 rounded-xl bg-card py-3 [&>*+*]:border-s [&>*+*]:border-border"
          data-stitch-body-metrics
        >
          {(["weight_kg", "waist_cm", "body_fat_pct"] as const).map((field) => {
            const latest = ordered.find((row) => row[field] != null);
            const previous =
              latest &&
              ordered.find((row) => row[field] != null && row.measured_on < latest.measured_on);
            return (
              <div key={field} className="min-w-0 px-3">
                <dt className="text-xs text-muted-foreground">
                  {field === "weight_kg"
                    ? t("weight")
                    : field === "waist_cm"
                      ? t("waist")
                      : t("bodyFat")}
                </dt>
                <dd className="mt-1 font-heading text-xl font-bold tabular-nums">
                  <bdi>
                    {latest ? value(latest, field) : "—"}{" "}
                    <span className="text-xs font-normal text-muted-foreground">
                      {field === "weight_kg"
                        ? weightUnit(units)
                        : field === "waist_cm"
                          ? lengthUnit(units)
                          : "%"}
                    </span>
                  </bdi>
                </dd>
                <dd className="mt-1 text-xs text-muted-foreground">
                  {latest ? (
                    <>
                      <bdi>{latest.measured_on}</bdi>
                      {pending.has(latest.id) && (
                        <span>
                          {" "}
                          ·{" "}
                          {l(
                            "Device change · see status below",
                            "تغيير على الجهاز · انظر الحالة أدناه",
                          )}
                        </span>
                      )}
                    </>
                  ) : completeHistory ? (
                    l("Not recorded", "لم يُسجّل")
                  ) : (
                    l("Not available in loaded history", "غير متاح في السجل المحمّل")
                  )}
                </dd>
                {latest && previous && (
                  <dd>
                    <RecordComparison
                      compact
                      before={{ date: previous.measured_on, value: value(previous, field)! }}
                      after={{ date: latest.measured_on, value: value(latest, field)! }}
                      unit={
                        field === "weight_kg"
                          ? weightUnit(units)
                          : field === "waist_cm"
                            ? lengthUnit(units)
                            : "%"
                      }
                    />
                  </dd>
                )}
              </div>
            );
          })}
        </dl>
      )}
      {saved && (
        <p role="status" className="mt-3 text-sm">
          {saved}
        </p>
      )}
      {query.error && (
        <p role="alert" className="mt-3 text-sm">
          {l(
            features?.offline
              ? "Could not load online measurements. Device entries remain available."
              : "Could not load measurements. Try again.",
            features?.offline
              ? "تعذر تحميل القياسات عبر الإنترنت. تظل سجلات الجهاز متاحة."
              : "تعذر تحميل القياسات. حاول مرة أخرى.",
          )}
          <Button variant="outline" onClick={() => void query.refetch()}>
            {l("Retry measurements", "إعادة تحميل القياسات")}
          </Button>
        </p>
      )}
      {features?.offline && (
        <p className="mt-2 text-xs text-muted-foreground">
          {l(
            "Device entries may be incomplete offline. Pending changes are kept until synchronized.",
            "قد تكون سجلات الجهاز غير مكتملة دون اتصال. تُحفظ التغييرات المعلقة حتى المزامنة.",
          )}
        </p>
      )}
      {/* The trend picker only matters once there is something to chart. */}
      {!!ordered.length && (
        <div
          role="group"
          aria-label={l("Measurement trend", "اتجاه القياسات")}
          className="flex flex-wrap items-center gap-2"
        >
          <h3 className="me-auto font-heading text-base font-semibold">{l("Trend", "الاتجاه")}</h3>
          {(["weight_kg", "waist_cm", "body_fat_pct"] as const).map((key) => (
            <Button
              key={key}
              size="sm"
              variant={metric === key ? "default" : "outline"}
              aria-pressed={metric === key}
              onClick={() => setMetric(key)}
            >
              {key === "weight_kg" ? t("weight") : key === "waist_cm" ? t("waist") : t("bodyFat")}
            </Button>
          ))}
        </div>
      )}
      {series.length > 1 && <DeferredProgressChart series={series} label={label} unit={unit} />}
      {!ordered.length && completeHistory && (
        // A ghost line previews where the trend will draw; it carries no data.
        <svg
          aria-hidden
          viewBox="0 0 300 60"
          className="mb-2 h-16 w-full text-gold/30 rtl:-scale-x-100"
          preserveAspectRatio="none"
        >
          <path
            d="M0 48 C40 44 60 30 100 34 S160 20 200 24 S260 10 300 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray="6 6"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      {!ordered.length && completeHistory && (
        <p className="text-sm text-muted-foreground">
          {l(
            "Add your first body check to start your trend.",
            "سجّل أول قياس للجسم لتبدأ متابعة الاتجاه.",
          )}
        </p>
      )}
      {/* Phone cards and desktop rows share the same values and pending statuses;
          neither creates a separate read or infers missing measurements. */}
      {!!ordered.length && (
        <section
          className="space-y-3 md:hidden"
          aria-label={l("Measurement history", "سجل القياسات")}
        >
          <h3 className="font-heading text-base font-semibold">
            {l("Measurement history", "سجل القياسات")}
          </h3>
          <ul className="space-y-3">
            {ordered.map((row) => (
              <li key={row.id} className="min-w-0 rounded-xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <bdi className="font-semibold">{row.measured_on}</bdi>
                  <span className="text-xs text-muted-foreground">
                    {pending.get(row.id) === "conflict"
                      ? l("Conflict · needs review", "تعارض · يحتاج إلى مراجعة")
                      : pending.get(row.id) === "rejected"
                        ? l("Rejected · kept on device", "مرفوض · محفوظ على الجهاز")
                        : pending.has(row.id)
                          ? l("Pending sync", "بانتظار المزامنة")
                          : l("Saved", "محفوظ")}
                  </span>
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                  {(["weight_kg", "waist_cm", "body_fat_pct"] as const).map((field) => (
                    <div key={field} className="min-w-0">
                      <dt className="text-xs text-muted-foreground">
                        {field === "weight_kg"
                          ? t("weight")
                          : field === "waist_cm"
                            ? t("waist")
                            : t("bodyFat")}
                      </dt>
                      <dd className="mt-1 font-medium">
                        <bdi>
                          {value(row, field) ?? "—"}{" "}
                          {field === "weight_kg"
                            ? weightUnit(units)
                            : field === "waist_cm"
                              ? lengthUnit(units)
                              : "%"}
                        </bdi>
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!ordered.length && (
        <div className="mt-4 hidden overflow-x-auto md:block">
          <table className="w-full text-start text-sm">
            <caption className="mb-2 text-start text-xs text-muted-foreground">
              {l(
                "Measurement history · blank values were not recorded.",
                "سجل القياسات · القيم الفارغة لم تُسجّل.",
              )}
            </caption>
            <thead>
              <tr>
                {[
                  l("Date", "التاريخ"),
                  `${t("weight")} (${weightUnit(units)})`,
                  `${t("waist")} (${lengthUnit(units)})`,
                  `${t("bodyFat")} (%)`,
                  l("Status", "الحالة"),
                ].map((text) => (
                  <th key={text} className="px-2 py-2 text-start">
                    {text}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ordered.map((row) => (
                <tr key={row.id} className="border-t">
                  <td className="whitespace-nowrap p-2">
                    <bdi>{row.measured_on}</bdi>
                  </td>
                  <td className="p-2">{value(row, "weight_kg") ?? "—"}</td>
                  <td className="p-2">{value(row, "waist_cm") ?? "—"}</td>
                  <td className="p-2">{value(row, "body_fat_pct") ?? "—"}</td>
                  <td className="p-2">
                    {pending.get(row.id) === "conflict"
                      ? l("Conflict · needs review", "تعارض · يحتاج إلى مراجعة")
                      : pending.get(row.id) === "rejected"
                        ? l("Rejected · kept on device", "مرفوض · محفوظ على الجهاز")
                        : pending.has(row.id)
                          ? l("Pending sync", "بانتظار المزامنة")
                          : l("Saved", "محفوظ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Sheet
        open={open}
        onOpenChange={(next) => {
          if (!lock.current) setOpen(next);
        }}
      >
        <SheetContent
          side={ar ? "left" : "right"}
          className="w-full overflow-y-auto sm:max-w-lg"
          dir={ar ? "rtl" : "ltr"}
        >
          <SheetHeader>
            <SheetTitle>{l("Add measurements", "إضافة قياسات")}</SheetTitle>
            <SheetDescription>
              {l(
                "Record any available measurement. Closing this sheet keeps your draft while you stay on this page.",
                "سجّل القياسات المتاحة. تبقى المسودة عند إغلاق اللوحة ما دمت في هذه الصفحة.",
              )}
            </SheetDescription>
          </SheetHeader>
          <form onSubmit={save} className="mt-5 space-y-4">
            <fieldset disabled={saving} className="space-y-4">
              <label className="block text-sm">
                {l("Measurement date · Cairo", "تاريخ القياس · القاهرة")}
                <Input
                  type="date"
                  value={day}
                  max={today}
                  onChange={(event) => setDay(event.target.value)}
                />
              </label>
              <p className="text-sm text-muted-foreground">
                {l("Entry units", "وحدات الإدخال")}: {weightUnit(entryUnits)} /{" "}
                {lengthUnit(entryUnits)}
              </p>
              {(
                [
                  ["weight_kg", `${t("weight")} ${weightUnit(entryUnits)}`],
                  ["waist_cm", `${t("waist")} ${lengthUnit(entryUnits)}`],
                  ["body_fat_pct", `${t("bodyFat")} %`],
                ] as const
              ).map(([field, text]) => (
                <label key={field} className="block text-sm">
                  {text}
                  <Input
                    inputMode="decimal"
                    aria-label={text}
                    value={f[field]}
                    onChange={(event) => setF({ ...f, [field]: event.target.value })}
                    aria-invalid={!!error}
                    aria-describedby={error ? "body-input-error" : undefined}
                  />
                </label>
              ))}
              {error && (
                <p id="body-input-error" role="alert" className="text-sm text-destructive">
                  {ar ? "تعذر الحفظ. تحقق من القياسات والتاريخ وأعد المحاولة." : error}
                </p>
              )}
              <Button type="submit" disabled={saving}>
                {saving ? "…" : t("addMeasurement")}
              </Button>
            </fieldset>
          </form>
        </SheetContent>
      </Sheet>
    </section>
  );
}
