"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Badge, Button, Card, Dialog, EmptyState, ErrorText, Icon, PageHeader, StickyGlass, Tabs, useToast } from "../../../ui";
import { applyTemplateToClientsAction, deleteMealTemplateAction, deleteWorkoutTemplateAction } from "@/app/dashboard/sablony/actions";
import { useTr, useTrN } from "../_i18n";
import { ClientPicker } from "./ClientPicker";
import { ConfirmDialog } from "./ConfirmDialog";
import { XIcon } from "./icons";
import type { TemplateItem } from "./types";
import s from "./templates.module.css";

type Kind = "workout" | "meal";
const norm = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Pôvodná akcia vracia odkaz do /dashboard/** — preložíme ho do novej verzie. */
const toNovy = (href: string) => href.replace("/dashboard/treningy/", "/novy/trener/treningy/").replace("/dashboard/jedalnicky/", "/novy/trener/jedalnicky/");

export function TemplatesView({ workout, meal, clients, initialKind, preview }: { workout: TemplateItem[]; meal: TemplateItem[]; clients: { id: string; full_name: string }[]; initialKind: Kind; preview: boolean }) {
  const t = useTr();
  const [kind, setKind] = useState<Kind>(initialKind);
  const [q, setQ] = useState("");
  const items = kind === "workout" ? workout : meal;
  const shown = useMemo(() => {
    const n = norm(q.trim());
    return n ? items.filter((i) => norm(i.name).includes(n)) : items;
  }, [items, q]);

  return (
    <div className={s.page}>
      <PageHeader title={t("tr.sab.title")} />
      <p className={s.tip}>{t("tr.sab.tip")}</p>
      <StickyGlass className={s.tools}>
        <Tabs
          variant="segmented"
          label={t("tr.sab.kinds")}
          value={kind}
          onChange={(k) => (setKind(k), setQ(""))}
          items={[
            { value: "workout", label: t("tr.sab.tabWorkout"), count: workout.length },
            { value: "meal", label: t("tr.sab.tabMeal"), count: meal.length },
          ]}
        />
        {items.length > 0 && (
          <div className={s.search}>
            <Icon name="search" size={16} />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={kind === "workout" ? t("tr.sab.searchWorkout") : t("tr.sab.searchMeal")} aria-label={t("tr.sab.searchAria")} />
          </div>
        )}
      </StickyGlass>

      {items.length === 0 ? (
        <Card>
          <EmptyState
            icon="template"
            title={kind === "workout" ? t("tr.sab.emptyWorkoutTitle") : t("tr.sab.emptyMealTitle")}
            text={kind === "workout" ? t("tr.sab.emptyWorkout") : t("tr.sab.emptyMeal")}
            action={
              <Link href={kind === "workout" ? "/novy/trener/treningy" : "/novy/trener/jedalnicky"} className={s.link}>
                {kind === "workout" ? t("tr.title") : t("tr.sab.tabMeal")}
              </Link>
            }
          />
        </Card>
      ) : shown.length === 0 ? (
        <p className={s.none}>{t("tr.sab.noNameMatch")}</p>
      ) : (
        <div className={s.grid}>
          {shown.map((item) => (
            <TemplateCard key={`${kind}-${item.id}`} kind={kind} item={item} clients={clients} preview={preview} />
          ))}
        </div>
      )}
    </div>
  );
}

function TemplateCard({ kind, item, clients, preview }: { kind: Kind; item: TemplateItem; clients: { id: string; full_name: string }[]; preview: boolean }) {
  const t = useTr();
  const tn = useTrN();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [apply, setApply] = useState(false);
  const [del, setDel] = useState(false);
  const [selected, setSelected] = useState<string[]>(() => (clients.length === 1 ? [clients[0].id] : []));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const unit = kind === "workout" ? "tr.sab.exercises" : "tr.sab.items";
  const total = item.days.reduce((n, d) => n + d.items.length, 0);

  function submit() {
    if (preview) return toast(t("tr.previewNote"));
    setError(null);
    start(async () => {
      const res = await applyTemplateToClientsAction(kind, item.id, selected);
      if (res.error || !res.href) return setError(res.error ?? t("tr.sab.apply.failed"));
      router.push(toNovy(res.href));
    });
  }

  function remove() {
    if (preview) {
      setDel(false);
      return toast(t("tr.previewNote"));
    }
    start(async () => {
      if (kind === "workout") await deleteWorkoutTemplateAction(item.id);
      else await deleteMealTemplateAction(item.id);
      setDel(false);
      router.refresh();
    });
  }

  return (
    <Card pad={0} as="article" className={s.card}>
      <div className={s.cardHead}>
        <h2>{item.name}</h2>
        <Badge>{tn("tr.sab.days", item.days.length)}</Badge>
      </div>
      <p className={s.summary}>{total === 0 ? t(kind === "workout" ? "tr.sab.noExercisesYet" : "tr.sab.noItemsYet") : tn(kind === "workout" ? "tr.sab.exercisesTotal" : "tr.sab.itemsTotal", total)}</p>
      {item.days.length === 0 ? (
        <p className={s.summary}>{t("tr.sab.noDays")}</p>
      ) : (
        <ol className={s.days}>
          {item.days.map((d, i) => (
            <li key={i}>
              <span className={s.mark}>{i + 1}</span>
              <span className={s.dayText}>
                <span className={s.dayName}>{d.name}</span>
                {open && d.items.length > 0 && <span className={s.dayItems}>{d.items.join(" · ")}</span>}
              </span>
              <span className={s.dayCount}>{tn(unit, d.items.length)}</span>
            </li>
          ))}
        </ol>
      )}
      <div className={s.foot}>
        <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <Icon name="eye" size={16} />
          {t("tr.sab.preview")}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setDel(true)}>
          <XIcon name="trash" size={16} />
          {t("tr.sab.delete")}
        </Button>
        <Button size="sm" className={s.use} onClick={() => setApply(true)}>
          {t("tr.sab.use")}
        </Button>
      </div>

      <Dialog open={apply} onClose={() => setApply(false)} title={t("tr.sab.apply.title")} closeLabel={t("tr.close")}>
        <p className={s.applySub}>{t("tr.sab.apply.sub", { name: item.name })}</p>
        {clients.length === 0 ? <p className={s.applySub}>{t("tr.create.noClients")}</p> : <ClientPicker clients={clients} selected={selected} onChange={setSelected} disabled={pending} />}
        {error && <ErrorText>{error}</ErrorText>}
        <div className={s.applyActions}>
          <Button variant="ghost" size="sm" onClick={() => setApply(false)} disabled={pending}>
            {t("tr.cancel")}
          </Button>
          <Button size="sm" onClick={submit} busy={pending} disabled={selected.length === 0}>
            {selected.length > 1 ? tn("tr.sab.apply.createFor", selected.length) : t("tr.sab.apply.create")}
          </Button>
        </div>
      </Dialog>
      <ConfirmDialog open={del} title={t("tr.sab.delete")} text={t("tr.sab.deleteConfirm")} confirmLabel={t("tr.sab.delete")} busy={pending} onClose={() => setDel(false)} onConfirm={remove} />
    </Card>
  );
}
