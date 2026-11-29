import logo from "@/assets/logo.png";
import { cn } from "@/lib/utils";

// Keep the English brand name left-to-right, including inside Arabic layouts.
export function BrandLockup({
  rail = false,
  markOnly = false,
}: {
  rail?: boolean;
  /** Just the crest, for the compact top bar beside a page title. */
  markOnly?: boolean;
}) {
  return (
    <div
      dir="ltr"
      lang="en"
      className={cn(
        "flex min-w-0 items-center gap-2",
        rail && "md:justify-center lg:justify-start",
      )}
    >
      <img
        src={logo}
        alt="Prime Vanguard"
        width={32}
        height={32}
        className="size-8 shrink-0 rounded-lg bg-[#F1F5F9] object-contain"
      />
      <span
        className={cn(
          "min-w-0 whitespace-nowrap font-display text-xl font-extrabold leading-none",
          rail && "md:hidden lg:block",
          markOnly && "sr-only",
        )}
      >
        Prime <span className="text-gold">Fitness</span>
      </span>
    </div>
  );
}
