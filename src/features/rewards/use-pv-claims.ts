import { qk } from "@/lib/query-keys";
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";

/** Claim drafts and sending; the route owns it so drafts survive switching tabs. */
export function usePvClaims(userId: string) {
  const { t, l } = useI18n();
  const qc = useQueryClient();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const claimLock = useRef(false);
  const [claiming, setClaiming] = useState("");
  const [claimOpen, setClaimOpen] = useState<string | null>(null);

  async function claim(taskId: string) {
    if (claimLock.current) return;
    claimLock.current = true;
    setClaiming(taskId);
    let error;
    try {
      ({ error } = await supabase
        .from("pv_claims")
        .insert({ task_id: taskId, member_id: userId, note: notes[taskId]?.trim() || null }));
    } finally {
      claimLock.current = false;
      setClaiming("");
    }
    if (error?.code === "23505")
      return void toast.error(
        l(
          "You already have a claim waiting for review for this task.",
          "لديك طلب قيد المراجعة لهذه المهمة بالفعل.",
        ),
      );
    if (error)
      return void toast.error(
        l(
          "Claim not sent. Check your connection and try again.",
          "لم يُرسل الطلب. تحقق من الاتصال وحاول مرة أخرى.",
        ),
      );
    setNotes({ ...notes, [taskId]: "" });
    setClaimOpen(null);
    toast.success(t("saved"));
    qc.invalidateQueries({ queryKey: qk.pv(userId) });
  }
  return { notes, setNotes, claiming, claimOpen, setClaimOpen, claim };
}
