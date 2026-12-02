import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireOwner } from "@/lib/auth/require-owner";
import {
  getMessageRecipients,
  getOutboundMessage,
  getPickablePeople,
  type RecipientRow,
} from "@/lib/data/outbound";
import { baseUrl } from "@/lib/messaging/render";
import { previewAudience, testModeList } from "@/lib/messaging/sendEmail";
import { formatInZone } from "@/lib/messaging/zone-time";
import { MessageComposer } from "@/components/coach/MessageComposer";
import { RetryFailedButton } from "@/components/coach/RetryFailedButton";

const RECIPIENT_LABEL: Record<RecipientRow["status"], string> = {
  queued: "Waiting",
  sent: "Sent",
  delivered: "Delivered",
  opened: "Opened",
  bounced: "Bounced",
  failed: "Did not send",
  skipped_unsubscribed: "Unsubscribed, skipped",
};

function recipientTone(status: RecipientRow["status"]): string {
  if (status === "opened") return "text-forest";
  if (status === "bounced" || status === "failed") return "text-[color:var(--color-state-error)]";
  if (status === "skipped_unsubscribed" || status === "queued") return "text-[color:var(--color-text-muted)]";
  return "text-[color:var(--color-text)]";
}

// One message. A draft, a scheduled message, or one that did not send opens
// in the composer. One that went out shows who got it and what happened to
// each copy.
export default async function EmailMessagePage({ params }: { params: Promise<{ id: string }> }) {
  const { email, profile } = await requireOwner();
  const { id } = await params;
  const message = await getOutboundMessage(id);
  if (!message || !profile.org_id) notFound();

  const sentView = message.status === "sent" || message.status === "sending";
  const { rows, tally } = await getMessageRecipients(message.id);

  if (!sentView) {
    const [{ people, clientsWithoutEmail }, initialCount] = await Promise.all([
      getPickablePeople(profile.org_id),
      previewAudience(profile.org_id, message.audience, message.custom_contacts ?? []).catch(() => null),
    ]);
    const failures = rows.filter((r) => r.status === "failed" || r.status === "bounced");
    return (
      <div className="flex flex-col gap-5">
        {message.status === "failed" ? (
          <div className="mx-auto w-full max-w-2xl rounded-2xl border border-[color:var(--color-state-error)] bg-card p-5">
            <p className="font-[family-name:var(--font-display)] text-[18px] text-forest-deep">This one did not go out.</p>
            <p className="mt-1 text-[14px] text-[color:var(--color-text)]">
              {failures[0]?.error ?? "Nobody was sent a copy."} Fix it and send again. Anyone who already got it will not
              get it twice.
            </p>
          </div>
        ) : null}
        <MessageComposer
          key={`${message.id}:${message.status}:${message.updated_at}`}
          message={message}
          pickable={people}
          clientsWithoutEmail={clientsWithoutEmail}
          initialCount={initialCount}
          myEmail={email}
          testOnlyTo={testModeList()}
          siteUrl={baseUrl(process.env.NEXT_PUBLIC_MARKETING_URL, "https://wildwanderers.life")}
        />
      </div>
    );
  }

  // Copies that did not send can be tried again. A bounce is the address's
  // answer, so it is not retried.
  const notSent = rows.filter((r) => r.status === "failed").length;

  const headline =
    message.status === "sending"
      ? "Going out now"
      : tally.failed > 0
        ? `Sent with ${tally.failed} ${tally.failed === 1 ? "failure" : "failures"}`
        : "Sent";

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <Link href="/fitness/email" className="inline-flex min-h-11 items-center gap-1.5 self-start text-[13.5px] font-semibold text-forest">
        <ChevronLeft size={16} aria-hidden="true" />
        All email
      </Link>

      <section className="rounded-2xl bg-forest-deep p-5 text-bone shadow-[var(--shadow-card)]">
        <p className="eyebrow text-[color:var(--color-cream)]">{headline}</p>
        <h1 className="mt-1 font-[family-name:var(--font-display)] text-[24px] leading-tight">{message.subject}</h1>
        {message.sent_at ? <p className="mt-1 text-[14px] text-bone/80">{formatInZone(message.sent_at)}</p> : null}
        <p className="mt-3 text-[15px]">
          {tally.sent} sent · {tally.opened} opened
          {tally.skipped > 0 ? ` · ${tally.skipped} unsubscribed skipped` : ""}
        </p>
      </section>

      {message.status === "sent" && notSent > 0 ? <RetryFailedButton messageId={message.id} count={notSent} /> : null}

      <section className="rounded-2xl border border-[color:var(--border-hair)] bg-card shadow-[var(--shadow-card)]">
        <p className="border-b border-[color:var(--border-hair)] px-5 py-4 text-[12px] font-semibold uppercase tracking-[0.14em] text-bark">
          Who got it
        </p>
        <ul className="flex flex-col divide-y divide-[color:var(--border-hair)] px-5">
          {rows.map((r) => (
            <li key={r.id} className="flex min-h-[52px] flex-wrap items-center justify-between gap-x-3 gap-y-0.5 py-2.5 text-[14px]">
              <span className="min-w-0 truncate text-[color:var(--color-text)]">
                {r.name ? <span className="text-forest-deep">{r.name} · </span> : null}
                {r.email}
              </span>
              <span className={`shrink-0 text-[13px] font-medium ${recipientTone(r.status)}`}>
                {RECIPIENT_LABEL[r.status]}
                {r.status === "opened" && r.opened_at ? ` ${formatInZone(r.opened_at)}` : ""}
              </span>
              {r.error && (r.status === "failed" || r.status === "bounced") ? (
                <span className="w-full text-[12.5px] text-[color:var(--color-text-muted)]">{r.error}</span>
              ) : null}
            </li>
          ))}
          {rows.length === 0 ? <li className="py-4 text-[14px] text-[color:var(--color-text-muted)]">Nobody yet.</li> : null}
        </ul>
      </section>

      <section className="rounded-2xl border border-[color:var(--border-hair)] bg-card p-5 shadow-[var(--shadow-card)]">
        <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-bark">What was sent</p>
        <p className="mt-3 whitespace-pre-wrap text-[15px] leading-[1.6] text-[color:var(--color-text)]">{message.body}</p>
      </section>
    </div>
  );
}
