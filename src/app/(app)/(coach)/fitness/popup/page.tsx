import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { requireOwner } from "@/lib/auth/require-owner";
import { getSubscribers } from "@/lib/data/business";
import { getPopupDays, getWaiverForm } from "@/lib/data/popup";
import { isSeries, SERIES, SERIES_KEYS, type Series } from "@/lib/popup/series";
import { WaiverCard } from "@/components/coach/WaiverCard";
import { PopupDaysPanel } from "@/components/coach/PopupDaysPanel";

type Tab = "popup" | "days" | "library";

function hrefFor(series: Series, tab: Tab): string {
  const q = new URLSearchParams();
  if (series !== "popup_sunday") q.set("group", series);
  if (tab !== "popup") q.set("list", tab);
  const qs = q.toString();
  return qs ? `/fitness/popup?${qs}` : "/fitness/popup";
}

// Pop-ups, under Fitness. A group at the top (Sunday, or one of the two kids
// groups), then that group's list, newest first, and its days (roll call).
// The library signups sit one tab over from the Sunday list. The lists are
// read-only; the roll is taken on a day's page. Owner only: the page checks
// at the door, and owner RLS is the real boundary.
export default async function PopupListPage({
  searchParams,
}: {
  searchParams: Promise<{ list?: string; group?: string }>;
}) {
  await requireOwner();
  const { list, group } = await searchParams;
  const series: Series = isSeries(group) ? group : "popup_sunday";
  const info = SERIES[series];
  const tab: Tab = list === "days" || (list === "library" && !info.kids) ? list : "popup";

  const tabs: { key: Tab; label: string }[] = [
    { key: "popup", label: info.kids ? "Families" : "Pop-up list" },
    ...(info.kids ? [] : [{ key: "library" as const, label: "Library list" }]),
    { key: "days", label: info.kids ? "Days" : "Pop-up days" },
  ];

  const top = (
    <>
      <Link href="/fitness" className="inline-flex min-h-11 items-center gap-1.5 self-start text-[13.5px] font-semibold text-forest">
        <ChevronLeft size={16} aria-hidden="true" />
        Fitness
      </Link>
      <div>
        <p className="eyebrow text-bark">Fitness</p>
        <h1 className="mt-1 font-[family-name:var(--font-display)] text-[26px] leading-tight text-forest-deep">Pop-ups</h1>
      </div>
      <nav aria-label="Group" className="grid grid-cols-3 gap-1 rounded-2xl bg-inset p-1 sm:self-start">
        {SERIES_KEYS.map((key) => {
          const active = key === series;
          return (
            <Link
              key={key}
              // Stay on the same view when switching groups.
              href={hrefFor(key, tab === "days" ? "days" : "popup")}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 items-center justify-center rounded-xl px-2 text-center text-[13px] font-semibold leading-tight transition-colors sm:px-5 ${
                active ? "bg-card text-forest-deep shadow-[var(--shadow-card)]" : "text-[color:var(--color-text)] hover:text-forest"
              }`}
            >
              {SERIES[key].label}
            </Link>
          );
        })}
      </nav>
      <div className="flex gap-1.5 overflow-x-auto">
        {tabs.map((l) => {
          const active = l.key === tab;
          return (
            <Link
              key={l.key}
              href={hrefFor(series, l.key)}
              aria-current={active ? "page" : undefined}
              className={`inline-flex shrink-0 items-center rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors max-md:min-h-[44px] ${
                active ? "bg-inset text-forest" : "text-[color:var(--color-text-muted)] hover:text-forest"
              }`}
            >
              {l.label}
            </Link>
          );
        })}
      </div>
    </>
  );

  if (tab === "days") {
    const [days, waiver] = await Promise.all([getPopupDays(series), getWaiverForm(series)]);
    return (
      <div className="flex flex-col gap-5">
        {top}
        {/* Keyed by group, so switching starts the form on that group's day and time. */}
        <PopupDaysPanel key={series} series={series} days={days} />
        <WaiverCard key={`waiver:${series}:${waiver?.version ?? 0}`} series={series} form={waiver} />
      </div>
    );
  }

  const subscribers = await getSubscribers(tab === "library" ? "library" : series);
  const count = subscribers.length;
  const noun = info.kids ? (count === 1 ? "family" : "families") : count === 1 ? "person" : "people";

  return (
    <div className="flex flex-col gap-5">
      {top}

      <section className="rounded-2xl border border-[color:var(--border-hair)] bg-card shadow-[var(--shadow-card)]">
        <div className="border-b border-[color:var(--border-hair)] px-5 py-4">
          <p className="font-[family-name:var(--font-display)] text-[22px] leading-tight text-forest-deep">
            {count} {noun} on the {tab === "library" ? "library" : info.listName} list
          </p>
        </div>
        <div className="p-5">
          {count === 0 ? (
            <p className="text-[13.5px] text-[color:var(--color-text-muted)]">
              {info.kids
                ? "No signups yet. Parents join from the kids page on the website, and they show up here."
                : "No signups here yet."}
            </p>
          ) : (
            <ul className="flex flex-col divide-y divide-[color:var(--border-hair)]">
              <li className="flex items-center justify-between gap-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-bark">
                <span>{info.kids ? "Parent and email" : "Name and email"}</span>
                <span>Signed up</span>
              </li>
              {subscribers.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                  <span className="min-w-0 truncate text-[color:var(--color-text)]">
                    {s.name ? <span className="text-forest-deep">{s.name}, </span> : null}
                    {s.email}
                  </span>
                  <span className="shrink-0 text-[color:var(--color-text-muted)]">
                    {new Date(s.created_at).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
