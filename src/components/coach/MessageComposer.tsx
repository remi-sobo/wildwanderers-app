"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, ChevronLeft, FlaskConical, Send } from "lucide-react";
import {
  countAudience,
  deleteDraft,
  saveDraft,
  scheduleMessage,
  sendNow,
  sendTestToMe,
  unscheduleMessage,
} from "@/lib/messaging/outbound-actions";
import { renderEmail } from "@/lib/messaging/render";
import { checkSchedule, QUIET_HOURS_NOTE } from "@/lib/messaging/quiet-hours";
import { dateToZonedInput, findPlaceholder, formatInZone, zonedInputToDate } from "@/lib/messaging/zone-time";
import { AUDIENCES, AUDIENCE_LABEL, audienceForSeries, type Audience } from "@/lib/messaging/audiences";
import { longDay, namesThePark, timeRange } from "@/lib/popup/park-email";
import { carriesRsvp } from "@/lib/popup/rsvp";
import { SERIES } from "@/lib/popup/series";
import type { AudienceCount } from "@/lib/messaging/recipients";
import type { OutboundMessage, PickablePerson } from "@/lib/data/outbound";

// Write, preview, test, then send now or schedule. One column, thumb-sized
// controls: this gets used on a phone. Nothing here sends on its own; every
// real send passes a confirm step that shows the count, and the server checks
// it all again.

type Pick = { type: "subscriber" | "client"; id: string };

const field =
  "w-full rounded-lg border border-[color:var(--border-strong)] bg-card px-3 text-[16px] text-ink outline-none focus:border-amber";
const label = "text-[12px] font-semibold uppercase tracking-[0.14em] text-bark";
const card = "rounded-2xl border border-[color:var(--border-hair)] bg-card p-5 shadow-[var(--shadow-card)]";
const primary =
  "inline-flex h-12 items-center justify-center gap-2 rounded-full bg-amber px-6 text-[15px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep disabled:opacity-50";
const secondary =
  "inline-flex h-12 items-center justify-center gap-2 rounded-full border border-[color:var(--border-strong)] bg-card px-5 text-[14.5px] font-semibold text-forest transition-colors hover:bg-inset disabled:opacity-50";

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

