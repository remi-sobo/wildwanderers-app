import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { listCircuits } from "@/lib/data/circuits";
import { CircuitList } from "@/components/coach/CircuitList";
import { QuickFeed } from "@/components/coach/QuickFeed";
import { getQuickFeed } from "@/lib/data/quick";
import { OutdoorClipsCard } from "@/components/coach/OutdoorClipsCard";
import { getPlayerMedia } from "@/lib/circuits/outdoor-clips";
import { MusicCard } from "@/components/coach/MusicCard";
import { requireOwnerOrCoach } from "@/lib/auth/require-owner-or-coach";
import { EmptyState } from "@/components/ui/EmptyState";

// The timed workouts the player runs. Staff play any of them here and choose
// which ones clients can see. The coach layout guards the route.
export default async function TimedWorkoutsPage() {
  const { profile } = await requireOwnerOrCoach();
  const [circuits, outdoor, feed] = await Promise.all([listCircuits({ includeQuick: false }), getPlayerMedia(profile.org_id), getQuickFeed()]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/fitness"
          className="inline-flex items-center gap-1 text-[13px] font-medium text-[color:var(--color-text-muted)] transition-colors hover:text-forest max-md:min-h-[44px]"
        >
          <ChevronLeft size={16} aria-hidden="true" />
          Fitness
        </Link>
        <h1 className="mt-3 font-[family-name:var(--font-display)] text-[30px] leading-tight text-forest-deep">
          Timed workouts
        </h1>
        <p className="mt-1 max-w-2xl text-[14px] leading-[1.55] text-[color:var(--color-text-muted)]">
          Workouts that play live in the app, with your clips, the countdown and the beeps. Play
          one to check it, then share it when it is ready for clients.
        </p>
        <Link
          href="/fitness/workouts/new"
          className="mt-4 inline-flex min-h-[44px] items-center rounded-full bg-amber px-6 text-[14px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep"
        >
          Build a workout
        </Link>
      </div>

      {circuits.length === 0 ? (
        <EmptyState title="No timed workouts yet.">The first one will show up here.</EmptyState>
      ) : (
        <CircuitList circuits={circuits} />
      )}

      <QuickFeed items={feed} />

      <OutdoorClipsCard introUrl={outdoor.introUrl} outroUrl={outdoor.outroUrl} />

      <MusicCard tracks={outdoor.music} />
    </div>
  );
}
