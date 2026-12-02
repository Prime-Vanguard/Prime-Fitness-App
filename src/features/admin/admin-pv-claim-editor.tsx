import { qk } from "@/lib/query-keys";
import { NativeSelect } from "@/components/ui/native-select";
import { adminDate } from "@/features/admin/admin-format";
import { useEffect, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import {
  claimPhotoUrl,
  decidePvClaim,
  decisionInput,
  loadClaim,
  sameClaim,
  type ClaimContext,
  type Decision,
} from "@/features/admin/admin-pv";
import { AdminReviewFrame } from "@/features/admin/admin-review-frame";
import { AdminChangeReview, type AdminReview } from "@/features/admin/admin-change-review";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";

export function PvClaimEditor({
  actor,
  id,
  open,
  close,
  enabled,
  onDirty,
}: {
  actor: string;
  id: string;
  open: boolean;
  close: () => void;
  enabled: boolean;
  onDirty: (id: string, dirty: boolean) => void;
}) {
  const { t, locale } = useI18n(),
    qc = useQueryClient();
  const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
  const query = useQuery({
    queryKey: qk.adminPvClaim(actor, id),
    enabled: enabled && open,
    retry: false,
    queryFn: ({ signal }) => loadClaim(id, signal),
  });
  const [snapshot, setSnapshot] = useState<ClaimContext | null>(null),
    [note, setNote] = useState(""),
    [status, setStatus] = useState<Decision>("approved");
  const [review, setReview] = useState<AdminReview | null>(null),
    [error, setError] = useState("");
  const [pending, setPending] = useState<{
    original: ClaimContext;
    status: Decision;
    note: string;
  } | null>(null);
  const [outcome, setOutcome] = useState<{
    status: string;
    awarded: number | null;
    expected: number | undefined;
  } | null>(null);
  const [reload, setReload] = useState(false),
    [reloading, setReloading] = useState(false);
  useEffect(() => {
    if (!snapshot && query.data) setSnapshot(query.data);
  }, [query.data, snapshot]);
  useEffect(() => {
    onDirty(id, !!note || status !== "approved" || !!pending || !!review);
  }, [id, note, status, pending, review, onDirty]);
  const photo = useQuery({
    queryKey: ["admin-pv-claim-photo", actor, id],
    enabled: enabled && open && !!snapshot,
    retry: false,
    // The signed link lasts 10 minutes; refresh before it expires.
    staleTime: 5 * 60000,
    queryFn: () => claimPhotoUrl(id),
  });
  const person = useQuery({
    queryKey: ["admin-pv-person", actor, snapshot?.member_id],
    enabled: enabled && open && !!snapshot,
    retry: false,
    queryFn: async () => {
      const result = await supabase
        .from("profiles")
        .select("id,display_name,email,access_active")
        .eq("id", snapshot!.member_id)
        .maybeSingle()
        .retry(false);
      if (result.error) throw result.error;
      return result.data;
    },
  });
  const decided = snapshot?.status === "approved" || snapshot?.status === "rejected",
    self = snapshot?.member_id === actor;
  const ready =
    enabled && !!snapshot && !!person.data && !query.error && !person.error && !reloading;
  const decisionName = (value: string) =>
    value === "approved"
      ? l("Approve", "موافقة")
      : value === "rejected"
        ? l("Reject", "رفض")
        : l("Request information", "طلب معلومات");
  async function reloadClaim() {
    setReloading(true);
    setError("");
    try {
      const result = await query.refetch();
      if (result.error) throw result.error;
      if (!result.data) throw new Error("Claim could not be loaded.");
      if (pending && sameClaim(result.data, pending.original))
        throw new Error(
          "The previous decision is still unresolved. Retry the same saved decision before changing it.",
        );
      setSnapshot(result.data);
      setPending(null);
      setNote("");
      setStatus("approved");
      setOutcome(null);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setReloading(false);
    }
  }
  function prepare(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!ready || !snapshot || self || (decided && !pending)) return;
    try {
      const input = pending ?? {
        original: snapshot,
        status,
        note: decisionInput(status, note).review_note ?? "",
      };
      setReview({
        title: l("Review PV decision", "مراجعة قرار PV"),
        description: person.data?.display_name || person.data?.email || snapshot.member_id,
        details: (
          <div className="space-y-3 text-sm">
            <p className="break-words">
              {locale === "ar"
                ? input.original.pv_tasks?.title_ar || input.original.pv_tasks?.title_en
                : input.original.pv_tasks?.title_en}
            </p>
            <p>
              {decisionName(input.status)} · <bdi>{input.original.pv_tasks?.points ?? "—"} PV</bdi>
            </p>
            <p className="whitespace-pre-wrap break-words">
              {input.note || l("No decision note", "دون ملاحظة قرار")}
            </p>
            <p>
              {input.status === "approved"
                ? l(
                    "Approval is final and awards PV through the existing server trigger. The saved ledger receipt determines the confirmed amount.",
                    "الموافقة نهائية وتمنح نقاط PV عبر آلية الخادم الحالية. يحدد إيصال السجل المحفوظ القيمة المؤكدة.",
                  )
                : l(
                    "This decision awards no PV. The member will see the saved review feedback.",
                    "لا يمنح هذا القرار نقاط PV. يرى العضو ملاحظات المراجعة المحفوظة.",
                  )}
            </p>
          </div>
        ),
        save: async () => {
          const result = await decidePvClaim(actor, input.original, input.status, input.note, () =>
            setPending(input),
          );
          const accepted = { ...input.original, ...result.claim };
          setSnapshot(accepted);
          setPending(null);
          setNote("");
          setStatus("approved");
          setOutcome({
            status: result.claim.status,
            awarded: result.awarded,
            expected: input.original.pv_tasks?.points,
          });
          qc.setQueryData(qk.adminPvClaim(actor, id), accepted);
          void qc.invalidateQueries({ queryKey: qk.adminPvQueue(actor) });
          void qc.invalidateQueries({ queryKey: qk.gamification() });
        },
      });
    } catch (failure) {
      setError((failure as Error).message);
    }
  }
  return (
    <>
      <AdminReviewFrame
        claimId={id}
        open={open}
        close={close}
        locked={!!review || reloading}
        title={l("Claim review", "مراجعة الطلب")}
        description={
          person.data?.display_name ||
          person.data?.email ||
          l(
            "Review evidence and the saved task before deciding.",
            "راجع الدليل والمهمة المحفوظة قبل اتخاذ القرار.",
          )
        }
      >
        {query.isPending && <p role="status">{l("Loading claim…", "جارٍ تحميل الطلب…")}</p>}
        {query.error && (
          <div role="alert" className="text-sm text-destructive">
            {query.error.message}
            <Button variant="outline" onClick={() => void query.refetch()}>
              {l("Retry claim", "إعادة تحميل الطلب")}
            </Button>
          </div>
        )}
        {snapshot && (
          <>
            {person.isPending && (
              <p role="status">{l("Loading member details…", "جارٍ تحميل بيانات العضو…")}</p>
            )}
            <p className="break-all text-xs text-muted-foreground">
              <bdi dir="ltr">{person.data?.email}</bdi>
            </p>
            {person.error && (
              <div role="alert" className="text-sm text-destructive">
                {l(
                  "Member details unavailable. Your review draft is retained.",
                  "بيانات العضو غير متاحة. تم الاحتفاظ بمسودة المراجعة.",
                )}
                <Button variant="outline" onClick={() => void person.refetch()}>
                  {l("Retry member", "إعادة تحميل العضو")}
                </Button>
              </div>
            )}
            {/* Snapshot facts stay distinct from evidence and the editable decision. */}
            <section className="space-y-2 rounded-lg border border-border bg-background p-3">
              <h3 className="break-words font-medium">
                {locale === "ar"
                  ? snapshot.pv_tasks?.title_ar || snapshot.pv_tasks?.title_en
                  : snapshot.pv_tasks?.title_en}
              </h3>
              <p className="text-sm">
                <bdi>{snapshot.pv_ledger?.points ?? snapshot.pv_tasks?.points ?? "—"} PV</bdi> ·{" "}
                {snapshot.status === "approved"
                  ? t("approved")
                  : snapshot.status === "rejected"
                    ? t("rejected")
                    : snapshot.status === "needs_info"
                      ? l("Needs information", "يحتاج معلومات")
                      : t("pending")}
              </p>
              <p className="text-xs text-muted-foreground">
                {l("Cairo time", "توقيت القاهرة")}:{" "}
                <bdi>{adminDate(snapshot.created_at, locale)}</bdi>
              </p>
            </section>
            {/* Keep submitted evidence distinct from staff feedback; render both as plain text. */}
            <section
              aria-label={l("Member evidence", "دليل العضو")}
              className="space-y-3 rounded-xl border border-border bg-background p-4"
            >
              <h3 className="text-sm font-medium">{l("Member evidence", "دليل العضو")}</h3>
              <p className="whitespace-pre-wrap break-words text-sm">
                {snapshot.note || l("No evidence note was submitted.", "لم تُقدم ملاحظة دليل.")}
              </p>
              {photo.data?.url && (
                <a href={photo.data.url} target="_blank" rel="noreferrer" className="block">
                  <img
                    src={photo.data.url}
                    alt={l("Photo proof from the member", "صورة الإثبات من العضو")}
                    className="max-h-80 w-auto rounded-lg border border-border object-contain"
                  />
                </a>
              )}
              {photo.data && !photo.data.url && (
                <p className="text-xs text-muted-foreground">
                  {l("The photo didn't finish uploading.", "الصورة ماكملتش رفع.")}
                </p>
              )}
              {photo.error && (
                <p role="alert" className="text-xs text-destructive">
                  {l("Couldn't load the photo.", "تعذر تحميل الصورة.")}
                </p>
              )}
            </section>
            {snapshot.review_note && (
              <section className="space-y-3 rounded-xl border border-border bg-card p-4">
                <h3 className="text-sm font-medium">
                  {l("Saved review feedback", "ملاحظات المراجعة المحفوظة")}
                </h3>
                <p className="whitespace-pre-wrap break-words text-sm">{snapshot.review_note}</p>
              </section>
            )}
            {snapshot.reviewed_at && (
              <p className="text-xs text-muted-foreground">
                {l("Reviewed", "تمت المراجعة")}:{" "}
                <bdi>{adminDate(snapshot.reviewed_at, locale)}</bdi>
              </p>
            )}
            {outcome && (
              <p role="status" className="text-sm text-success">
                {l("Decision saved", "تم حفظ القرار")}: {decisionName(outcome.status)}
                {outcome.awarded != null && (
                  <>
                    {" "}
                    · {l("Server award receipt", "إيصال مكافأة الخادم")}:{" "}
                    <bdi>{outcome.awarded} PV</bdi>
                  </>
                )}
              </p>
            )}
            {outcome?.awarded != null && outcome.awarded !== outcome.expected && (
              <p role="status" className="text-sm">
                {l(
                  "The server receipt differs from the preview. Review the task configuration.",
                  "يختلف إيصال الخادم عن المعاينة. راجع إعدادات المهمة.",
                )}
              </p>
            )}
            {query.data && !sameClaim(query.data, snapshot) && (
              <p role="status" className="text-sm">
                {l(
                  "Saved claim details changed. Your draft is retained; reload to review the current state.",
                  "تغيرت تفاصيل الطلب المحفوظة. تم الاحتفاظ بمسودتك؛ أعد التحميل لمراجعة الحالة الحالية.",
                )}
              </p>
            )}
            {self && (
              <p role="status" className="text-sm">
                {l(
                  "You cannot review your own claim. Another active administrator must decide it.",
                  "لا يمكنك مراجعة طلبك. يجب أن يراجعه مسؤول نشط آخر.",
                )}
              </p>
            )}
            {(!decided || !!pending) && !self && (
              <form onSubmit={prepare} className="space-y-4">
                <label className="block text-sm min-w-0 max-w-full">
                  {l("Decision", "القرار")}
                  <NativeSelect
                    className="mt-2"
                    value={status}
                    disabled={!ready || !!pending || !!review}
                    onChange={(e) => setStatus(e.target.value as Decision)}
                  >
                    <option value="approved">{decisionName("approved")}</option>
                    <option value="needs_info">{decisionName("needs_info")}</option>
                    <option value="rejected">{decisionName("rejected")}</option>
                  </NativeSelect>
                </label>
                <label className="block text-sm">
                  {l("Decision reason", "سبب القرار")}
                  <Textarea
                    aria-label={l("Decision reason", "سبب القرار")}
                    className="mt-1"
                    maxLength={2000}
                    value={note}
                    disabled={!ready || !!pending || !!review}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {l(
                      "Required for rejection or requesting information; optional for approval.",
                      "مطلوب للرفض أو طلب المعلومات؛ اختياري للموافقة.",
                    )}
                  </span>
                </label>
                {pending && (
                  <p role="status" className="text-sm">
                    {l(
                      "The decision may already be saved. Retry this same decision to confirm its outcome.",
                      "قد يكون القرار محفوظاً بالفعل. أعد محاولة القرار نفسه لتأكيد نتيجته.",
                    )}
                  </p>
                )}
                <Button type="submit" className="w-full" disabled={!ready || !!review}>
                  {l("Review decision", "مراجعة القرار")}
                </Button>
              </form>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button
              variant="outline"
              disabled={!!review || reloading}
              onClick={() => setReload(true)}
            >
              {l("Reload saved claim", "إعادة تحميل الطلب المحفوظ")}
            </Button>
          </>
        )}
      </AdminReviewFrame>
      <AdminChangeReview review={review} close={() => setReview(null)} />
      <AlertDialog open={reload} onOpenChange={setReload}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {l("Reload and discard this review draft?", "إعادة التحميل وإزالة مسودة المراجعة؟")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {l(
                "Reload the saved claim and replace the draft. An unresolved dispatched decision must be retried first. Failed reads keep the draft.",
                "أعد تحميل الطلب المحفوظ واستبدل المسودة. يجب إعادة محاولة القرار المرسل غير المحسوم أولاً. تبقى المسودة عند فشل التحميل.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{l("Keep editing", "متابعة التعديل")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void reloadClaim()}>
              {l("Discard and reload claim", "إزالة المسودة وإعادة تحميل الطلب")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