export function MessageComposer({
  message,
  pickable,
  clientsWithoutEmail,
  initialCount,
  myEmail,
  testOnlyTo,
  siteUrl,
}: {
  message: OutboundMessage;
  pickable: PickablePerson[];
  clientsWithoutEmail: number;
  initialCount: AudienceCount | null;
  myEmail: string | null;
  testOnlyTo: string[];
  siteUrl: string;
}) {
  const router = useRouter();
  const [audience, setAudience] = useState<Audience>(message.audience);
  const [picks, setPicks] = useState<Pick[]>(message.custom_contacts ?? []);
  const [subject, setSubject] = useState(message.subject);
  const [body, setBody] = useState(message.body);
  const [count, setCount] = useState<AudienceCount | null>(initialCount);
  const [when, setWhen] = useState(message.scheduled_for ? dateToZonedInput(new Date(message.scheduled_for)) : "");
  const [confirm, setConfirm] = useState<"now" | "schedule" | "delete" | null>(null);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const scheduled = message.status === "scheduled";

  // The live count follows the audience. The newest request wins.
  const countRun = useRef(0);
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const run = ++countRun.current;
    const timer = setTimeout(async () => {
      const next = await countAudience(audience, picks);
      if (run === countRun.current) setCount(next);
    }, 250);
    return () => clearTimeout(timer);
  }, [audience, picks]);

  // A kids day's email carries a "We'll be there" button above the footer.
  const rsvp = carriesRsvp(audience, message.popup_day?.series ?? null);
  const preview = useMemo(
    () => renderEmail({ body: body || " ", unsubscribeUrl: "#", siteUrl, rsvpUrl: rsvp ? "#" : null }).html,
    [body, siteUrl, rsvp],
  );

  const blank = findPlaceholder(subject, body);
  const whenDate = when ? zonedInputToDate(when) : null;
  const scheduleCheck = whenDate ? checkSchedule(whenDate) : null;
  const ready = subject.trim() !== "" && body.trim() !== "";
  const day = message.popup_day;
  const wrongGroup = day !== null && audience !== "custom" && audience !== audienceForSeries(day.series);
  const draft = { audience, picks, subject, body };

  function togglePick(p: PickablePerson) {
    setPicks((cur) =>
      cur.some((x) => x.type === p.type && x.id === p.id)
        ? cur.filter((x) => !(x.type === p.type && x.id === p.id))
        : [...cur, { type: p.type, id: p.id }],
    );
  }

  // Every path saves first, so what is sent is what is on screen.
  function run(work: () => Promise<{ kind: "ok" | "error"; text: string } | null>) {
    setNote(null);
    startTransition(async () => {
      const saved = await saveDraft(message.id, draft);
      if (saved.error) return setNote({ kind: "error", text: saved.error });
      const result = await work();
      if (result) setNote(result);
      router.refresh();
    });
  }

  const save = () => run(async () => ({ kind: "ok", text: "Saved." }));

  const test = () =>
    run(async () => {
      const res = await sendTestToMe({ subject, body, rsvp });
      return res.error ? { kind: "error", text: res.error } : { kind: "ok", text: `Test sent to ${myEmail}.` };
    });

  const send = () =>
    run(async () => {
      setConfirm(null);
      const res = await sendNow(message.id);
      if (res.error) return { kind: "error", text: res.error };
      return null; // the page reloads into the sent view
    });

  const schedule = () =>
    run(async () => {
      setConfirm(null);
      if (!whenDate) return { kind: "error", text: "Pick a date and time." };
      const res = await scheduleMessage(message.id, whenDate.toISOString());
      return res.error ? { kind: "error", text: res.error } : { kind: "ok", text: `Scheduled for ${formatInZone(whenDate)}.` };
    });

  const unschedule = () =>
    run(async () => {
      const res = await unscheduleMessage(message.id);
      return res.error ? { kind: "error", text: res.error } : { kind: "ok", text: "Back to a draft. Nothing will send." };
    });

  function remove() {
    setNote(null);
    startTransition(async () => {
      const res = await deleteDraft(message.id);
      if (res.error) return setNote({ kind: "error", text: res.error });
      router.push("/fitness/email");
      router.refresh();
    });
  }

  const groups = [
    "Kids, ages 3 to 5",
    "Kids, K to 2nd",
    "Pop-up list",
    "Library list",
    "Clients",
  ] as const;

  // Pick or clear a whole group at once, so a kids group is one tap.
  function toggleGroup(inGroup: PickablePerson[]) {
    const all = inGroup.every((p) => picks.some((x) => x.type === p.type && x.id === p.id));
    setPicks((cur) =>
      all
        ? cur.filter((x) => !inGroup.some((p) => p.type === x.type && p.id === x.id))
        : [...cur, ...inGroup.filter((p) => !cur.some((x) => x.type === p.type && x.id === p.id)).map((p) => ({ type: p.type, id: p.id }))],
    );
  }
  const willGet = count?.willGet ?? 0;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <Link href="/fitness/email" className="inline-flex min-h-11 items-center gap-1.5 self-start text-[13.5px] font-semibold text-forest">
        <ChevronLeft size={16} aria-hidden="true" />
        All email
      </Link>

      {testOnlyTo.length > 0 ? (
        <p className="rounded-xl border border-[color:var(--color-state-caution)] bg-card px-4 py-3 text-[13.5px] text-[color:var(--color-text)]">
          Test mode is on. A send only reaches {testOnlyTo.join(", ")}. Everyone else is held back.
        </p>
      ) : null}

      {scheduled && message.scheduled_for ? (
        <div className={`${card} flex flex-wrap items-center justify-between gap-3`}>
          <p className="text-[14.5px] text-[color:var(--color-text)]">
            Scheduled for <span className="font-semibold text-forest-deep">{formatInZone(message.scheduled_for)}</span>.
          </p>
          <button type="button" onClick={unschedule} disabled={pending} className={secondary}>
            Cancel the schedule
          </button>
        </div>
      ) : null}

      {day ? (
        <div className={card}>
          <p className={label}>{SERIES[day.series].label}</p>
          <p className="mt-2 text-[15px] font-semibold text-forest-deep">
            {longDay(day.starts_at)}, {timeRange(day.starts_at, day.ends_at)}
          </p>
          <p className="mt-0.5 text-[14px] text-[color:var(--color-text)]">{day.location ?? "No park on this day yet"}</p>
          {!namesThePark(body, day.location) ? (
            <p className="mt-2 text-[13.5px] text-[color:var(--color-state-error)]">
              The message below does not name this park. Check it before you send.
            </p>
          ) : null}
          {wrongGroup ? (
            <p className="mt-2 text-[13.5px] text-[color:var(--color-state-error)]">
              This day is for {SERIES[day.series].label}, but the email is set to go to {AUDIENCE_LABEL[audience]}.
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Who */}
      <section className={card}>
        <p className={label}>Who gets it</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {AUDIENCES.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={audience === key}
              onClick={() => setAudience(key)}
              className={`inline-flex min-h-11 items-center rounded-full border px-4 text-[14px] font-medium transition-colors ${
                audience === key
                  ? "border-forest bg-forest text-bone"
                  : "border-[color:var(--border-strong)] bg-card text-[color:var(--color-text)] hover:border-forest"
              }`}
            >
              {AUDIENCE_LABEL[key]}
            </button>
          ))}
        </div>

        {audience === "custom" ? (
          <div className="mt-4 flex max-h-72 flex-col gap-4 overflow-y-auto">
            {groups.map((g) => {
              const inGroup = pickable.filter((p) => p.group === g);
              if (inGroup.length === 0) return null;
              return (
                <fieldset key={g}>
                  <legend className="flex w-full items-center justify-between gap-3 text-[12.5px] font-semibold text-bark">
                    <span>{g}</span>
                  </legend>
                  <button
                    type="button"
                    onClick={() => toggleGroup(inGroup)}
                    className="inline-flex min-h-11 items-center text-[13px] font-semibold text-forest hover:text-forest-deep"
                  >
                    {inGroup.every((p) => picks.some((x) => x.type === p.type && x.id === p.id)) ? "Clear this group" : `Pick all ${inGroup.length}`}
                  </button>
                  <div className="mt-1 flex flex-col">
                    {inGroup.map((p) => (
                      <label key={`${p.type}:${p.id}`} className="flex min-h-11 cursor-pointer items-center gap-3 text-[14.5px] text-[color:var(--color-text)]">
                        <input
                          type="checkbox"
                          className="h-5 w-5 accent-[#2E4A33]"
                          checked={picks.some((x) => x.type === p.type && x.id === p.id)}
                          onChange={() => togglePick(p)}
                        />
                        <span className="min-w-0 truncate">
                          {p.label}
                          {p.label !== p.email ? <span className="text-[color:var(--color-text-muted)]"> · {p.email}</span> : null}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>
        ) : null}

        <p className="mt-4 text-[14px] font-medium text-forest-deep" aria-live="polite">
          {count
            ? `${willGet} will get this · ${count.unsubscribedSkipped} unsubscribed skipped${count.held > 0 ? ` · ${count.held} held by test mode` : ""}`
            : "The list could not be counted just now. Reload the page to try again."}
        </p>
        {(audience === "clients" || audience === "custom") && clientsWithoutEmail > 0 ? (
          <p className="mt-1 text-[13px] text-[color:var(--color-text-muted)]">
            {clientsWithoutEmail} {clientsWithoutEmail === 1 ? "client has" : "clients have"} no email on file yet. A client&apos;s email comes
            from their app login.
          </p>
        ) : null}
      </section>

      {/* What */}
      <section className={`${card} flex flex-col gap-4`}>
        <label className="flex flex-col gap-1.5">
          <span className={label}>Subject</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} className={`${field} h-12`} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={label}>Message</span>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={14}
            className={`${field} py-3 leading-[1.55]`}
          />
        </label>
        {blank ? (
          <p className="text-[13.5px] text-[color:var(--color-state-error)]">
            There is still a blank to fill in: {blank}. It cannot go to the list until that is filled.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={save} disabled={pending} className={secondary}>
            Save draft
          </button>
          <button type="button" onClick={test} disabled={pending || !ready || !myEmail} className={secondary}>
            <FlaskConical size={16} aria-hidden="true" />
            Send test to me
          </button>
        </div>
      </section>

      {/* Preview */}
      <section className={card}>
        <p className={label}>What lands in the inbox</p>
        <p className="mt-2 text-[15px] font-semibold text-forest-deep">{subject || "No subject yet"}</p>
        <iframe
          title="Email preview"
          sandbox=""
          srcDoc={preview}
          className="mt-3 h-[440px] w-full rounded-xl border border-[color:var(--border-hair)] bg-[#F6F1E7]"
        />
        <p className="mt-2 text-[12.5px] text-[color:var(--color-text-muted)]">
          {rsvp ? "The button opens each family's own page to say how many kids are coming. " : ""}The footer is on every email. Each person gets their own unsubscribe link.
        </p>
      </section>

      {/* Send */}
      <section className={`${card} flex flex-col gap-4`}>
        <p className={label}>Send</p>

        {confirm === "now" ? (
          <div className="flex flex-col gap-3">
            <p className="text-[15px] text-forest-deep">
              Send this to {people(willGet)} now? It cannot be pulled back.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={send} disabled={pending} className={primary}>
                Yes, send to {willGet}
              </button>
              <button type="button" onClick={() => setConfirm(null)} disabled={pending} className={secondary}>
                Not yet
              </button>
            </div>
          </div>
        ) : confirm === "schedule" && whenDate ? (
          <div className="flex flex-col gap-3">
            <p className="text-[15px] text-forest-deep">
              Schedule this for {formatInZone(whenDate)}, to {people(willGet)}? The list is checked again when it sends.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={schedule} disabled={pending} className={primary}>
                Yes, schedule it
              </button>
              <button type="button" onClick={() => setConfirm(null)} disabled={pending} className={secondary}>
                Not yet
              </button>
            </div>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setConfirm("now")}
              disabled={pending || !ready || !!blank || willGet === 0}
              className={`${primary} w-full`}
            >
              <Send size={17} aria-hidden="true" />
              Send now
            </button>

            <div className="flex flex-col gap-2 border-t border-[color:var(--border-hair)] pt-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-[13.5px] font-medium text-[color:var(--color-text)]">Or send later (Pacific time)</span>
                <input
                  type="datetime-local"
                  value={when}
                  onChange={(e) => setWhen(e.target.value)}
                  className={`${field} h-12`}
                />
              </label>
              {scheduleCheck && !scheduleCheck.ok ? (
                <p className="text-[13.5px] text-[color:var(--color-state-error)]">{scheduleCheck.error}</p>
              ) : (
                <p className="text-[12.5px] text-[color:var(--color-text-muted)]">{QUIET_HOURS_NOTE}</p>
              )}
              <button
                type="button"
                onClick={() => setConfirm("schedule")}
                disabled={pending || !ready || !!blank || willGet === 0 || !scheduleCheck?.ok}
                className={`${secondary} w-full`}
              >
                <CalendarClock size={17} aria-hidden="true" />
                {scheduled ? "Change the schedule" : "Schedule"}
              </button>
            </div>
          </>
        )}

        {note ? (
          <p
            role="status"
            className={`text-[14px] ${note.kind === "error" ? "text-[color:var(--color-state-error)]" : "text-forest"}`}
          >
            {note.text}
          </p>
        ) : null}
      </section>

      {message.status === "draft" ? (
        confirm === "delete" ? (
          <div className="flex flex-wrap items-center gap-3 self-start">
            <span className="text-[14px] text-[color:var(--color-text)]">Delete this draft?</span>
            <button type="button" onClick={remove} disabled={pending} className="min-h-11 text-[14px] font-semibold text-[color:var(--color-state-error)]">
              Yes, delete
            </button>
            <button type="button" onClick={() => setConfirm(null)} className="min-h-11 text-[14px] font-semibold text-forest">
              Keep it
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirm("delete")}
            className="min-h-11 self-start text-[13.5px] font-medium text-[color:var(--color-text-muted)] hover:text-[color:var(--color-state-error)]"
          >
            Delete draft
          </button>
        )
      ) : null}
    </div>
  );
}
