import { createClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/business/format";
import type { Task } from "@/lib/data/tasks";

export { formatMoney };
export type { Task };

export type GoalProgress = {
  id: string;
  name: string;
  metric: "revenue_mtd" | "active_clients" | "open_pipeline_value";
  target_value: number;
  period: string;
  current: number;
};

// The attention list reads open next-step tasks that are due, joined to
// their leads; the shape keeps the old field names so the view is stable.
export type AttentionLead = {
  id: string;
  name: string;
  next_action: string | null;
  next_action_date: string | null;
};

export type BusinessDashboard = {
  activeClients: number;
  revenueMtdCents: number;
  revenueLastMonthCents: number;
  openPipelineCents: number;
  openLeads: number;
  pinnedTasks: number;
  attention: AttentionLead[];
  goals: GoalProgress[];
};

function monthStartUtc(offset = 0): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
}

// The command dashboard, computed from real rows. Owner RLS scopes every read;
// nothing here is invented, and an empty book reads as zeros with honest empty
// states in the UI.
export async function getBusinessDashboard(): Promise<BusinessDashboard> {
  const supabase = await createClient();
  const startThis = monthStartUtc(0);
  const startLast = monthStartUtc(-1);
  const todayKey = new Date().toISOString().slice(0, 10);

  const [
    { count: activeClients },
    { data: revenue },
    { data: leads },
    { count: pinnedTasks },
    { data: goals },
    { data: dueSteps },
  ] = await Promise.all([
    supabase.from("clients").select("id", { count: "exact", head: true }).eq("status", "active"),
    supabase
      .from("revenue_events")
      .select("amount_cents, occurred_at, status")
      .eq("status", "collected")
      .gte("occurred_at", startLast.toISOString()),
    supabase
      .from("leads")
      .select("id, name, estimated_value_cents, stage")
      .not("stage", "in", "(won,lost)"),
    supabase
      .from("business_tasks")
      .select("id", { count: "exact", head: true })
      .eq("pin_today", true)
      .in("status", ["open", "in_progress"]),
    supabase.from("business_goals").select("id, name, metric, target_value, period"),
    supabase
      .from("business_tasks")
      .select("lead_id, title, due_date, leads(name)")
      .eq("is_next_step", true)
      .in("status", ["open", "in_progress"])
      .lte("due_date", todayKey)
      .order("due_date", { ascending: true })
      .limit(6),
  ]);

  let revenueMtdCents = 0;
  let revenueLastMonthCents = 0;
  for (const r of revenue ?? []) {
    const when = new Date(r.occurred_at as string);
    if (when >= startThis) revenueMtdCents += r.amount_cents as number;
    else if (when >= startLast) revenueLastMonthCents += r.amount_cents as number;
  }

  const openLeadRows = leads ?? [];
  const openPipelineCents = openLeadRows.reduce(
    (sum, l) => sum + ((l.estimated_value_cents as number | null) ?? 0),
    0,
  );
  const attention: AttentionLead[] = (dueSteps ?? []).map((t) => {
    const lead = t.leads as { name?: string } | { name?: string }[] | null;
    const name = Array.isArray(lead) ? lead[0]?.name : lead?.name;
    return {
      id: (t.lead_id as string | null) ?? "",
      name: name ?? "Lead",
      next_action: (t.title as string | null) ?? null,
      next_action_date: (t.due_date as string | null) ?? null,
    };
  });

  const current = {
    revenue_mtd: revenueMtdCents / 100,
    active_clients: activeClients ?? 0,
    open_pipeline_value: openPipelineCents / 100,
  } as const;

  const goalProgress: GoalProgress[] = (goals ?? []).map((g) => ({
    id: g.id as string,
    name: g.name as string,
    metric: g.metric as GoalProgress["metric"],
    target_value: Number(g.target_value),
    period: g.period as string,
    current: current[g.metric as keyof typeof current] ?? 0,
  }));

  return {
    activeClients: activeClients ?? 0,
    revenueMtdCents,
    revenueLastMonthCents,
    openPipelineCents,
    openLeads: openLeadRows.length,
    pinnedTasks: pinnedTasks ?? 0,
    attention,
    goals: goalProgress,
  };
}

