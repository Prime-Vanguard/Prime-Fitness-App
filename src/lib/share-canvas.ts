export async function loadImage(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

/** Draws text at x with the context's current alignment, shrinking it until it fits. */
export function fitText(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  maxSize: number,
  color: string,
  width = 850,
  weight = 700,
  family = "Archivo, Alexandria, Tajawal, sans-serif",
) {
  let size = maxSize;
  const font = () => `${weight} ${size}px ${family}`;
  ctx.font = font();
  const safe = value.slice(0, 120);
  while (ctx.measureText(safe).width > width && size > 20) {
    size -= 2;
    ctx.font = font();
  }
  ctx.fillStyle = color;
  ctx.fillText(safe, x, y, width);
}
