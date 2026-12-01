import { useState } from "react";
import { Copy, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { inviteShareText } from "@/features/admin/admin-invites";

export function InviteShare() {
  const { l } = useI18n();
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const { url, message } = inviteShareText(window.location.origin);
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="outline" size="sm">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MessageCircle size={16} />
          {l("Share on WhatsApp", "شارك على واتساب")}
        </a>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() =>
          void (
            navigator.clipboard?.writeText(url) ?? Promise.reject(new Error("No clipboard"))
          ).then(
            () => setCopied("yes"),
            () => setCopied("failed"),
          )
        }
      >
        <Copy size={16} />
        {l("Copy sign-up link", "انسخ لينك التسجيل")}
      </Button>
      {copied && (
        <p role="status" className="basis-full text-xs text-muted-foreground">
          {copied === "yes"
            ? l("Link copied.", "اتنسخ اللينك.")
            : l(
                "Couldn't copy. Long-press the link to copy it.",
                "مقدرناش ننسخ. دوس مطوّل على اللينك وانسخه.",
              )}{" "}
          {copied === "failed" && (
            <bdi dir="ltr" className="break-all">
              {url}
            </bdi>
          )}
        </p>
      )}
    </div>
  );
}