export type LeadStage =
  | "new"
  | "contacted"
  | "engaged"
  | "trial"
  | "proposal"
  | "won"
  | "lost"
  | "nurture";

export type Lead = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  source: string;
  interest: string | null;
  estimated_value_cents: number | null;
  stage: LeadStage;
  lost_reason: string | null;
  notes: string | null;
  customer_id: string | null;
  last_activity_at: string | null;
};

export type Customer = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  lifecycle_stage: "lead" | "active" | "paused" | "churned";
  lifetime_value_cents: number;
  notes: string | null;
  client_id: string | null;
};

export type LeadActivity = {
  id: string;
  lead_id: string;
  kind: "call" | "text" | "email" | "in_person" | "note" | "stage_change" | "ai_draft";
  content: string | null;
  created_at: string;
};

// All leads for the owner, newest touch first, with the last-activity time
// folded in for the board.
export async function getLeads(): Promise<Lead[]> {
  const supabase = await createClient();
  const [{ data: leads }, { data: acts }] = await Promise.all([
    supabase
      .from("leads")
      .select(
        "id, name, email, phone, source, interest, estimated_value_cents, stage, lost_reason, notes, customer_id",
      )
      .order("updated_at", { ascending: false }),
    supabase.from("lead_activities").select("lead_id, created_at"),
  ]);
  const lastByLead = new Map<string, string>();
  for (const a of acts ?? []) {
    const cur = lastByLead.get(a.lead_id as string);
    if (!cur || (a.created_at as string) > cur) lastByLead.set(a.lead_id as string, a.created_at as string);
  }
  return (leads ?? []).map((l) => ({
    ...(l as Omit<Lead, "last_activity_at">),
    last_activity_at: lastByLead.get(l.id as string) ?? null,
  }));
}

export type LeadWorkspace = {
  activitiesByLead: Record<string, LeadActivity[]>;
  tasksByLead: Record<string, Task[]>;
};

// Everything the lead popout shows beyond the lead row itself: the full
// activity timeline and the tasks that belong to each lead (the open
// next-step task among them), grouped and ready for the board.
export async function getLeadWorkspace(): Promise<LeadWorkspace> {
  const supabase = await createClient();
  const [{ data: acts }, { data: tasks }] = await Promise.all([
    supabase
      .from("lead_activities")
      .select("id, lead_id, kind, content, created_at")
      .order("created_at", { ascending: false }),
    supabase
      .from("business_tasks")
      .select(
        "id, title, description, category, priority, due_date, pin_today, status, program, bucket_id, lead_id, client_id, customer_id, program_id, assigned_to, is_next_step, recur, source_type, created_at",
      )
      .not("lead_id", "is", null)
      .neq("status", "cancelled")
      .order("status", { ascending: true })
      .order("due_date", { ascending: true, nullsFirst: false }),
  ]);

  const activitiesByLead: Record<string, LeadActivity[]> = {};
  for (const a of (acts ?? []) as LeadActivity[]) {
    (activitiesByLead[a.lead_id] ??= []).push(a);
  }
  const tasksByLead: Record<string, Task[]> = {};
  for (const t of (tasks ?? []) as Task[]) {
    if (t.lead_id) (tasksByLead[t.lead_id] ??= []).push(t);
  }
  return { activitiesByLead, tasksByLead };
}

export async function getCustomers(): Promise<Customer[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("customers")
    .select("id, name, email, phone, lifecycle_stage, lifetime_value_cents, notes, client_id")
    .order("created_at", { ascending: false });
  return (data as Customer[] | null) ?? [];
}

