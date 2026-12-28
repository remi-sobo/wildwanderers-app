"use server";

import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { rateLimited, requestIp } from "@/lib/popup/rate-limit";

// The public waiver signing path (the QR at the table). Anyone with a day's
// link may call it, signed in or not. The rate limit and the honeypot live
// here; sign_popup_waiver validates everything again in the database, which
// is the real boundary. The RPC is executable by service_role only, so this
// action is the one way in and the IP and user agent always come from the
// server's own headers. Nothing personal is logged or read back.

export type SignInput = {
  fullName: string;
  email: string;
  phone: string;
  isMinor: boolean;
  age: string;
  emergencyName: string;
  emergencyPhone: string;
  photoOk: boolean | null;
  agreed: boolean;
  signedName: string;
  guardianName: string;
  guardianRelationship: string;
  joinList: boolean;
  company: string; // honeypot
};

export type SignResult = { ok: true; here: boolean } | { ok: false; error: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ERRORS: Record<string, string> = {
  link_expired: "This sign-in link has closed. Ask Gabe for today's code.",
  no_waiver: "The waiver is not ready yet. Please sign the paper copy at the table.",
  too_young: "Pop-ups are for ages 10 and up.",
  wrong_age: "That age is outside this group. Check the age, or ask the coach.",
  guardian_required: "A parent or guardian needs to sign for anyone under 18.",
  invalid: "Something is missing. Check the form and try again.",
};

export async function signPopupWaiver(token: string, input: SignInput): Promise<SignResult> {
  if (input.company.trim()) return { ok: true, here: false };

  const fullName = input.fullName.trim();
  const email = input.email.trim();
  if (!fullName) return { ok: false, error: "Add the participant's name." };
  if (!EMAIL_RE.test(email)) return { ok: false, error: "Check the email address." };
  if (!input.emergencyName.trim() || !input.emergencyPhone.trim()) {
    return { ok: false, error: "Add an emergency contact, name and phone." };
  }
  if (input.photoOk === null) return { ok: false, error: "Choose yes or no for photos." };
  if (!input.agreed) return { ok: false, error: "Check the box to say you have read the agreement." };
  if (!input.signedName.trim()) return { ok: false, error: "Type your full name to sign." };

  let age: number | null = null;
  if (input.isMinor) {
    age = Number(input.age);
    if (!Number.isInteger(age) || age < 1 || age > 17) return { ok: false, error: "Add the participant's age." };
    if (!input.guardianName.trim() || !input.guardianRelationship.trim()) {
      return { ok: false, error: ERRORS.guardian_required };
    }
  }

  const ip = await requestIp();
  if (rateLimited("sign", ip)) return { ok: false, error: "A few too many tries. Wait a minute and try again." };

  const supabase = createAdminClient();
  const { data, error } = await supabase.rpc("sign_popup_waiver", {
    p_token: token,
    p_full_name: fullName,
    p_email: email,
    p_phone: input.phone.trim(),
    p_age_if_minor: age,
    p_emergency_name: input.emergencyName.trim(),
    p_emergency_phone: input.emergencyPhone.trim(),
    p_photo_ok: input.photoOk,
    p_signed_name: input.signedName.trim(),
    p_guardian_name: input.isMinor ? input.guardianName.trim() : null,
    p_guardian_relationship: input.isMinor ? input.guardianRelationship.trim() : null,
    p_email_opt_in: input.joinList,
    p_ip: ip,
    p_user_agent: (await headers()).get("user-agent") ?? "",
  });
  if (error || !data) {
    console.error("[popup/sign] rpc failed:", error?.code ?? "no data");
    return { ok: false, error: "Something went wrong. Try again, or sign the paper copy." };
  }
  const res = data as { ok: boolean; here?: boolean; error?: string };
  if (!res.ok) return { ok: false, error: ERRORS[res.error ?? "invalid"] ?? ERRORS.invalid };
  return { ok: true, here: !!res.here };
}
