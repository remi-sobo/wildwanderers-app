// Turns a message's plain-text body into the email that lands in the inbox.
// Pure and shared: the send path and the composer's preview both call this,
// so the preview is exactly what gets sent, footer included.

export const FOOTER_TAGLINE = "Strong hands, soft hearts.";
export const RSVP_LABEL = "We'll be there";

const INK = "#2A2118";
const BARK = "#6B4A2E";
const BONE = "#F6F1E7";
const FOREST = "#2E4A33";
const FONT = "'Plus Jakarta Sans',ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif";

export type RenderInput = {
  body: string;
  // The recipient's own unsubscribe link. Every outbound email carries one.
  unsubscribeUrl: string;
  // The public site shown in the footer, e.g. https://wildwanderers.life
  siteUrl: string;
  // The recipient's own "We'll be there" link, on a kids group's email.
  rsvpUrl?: string | null;
};

export type Rendered = { html: string; text: string };

// A base URL from a setting, made safe to put in an email. A setting typed
// without https:// would turn every link built on it into a dead one.
export function baseUrl(raw: string | undefined | null, fallback: string): string {
  const value = String(raw ?? "").trim().replace(/\/+$/, "");
  if (!value) return fallback;
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

export function escapeHtml(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// "https://wildwanderers.life/" reads as "wildwanderers.life" in the footer.
export function siteLabel(siteUrl: string): string {
  return siteUrl.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

const URL_RE = /https?:\/\/[^\s<]+/g;

// Escape a line and turn any full http(s) address in it into a link. Trailing
// punctuation stays outside the link so a sentence ending in a URL still works.
function linkify(line: string): string {
  let out = "";
  let last = 0;
  for (const m of line.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    let url = m[0];
    const trail = url.match(/[.,;:!?)\]]+$/)?.[0] ?? "";
    if (trail) url = url.slice(0, -trail.length);
    out += escapeHtml(line.slice(last, start));
    out += `<a href="${escapeHtml(url)}" style="color:${FOREST};">${escapeHtml(url)}</a>${escapeHtml(trail)}`;
    last = start + m[0].length;
  }
  return out + escapeHtml(line.slice(last));
}

function normalize(body: string): string {
  return String(body ?? "").replace(/\r\n?/g, "\n").trim();
}

export function renderEmail(input: RenderInput): Rendered {
  const body = normalize(input.body);
  const label = siteLabel(input.siteUrl);

  // A blank line starts a new paragraph; a single line break stays a break.
  const paragraphs = body
    .split(/\n{2,}/)
    .filter((p) => p.trim() !== "")
    .map(
      (p) =>
        `<p style="margin:0 0 16px 0;">${p
          .split("\n")
          .map(linkify)
          .join("<br />")}</p>`,
    )
    .join("\n");

  // Between the message and the footer, so it cannot be edited out by accident.
  const rsvp = input.rsvpUrl
    ? `
<p style="margin:8px 0 24px 0;"><a href="${escapeHtml(input.rsvpUrl)}" style="display:inline-block;padding:14px 28px;border-radius:999px;background:#D98A3A;color:#23170C;font-weight:600;text-decoration:none;">${RSVP_LABEL}</a></p>`
    : "";

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /></head>
<body style="margin:0;padding:0;background:${BONE};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BONE};">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
        <tr><td style="padding:8px 12px 8px 12px;font-family:${FONT};font-size:16px;line-height:1.6;color:${INK};">
${paragraphs}${rsvp}
        </td></tr>
        <tr><td style="padding:16px 12px 8px 12px;border-top:1px solid #E7D9BF;font-family:${FONT};font-size:12px;line-height:1.6;color:${BARK};">
          <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:${BARK};">Unsubscribe</a><br />
          ${escapeHtml(FOOTER_TAGLINE)} | <a href="${escapeHtml(input.siteUrl)}" style="color:${BARK};">${escapeHtml(label)}</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

  const text = `${body}\n\n${input.rsvpUrl ? `${RSVP_LABEL}: ${input.rsvpUrl}\n\n` : ""}--\nUnsubscribe: ${input.unsubscribeUrl}\n${FOOTER_TAGLINE} | ${label}\n`;

  return { html, text };
}
