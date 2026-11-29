import { useEffect, useState, type ReactNode } from "react";
import { Download, Share2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

function canvasBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Image export unavailable"))),
      "image/png",
    ),
  );
}

// A web font can stay pending after going offline. Export with the system
// fallback rather than leaving the card indefinitely in its loading state.
function fontsSettled() {
  return new Promise<void>((resolve) => {
    const timeout = window.setTimeout(resolve, 1500);
    const done = () => {
      window.clearTimeout(timeout);
      resolve();
    };
    void document.fonts.ready.then(done, done);
  });
}

/**
 * Preview, download and Web Share for a canvas image. `draw` runs each time the
 * dialog opens or `drawKey` changes; nothing is posted automatically.
 */
export function ShareCardDialog({
  trigger,
  title,
  description,
  alt,
  fileName,
  draw,
  drawKey,
  children,
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  alt: string;
  fileName: string;
  draw: (canvas: HTMLCanvasElement) => Promise<void>;
  drawKey: string;
  children?: ReactNode;
}) {
  const { locale } = useI18n();
  const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<{ url: string; file: File }>();
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    let objectUrl: string | undefined;
    setPreview(undefined);
    setError(false);
    void (async () => {
      await fontsSettled();
      const canvas = document.createElement("canvas");
      await draw(canvas);
      const blob = await canvasBlob(canvas);
      objectUrl = URL.createObjectURL(blob);
      if (alive)
        setPreview({ url: objectUrl, file: new File([blob], fileName, { type: "image/png" }) });
      else URL.revokeObjectURL(objectUrl);
    })().catch(() => {
      if (alive) setError(true);
    });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // `draw` is a fresh closure each render; `drawKey` names what it depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, drawKey, fileName]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[95dvh] max-w-sm overflow-y-auto">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        {children}
        {preview ? (
          <>
            <img src={preview.url} alt={alt} className="mx-auto max-h-[52dvh] rounded-lg" />
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <a href={preview.url} download={fileName}>
                  <Download size={14} />
                  {l("Download PNG", "تنزيل PNG")}
                </a>
              </Button>
              {navigator.canShare?.({ files: [preview.file] }) && (
                <Button
                  variant="outline"
                  onClick={() =>
                    void navigator.share({ files: [preview.file] }).catch((e: Error) => {
                      if (e.name !== "AbortError")
                        toast.error(
                          l(
                            "Couldn't share. Download the card instead.",
                            "تعذرت المشاركة. نزّل البطاقة بدلاً من ذلك.",
                          ),
                        );
                    })
                  }
                >
                  <Share2 size={14} />
                  {l("Share", "مشاركة")}
                </Button>
              )}
            </div>
          </>
        ) : (
          <p role="status">
            {error
              ? l("Could not create the card. Please retry.", "تعذر إنشاء البطاقة. حاول مجدداً.")
              : l("Preparing your card…", "جارٍ تجهيز بطاقتك…")}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