export type Offering = {
  id: string;
  name: string;
  kind: string;
  price_cents: number | null;
  cadence: string;
  is_active: boolean;
  description: string | null;
};
export type RevenueEvent = {
  id: string;
  category: string;
  description: string | null;
  amount_cents: number;
  status: string;
  occurred_at: string;
  customer_name: string | null;
};
export type Expense = {
  id: string;
  category: string;
  vendor: string | null;
  description: string | null;
  amount_cents: number;
  expense_date: string;
};
export type FinanceData = {
  offerings: Offering[];
  customers: Customer[];
  revenue: RevenueEvent[];
  expenses: Expense[];
  revenueMtdCents: number;
  expensesMtdCents: number;
};

export async function getOfferings(): Promise<Offering[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("offerings")
    .select("id, name, kind, price_cents, cadence, is_active, description")
    .order("sort_order", { ascending: true });
  return (data as Offering[] | null) ?? [];
}

// Offerings, recent revenue and expenses, and the month-to-date totals, all
// owner-scoped and computed from real rows.
export async function getFinance(): Promise<FinanceData> {
  const supabase = await createClient();
  const startThis = monthStartUtc(0);

  const [offerings, customers, { data: revRows }, { data: expRows }] = await Promise.all([
    getOfferings(),
    getCustomers(),
    supabase
      .from("revenue_events")
      .select("id, category, description, amount_cents, status, occurred_at, customers(name)")
      .order("occurred_at", { ascending: false })
      .limit(25),
    supabase
      .from("expenses")
      .select("id, category, vendor, description, amount_cents, expense_date")
      .order("expense_date", { ascending: false })
      .limit(25),
  ]);

  const revenue: RevenueEvent[] = (revRows ?? []).map((r) => {
    const cust = r.customers as { name?: string } | { name?: string }[] | null;
    const name = Array.isArray(cust) ? cust[0]?.name ?? null : cust?.name ?? null;
    return {
      id: r.id as string,
      category: r.category as string,
      description: (r.description as string | null) ?? null,
      amount_cents: r.amount_cents as number,
      status: r.status as string,
      occurred_at: r.occurred_at as string,
      customer_name: name,
    };
  });
  const expenses = (expRows ?? []) as Expense[];

  const revenueMtdCents = revenue
    .filter((r) => r.status === "collected" && new Date(r.occurred_at) >= startThis)
    .reduce((s, r) => s + r.amount_cents, 0);
  const expensesMtdCents = expenses
    .filter((e) => new Date(e.expense_date + "T00:00:00Z") >= startThis)
    .reduce((s, e) => s + e.amount_cents, 0);

  return { offerings, customers, revenue, expenses, revenueMtdCents, expensesMtdCents };
}


// ── Website inquiries (the speed-to-lead inbox) ─────────────
// Staged free-consult inquiries from the marketing site, waiting on Gabe's
// accept or dismiss. Owner RLS scopes the read. `message` is the visitor's
// own words and may carry health context: shown to the owner here, never
// logged, never sent anywhere else.
export type LeadInquiry = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  interest: string;
  message: string | null;
  preferred_times: string[] | null;
  created_at: string;
};

export async function getNewInquiries(): Promise<LeadInquiry[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("lead_inquiries")
    .select("id, name, email, phone, interest, message, preferred_times, created_at")
    .eq("status", "new")
    .order("created_at", { ascending: true });
  return (data ?? []) as LeadInquiry[];
}

// ── Subscriber lists (the pop-up and the library) ───────────
// Read-only view of a list (list_memberships): 'saturday' is the Sunday
// pop-up list, 'trailhead' the library list. A person can be on both. Owner
// RLS on both tables scopes the read to the owner's org.
export type SubscriberSource = "saturday" | "trailhead";
const LIST_KEY: Record<SubscriberSource, string> = { saturday: "popup_sunday", trailhead: "library" };

export type Subscriber = {
  id: string;
  email: string;
  name: string | null;
  created_at: string;
};

export async function getSubscribers(source: SubscriberSource): Promise<Subscriber[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("list_memberships")
    .select("library_subscribers!inner(id, email, name, created_at)")
    .eq("list_key", LIST_KEY[source])
    .order("created_at", { ascending: false });
  return ((data ?? []) as unknown as { library_subscribers: Subscriber }[]).map((m) => m.library_subscribers);
}
