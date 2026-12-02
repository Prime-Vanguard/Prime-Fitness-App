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
import { sendFeedback, type FeedbackKind, type FeedbackResult } from "@/lib/sentry";

const MESSAGE_MIN = 5;
const MESSAGE_MAX = 2000;
const feedbackSchema = z.object({
  kind: z.enum(["bug", "idea"]),
  message: z.string().trim().min(MESSAGE_MIN).max(MESSAGE_MAX),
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
  const [problem, setProblem] = useState<Exclude<FeedbackResult, "sent">>();
  const valid = feedbackSchema.safeParse({ kind, message });
  const tooShort = message.trim().length > 0 && message.trim().length < MESSAGE_MIN;

  // A message from an earlier attempt shouldn't greet the member when they come back.
  const change = (next: boolean) => {
    if (!next) setProblem(undefined);
    onOpenChange(next);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid.success || sending) return;
    setSending(true);
    setProblem(undefined);
    const result = await sendFeedback({ ...valid.data, name, email }).catch(
      () => "failed" as const,
    );
    setSending(false);
    if (result !== "sent") return setProblem(result);
    toast.success(l("Feedback sent. Thank you.", "تم إرسال ملاحظتك. شكرًا لك."));
    setMessage("");
    change(false);
  };

  return (
    <Dialog open={open} onOpenChange={change}>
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
              aria-describedby={`${id}-hint`}
              aria-invalid={tooShort || undefined}
            />
            <p id={`${id}-hint`} className="text-xs text-muted-foreground">
              {tooShort
                ? l("Write a few more words.", "اكتب كلمات أكثر قليلًا.")
                : l("At least 5 characters.", "خمسة أحرف على الأقل.")}
            </p>
          </div>
          {!online && (
            <p role="status" className="text-sm text-muted-foreground">
              {l("You're offline. Connect to send.", "أنت غير متصل. اتصل بالإنترنت للإرسال.")}
            </p>
          )}
          {problem && (
            <p role="alert" className="text-sm text-destructive">
              {problem === "wait"
                ? l(
                    "You just sent feedback. Wait half a minute before sending more.",
                    "أرسلت ملاحظة للتو. انتظر نصف دقيقة قبل إرسال المزيد.",
                  )
                : l(
                    "We couldn't confirm it was sent. Wait a moment, then try again.",
                    "تعذر التأكد من الإرسال. انتظر قليلًا ثم حاول مرة أخرى.",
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
