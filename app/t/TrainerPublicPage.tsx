import type { CSSProperties } from "react";
import { brandStyle } from "@/lib/branding/theme";
import { pageColorVars, paletteFor } from "@/lib/publicPage/palettes";
import { recipeFor, visibleSections, type SectionSpec, type TemplateRecipe } from "@/lib/publicPage/templates";
import type { PublicPageData } from "@/lib/publicPage/types";
import { TEMPLATE_FONT_CLASS } from "./fonts";
import { About } from "./sections/About";
import { Contact } from "./sections/Contact";
import { Footer } from "./sections/Footer";
import { Gallery } from "./sections/Gallery";
import { Hero } from "./sections/Hero";
import { Nav } from "./sections/Nav";
import { Services } from "./sections/Services";
import { Testimonials } from "./sections/Testimonials";
import styles from "./site.module.css";
import { BoldAbout } from "./sections/bold/BoldAbout";
import { BoldContact } from "./sections/bold/BoldContact";
import { BoldFooter } from "./sections/bold/BoldFooter";
import { BoldGallery } from "./sections/bold/BoldGallery";
import { BoldHero } from "./sections/bold/BoldHero";
import { BoldNav } from "./sections/bold/BoldNav";
import { BoldServices } from "./sections/bold/BoldServices";
import { BoldTestimonials } from "./sections/bold/BoldTestimonials";
import bold from "./sections/bold/bold.module.css";
import { EditorialAbout } from "./sections/editorial/EditorialAbout";
import { EditorialContact } from "./sections/editorial/EditorialContact";
import { EditorialFooter } from "./sections/editorial/EditorialFooter";
import { EditorialGallery } from "./sections/editorial/EditorialGallery";
import { EditorialHero } from "./sections/editorial/EditorialHero";
import { EditorialNav } from "./sections/editorial/EditorialNav";
import { EditorialServices } from "./sections/editorial/EditorialServices";
import { EditorialTestimonials } from "./sections/editorial/EditorialTestimonials";
import editorial from "./sections/editorial/editorial.module.css";
import { FreshAbout } from "./sections/fresh/FreshAbout";
import { FreshContact } from "./sections/fresh/FreshContact";
import { FreshFooter } from "./sections/fresh/FreshFooter";
import { FreshGallery } from "./sections/fresh/FreshGallery";
import { FreshHero } from "./sections/fresh/FreshHero";
import { FreshNav } from "./sections/fresh/FreshNav";
import { FreshServices } from "./sections/fresh/FreshServices";
import { FreshTestimonials } from "./sections/fresh/FreshTestimonials";
import fresh from "./sections/fresh/fresh.module.css";

/* Vykreslenie verejnej stránky trénera (každá aktívna tarifa) ako samostatného webu. Klasik (chrome "glass") je v štýle „liquid glass“:
   plávajúca sklenená lišta s navigáciou, hrdina, sekcie nad spoločným farebným pozadím (.bg), kontakt a päta; Bold, Editorial
   a Fresh majú vlastný rám a sekcie. Zdieľa ho /t/<handle> aj náhľad v dashboarde.
   Šablóna (page.template) je „recept“ (lib/publicPage/templates.ts): poradie sekcií, variant každej a pevný tón;
   farby, písma a tvary sú v site.module.css podľa data-template. Obsah je vždy ten istý. Vzhľad NIE JE dizajn appky
   (v6) — je to web trénera; FitPilot sa objaví len v päte. Farby: šablóna s paletou (Klasik, recipe.colors = "palette")
   berie paletu stránky + voliteľnú vlastnú farbu tlačidiel (pageColorVars → --bg, --ink*, --glass-*, --blob-1…6, --a*;
   tón a data-palette podľa palety), ostatné šablóny akcent = farba trénera (--brand-*), inak vlastná farba šablóny.
   Všetky texty od trénera sú obyčajný text — React ich escapuje, zalomenia rieši CSS (pre-line); žiadne
   dangerouslySetInnerHTML ani markdown. Externé odkazy majú rel="nofollow noopener noreferrer".
   Tón je pevný podľa šablóny, takže stránka nepotrebuje cookie → dá sa cachovať (ISR). Rozloženie sa riadi šírkou
   kontajnera (@container), nie okna — rovnako vyzerá na /t/<handle> aj v rámčeku náhľadu v dashboarde. */

