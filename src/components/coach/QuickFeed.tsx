import { FOCUS_LABEL, WHERE_LABEL, type Focus, type Where } from "@/lib/quick/rules";
import type { QuickFeedItem } from "@/lib/data/quick";

function day(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

// What clients built for themselves this week. Read-only coaching context:
// the choices they made and whether they finished, nothing about the body.
export function QuickFeed({ items }: { items: QuickFeedItem[] }) {
  return (
    <div className="rounded-2xl border border-[color:var(--border-hair)] bg-card p-6 shadow-[var(--shadow-card)]">
      <p className="eyebrow text-bark">Quick workouts this week</p>
      {items.length === 0 ? (
        <p className="mt-3 text-[13.5px] text-[color:var(--color-text-muted)]">
          When a client builds a quick workout, it shows up here.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-[color:var(--border-hair)]">
          {items.map((it) => (
            <li key={it.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5">
              <p className="text-[14px] text-ink">
                <span className="font-semibold">{it.clientName}</span>
                <span className="text-[color:var(--color-text-muted)]">
                  {" "}
                  {FOCUS_LABEL[it.focus as Focus] ?? it.focus}, {it.minutes} min, {WHERE_LABEL[it.where as Where] ?? it.where}
                </span>
              </p>
              <p className="text-[12.5px] text-[color:var(--color-text-muted)]">
                {day(it.createdAt)}
                <span className={`ml-2 font-semibold ${it.completedAt ? "text-forest" : "text-bark"}`}>
                  {it.completedAt ? "Finished" : "Started"}
                </span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
