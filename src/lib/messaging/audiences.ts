import type { Series } from "@/lib/popup/series";

// Who a message can go to. Shared by the composer, its server actions and the
// send path, so the three can never disagree on the list.

export const AUDIENCES = ["popup_list", "kids_3to5", "kids_k2", "clients", "custom"] as const;
export type Audience = (typeof AUDIENCES)[number];

export const AUDIENCE_LABEL: Record<Audience, string> = {
  popup_list: "Pop-up list",
  kids_3to5: "Kids 3 to 5",
  kids_k2: "Kids K to 2nd",
  clients: "Clients",
  custom: "Pick people",
};

// The pop-up group behind an audience, or null for clients and picked people.
export function seriesForAudience(audience: Audience): Series | null {
  if (audience === "popup_list") return "popup_sunday";
  if (audience === "kids_3to5" || audience === "kids_k2") return audience;
  return null;
}

export function audienceForSeries(series: Series): Audience {
  return series === "popup_sunday" ? "popup_list" : series;
}