/* Sekcie s variantom „bold“ (šablóna Bold = sport) majú vlastné komponenty v sections/bold/*; `n` = poradie sekcie za hrdinom
   (číslo v mono nadpise „(01) O MNE“). Ďalšie šablóny pridajú svoju vetvu rovnakým spôsobom (variant → vlastný komponent). */
function renderBoldSection(spec: SectionSpec, page: PublicPageData, preview: boolean, all: SectionSpec[], n: number) {
  switch (spec.kind) {
    case "hero":
      return <BoldHero key="hero" page={page} hasServices={all.some((s) => s.kind === "services")} hasAbout={all.some((s) => s.kind === "about")} />;
    case "about":
      return <BoldAbout key="about" page={page} n={n} />;
    case "services":
      return <BoldServices key="services" page={page} n={n} />;
    case "testimonials":
      return <BoldTestimonials key="testimonials" page={page} n={n} />;
    case "gallery":
      return <BoldGallery key="gallery" page={page} n={n} />;
    case "contact":
      return <BoldContact key="contact" page={page} preview={preview} n={n} />;
  }
}

/* Sekcie s variantom „editorial“ (šablóna Editorial = minimal): vlastné komponenty v sections/editorial/*. */
function renderEditorialSection(spec: SectionSpec, page: PublicPageData, preview: boolean, all: SectionSpec[]) {
  switch (spec.kind) {
    case "hero":
      return <EditorialHero key="hero" page={page} hasServices={all.some((s) => s.kind === "services")} hasAbout={all.some((s) => s.kind === "about")} />;
    case "about":
      return <EditorialAbout key="about" page={page} />;
    case "services":
      return <EditorialServices key="services" page={page} />;
    case "testimonials":
      return <EditorialTestimonials key="testimonials" page={page} />;
    case "gallery":
      return <EditorialGallery key="gallery" page={page} />;
    case "contact":
      return <EditorialContact key="contact" page={page} preview={preview} />;
  }
}

/* Sekcie s variantom „fresh“ (šablóna Fresh = wellness): vlastné komponenty v sections/fresh/*. */
function renderFreshSection(spec: SectionSpec, page: PublicPageData, preview: boolean, all: SectionSpec[]) {
  switch (spec.kind) {
    case "hero":
      return <FreshHero key="hero" page={page} hasServices={all.some((s) => s.kind === "services")} hasAbout={all.some((s) => s.kind === "about")} />;
    case "about":
      return <FreshAbout key="about" page={page} />;
    case "services":
      return <FreshServices key="services" page={page} />;
    case "testimonials":
      return <FreshTestimonials key="testimonials" page={page} />;
    case "gallery":
      return <FreshGallery key="gallery" page={page} />;
    case "contact":
      return <FreshContact key="contact" page={page} preview={preview} />;
  }
}

function renderSection(spec: SectionSpec, page: PublicPageData, band: "base" | "alt", preview: boolean, all: SectionSpec[], recipe: TemplateRecipe) {
  switch (spec.kind) {
    case "hero":
      return (
        <Hero
          key="hero"
          page={page}
          spec={spec}
          hasServices={all.some((s) => s.kind === "services")}
          hasAbout={all.some((s) => s.kind === "about")}
          socials={recipe.socials === "hero"}
        />
      );
    case "about":
      return <About key="about" page={page} spec={spec} band={band} />;
    case "services":
      return <Services key="services" page={page} spec={spec} band={band} />;
    case "testimonials":
      return <Testimonials key="testimonials" page={page} spec={spec} band={band} />;
    case "gallery":
      return <Gallery key="gallery" page={page} spec={spec} band={band} />;
    case "contact":
      return <Contact key="contact" page={page} spec={spec} band={band} preview={preview} socials={recipe.socials === "contact"} />;
  }
}

