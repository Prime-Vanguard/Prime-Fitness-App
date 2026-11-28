import { Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ShareCardDialog } from "@/components/share-card-dialog";
import { fitText, loadImage } from "@/lib/share-canvas";
import { rankEmblem } from "@/lib/rank-emblems";
import { useI18n } from "@/lib/i18n";
import logo from "@/assets/logo.png";

export function ShareAchievement({
  name,
  title,
  detail,
  rank = "Recruit",
}: {
  name: string;
  title: string;
  detail: string;
  rank?: string;
}) {
  const { locale } = useI18n();
  const l = (en: string, ar: string) => (locale === "ar" ? ar : en);
  const draw = async (canvas: HTMLCanvasElement) => {
    canvas.width = 1080;
    canvas.height = 1920;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(0, 0, 1080, 1920);
    const gradient = ctx.createRadialGradient(540, 700, 20, 540, 700, 850);
    gradient.addColorStop(0, "#26354A");
    gradient.addColorStop(1, "#0F172A");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1080, 1920);
    ctx.strokeStyle = "#D4AF37";
    ctx.lineWidth = 3;
    ctx.strokeRect(58, 58, 964, 1804);
    const [brand, crestImage] = await Promise.all([
      loadImage(logo),
      loadImage(rankEmblem(rank).large),
    ]);
    const scale = 200 / Math.max(brand.width, brand.height);
    ctx.drawImage(
      brand,
      540 - (brand.width * scale) / 2,
      200,
      brand.width * scale,
      brand.height * scale,
    );
    ctx.drawImage(crestImage, 340, 500, 400, 400);
    ctx.textAlign = "center";
    ctx.fillStyle = "#D4AF37";
    ctx.font = "600 30px Archivo, sans-serif";
    ctx.fillText("PRIME VANGUARD", 540, 440);
    // Achievement cards keep the Tajawal Arabic they were first exported with.
    const text = (value: string, y: number, size: number, color: string) =>
      fitText(ctx, value, 540, y, size, color, 850, 700, "Archivo, Tajawal, sans-serif");
    text(name, 990, 48, "#F1F5F9");
    text(title, 1120, 66, "#D4AF37");
    text(detail, 1230, 40, "#F1F5F9");
    text("TRAIN · FUEL · RISE", 1580, 26, "#94A3B8");
    text("PRIME FITNESS", 1690, 36, "#D4AF37");
  };
  return (
    <ShareCardDialog
      trigger={
        <Button variant="outline" size="sm">
          <Share2 size={14} />
          {l("Share achievement", "مشاركة الإنجاز")}
        </Button>
      }
      title={l("Your achievement card", "بطاقة إنجازك")}
      description={l(
        "Preview a 1080 × 1920 story. Only the name and achievement shown here are exported. Nothing is posted automatically.",
        "عاين قصة 1080 × 1920. يُصدَّر الاسم والإنجاز المعروضان فقط. لا يُنشر شيء تلقائياً.",
      )}
      alt={`${name}: ${title}, ${detail}`}
      fileName="prime-vanguard-achievement.png"
      draw={draw}
      drawKey={[name, title, detail, rank].join("\n")}
    />
  );
}
