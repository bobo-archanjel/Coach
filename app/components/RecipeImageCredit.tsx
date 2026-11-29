import { useTranslations } from "next-intl";
import type { ImageCredit } from "@/lib/recipeImages";
import styles from "./RecipeImageCredit.module.css";

/** „Foto: <autor> / Unsplash“ — zdroj fotky z knižnice FitPilot (licencia Unsplash; odkazy na autora a fotku). */
export function RecipeImageCredit({ credit }: { credit: ImageCredit | null | undefined }) {
  const t = useTranslations("recipes.credit");
  if (!credit) return null;
  return (
    <p className={styles.credit} data-testid="recipe-image-credit">
      {t("prefix")}{" "}
      <a href={credit.authorUrl} target="_blank" rel="noopener noreferrer">
        {credit.authorName}
      </a>{" "}
      /{" "}
      <a href={credit.photoUrl} target="_blank" rel="noopener noreferrer">
        Unsplash
      </a>
    </p>
  );
}
