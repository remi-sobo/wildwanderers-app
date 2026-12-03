import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { getQuickLibrary, getQuickPosters } from "@/lib/data/quick";
import { QuickWorkoutBuilder } from "@/components/client/QuickWorkoutBuilder";
import { EmptyState } from "@/components/ui/EmptyState";
import { MOVES_PER_ROUND } from "@/lib/quick/rules";

export const dynamic = "force-dynamic";

// Quick workout: where, how long, what to work, then Start. The client layout
// guards the route. There is no AI in this path, on purpose: the moves are
// picked by fixed rules from the coach's own library.
export default async function QuickWorkoutPage() {
  const library = await getQuickLibrary();
  const posters = await getQuickPosters(library.map((m) => m.id));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/training"
          className="inline-flex items-center gap-1 text-[13px] font-medium text-[color:var(--color-text-muted)] transition-colors hover:text-forest max-md:min-h-[44px]"
        >
          <ChevronLeft size={16} aria-hidden="true" />
          Training
        </Link>
        <h1 className="mt-3 font-[family-name:var(--font-display)] text-[28px] leading-tight text-forest-deep">
          Build a quick workout
        </h1>
        <p className="mt-1 text-[14px] leading-[1.55] text-[color:var(--color-text-muted)]">
          Three choices and you are moving. Every move comes from your coach&apos;s own library.
        </p>
      </div>

      {library.length < MOVES_PER_ROUND ? (
        <EmptyState title="The library is still being filled.">
          Quick workouts open up once your coach has added movement clips. Check back soon.
        </EmptyState>
      ) : (
        <QuickWorkoutBuilder library={library} posters={posters} />
      )}
    </div>
  );
}