export function TrainerPublicPage({ page, preview = false, previewBanner }: { page: PublicPageData; preview?: boolean; previewBanner?: string }) {
  const recipe = recipeFor(page.template);
  const sections = visibleSections(recipe, page);
  const usesPalette = recipe.colors === "palette";

  if (recipe.chrome === "bold") {
    return (
      <div className={bold.frame}>
        <div
          className={`${bold.root} ${TEMPLATE_FONT_CLASS[recipe.id]}`}
          style={brandStyle(page.theme)}
          data-theme={recipe.tone}
          data-template={recipe.id}
          data-embedded={preview ? "" : undefined}
          data-testid="public-trainer-page"
        >
          {previewBanner && (
            <p className={bold.previewBanner} role="note">
              {previewBanner}
            </p>
          )}
          <BoldNav page={page} sections={sections} />
          <main>{sections.map((spec, i) => renderBoldSection(spec, page, preview, sections, i))}</main>
          <BoldFooter page={page} preview={preview} />
        </div>
      </div>
    );
  }

  if (recipe.chrome === "editorial") {
    return (
      <div className={editorial.frame}>
        <div
          className={`${editorial.root} ${TEMPLATE_FONT_CLASS[recipe.id]}`}
          style={brandStyle(page.theme)}
          data-theme={recipe.tone}
          data-template={recipe.id}
          data-embedded={preview ? "" : undefined}
          data-testid="public-trainer-page"
        >
          {previewBanner && (
            <p className={editorial.previewBanner} role="note">
              {previewBanner}
            </p>
          )}
          <EditorialNav page={page} sections={sections} />
          <main>{sections.map((spec) => renderEditorialSection(spec, page, preview, sections))}</main>
          <EditorialFooter page={page} preview={preview} />
        </div>
      </div>
    );
  }

  if (recipe.chrome === "fresh") {
    return (
      <div className={fresh.frame}>
        <div
          className={`${fresh.root} ${TEMPLATE_FONT_CLASS[recipe.id]}`}
          style={brandStyle(page.theme)}
          data-theme={recipe.tone}
          data-template={recipe.id}
          data-embedded={preview ? "" : undefined}
          data-testid="public-trainer-page"
        >
          {previewBanner && (
            <p className={fresh.previewBanner} role="note">
              {previewBanner}
            </p>
          )}
          <FreshNav page={page} sections={sections} />
          <main>{sections.map((spec) => renderFreshSection(spec, page, preview, sections))}</main>
          <FreshFooter page={page} preview={preview} />
        </div>
      </div>
    );
  }

  return (
    <div className={styles.frame}>
      <div
        className={`${styles.root} ${TEMPLATE_FONT_CLASS[recipe.id]}`}
        style={usesPalette ? (pageColorVars(page.palette, page.pageAccent) as CSSProperties) : brandStyle(page.theme)}
        data-theme={usesPalette ? paletteFor(page.palette).tone : recipe.tone}
        data-template={recipe.id}
        data-palette={usesPalette ? page.palette : undefined}
        data-embedded={preview ? "" : undefined}
        data-testid="public-trainer-page"
      >
        {previewBanner && (
          <p className={styles.previewBanner} role="note">
            {previewBanner}
          </p>
        )}
        {/* farebné škvrny za sklom (čisto dekoratívne, orezané) */}
        <div className={styles.bg} aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
        <Nav page={page} sections={sections} />
        <main>
          {/* pozadia sa striedajú medzi vykreslenými sekciami (hrdina = základ) */}
          {sections.map((spec, i) => renderSection(spec, page, i % 2 === 0 ? "base" : "alt", preview, sections, recipe))}
        </main>
        <Footer page={page} preview={preview} />
      </div>
    </div>
  );
}
