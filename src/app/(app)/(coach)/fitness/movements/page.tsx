import Link from "next/link";
import { ChevronLeft, Plus, Upload } from "lucide-react";
import { getManagedMovements } from "@/lib/data/exercises";
import { MovementsList } from "@/components/coach/MovementsList";
import { AREAS, AREA_LABEL } from "@/lib/exercises/library";

// The exercise library, Gabe's to edit. Owner and coach reach it (the coach
// layout guards the route; the write actions re-check). The plan builder pulls
// its picker from the active movements here.
export default async function MovementsPage() {
  const movements = await getManagedMovements();

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href="/fitness"
            className="inline-flex items-center gap-1 text-[13px] font-medium text-[color:var(--color-text-muted)] transition-colors hover:text-forest max-md:min-h-[44px]"
          >
            <ChevronLeft size={16} aria-hidden="true" />
            Fitness
          </Link>
          <h1 className="mt-3 font-[family-name:var(--font-display)] text-[30px] leading-tight text-forest-deep">
            Movements
          </h1>
          <p className="mt-1 max-w-2xl text-[14px] leading-[1.55] text-[color:var(--color-text-muted)]">
            Your exercise library. Add movements, arrange them, and attach a demo
            video clients see while they train. Plans build from the active list.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/fitness/movements/import"
            className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--border-strong)] px-4 py-2.5 text-[13.5px] font-semibold text-forest transition-colors hover:bg-inset max-md:min-h-[44px]"
          >
            <Upload size={15} aria-hidden="true" />
            Import a list
          </Link>
          <Link
            href="/fitness/movements/new"
            className="inline-flex items-center gap-1.5 rounded-full bg-amber px-5 py-2.5 text-[13.5px] font-semibold text-[#23170c] shadow-[0_8px_20px_rgba(120,68,16,.22)] transition-colors hover:bg-amber-deep max-md:min-h-[44px]"
          >
            <Plus size={16} aria-hidden="true" />
            Add movement
          </Link>
        </div>
      </div>

      {/* Where the clip library is thin, so the next shoot knows what to cover. */}
      <div className="rounded-2xl border border-[color:var(--border-hair)] bg-card p-5 shadow-[var(--shadow-card)]">
        <p className="eyebrow text-bark">Clips by area</p>
        <p className="mt-1 text-[13px] text-[color:var(--color-text-muted)]">
          Active movements with a clip. Quick workouts draw only from these.
        </p>
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
          {AREAS.map((area) => {
            const count = movements.filter((m) => m.is_active && m.clip_path && (m.areas ?? []).includes(area)).length;
            return (
              <div key={area} className="flex items-baseline gap-1.5">
                <dd className={`font-[family-name:var(--font-display)] text-[20px] leading-none ${count === 0 ? "text-bark" : "text-forest-deep"}`}>
                  {count}
                </dd>
                <dt className="text-[12.5px] text-[color:var(--color-text-muted)]">{AREA_LABEL[area]}</dt>
              </div>
            );
          })}
        </dl>
      </div>

      <MovementsList movements={movements} />
    </div>
  );
}
