import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

/** Asks before leaving the profile with unsaved preference or password drafts. */
export function ProfileUnsavedDialog({
  open,
  busy,
  onKeepEditing,
  onDiscard,
}: {
  open: boolean;
  busy: boolean;
  onKeepEditing: () => void;
  onDiscard: () => void;
}) {
  const { l, locale } = useI18n();
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onKeepEditing();
      }}
    >
      <AlertDialogContent dir={locale === "ar" ? "rtl" : "ltr"}>
        <AlertDialogHeader>
          <AlertDialogTitle>{l("Unsaved changes", "تغييرات غير محفوظة")}</AlertDialogTitle>
          <AlertDialogDescription>
            {l(
              "Save your changes or discard them before leaving.",
              "احفظ تغييراتك أو تجاهلها قبل المغادرة.",
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onKeepEditing}>
            {l("Keep editing", "متابعة التعديل")}
          </AlertDialogCancel>
          <Button disabled={busy} onClick={onDiscard}>
            {l("Discard and continue", "تجاهل ومتابعة")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
