import { MemberSections } from "@/components/member-sections";
import { pageSection } from "@/lib/member-sections";
import { BackupRestore } from "@/components/backup-restore";
import { lazy, Suspense } from "react";
const TrainingImport = lazy(() =>
  import("@/components/training-import").then((m) => ({ default: m.TrainingImport })),
);
import { createFileRoute, useBlocker } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { DeviceSettings } from "@/components/device-settings";
import { supabase } from "@/integrations/supabase/client";
import { useMe } from "@/hooks/use-me";
import { staffAccess } from "@/features/navigation/workspace";
import { useMemberData } from "@/hooks/use-member-data";
import { readMemberState } from "@/lib/member-store";
import { isTransientConnectionError } from "@/lib/offline-access";
import {
  changedProfileSettings,
  blockedProfileSettings,
  discardBlockedProfileSettings,
  profileSettingsStatus,
  queueProfileSettings,
  type ProfileSettings,
} from "@/lib/offline-profile-settings";
import { useGamification } from "@/hooks/use-gamification";
import { useI18n, type Locale } from "@/lib/i18n";
import { PageHeader } from "@/components/page-header";
import { AvatarCropDialog } from "@/components/avatar-crop-dialog";
import { ProfileAccountSettings } from "@/features/profile/profile-account-settings";
import { ProfileMemberCard } from "@/features/profile/profile-member-card";
import { ProfilePreferencesForm } from "@/features/profile/profile-preferences-form";
import { ProfileSignOut } from "@/features/profile/profile-sign-out";
import { ProfileUnsavedDialog } from "@/features/profile/profile-unsaved-dialog";
import { compressImage } from "@/features/profile/compress-image";

