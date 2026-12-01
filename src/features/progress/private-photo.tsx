import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
export function PrivatePhoto({
  url,
  alt,
  className,
  onRenew,
}: {
  url: string | null;
  alt: string;
  className?: string;
  onRenew: () => void;
}) {
  const { locale, l } = useI18n();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const renewed = useRef(false);
  useEffect(() => setFailed(false), [url]);
  return (
    <div className={className}>
      {url && (
        <img
          key={`${url}:${attempt}`}
          src={url}
          alt={alt}
          className={`h-full w-full object-contain ${failed ? "hidden" : ""}`}
          loading="lazy"
          onError={() => {
            setFailed(true);
            if (!renewed.current) {
              renewed.current = true;
              onRenew();
            }
          }}
        />
      )}{" "}
      {(!url || failed) && (
        <div
          role="alert"
          className="flex h-full min-h-28 flex-col items-center justify-center gap-2 p-2 text-center text-xs text-muted-foreground"
        >
          <span>{l("Photo could not be displayed.", "تعذر عرض الصورة.")}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
              onRenew();
            }}
          >
            {l("Retry photo", "إعادة تحميل الصورة")}
          </Button>
        </div>
      )}
    </div>
  );
}
