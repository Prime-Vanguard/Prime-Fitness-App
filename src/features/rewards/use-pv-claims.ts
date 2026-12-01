import { qk } from "@/lib/query-keys";
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { normalizePhoto } from "@/features/progress/photo-files";

/** Claim drafts and sending; the route owns it so drafts survive switching tabs. */
export function usePvClaims(userId: string) {
  const { t, l } = useI18n();
  const qc = useQueryClient();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<Record<string, File | null>>({});
  const claimLock = useRef(false);
  const [claiming, setClaiming] = useState("");
  const [claimOpen, setClaimOpen] = useState<string | null>(null);

  async function claim(taskId: string) {
    if (claimLock.current) return;
    claimLock.current = true;
    setClaiming(taskId);
    let error,
      photoFailed = false;
    try {
      // Convert first, so a photo the phone can't read never leaves a claim without its proof.
      let blob: Blob | null = null;
      const file = photos[taskId];
      if (file)
        try {
          blob = await normalizePhoto(file);
        } catch (failure) {
          return void toast.error((failure as Error).message);
        }
      const id = crypto.randomUUID();
      ({ error } = await supabase.from("pv_claims").insert({
        id,
        task_id: taskId,
        member_id: userId,
        note: notes[taskId]?.trim() || null,
      }));
      if (!error && blob) {
        // The record comes first, as with progress photos; Storage only accepts a file that has one.
        const path = `${userId}/${id}.jpg`;
        const row = await supabase
          .from("pv_claim_photos")
          .insert({ claim_id: id, member_id: userId, path });
        const up = row.error
          ? row
          : await supabase.storage
              .from("pv-claim-photos")
              .upload(path, blob, { contentType: "image/jpeg" });
        photoFailed = !!up.error;
      }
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
    setPhotos({ ...photos, [taskId]: null });
    setClaimOpen(null);
    if (photoFailed)
      toast.warning(
        l(
          "Claim sent, but the photo didn't upload. Add details in your note if the admin asks.",
          "الطلب اتبعت، بس الصورة ماترفعتش. اكتب التفاصيل في الملاحظة لو الأدمن طلب.",
        ),
      );
    else toast.success(t("saved"));
    qc.invalidateQueries({ queryKey: qk.pv(userId) });
  }
  return { notes, setNotes, photos, setPhotos, claiming, claimOpen, setClaimOpen, claim };
}
