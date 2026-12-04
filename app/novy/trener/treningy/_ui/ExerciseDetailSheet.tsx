"use client";

import Image from "next/image";
import { useEffect, useState, useTransition } from "react";
import { GlassBadge, GlassButton, Icon, Sheet } from "../../../ui";
import { getExerciseDetailAction } from "@/app/dashboard/treningy/actions";
import type { ExerciseDetail } from "@/lib/exercises";
import { displayExerciseName } from "@/lib/exercises";
import { useTr } from "../_i18n";
import s from "./common.module.css";

/** Detail cviku: obrázky + kroky (getExerciseDetailAction). `exerciseId = null` = zatvorené. */
export function ExerciseDetailSheet({ exerciseId, fallbackName, onClose, preview }: { exerciseId: string | null; fallbackName: string; onClose: () => void; preview?: boolean }) {
  const t = useTr();
  const [detail, setDetail] = useState<ExerciseDetail | null | undefined>(undefined);
  const [img, setImg] = useState(0);
  const [, start] = useTransition();

  useEffect(() => {
    if (!exerciseId) return;
    setDetail(undefined);
    setImg(0);
    if (preview) {
      setDetail(null);
      return;
    }
    start(async () => setDetail(await getExerciseDetailAction(exerciseId)));
  }, [exerciseId, preview]);

  const images = detail?.images ?? [];
  const title = detail ? displayExerciseName(detail.name, detail.nameSk) : fallbackName;
  return (
    <Sheet open={!!exerciseId} onClose={onClose} title={title} closeLabel={t("tr.close")}>
      {detail === undefined ? (
        <p className={s.muted}>{t("tr.ex.loading")}</p>
      ) : detail === null ? (
        <p className={s.muted}>{t("tr.ex.noDetail")}</p>
      ) : (
        <div className={s.detail}>
          {detail.muscleGroup && <p className={s.muted}>{detail.muscleGroup}</p>}
          {images.length > 0 && (
            <div>
              <div className={s.detailImg}>
                <Image src={images[img]} alt={t("tr.ex.step", { title, step: img + 1 })} fill sizes="420px" style={{ objectFit: "contain" }} />
                {images.length > 1 && (
                  <div className={s.detailNav}>
                    <GlassButton aria-label={t("tr.ex.prevImage")} onClick={() => setImg((i) => (i - 1 + images.length) % images.length)}>
                      <Icon name="chevronLeft" />
                    </GlassButton>
                    <GlassBadge>
                      {img + 1} / {images.length}
                    </GlassBadge>
                    <GlassButton aria-label={t("tr.ex.nextImage")} onClick={() => setImg((i) => (i + 1) % images.length)}>
                      <Icon name="chevronRight" />
                    </GlassButton>
                  </div>
                )}
              </div>
            </div>
          )}
          {detail.instructions.length > 0 && (
            <ol className={s.steps}>
              {detail.instructions.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ol>
          )}
        </div>
      )}
    </Sheet>
  );
}
