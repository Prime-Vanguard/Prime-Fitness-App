import { useState } from "react";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { signOutMember } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";

/** Sign-out card; the route lifts its unsaved-changes guard before signing out. */
export function ProfileSignOut({
  className,
  busy,
  onStart,
  onFailed,
}: {
  className: string;
  busy: boolean;
  onStart: () => void;
  onFailed: () => void;
}) {
  const { t } = useI18n();
  const [signOutError, setSignOutError] = useState("");
  return (
    <div className={`${className} flex flex-wrap gap-3`}>
      {signOutError && (
        <p role="alert" className="w-full text-sm">
          {signOutError}
        </p>
      )}
      <Button
        variant="destructive"
        disabled={busy}
        onClick={async () => {
          setSignOutError("");
          onStart();
          const result = await signOutMember();
          if (result.error) {
            onFailed();
            setSignOutError(result.error.message);
          }
        }}
      >
        <LogOut className="size-4" />
        {t("signOut")}
      </Button>
    </div>
  );
}
