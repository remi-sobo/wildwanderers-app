import { requireUser } from "@/lib/auth/require-user";
import { getMyOrg } from "@/lib/data/org";
import { getOwnerHq } from "@/lib/flags/owner-hq";
import { orgThemeStyle } from "@/lib/brand/theme";
import { Sidebar } from "@/components/shell/Sidebar";
import { MobileNav } from "@/components/shell/MobileNav";
import { TopBar } from "@/components/shell/TopBar";
import { TrailTexture } from "@/components/brand/TrailTexture";

export const dynamic = "force-dynamic";

// The app shell shared by both surfaces: a forest-deep left rail wrapping a
// bone workspace. Role-specific access is enforced by the (coach) and (client)
// sub-layouts; here we only need a signed-in user and their profile to draw the
// rail and route its nav by role.
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [{ profile, email }, org] = await Promise.all([requireUser(), getMyOrg()]);
  const { active: hq } = await getOwnerHq(profile.role);
  const displayName =
    [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() ||
    "Your workspace";

  return (
    <div
      data-shell
      className="relative flex min-h-dvh bg-canvas"
      style={orgThemeStyle(org?.primary_color ?? null, org?.secondary_color ?? null)}
    >
      {/* Persistent brand scenery, bottom-right, behind the workspace cards. */}
      <TrailTexture className="pointer-events-none fixed bottom-0 right-0 z-0 h-auto w-[80vw] max-w-[1100px]" />
      <Sidebar
        role={profile.role}
        displayName={displayName}
        email={email}
        orgName={org?.name ?? "Wild Wanderers"}
        orgLogoUrl={org?.logo_url ?? undefined}
        hq={hq}
      />
      {/* No z-index here: it would hold every drawer inside under the phone's
          tab bar. */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        <TopBar
          orgName={org?.name ?? "Wild Wanderers"}
          orgLogoUrl={org?.logo_url ?? "/brand/mark-forest.png"}
          showTaskAdd={profile.role === "owner" || profile.role === "coach"}
        />
        <main className="flex-1 px-safe-4 pb-safe-19 pt-6 md:pl-8 md:pr-safe-8 md:pb-safe-8 md:pt-8 short:pt-4">
          {children}
        </main>
      </div>
      <MobileNav role={profile.role} displayName={displayName} email={email} hq={hq} />
    </div>
  );
}
