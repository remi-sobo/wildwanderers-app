import Link from "next/link";
import { ChevronLeft, ChevronRight, Mail } from "lucide-react";
import { requireOwner } from "@/lib/auth/require-owner";
import { getOutboundMessages, type MessageSummary } from "@/lib/data/outbound";
import { formatInZone } from "@/lib/messaging/zone-time";
import { EmptyState } from "@/components/ui/EmptyState";
import { NewMessageButton } from "@/components/coach/NewMessageButton";

const AUDIENCE_LABEL: Record<MessageSummary["audience"], string> = {
  popup_list: "Pop-up list",
  clients: "Clients",
  custom: "Picked people",
};

const STATUS_LABEL: Record<MessageSummary["status"], string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  sending: "Sending",
  sent: "Sent",
  failed: "Did not send",
};

function statusTone(status: MessageSummary["status"]): string {
  if (status === "sent") return "bg-inset text-forest";
  if (status === "failed") return "bg-inset text-[color:var(--color-state-error)]";
  if (status === "scheduled" || status === "sending") return "bg-inset text-[color:var(--color-state-caution)]";
  return "bg-inset text-[color:var(--color-text-muted)]";
}

// The line under each subject: what happened, in numbers.
function detailLine(m: MessageSummary): string {
  if (m.status === "sent") {
    const parts = [`${m.tally.sent} sent`, `${m.tally.opened} opened`];
    if (m.tally.failed > 0) parts.push(`${m.tally.failed} ${m.tally.failed === 1 ? "failure" : "failures"}`);
    return `${m.sent_at ? `${formatInZone(m.sent_at)} · ` : ""}${parts.join(" · ")}`;
  }
  if (m.status === "scheduled" && m.scheduled_for) return `Goes out ${formatInZone(m.scheduled_for)}`;
  if (m.status === "sending") return "Going out now";
  if (m.status === "failed") return "Nothing went out. Open it to see why and try again.";
  return `Last edited ${formatInZone(m.updated_at)}`;
}

// Email to the pop-up list and clients: past and scheduled messages, and the
// way in to write a new one. Owner only: recipient addresses live here.
export default async function EmailListPage() {
  await requireOwner();
  const messages = await getOutboundMessages();

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <Link href="/fitness" className="inline-flex min-h-11 items-center gap-1.5 self-start text-[13.5px] font-semibold text-forest">
        <ChevronLeft size={16} aria-hidden="true" />
        Fitness
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-bark">Fitness</p>
          <h1 className="mt-1 font-[family-name:var(--font-display)] text-[26px] leading-tight text-forest-deep">Email</h1>
        </div>
        <NewMessageButton />
      </div>

      {messages.length === 0 ? (
        <EmptyState icon={Mail} title="Write to your people.">
          Start a message to the pop-up list or your clients. You can send yourself a test first, then send it now or
          pick a time.
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {messages.map((m) => (
            <li key={m.id}>
              <Link
                href={`/fitness/email/${m.id}`}
                className="flex min-h-[72px] items-center gap-3 rounded-2xl border border-[color:var(--border-hair)] bg-card px-5 py-4 shadow-[var(--shadow-card)] transition-colors hover:border-forest"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${statusTone(m.status)}`}>
                      {STATUS_LABEL[m.status]}
                    </span>
                    <span className="text-[12.5px] text-[color:var(--color-text-muted)]">{AUDIENCE_LABEL[m.audience]}</span>
                  </div>
                  <p className="mt-1.5 truncate font-[family-name:var(--font-display)] text-[18px] leading-tight text-forest-deep">
                    {m.subject || "No subject yet"}
                  </p>
                  <p className="mt-1 text-[13px] text-[color:var(--color-text-muted)]">{detailLine(m)}</p>
                </div>
                <ChevronRight size={18} className="shrink-0 text-[color:var(--color-text-faint)]" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
