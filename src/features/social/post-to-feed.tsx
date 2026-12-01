import { qk } from "@/lib/query-keys";
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { featureCall } from "@/features/experience/api";
import { useTrainingFeatures } from "@/hooks/use-training-features";
import { useI18n } from "@/lib/i18n";
import type { Audience } from "./feed-contracts";
import { useOnline } from "@/hooks/use-online";

/** Shares a finished workout to the feed; the server builds the post from saved sets. */
export function PostToFeed({ userId, sessionId }: { userId: string; sessionId: string }) {
  const { data: features } = useTrainingFeatures(userId);
  const { locale, l } = useI18n();
  const qc = useQueryClient();
  const online = useOnline();
  const [audience, setAudience] = useState<Audience>("friends");
  const [state, setState] = useState<"idle" | "busy" | "posted" | "error">("idle");
  if (!features?.social) return null;
  const post = async () => {
    setState("busy");
    try {
      await featureCall(
        "feed_action",
        { _op: "share", _data: { session_id: sessionId, audience } },
        (v) => v,
      );
      setState("posted");
      void qc.invalidateQueries({ queryKey: qk.workoutFeed(userId) });
    } catch {
      setState("error");
    }
  };
  return (
    <Dialog onOpenChange={(open) => open && state !== "posted" && setState("idle")}>
      <DialogTrigger asChild>
        <Button variant="outline" className="h-auto min-h-11 whitespace-normal">
          <Send size={16} />
          {state === "posted" ? l("Posted to feed", "اتنشر") : l("Post to feed", "انشر للدايرة")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <DialogTitle>{l("Post this workout", "انشر التمرين ده")}</DialogTitle>
        <DialogDescription>
          {l(
            "Your circle sees the title, time, volume and exercises with best sets. Never body weight or photos. Pod mates see it only if Pod activity sharing is on in Pods.",
            "دايرتك هتشوف العنوان والوقت والحجم والتمارين وأفضل مجموعة. أبداً مش وزن جسمك ولا صور. المجموعة تشوفه بس لو مشاركة النشاط شغالة في المجموعات.",
          )}
        </DialogDescription>
        {state === "posted" ? (
          <p role="status" className="space-y-2 text-sm">
            <span className="block">{l("Posted.", "اتنشر.")}</span>
            <Link
              to="/rewards"
              search={{ section: "community", community: "feed" }}
              className="inline-flex min-h-11 items-center text-gold underline underline-offset-4"
            >
              {l("Open the feed", "افتح الدايرة")}
            </Link>
          </p>
        ) : (
          <>
            <RadioGroup
              value={audience}
              onValueChange={(value) => setAudience(value as Audience)}
              aria-label={l("Who can see it", "مين يشوفه")}
            >
              {(
                [
                  ["friends", l("Friends", "الأصدقاء")],
                  ["pod", l("Pod", "المجموعة")],
                  ["both", l("Friends and pod", "الأصدقاء والمجموعة")],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"
                >
                  <RadioGroupItem value={value} />
                  {label}
                </label>
              ))}
            </RadioGroup>
            <p className="text-xs text-muted-foreground">
              {l(
                "Already posted this workout? Posting again changes who can see it.",
                "نشرت التمرين ده قبل كده؟ النشر تاني بيغيّر مين يقدر يشوفه.",
              )}
            </p>
            {state === "error" && (
              <p role="alert" className="text-sm text-destructive">
                {l(
                  "Could not post. Check your connection and try again.",
                  "تعذر النشر. اتأكد من الاتصال وحاول تاني.",
                )}
              </p>
            )}
            <Button disabled={state === "busy" || !online} onClick={() => void post()}>
              {l("Post", "انشر")}
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
