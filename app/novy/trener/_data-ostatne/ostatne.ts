import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { withColumnFallback } from "@/lib/columnFallback";
import { getMyTrainerBilling } from "@/lib/billing/server";
import { gamificationLimits } from "@/lib/gamification/limits";
import { loadTrainerChallenges, type TrainerChallenge } from "@/lib/gamification/challengesServer";
import { addDaysIso, todayIso } from "@/lib/reports/period";
import { getClientAnalyticsOverview, type ClientAnalyticsRow } from "@/lib/dashboard/analytics";
import { getRecentPRs, type StrengthPR } from "@/lib/dashboard/bodyMetrics";
import { getAiTopicInsights, type AiTopicInsight } from "@/lib/dashboard/aiInsights";
import { sortScore } from "@/lib/dashboard/portfolioStatus";
import { mailConfigured } from "@/lib/mail/config";
import type { LeadStatus } from "@/lib/publicPage/leads";
import type { ChallengeMetric } from "@/lib/gamification/challenges";

/* Dáta pre Záujemcov, Výzvy a Analytiku — dopyty sú kópie z pôvodných stránok app/dashboard/{nastavenia,zaujemcovia,vyzvy,analytika}. */

export interface LeadRow {
  id: string;
  name: string;
  email: string;
  goal: string;
  status: LeadStatus;
  created_at: string;
  service_name?: string;
}

export interface LeadFull extends LeadRow {
  phone: string | null;
  experience: string;
  availability: string;
  message: string;
  notes: string;
  consent_version: string;
  consent_at: string;
  invited_at: string | null;
}

export async function loadLeads(supabase: SupabaseClient, userId: string): Promise<{ rows: LeadRow[]; error: boolean; unlocked: boolean }> {
  const [{ res: { data, error } }, billing] = await Promise.all([
    withColumnFallback(["id, name, email, goal, status, created_at, service_name", "id, name, email, goal, status, created_at"], (cols) =>
      supabase.from("trainer_leads").select(cols).eq("trainer_id", userId).order("created_at", { ascending: false }).limit(300),
    ),
    getMyTrainerBilling(userId),
  ]);
  return { rows: (error ? [] : (data ?? [])) as unknown as LeadRow[], error: !!error, unlocked: !billing.state.readOnly };
}

const LEAD_COLS = "id, name, email, phone, goal, experience, availability, message, status, notes, consent_version, consent_at, invited_at, created_at";

export async function loadLead(supabase: SupabaseClient, userId: string, id: string): Promise<{ lead: LeadFull | null; mailReady: boolean }> {
  const {
    res: { data, error },
  } = await withColumnFallback([`${LEAD_COLS}, service_name`, LEAD_COLS], (cols) => supabase.from("trainer_leads").select(cols).eq("id", id).eq("trainer_id", userId).maybeSingle());
  return { lead: error || !data ? null : (data as unknown as LeadFull), mailReady: mailConfigured() };
}

export interface ChallengesData {
  challenges: TrainerChallenge[] | null;
  clients: { id: string; full_name: string }[];
  today: string;
  defaultEnd: string;
  maxActive: number;
  allowedTypes: ChallengeMetric[];
  canSelectClients: boolean;
  limited: boolean;
}

export async function loadChallenges(supabase: SupabaseClient, userId: string): Promise<ChallengesData> {
  const [{ state }] = await Promise.all([getMyTrainerBilling(userId)]);
  const today = todayIso();
  const [challenges, clientsRes] = await Promise.all([
    loadTrainerChallenges(supabase, userId, today),
    supabase.from("clients").select("id, full_name").eq("trainer_id", userId).is("ended_at", null).is("deletion_requested_at", null).order("full_name").limit(500),
  ]);
  const limits = gamificationLimits(state.accessTier);
  return {
    challenges,
    clients: (clientsRes.data ?? []) as { id: string; full_name: string }[],
    today,
    defaultEnd: addDaysIso(today, 27),
    maxActive: limits.maxActiveChallenges,
    allowedTypes: [...limits.challengeTypes],
    canSelectClients: limits.challengeTargeting === "any",
    limited: limits.maxActiveChallenges === 1,
  };
}

export interface AnalyticsData {
  clients: { id: string; name: string }[];
  rows: { id: string; name: string; data: ClientAnalyticsRow }[];
  prs: { clientId: string; client: string; exercise: string; weight: number; reps: number; on: string }[];
  insights: AiTopicInsight[];
  aiSummaries: boolean;
  failed: boolean;
}

export async function loadAnalytics(supabase: SupabaseClient, userId: string): Promise<AnalyticsData> {
  const insightsP = getAiTopicInsights(supabase);
  insightsP.catch(() => {});
  const [{ data: clients }, billing] = await Promise.all([
    supabase.from("clients").select("id, full_name, ended_at, deletion_requested_at").eq("trainer_id", userId).order("full_name"),
    getMyTrainerBilling(userId),
  ]);
  const active = (clients ?? []).filter((c) => !c.ended_at && !c.deletion_requested_at);
  const ids = active.map((c) => c.id as string);
  const [overview, prMap, insights] = await Promise.all([getClientAnalyticsOverview(ids), getRecentPRs(ids, 14), insightsP.catch(() => null)]);
  const name = new Map(active.map((c) => [c.id as string, c.full_name as string]));
  const rows = overview
    ? active
        .map((c) => ({ id: c.id as string, name: c.full_name as string, data: overview.get(c.id as string) }))
        .filter((r): r is { id: string; name: string; data: ClientAnalyticsRow } => r.data != null)
        .sort((a, b) => sortScore(a.data) - sortScore(b.data))
    : [];
  const prs = ids
    .flatMap((id) => (prMap?.get(id) ?? []).map((pr: StrengthPR) => ({ clientId: id, client: name.get(id) ?? "", exercise: pr.exercise, weight: pr.bestWeightKg, reps: pr.reps, on: pr.achievedOn })))
    .sort((a, b) => b.on.localeCompare(a.on))
    .slice(0, 6);
  return { clients: active.map((c) => ({ id: c.id as string, name: c.full_name as string })), rows, prs, insights: insights ?? [], aiSummaries: billing.state.features.aiSummaries === true, failed: overview === null };
}
