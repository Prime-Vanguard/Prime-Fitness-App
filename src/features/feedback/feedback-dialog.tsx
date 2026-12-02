import { useId, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { useOnline } from "@/hooks/use-online";
import { useI18n } from "@/lib/i18n";
import { sendFeedback, type FeedbackKind } from "@/lib/sentry";

const MESSAGE_MAX = 2000;
const feedbackSchema = z.object({
  kind: z.enum(["bug", "idea"]),
  message: z.string().trim().min(5).max(MESSAGE_MAX),
});

/** Sends a bug report or idea to Sentry with the sender's name and email so the team can reply. */
export function FeedbackDialog({
  open,
  onOpenChange,
  name,
  email,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name?: string | undefined;
  email?: string | undefined;
}) {
  const { l } = useI18n();
  const online = useOnline();
  const id = useId();
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const valid = feedbackSchema.safeParse({ kind, message });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid.success || sending) return;
    setSending(true);
    setFailed(false);
    const sent = await sendFeedback({ ...valid.data, name, email }).catch(() => false);
    setSending(false);
    if (!sent) return setFailed(true);
    toast.success(l("Feedback sent. Thank you.", "تم إرسال ملاحظتك. شكرًا لك."));
    setMessage("");
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogTitle>{l("Send feedback", "أرسل ملاحظاتك")}</DialogTitle>
        <DialogDescription>
          {l(
            "Tell us about a problem or share an idea. Your name and email are sent with it so we can reply. Don't include health details or passwords.",
            "أخبرنا بمشكلة أو شاركنا فكرة. يُرسل اسمك وبريدك معها حتى نتمكن من الرد. لا تكتب تفاصيل صحية أو كلمات مرور.",
          )}
        </DialogDescription>
        <form onSubmit={(event) => void submit(event)} className="grid gap-4">
          <RadioGroup
            value={kind}
            onValueChange={(value) => setKind(value as FeedbackKind)}
            aria-label={l("Type", "النوع")}
            className="grid-cols-2"
          >
            {(
              [
                ["bug", l("Report a problem", "الإبلاغ عن مشكلة")],
                ["idea", l("Idea or feedback", "فكرة أو ملاحظة")],
              ] as const
            ).map(([value, label]) => (
              <Label
                key={value}
                htmlFor={`${id}-${value}`}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 has-[[data-state=checked]]:border-gold"
              >
                <RadioGroupItem id={`${id}-${value}`} value={value} />
                {label}
              </Label>
            ))}
          </RadioGroup>
          <div className="grid gap-2">
            <Label htmlFor={`${id}-message`}>
              {kind === "bug"
                ? l("What happened, and what did you expect?", "ماذا حدث، وماذا كنت تتوقع؟")
                : l("Your idea or feedback", "فكرتك أو ملاحظتك")}
            </Label>
            <Textarea
              id={`${id}-message`}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={MESSAGE_MAX}
              rows={5}
              required
            />
          </div>
          {!online && (
            <p role="status" className="text-sm text-muted-foreground">
              {l("You're offline. Connect to send.", "أنت غير متصل. اتصل بالإنترنت للإرسال.")}
            </p>
          )}
          {failed && (
            <p role="alert" className="text-sm text-destructive">
              {l(
                "Feedback wasn't sent. Check your connection and try again.",
                "لم تُرسل ملاحظتك. تحقق من الاتصال وحاول مرة أخرى.",
              )}
            </p>
          )}
          <Button type="submit" disabled={!valid.success || !online || sending}>
            {sending ? l("Sending…", "جارٍ الإرسال…") : l("Send feedback", "أرسل ملاحظاتك")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
