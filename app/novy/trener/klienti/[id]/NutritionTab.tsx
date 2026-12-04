"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveNutritionProfileAction } from "@/app/dashboard/jedalnicky/actions";
import { Badge, Button, Card, Dialog, EmptyState, ErrorText, NumberField, Select, Textarea } from "../../../ui";
import { useTT, useTrainerLocale } from "../../_i18n";
import { plural } from "../../_ui/format";
import type { MealPlanItem, NutritionData } from "../../_data/klient";
import s from "./detail.module.css";

const SEX = ["muz", "zena"];
const ACTIVITY = ["sedavy", "lahka", "stredna", "vysoka", "velmi_vysoka"];
const GOAL = ["chudnutie", "udrzanie", "naberanie"];

function Form({ clientId, profile, defaults, onDone }: { clientId: string; profile: NutritionData | null; defaults: { age: number | null; weightKg: number | null; heightCm: number | null }; onDone: () => void }) {
  const t = useTT();
  const router = useRouter();
  const [state, action, pending] = useActionState(saveNutritionProfileAction, { error: null as string | null });
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !pending && !state.error) {
      onDone();
      router.refresh();
    }
    was.current = pending;
  }, [pending, state.error, onDone, router]);
  return (
    <form action={action} className={s.form}>
      <input type="hidden" name="client_id" value={clientId} />
      <Select name="sex" label={t("klient.nutrition.sex")} defaultValue={profile?.sex ?? "muz"}>
        {SEX.map((v) => (
          <option key={v} value={v}>
            {t(`klient.opt.sex.${v}`)}
          </option>
        ))}
      </Select>
      <div className={s.row3}>
        <NumberField name="age" label={t("klient.nutrition.age")} defaultValue={profile?.age ?? defaults.age ?? ""} min={10} max={119} required />
        <NumberField name="weight_kg" label={t("klient.nutrition.weight")} unit="kg" decimal step="0.1" defaultValue={profile?.weight_kg ?? defaults.weightKg ?? ""} required />
        <NumberField name="height_cm" label={t("klient.nutrition.height")} unit="cm" decimal step="0.1" defaultValue={profile?.height_cm ?? defaults.heightCm ?? ""} required />
      </div>
      <Select name="activity_level" label={t("klient.nutrition.activity")} defaultValue={profile?.activity_level ?? "stredna"}>
        {ACTIVITY.map((v) => (
          <option key={v} value={v}>
            {t(`klient.opt.activity.${v}`)}
          </option>
        ))}
      </Select>
      <Select name="goal" label={t("klient.nutrition.goal")} defaultValue={profile?.goal ?? "udrzanie"}>
        {GOAL.map((v) => (
          <option key={v} value={v}>
            {t(`klient.opt.goal.${v}`)}
          </option>
        ))}
      </Select>
      <Textarea name="notes" label={t("klient.nutrition.note")} defaultValue={profile?.notes ?? ""} />
      {state.error && <ErrorText>{state.error}</ErrorText>}
      <Button type="submit" busy={pending}>
        {pending ? t("klient.nutrition.saving") : t("klient.nutrition.save")}
      </Button>
    </form>
  );
}

export function NutritionTab({
  clientId,
  nutrition,
  ownGoal,
  mealPlans,
  defaults,
}: {
  clientId: string;
  nutrition: NutritionData | null;
  ownGoal: { calories_target: number; protein_g: number; carbs_g: number; fat_g: number } | null;
  mealPlans: MealPlanItem[];
  defaults: { age: number | null; weightKg: number | null; heightCm: number | null };
}) {
  const t = useTT();
  const intl = useTrainerLocale();
  const [open, setOpen] = useState(false);
  const date = (iso: string) => new Date(iso).toLocaleDateString(intl, { day: "numeric", month: "numeric", year: "numeric", timeZone: "Europe/Bratislava" });
  return (
    <div className={s.stack}>
      <section>
        <div className={s.secHead}>
          <h2>{t("klient.nutrition.title")}</h2>
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            {nutrition ? t("klient.nutrition.edit") : t("klient.nutrition.fill")}
          </Button>
        </div>
        <Card>
          {nutrition ? (
            <>
              <div className={s.macros}>
                <div>
                  <span className={s.sub}>{t("klient.nutrition.target")}</span>
                  <b className={s.big}>{t("klient.nutrition.kcal", { kcal: nutrition.calories_target })}</b>
                  <span className={s.sub}>
                    {t("klient.nutrition.bmr")} {nutrition.bmr} · {t("klient.nutrition.tdee")} {nutrition.tdee}
                  </span>
                </div>
                {(
                  [
                    ["protein", nutrition.protein_g],
                    ["carbs", nutrition.carbs_g],
                    ["fat", nutrition.fat_g],
                  ] as const
                ).map(([k, g]) => (
                  <div key={k}>
                    <span className={s.sub}>{t(`klient.nutrition.${k}`)}</span>
                    <b className={s.big}>{t("klient.nutrition.grams", { g })}</b>
                  </div>
                ))}
              </div>
              {ownGoal && <p className={s.sub} style={{ marginTop: 12 }}>{t("klient.nutrition.ownGoal", { kcal: ownGoal.calories_target, p: ownGoal.protein_g, c: ownGoal.carbs_g, f: ownGoal.fat_g })}</p>}
              {nutrition.notes && <p className={s.note}>{nutrition.notes}</p>}
            </>
          ) : (
            <p className={s.sub}>{t("klient.nutrition.empty")}</p>
          )}
        </Card>
      </section>
      <section>
        <div className={s.secHead}>
          <h2>{t("klient.meal.title")}</h2>
          {mealPlans.length > 0 && <span className={s.sub}>{plural(t, "klient.meal.count", mealPlans.length)}</span>}
        </div>
        {mealPlans.length === 0 ? (
          <Card>
            <EmptyState icon="utensils" title={t("klient.meal.empty")} />
          </Card>
        ) : (
          <Card pad={0}>
            <ul className={s.histList}>
              {mealPlans.map((m) => (
                <li key={m.id}>
                  <Link href={`/novy/trener/jedalnicky/jedalnicek/${m.id}`} className={s.histBtn} style={{ textDecoration: "none" }}>
                    <span className={s.histMain}>
                      <span className={s.histName}>{m.name}</span>
                      <span className={s.sub}>
                        {t("klient.meal.created", { date: date(m.createdAt) })} · {m.avgKcal != null ? t("klient.meal.kcal", { kcal: m.avgKcal }) : t("klient.meal.noMeals")}
                      </span>
                    </span>
                    {!m.published ? <Badge>{t("klient.meal.draft")}</Badge> : m.isActive ? <Badge tone="accent">{t("klient.meal.active")}</Badge> : <Badge>{t("klient.meal.archived")}</Badge>}
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
      <Dialog open={open} onClose={() => setOpen(false)} title={t("klient.nutrition.title")} closeLabel={t("common.close")}>
        <Form clientId={clientId} profile={nutrition} defaults={defaults} onDone={() => setOpen(false)} />
      </Dialog>
    </div>
  );
}
