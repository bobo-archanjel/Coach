"use client";

import type { InputHTMLAttributes, ReactNode } from "react";
import { Icon } from "./Icon";
import { cx } from "./cx";
import s from "./ui.module.css";

export function Checkbox({ children, className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { children: ReactNode }) {
  return (
    <label className={cx(s.checkRow, className)}>
      <input {...rest} type="checkbox" className={s.checkInput} />
      <span className={s.checkBox}>
        <Icon name="check" size={14} strokeWidth={2.25} />
      </span>
      <span>{children}</span>
    </label>
  );
}

/**
 * Výberová dlaždica. `mode="single"` = role radio (obalí ju `role="radiogroup"` s aria-label),
 * `mode="multi"` = role checkbox. `compact` = malý čip bez popisu.
 */
export function ChoiceTile({
  mode = "single",
  selected,
  onSelect,
  disabled,
  title,
  description,
  trailing,
  compact,
  describedBy,
  className,
}: {
  mode?: "single" | "multi";
  selected: boolean;
  onSelect: () => void;
  disabled?: boolean;
  title: ReactNode;
  description?: ReactNode;
  /** odznak vpravo od názvu (cena, „Zadarmo“) */
  trailing?: ReactNode;
  compact?: boolean;
  describedBy?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      role={mode === "single" ? "radio" : "checkbox"}
      aria-checked={selected}
      aria-disabled={disabled || undefined}
      aria-describedby={describedBy}
      className={cx(s.tile, compact && s.chip, className)}
      onClick={() => {
        if (!disabled) onSelect();
      }}
    >
      {compact ? (
        title
      ) : (
        <>
          <span className={s.tileBody}>
            <span className={s.tileTop}>
              <span className={s.tileTitle}>{title}</span>
              {trailing}
            </span>
            {description && (
              <span className={s.tileDesc} id={describedBy}>
                {description}
              </span>
            )}
          </span>
          <span className={cx(s.mark, mode === "single" ? s.markRadio : s.markBox)}>
            <Icon name="check" size={14} strokeWidth={2.25} />
          </span>
        </>
      )}
    </button>
  );
}
