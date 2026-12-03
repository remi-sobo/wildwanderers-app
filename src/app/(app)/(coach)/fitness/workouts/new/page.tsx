import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { getQuickLibrary, getQuickPosters } from "@/lib/data/quick";
import { QuickWorkoutBuilder } from "@/components/client/QuickWorkoutBuilder";
import { EmptyState } from "@/components/ui/EmptyState";
import { MOVES_PER_ROUND } from "@/lib/quick/rules";
import { requireOwnerOrCoach } from "@/lib/auth/require-owner-or-coach";

export const dynamic = "force-dynamic";

// The coach's own builder: the same three choices a client makes for a quick
// workout, saved as one of the coach's timed workouts. Fixed rules pick the
// moves from the clip library; there is no AI in this path. The coach can
// swap any move before saving.
export default async function BuildWorkoutPage() {
  await requireOwnerOrCoach();
  const library = await getQuickLibrary();
  const posters = await getQuickPosters(library.map((m) => m.id));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/fitness/workouts"
          className="inline-flex items-center gap-1 text-[13px] font-medium text-[color:var(--color-text-muted)] transition-colors hover:text-forest max-md:min-h-[44px]"
        >
          <ChevronLeft size={16} aria-hidden="true" />
          Timed workouts
        </Link>
        <h1 className="mt-3 font-[family-name:var(--font-display)] text-[28px] leading-tight text-forest-deep">
          Build a workout
        </h1>
        <p className="mt-1 max-w-2xl text-[14px] leading-[1.55] text-[color:var(--color-text-muted)]">
          Pick where, how long and what to work. The moves come from your clip library, and you can
          swap any of them before you save.
        </p>
      </div>

      {library.length < MOVES_PER_ROUND ? (
        <EmptyState title="The library needs a few more clips.">
          Add at least three movements with clips, then build a workout here.
        </EmptyState>
      ) : (
        <QuickWorkoutBuilder library={library} posters={posters} coach />
      )}
    </div>
  );
}
