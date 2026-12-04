import type { WorkoutExerciseEntry } from "@/app/dashboard/treningy/actions";
import type { CompletedCompare } from "@/lib/workouts/completed";
import type { PlanReview } from "@/lib/portal/planReview";

export type { WorkoutExerciseEntry };

export type PlanStatus = "draft" | "live" | "done";

export type ClientOption = { id: string; full_name: string; sex: "muz" | "zena" | null };

/** Riadok zoznamu plánov. */
export type PlanListItem = {
  id: string;
  name: string;
  clientId: string;
  clientName: string;
  status: PlanStatus;
  dayCount: number;
  exerciseCount: number;
  completedDays: number;
  createdAt: string;
};

export type BuilderDay = { id: string; day_number: number; name: string; exercises: WorkoutExerciseEntry[] };

/** Knižnica cvikov — zúžený tvar pre klienta (menej dát cez sieť). */
export type LibItem = { id: string; name: string; nameSk: string | null; muscle: string | null; img: string | null; equipment: string | null };

export type DoneDayView = {
  logId: string;
  completedAt: string;
  compare: CompletedCompare;
  rpe: number | null;
  note: string | null;
  editedAt: string | null;
};

export type PlanHead = {
  id: string;
  name: string;
  clientId: string;
  clientName: string;
  published: boolean;
  /** celý plán odcvičený */
  locked: boolean;
  /** rozpracované úpravy zverejneného plánu */
  pending: boolean;
  hasCompleted: boolean;
  recipients: { clientId: string; name: string }[];
};

export type BuilderData = {
  head: PlanHead;
  days: BuilderDay[];
  library: LibItem[];
  doneDays: Record<string, DoneDayView>;
  dayAliases: Record<string, string>;
};

export type ReportDay = { id: string; name: string; done: DoneDayView | null; exerciseCount: number };

export type ReportData = {
  head: { id: string; name: string; clientId: string; clientName: string };
  review: PlanReview | null;
  days: ReportDay[];
  allDone: boolean;
  doneCount: number;
  /** dni pre okno progresie */
  progressionDays: { id: string; name: string; exercises: { entryId: string | null; name: string; loadKg: number | null }[] }[];
};

export type TemplateItem = { id: string; name: string; days: { name: string; items: string[] }[] };
