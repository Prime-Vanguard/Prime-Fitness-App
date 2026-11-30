import { Gift } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useI18n } from "@/lib/i18n";

export type RewardPurchase = { rewardId: string; cost: number; title: string; retry: boolean };

/** Review step before a reward request is sent or a saved request is retried. */
export function RewardRequestSheet({
  purchase,
  balance,
  redeeming,
  intentsReady,
  error,
  onOpenChange,
  onCancel,
  onConfirm,
}: {
  purchase: RewardPurchase | null;
  balance: number | undefined;
  redeeming: boolean;
  intentsReady: boolean;
  error: string;
  onOpenChange: (open: boolean) => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { l, locale } = useI18n();
  return (
    <Sheet open={!!purchase} onOpenChange={onOpenChange}>
      <SheetContent
        side={locale === "ar" ? "left" : "right"}
        className="w-full overflow-y-auto sm:max-w-lg"
        dir={locale === "ar" ? "rtl" : "ltr"}
      >
        <SheetHeader>
          <SheetTitle>{l("Review reward request", "مراجعة طلب المكافأة")}</SheetTitle>
          <SheetDescription>
            {l(
              "Review the reward, PV cost and available balance before confirming.",
              "راجع المكافأة وتكلفتها بنقاط PV والرصيد المتاح قبل التأكيد.",
            )}
          </SheetDescription>
        </SheetHeader>
        {purchase && (
          <div className="mt-6 space-y-4">
            <Gift className="h-10 w-10 text-gold" aria-hidden="true" />
            <h2 className="font-display text-xl font-semibold">{purchase.title}</h2>
            <dl className="space-y-3 rounded-xl border border-gold/40 bg-card p-4">
              <div className="flex justify-between gap-3">
                <dt>{l("Request cost", "تكلفة الطلب")}</dt>
                <dd>{purchase.cost} PV</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>{l("Current balance", "الرصيد الحالي")}</dt>
                <dd>{balance ?? "—"} PV</dd>
              </div>
              {!purchase.retry && (
                <div className="flex justify-between gap-3">
                  <dt>{l("Estimated remaining balance", "الرصيد المتبقي المتوقع")}</dt>
                  <dd>{balance != null ? balance - purchase.cost : "—"} PV</dd>
                </div>
              )}
            </dl>
            {purchase.retry && (
              <p className="text-sm text-muted-foreground">
                {l(
                  "This checks the same saved request. If it was already accepted, it will not deduct PV again. Your displayed balance may already include that charge.",
                  "يُستخدم الطلب المحفوظ نفسه. إذا قُبل سابقًا فلن تُخصم النقاط مرة أخرى. قد يعكس الرصيد المعروض الخصم السابق بالفعل.",
                )}
              </p>
            )}
            {!purchase.retry && (
              <p className="text-sm text-muted-foreground">
                {l(
                  "This is a request for fulfilment. Availability and your final balance are checked when you confirm.",
                  "هذا طلب لتنفيذ المكافأة. يُراجع التوفر والرصيد النهائي عند التأكيد.",
                )}
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              <Button variant="outline" disabled={redeeming} onClick={onCancel}>
                {l("Cancel", "إلغاء")}
              </Button>
              <Button
                disabled={
                  redeeming ||
                  !intentsReady ||
                  (!purchase.retry && (balance == null || balance < purchase.cost))
                }
                onClick={onConfirm}
              >
                {redeeming
                  ? "…"
                  : purchase.retry
                    ? l("Confirm saved request", "تأكيد الطلب المحفوظ")
                    : l("Confirm reward request", "تأكيد طلب المكافأة")}
              </Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
