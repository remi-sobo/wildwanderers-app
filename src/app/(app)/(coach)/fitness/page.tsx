import Link from "next/link";
import { Dumbbell, Mail, Settings2, Tent, Timer } from "lucide-react";
import { getSessionProfile } from "@/lib/auth/get-profile";
import { getClients, clientName } from "@/lib/data/clients";
import { getClientWellness } from "@/lib/data/coach-fitness";
import { ClientWellnessDashboard } from "@/components/coach/ClientWellnessDashboard";
import { EmptyState } from "@/components/ui/EmptyState";

export default async function FitnessPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string }>;
}) {
  const { c } = await searchParams;
  const clients = await getClients();
  // Pop-ups and Email hold guest and recipient details, so only the owner
  // gets the way in.
  const isOwner = (await getSessionProfile())?.profile?.role === "owner";
  const ownerLink =
    "inline-flex items-center gap-1.5 rounded-full border border-[color:var(--border-strong)] px-4 py-2 text-[13px] font-semibold text-forest transition-colors hover:bg-inset max-md:min-h-[44px]";
  const emailLink = isOwner ? (
    <>
      <Link href="/fitness/popup" className={ownerLink}>
        <Tent size={15} aria-hidden="true" />
        Pop-ups
      </Link>
      <Link href="/fitness/email" className={ownerLink}>
        <Mail size={15} aria-hidden="true" />
        Email
      </Link>
    </>
  ) : null;

  if (clients.length === 0) {
    return (
      <div className="flex flex-col items-center gap-5">
        <EmptyState title="No clients yet.">
          Add a client. Once they start logging, their measurements, habits, and
          wellness score will show up here. The score shows progress. It is not a
          medical assessment.
        </EmptyState>
        <Link
          href="/fitness/movements"
          className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--border-strong)] px-4 py-2 text-[13px] font-semibold text-forest transition-colors hover:bg-inset max-md:min-h-[44px]"
        >
          <Dumbbell size={15} aria-hidden="true" />
          Build your movement library
        </Link>
        {emailLink}
      </div>
    );
  }

  const selected = clients.find((cl) => cl.id === c) ?? clients[0];
  const wellness = await getClientWellness(selected.id);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-bark">Fitness</p>
          <h1 className="mt-1 font-[family-name:var(--font-display)] text-[26px] leading-tight text-forest-deep">
            See how your clients are doing.
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/fitness/movements"
            className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--border-strong)] px-4 py-2 text-[13px] font-semibold text-forest transition-colors hover:bg-inset max-md:min-h-[44px]"
          >
            <Dumbbell size={15} aria-hidden="true" />
            Movements
          </Link>
          <Link
            href="/fitness/workouts"
            className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--border-strong)] px-4 py-2 text-[13px] font-semibold text-forest transition-colors hover:bg-inset max-md:min-h-[44px]"
          >
            <Timer size={15} aria-hidden="true" />
            Timed workouts
          </Link>
          <Link
            href="/fitness/assessments"
            className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--border-strong)] px-4 py-2 text-[13px] font-semibold text-forest transition-colors hover:bg-inset max-md:min-h-[44px]"
          >
            <Settings2 size={15} aria-hidden="true" />
            Assessment tests
          </Link>
          {emailLink}
        </div>
      </div>

      {/* Client picker */}
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {clients.map((cl) => {
          const active = cl.id === selected.id;
          return (
            <Link
              key={cl.id}
              href={`/fitness?c=${cl.id}`}
              scroll={false}
              className={`inline-flex shrink-0 items-center rounded-full border px-4 py-2 text-[13.5px] font-medium transition-colors max-md:min-h-[44px] ${
                active
                  ? "border-forest bg-forest text-bone"
                  : "border-[color:var(--border-strong)] bg-card text-[color:var(--color-text)] hover:border-forest"
              }`}
            >
              {clientName(cl)}
            </Link>
          );
        })}
      </div>

      <ClientWellnessDashboard data={wellness} />
    </div>
  );
}
