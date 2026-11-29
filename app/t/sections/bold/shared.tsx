import styles from "./bold.module.css";

/** Mono nadpis sekcie „(01) O MNE“ — číslo je poradie vykreslenej sekcie. Je to skutočný nadpis (h2) kvôli čítačkám. */
export function BoldLabel({ n, id, text }: { n: number; id: string; text: string }) {
  return (
    <h2 id={id} className={styles.label}>
      <span aria-hidden="true">({String(n).padStart(2, "0")}) </span>
      {text}
    </h2>
  );
}