export const Route = createFileRoute("/_authenticated/_shell/profile")({
  head: () => ({
    meta: [
      { title: "Profile — Prime Fitness" },
      {
        name: "description",
        content: "Your Prime Fitness athlete profile, preferences and security.",
      },
      { property: "og:title", content: "Profile — Prime Fitness" },
      {
        property: "og:description",
        content: "Your Prime Fitness athlete profile, preferences and security.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (
    raw: Record<string, unknown>,
  ): { section?: "account" | "preferences" | "offline" | "privacy" | undefined } => ({
    section: pageSection(
      raw["section"],
      ["account", "preferences", "offline", "privacy"],
      "account",
    ),
  }),
  component: Profile,
});

function Profile() {
  const { user } = Route.useRouteContext();
  const search = Route.useSearch(),
    navigate = Route.useNavigate(),
    section = search.section ?? "account";
  const { data } = useMe(user.id);
  const { state: memberState } = useMemberData(user.id);
  const settingsStatus = profileSettingsStatus(memberState);
  const settingsBlocked = settingsStatus === "conflict" || settingsStatus === "rejected";
  // While blocked, show the held-back edits so the member sees what discarding drops.
  const blockedEdits = JSON.stringify(blockedProfileSettings(memberState) ?? null);
  const { data: g } = useGamification(user.id);
  const { t, locale: cur, setLocale } = useI18n();
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const ar = cur === "ar";
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [units, setUnits] = useState("metric");
  const [locale, setLoc] = useState<Locale>("ar");
  const [optIn, setOptIn] = useState(false);
  const [rest, setRest] = useState(90);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [baseline, setBaseline] = useState("");
  const initializedProfile = useRef<[typeof data, string]>(undefined);
  const settingsBaseline = useRef<ProfileSettings | null>(null);
  const signingOut = useRef(false);
  const signature = JSON.stringify([name, units, locale, optIn, rest]);
  const dirty = !!baseline && signature !== baseline;
  const [saveMessage, setSaveMessage] = useState(""),
    [saveError, setSaveError] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState(""),
    [passwordError, setPasswordError] = useState(false);
  const unsaved = dirty || !!pw || !!pw2;
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      !signingOut.current &&
      unsaved &&
      (current.pathname !== next.pathname ||
        JSON.stringify(current.search) !== JSON.stringify(next.search)),
    withResolver: true,
    enableBeforeUnload: () => !signingOut.current && unsaved,
  });
  function discardDrafts() {
    if (baseline) {
      const [savedName, savedUnits, savedLocale, savedOptIn, savedRest] = JSON.parse(baseline) as [
        string,
        string,
        Locale,
        boolean,
        number,
      ];
      setName(savedName);
      setUnits(savedUnits);
      setLoc(savedLocale);
      setOptIn(savedOptIn);
      setRest(savedRest);
    }
    setPw("");
    setPw2("");
  }

  useEffect(() => {
    setRest(Number(localStorage.getItem("pf-rest-seconds")) || 90);
  }, []);
  useEffect(() => {
    const [seen, seenEdits] = initializedProfile.current ?? [];
    if (!data?.profile || (seen?.profile === data.profile && seenEdits === blockedEdits) || dirty)
      return;
    initializedProfile.current = [data, blockedEdits];
    settingsBaseline.current = data.profile;
    const shown = { ...data.profile, ...(JSON.parse(blockedEdits) as object | null) };
    setName(shown.display_name ?? "");
    setUnits(shown.units);
    setLoc(shown.locale === "en" ? "en" : "ar");
    setOptIn(shown.leaderboard_opt_in);
    const savedRest = Number(localStorage.getItem("pf-rest-seconds")) || 90;
    setRest(savedRest);
    setBaseline(
      JSON.stringify([
        shown.display_name ?? "",
        shown.units,
        shown.locale === "en" ? "en" : "ar",
        shown.leaderboard_opt_in,
        savedRest,
      ]),
    );
  }, [data, dirty, blockedEdits]);

  const avatarPath = data?.profile?.avatar_url;
  const { data: avatarUrl } = useQuery({
    queryKey: ["avatar", avatarPath],
    enabled: section === "account" && !!avatarPath,
    queryFn: async () =>
      (await supabase.storage.from("progress-photos").createSignedUrl(avatarPath!, 3600)).data
        ?.signedUrl ?? null,
  });
  const { data: stats } = useQuery({
    queryKey: ["profile-stats", user.id],
    enabled: section === "account",
    queryFn: async () => {
      const [w, b] = await Promise.all([
        supabase
          .from("workout_sessions")
          .select("id", { count: "exact", head: true })
          .eq("member_id", user.id)
          .not("finished_at", "is", null),
        supabase
          .from("member_badges")
          .select("badge_code", { count: "exact", head: true })
          .eq("member_id", user.id),
      ]);
      return { workouts: w.count ?? 0, badges: b.count ?? 0 };
    },
  });

  async function save() {
    const previous = settingsBaseline.current;
    if (busy || !previous || !data?.profile?.access_active || settingsBlocked) return;
    setSaveMessage("");
    setSaveError(false);
    setBusy(true);
    try {
      const patch = changedProfileSettings(previous, {
        display_name: name === (previous.display_name ?? "") ? previous.display_name : name,
        units,
        locale,
        leaderboard_opt_in: optIn,
      });
      let savedOnDevice = false;
      if (Object.keys(patch).length) {
        const persistedState = await readMemberState(user.id).catch(() => null);
        const persistedStatus = persistedState && profileSettingsStatus(persistedState);
        if (persistedStatus === "conflict" || persistedStatus === "rejected")
          throw new Error("Pending preferences need review");
        if (navigator.onLine && !persistedStatus) {
          const response = await supabase
            .from("profiles")
            .update(patch)
            .eq("id", user.id)
            .select("id")
            .maybeSingle();
          if (!response.error && response.data?.id === user.id) {
            savedOnDevice = false;
          } else if (
            isTransientConnectionError(response.error) ||
            isTransientConnectionError({ status: response.status })
          ) {
            savedOnDevice = true;
          } else {
            throw new Error("Profile update was not confirmed");
          }
        } else {
          savedOnDevice = true;
        }
        if (savedOnDevice) {
          if (!data.offlineAccountPrepared) throw new Error("Offline account unavailable");
          await queueProfileSettings(user.id, previous, patch);
        }
        settingsBaseline.current = { ...previous, ...patch };
      }
      localStorage.setItem("pf-rest-seconds", String(rest));
      setLocale(locale);
      setBaseline(signature);
      qc.invalidateQueries({ queryKey: ["me", user.id] });
      setSaveMessage(savedOnDevice ? "" : t("saved"));
    } catch {
      setSaveError(true);
      setSaveMessage(ar ? "تعذر حفظ التفضيلات." : "Could not save preferences.");
    } finally {
      setBusy(false);
    }
  }

  async function discardPendingSettings() {
    setBusy(true);
    setSaveMessage("");
    try {
      await discardBlockedProfileSettings(user.id);
      discardDrafts();
      await qc.invalidateQueries({ queryKey: ["me", user.id] });
    } catch {
      setSaveError(true);
      setSaveMessage(ar ? "تعذر حذف التغييرات المعلقة." : "Could not discard pending changes.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadAvatar(f?: File) {
    if (!f) return;
    if (!f.type.startsWith("image/")) return void toast.error(t("imageOnly"));
    setBusy(true);
    let uploaded = false;
    try {
      const path = `${user.id}/avatar-${Date.now()}.jpg`;
      const up = await supabase.storage
        .from("progress-photos")
        .upload(path, await compressImage(f), { contentType: "image/jpeg" });
      if (up.error) throw up.error;
      const { error } = await supabase
        .from("profiles")
        .update({ avatar_url: path })
        .eq("id", user.id);
      if (error) {
        // Don't leave an unreferenced photo in storage.
        await supabase.storage.from("progress-photos").remove([path]);
        throw error;
      }
      if (avatarPath) await supabase.storage.from("progress-photos").remove([avatarPath]);
      qc.invalidateQueries({ queryKey: ["me", user.id] });
      toast.success(t("saved"));
      uploaded = true;
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
    return uploaded;
  }

  async function changePw() {
    if (busy) return;
    setPasswordError(true);
    if (pw.length < 8)
      return void setPasswordMessage(ar ? "8 أحرف على الأقل" : "At least 8 characters");
    if (pw !== pw2)
      return void setPasswordMessage(ar ? "كلمتا المرور غير متطابقتين" : "Passwords don't match");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return void setPasswordMessage(error.message);
    setPw("");
    setPw2("");
    setPasswordError(false);
    setPasswordMessage(ar ? "تم تغيير كلمة المرور" : "Password changed");
  }

  const p = data?.profile;
  const joined = p
    ? new Date(p.created_at).toLocaleDateString(ar ? "ar-EG-u-nu-latn" : "en-GB", {
        year: "numeric",
        month: "long",
      })
    : "";

  // Presentation stays separate from the draft/blocker and upload controllers above.
  const card = "rounded-xl bg-card p-4 sm:p-5";
  return (
    <>
      {avatarFile && (
        <AvatarCropDialog
          key={`${user.id}:${avatarFile.lastModified}`}
          file={avatarFile}
          onCancel={() => setAvatarFile(null)}
          onConfirm={async (photo) => {
            const uploaded = await uploadAvatar(photo);
            if (!uploaded)
              throw new Error(
                ar ? "لم يتم حفظ الصورة. أعد المحاولة." : "Photo was not saved. Try again.",
              );
            setAvatarFile(null);
          }}
        />
      )}
      <PageHeader title={t("profile")} />
      <ProfileUnsavedDialog
        open={blocker.status === "blocked"}
        busy={busy}
        onKeepEditing={() => blocker.reset?.()}
        onDiscard={() => {
          discardDrafts();
          blocker.proceed?.();
        }}
      />
      <MemberSections
        appearance="segmented"
        label={ar ? "أقسام الملف" : "Profile sections"}
        value={section}
        disabled={busy}
        items={[
          ["account", ar ? "الحساب" : "Account"],
          ["preferences", ar ? "التفضيلات" : "Preferences"],
          ["offline", ar ? "التطبيق" : "App"],
          ["privacy", ar ? "البيانات" : "Data"],
        ]}
        onSelect={(section) =>
          void navigate({ search: { section: section === "account" ? undefined : section } })
        }
      />

      <div data-stitch-profile className="mt-5 grid max-w-3xl gap-5">
        <TrainingPreferencesSummary value={p?.training_preferences} />
        {section === "account" && (
          <ProfileMemberCard
            className={card}
            busy={busy}
            name={name}
            avatarUrl={avatarUrl}
            profile={p}
            roles={data?.roles}
            gamification={g}
            stats={stats}
            joined={joined}
            onPhoto={setAvatarFile}
          />
        )}
        {section === "preferences" && (
          <ProfilePreferencesForm
            className={card}
            busy={busy}
            fields={{
              name,
              setName,
              locale,
              setLocale: setLoc,
              units,
              setUnits,
              rest,
              setRest,
              optIn,
              setOptIn,
            }}
            dirty={dirty}
            saveMessage={saveMessage}
            saveError={saveError}
            settingsStatus={settingsStatus}
            settingsBlocked={settingsBlocked}
            onSave={save}
            onDiscardPending={discardPendingSettings}
          />
        )}
        {section === "offline" && (
          <DeviceSettings
            memberId={user.id}
            showStaffDownloads={
              staffAccess(data?.roles ?? [], data?.profile?.access_active === true).staff
            }
          />
        )}
        {section === "account" && (
          <ProfileAccountSettings
            className={card}
            busy={busy}
            email={user.email}
            profile={p}
            rest={rest}
            password={{
              value: pw,
              setValue: setPw,
              confirm: pw2,
              setConfirm: setPw2,
              message: passwordMessage,
              error: passwordError,
            }}
            onChangePassword={changePw}
            onOpenSection={(section) => void navigate({ search: { section } })}
          />
        )}
        {section === "privacy" && (
          <>
            <BackupRestore userId={user.id} />
            <Suspense fallback={<p role="status">…</p>}>
              <TrainingImport userId={user.id} />
            </Suspense>
          </>
        )}
        <ProfileSignOut
          className={card}
          busy={busy}
          onStart={() => {
            signingOut.current = true;
            discardDrafts();
          }}
          onFailed={() => {
            signingOut.current = false;
          }}
        />
      </div>
    </>
  );
}
import { TrainingPreferencesSummary } from "@/components/training-preferences-summary";
