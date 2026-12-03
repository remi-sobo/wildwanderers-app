import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/require-user";
import { getPlayableCircuit } from "@/lib/data/circuits";
import { getPlayerMedia } from "@/lib/circuits/outdoor-clips";
import { getMyOrg } from "@/lib/data/org";
import { orgThemeStyle } from "@/lib/brand/theme";
import { WorkoutPlayer } from "@/components/player/WorkoutPlayer";

export const dynamic = "force-dynamic";

// The workout player, shared by staff and clients. There is no role check
// here on purpose: the circuit is read through the viewer's own RLS-scoped
// client, so a client only ever reaches a published circuit or one made for
// them, and anyone else gets a 404.
export default async function WorkoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ outside?: string }>;
}) {
  const { id } = await params;
  const { outside } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const { profile } = await requireUser();
  const circuit = await getPlayableCircuit(id);
  if (!circuit) notFound();
  const [media, org] = await Promise.all([getPlayerMedia(profile.org_id), getMyOrg()]);

  const isClient = profile.role === "client";
  return (
    <WorkoutPlayer
      circuit={circuit}
      backHref={isClient ? "/training" : "/fitness/workouts"}
      canLog={isClient}
      outdoor={{ introUrl: media.introUrl, outroUrl: media.outroUrl }}
      music={media.music.map((m) => m.url)}
      startOutside={outside === "1"}
      theme={orgThemeStyle(org?.primary_color ?? null, org?.secondary_color ?? null)}
    />
  );
}
