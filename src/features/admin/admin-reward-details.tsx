import { useEffect, useState, type FormEvent } from "react";
import { useI18n } from "@/lib/i18n";
import { normalizePhoto } from "@/features/progress/photo-files";
import { AdminEditorDrawer } from "@/features/admin/admin-editor-drawer";
import {
  rewardDescription,
  rewardImageUrl,
  saveRewardDetails,
  type Reward,
} from "@/features/admin/admin-shop";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

/** Image and short description for one reward, shown to members in the Shop. */
export function RewardDetailsDrawer({
  actor,
  reward,
  close,
  saved,
}: {
  actor: string;
  reward: Reward | null;
  close: () => void;
  saved: () => void;
}) {
  const { l } = useI18n();
  const [description, setDescription] = useState(""),
    [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    setDescription(reward?.description ?? "");
    setFile(null);
    setError("");
  }, [reward]);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!reward || busy) return;
    setBusy(true);
    setError("");
    try {
      rewardDescription(description);
      await saveRewardDetails(actor, reward, description, file && (await normalizePhoto(file)));
      saved();
      close();
    } catch (failure) {
      setError(
        (failure as Error).message || l("Save failed. Try again.", "تعذر الحفظ. حاول مرة أخرى."),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <AdminEditorDrawer
      open={!!reward}
      close={close}
      locked={busy}
      title={l("Reward image and description", "صورة ووصف المكافأة")}
      description={reward?.title_en ?? ""}
    >
      <form onSubmit={save} className="space-y-4">
        {reward?.image_path && !file && (
          <img
            src={rewardImageUrl(reward.image_path)}
            alt={l("Current reward image", "صورة المكافأة الحالية")}
            className="aspect-[4/3] w-full rounded-lg border border-border object-cover"
          />
        )}
        <label className="block text-sm">
          {reward?.image_path
            ? l("Replace image", "تغيير الصورة")
            : l("Image (optional)", "صورة (اختياري)")}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
            disabled={busy}
            className="mt-1 block w-full text-sm file:me-3 file:min-h-11 file:rounded-md file:border file:border-border file:bg-background file:px-3 file:text-foreground"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <span className="mt-1 block text-xs text-muted-foreground">
            {l(
              "Anyone with the link can see reward images. Don't use photos of people.",
              "أي حد معاه اللينك يقدر يشوف صور المكافآت. ماتستخدمش صور أشخاص.",
            )}
          </span>
        </label>
        <label className="block text-sm">
          {l("Short description", "وصف قصير")}
          <Textarea
            className="mt-1"
            dir="auto"
            maxLength={500}
            disabled={busy}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? l("Saving…", "جارٍ الحفظ…") : l("Save reward details", "حفظ تفاصيل المكافأة")}
        </Button>
      </form>
    </AdminEditorDrawer>
  );
}
