"use client";

import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Icon } from "./Icon";
import { cx } from "./cx";
import s from "./ui.module.css";

type FieldMeta = {
  label: string;
  hint?: ReactNode;
  /** chyba; text sa oznámi čítačkou (role="alert") */
  error?: string | null;
};

function FieldShell({ id, label, hint, error, children }: FieldMeta & { id: string; children: ReactNode }) {
  return (
    <div className={s.field}>
      <label className={s.label} htmlFor={id}>
        {label}
      </label>
      {children}
      {error ? (
        <p className={s.error} id={`${id}-error`} role="alert">
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </p>
      ) : (
        hint && (
          <p className={s.hint} id={`${id}-hint`}>
            {hint}
          </p>
        )
      )}
    </div>
  );
}

const describedBy = (id: string, error?: string | null, hint?: ReactNode) => (error ? `${id}-error` : hint ? `${id}-hint` : undefined);

export type TextFieldProps = FieldMeta &
  Omit<InputHTMLAttributes<HTMLInputElement>, "id"> & {
    id?: string;
    /** prvok vpravo vnútri poľa (napr. tlačidlo „zobraziť heslo“) */
    end?: ReactNode;
  };

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField({ id: idProp, label, hint, error, end, className, ...rest }, ref) {
  const auto = useId();
  const id = idProp ?? auto;
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      <div className={s.control}>
        <input
          {...rest}
          ref={ref}
          id={id}
          className={cx(s.input, !!end && s.hasEnd, error && s.invalid, className)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, error, hint)}
        />
        {end && <span className={s.end}>{end}</span>}
      </div>
    </FieldShell>
  );
});

export type NumberFieldProps = FieldMeta & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "type"> & { id?: string; unit?: string; decimal?: boolean };

/** Číselné pole — text s číselnou klávesnicou (bez spinnerov a rolovania kolieskom), tabulárne číslice. */
export const NumberField = forwardRef<HTMLInputElement, NumberFieldProps>(function NumberField({ id: idProp, label, hint, error, unit, decimal, className, style, ...rest }, ref) {
  const auto = useId();
  const id = idProp ?? auto;
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      <div className={s.control}>
        <input
          {...rest}
          ref={ref}
          id={id}
          type="text"
          inputMode={decimal ? "decimal" : "numeric"}
          autoComplete="off"
          className={cx(s.input, unit && s.hasUnit, error && s.invalid, className)}
          style={{ fontVariantNumeric: "tabular-nums", ...style }}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, error, hint)}
        />
        {unit && <span className={s.unit}>{unit}</span>}
      </div>
    </FieldShell>
  );
});

export type SelectProps = FieldMeta & Omit<SelectHTMLAttributes<HTMLSelectElement>, "id"> & { id?: string };

export function Select({ id: idProp, label, hint, error, className, children, ...rest }: SelectProps) {
  const auto = useId();
  const id = idProp ?? auto;
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      <div className={s.control}>
        <select
          {...rest}
          id={id}
          className={cx(s.input, s.select, error && s.invalid, className)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, error, hint)}
        >
          {children}
        </select>
        <span className={s.selectChevron}>
          <Icon name="chevronDown" />
        </span>
      </div>
    </FieldShell>
  );
}

export type TextareaProps = FieldMeta & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id"> & { id?: string };

export function Textarea({ id: idProp, label, hint, error, className, ...rest }: TextareaProps) {
  const auto = useId();
  const id = idProp ?? auto;
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      <textarea
        {...rest}
        id={id}
        className={cx(s.textarea, error && s.invalid, className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
      />
    </FieldShell>
  );
}

/** Samostatná chyba (mimo poľa), napr. pod formulárom. */
export function ErrorText({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <p className={s.error} id={id} role="alert">
      <Icon name="alert" size={16} />
      <span>{children}</span>
    </p>
  );
}
