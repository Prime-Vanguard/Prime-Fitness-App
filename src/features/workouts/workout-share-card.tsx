import { useRef, useState } from "react";
import Body from "react-muscle-highlighter";
import { Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ShareCardDialog } from "@/components/share-card-dialog";
import { fitText, loadImage } from "@/lib/share-canvas";
import { muscleBodyData } from "@/features/progress/muscle-body-data";
import { useGamification } from "@/hooks/use-gamification";
import { rankEmblem } from "@/features/rewards/rank-emblems";
import { useI18n } from "@/lib/i18n";
import type { Units } from "@/lib/units";
import type { WorkoutCompletion } from "@/features/workouts/workout-completion";
import {
  shareStreakLine,
  workoutShareContent,
  type ShareFormat,
} from "@/features/workouts/workout-share";
import logo from "@/assets/logo.png";

const GOLD = "#D4AF37",
  TEXT = "#F1F5F9",
  MUTED = "#94A3B8";

const LAYOUT = {
  story: { h: 1920, title: 430, stats: 620, list: 820, row: 130, body: 1300 },
  square: { h: 1080, title: 360, stats: 520, list: 690, row: 95, body: null },
} as const;

/** The SVG the muscle highlighter rendered, as an image the canvas can draw. */
async function svgImage(svg: SVGSVGElement) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", "400");
  copy.setAttribute("height", "800");
  const markup = new XMLSerializer().serializeToString(copy);
  return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`);
}

export function WorkoutShareCard({
  receipt,
  memberId,
  units,
  newBest,
  showRank = false,
  streak,
  activityDate,
}: {
  receipt: WorkoutCompletion;
  memberId: string;
  units: Units;
  newBest?: Set<string>;
  /** Only right after the workout: today's rank would be wrong on an old workout. */
  showRank?: boolean;
  /** The streak after this workout; drawn under the rank, so only with showRank. */
  streak?: number | null | undefined;
  /** Set for imports with no times: the card shows this day and no duration. */
  activityDate?: string | null;
}) {
  const { locale, l } = useI18n();
  const ar = locale === "ar";
  const gamification = useGamification(memberId).data;
  const g = showRank ? gamification : undefined;
  const [format, setFormat] = useState<ShareFormat>("story");
  const bodies = useRef<HTMLDivElement>(null);
  const streakLine = g ? shareStreakLine(streak, locale) : null;
  const card = workoutShareContent(receipt, {
    locale,
    units,
    newBest: newBest ?? new Set(),
    activityDate,
  });
  const muscles = Object.fromEntries((receipt.muscles ?? []).map((m) => [m.muscle, m.sets]));
  const draw = async (canvas: HTMLCanvasElement) => {
    const at = LAYOUT[format];
    const W = 1080;
    canvas.width = W;
    canvas.height = at.h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    // Start and end follow the reading direction; numbers stay left to right.
    const start = ar ? W - 90 : 90,
      end = ar ? 90 : W - 90;
    const text = (
      value: string,
      x: number,
      y: number,
      size: number,
      color: string,
      align: CanvasTextAlign,
      opts: { weight?: number; width?: number; ltr?: boolean } = {},
    ) => {
      ctx.direction = opts.ltr ? "ltr" : ar ? "rtl" : "ltr";
      ctx.textAlign = opts.ltr
        ? align === "start"
          ? ar
            ? "right"
            : "left"
          : ar
            ? "left"
            : "right"
        : align;
      if (align === "center") ctx.textAlign = "center";
      fitText(ctx, value, x, y, size, color, opts.width ?? 900, opts.weight ?? 700);
    };
    const bg = ctx.createLinearGradient(0, 0, 0, at.h);
    bg.addColorStop(0, "#1c2a44");
    bg.addColorStop(1, "#0F172A");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, at.h);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 3;
    ctx.strokeRect(40, 40, W - 80, at.h - 80);
    const [brand, crest] = await Promise.all([
      loadImage(logo),
      g ? loadImage(rankEmblem(g.rank.key).large) : undefined,
    ]);
    // The logo has a light square background, so round its corners like an app icon.
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(ar ? W - 200 : 90, 90, 110, 110, 24);
    ctx.clip();
    ctx.drawImage(brand, ar ? W - 200 : 90, 90, 110, 110);
    ctx.restore();
    text("Prime Fitness", ar ? W - 225 : 225, 162, 46, GOLD, "start", { weight: 800, width: 420 });
    if (crest) {
      ctx.drawImage(crest, ar ? 110 : W - 240, 80, 130, 130);
      text(
        `${ar ? g!.rank.ar : g!.rank.key} · ${l("Level", "المستوى")} ${g!.level}`,
        ar ? 175 : W - 175,
        245,
        28,
        GOLD,
        "center",
        { weight: 600, width: 260 },
      );
      if (streakLine)
        text(streakLine, ar ? 175 : W - 175, 285, 26, TEXT, "center", { weight: 600, width: 260 });
    }
    text(card.title, start, at.title, 84, TEXT, "start", { weight: 800 });
    text(card.date, start, at.title + 60, 34, MUTED, "start", { weight: 500 });
    card.stats.forEach((stat, i) => {
      const x = ar ? W - 90 - i * 310 : 90 + i * 310;
      text(stat.value, x, at.stats, 60, TEXT, "start", {
        weight: 800,
        width: 290,
        ltr: !!stat.ltr,
      });
      text(stat.label, x, at.stats + 50, 28, MUTED, "start", { weight: 500, width: 290 });
    });
    ctx.fillStyle = "rgba(212,175,55,0.35)";
    ctx.fillRect(90, at.stats + 100, W - 180, 2);
    card.exercises.forEach((ex, i) => {
      const y = at.list + i * at.row;
      text(ex.name, start, y, 42, TEXT, "start", { width: 560 });
      text(ex.best, end, y, 40, GOLD, "end", { weight: 800, width: 320, ltr: true });
      if (ex.newBest)
        text(l("New best", "أفضل رقم جديد"), start, y + 46, 28, GOLD, "start", { weight: 600 });
    });
    if (card.more)
      text(
        l(`+${card.more} more`, `+${card.more} تمارين أخرى`),
        start,
        at.list + card.exercises.length * at.row,
        32,
        MUTED,
        "start",
        { weight: 500 },
      );
    const svgs = bodies.current?.querySelectorAll("svg");
    if (at.body && svgs?.length === 2 && receipt.muscles?.length) {
      const [front, back] = await Promise.all([...svgs].map(svgImage));
      ctx.drawImage(front!, W / 2 - 250, at.body, 230, 460);
      ctx.drawImage(back!, W / 2 + 20, at.body, 230, 460);
    }
  };
  return (
    <ShareCardDialog
      trigger={
        <Button variant="outline" className="h-auto min-h-11 whitespace-normal">
          <Share2 size={16} />
          {l("Share workout", "شارك التمرين")}
        </Button>
      }
      title={l("Your workout card", "بطاقة تمرينك")}
      description={l(
        "Only the workout shown here is exported: no body weight, photos or notes. Nothing is posted automatically.",
        "تُصدَّر بيانات التمرين المعروضة فقط: بدون وزن الجسم أو صور أو ملاحظات. لا يُنشر شيء تلقائياً.",
      )}
      alt={`${card.title}, ${card.date}: ${card.stats.map((s) => `${s.label} ${s.value}`).join(", ")}`}
      fileName="prime-fitness-workout.png"
      draw={draw}
      // Everything the drawing reads, so a refetch or language change redraws it.
      drawKey={JSON.stringify([format, ar, card, muscles, g?.rank.key, g?.level, streakLine])}
    >
      <RadioGroup
        value={format}
        onValueChange={(value) => setFormat(value as ShareFormat)}
        aria-label={l("Card size", "مقاس البطاقة")}
        className="flex gap-5"
      >
        {(
          [
            ["story", l("Story", "ستوري")],
            ["square", l("Square", "مربّع")],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
            <RadioGroupItem value={value} />
            {label}
          </label>
        ))}
      </RadioGroup>
      {/* Source for the silhouette on the story card; never shown. */}
      <div ref={bodies} aria-hidden className="hidden">
        {(["front", "back"] as const).map((side) => (
          <Body
            key={side}
            side={side}
            data={muscleBodyData(muscles)}
            border="#61748D"
            defaultFill="#1B293D"
            defaultStroke="#61748D"
            defaultStrokeWidth={1.5}
          />
        ))}
      </div>
    </ShareCardDialog>
  );
}
