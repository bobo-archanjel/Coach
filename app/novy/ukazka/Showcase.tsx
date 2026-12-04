"use client";
// i18n-ignore-file: dev ukážka komponentov, texty sú vzorové

import { useState } from "react";
import theme from "../ui/theme.module.css";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  ChoiceTile,
  Dialog,
  EmptyState,
  Glass,
  GlassBar,
  GlassBadge,
  GlassButton,
  Icon,
  PageSkeleton,
  NumberField,
  PageHeader,
  Select,
  Sheet,
  Skeleton,
  StatusDot,
  Tabs,
  TextField,
  Textarea,
  Ticks,
  ToastProvider,
  useToast,
  type IconName,
} from "../ui";
import { TabBar } from "../ui/shell/Nav";
import f from "./showcase.module.css";

const ICONS: IconName[] = ["home", "dumbbell", "utensils", "message", "user", "users", "calendar", "template", "settings", "chevronLeft", "chevronRight", "chevronDown", "check", "x", "plus", "more", "alert", "info", "eye", "eyeOff", "copy", "search", "sun", "moon", "monitor", "logout"];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className={f.section}>
      <h2 className={f.h2}>{title}</h2>
      {children}
    </section>
  );
}

function Demo() {
  const toast = useToast();
  const [tab, setTab] = useState("a");
  const [seg, setSeg] = useState("x");
  const [single, setSingle] = useState<"c" | "t">("t");
  const [multi, setMulti] = useState<string[]>(["Silový tréning"]);
  const [check, setCheck] = useState(true);
  const [sheet, setSheet] = useState(false);
  const [dialog, setDialog] = useState(false);

  return (
    <div className={f.stack}>
      <PageHeader meta="Utorok 9. decembra" title="Dnes" actions={<Button size="sm">Nový plán</Button>} />

      <Section title="Tlačidlá">
        <div className={f.row}>
          <Button>Primárne</Button>
          <Button variant="secondary">Sekundárne</Button>
          <Button variant="ghost">Ghost</Button>
          <Button busy>Ukladám</Button>
          <Button disabled>Vypnuté</Button>
        </div>
        <div className={f.row}>
          <Button size="sm">Malé 40</Button>
          <Button variant="secondary" size="sm">
            Malé
          </Button>
          <Button variant="ghost" size="sm" iconOnly aria-label="Späť">
            <Icon name="chevronLeft" size={20} />
          </Button>
          <Button variant="secondary" iconOnly aria-label="Pridať">
            <Icon name="plus" />
          </Button>
        </div>
        <Button block>Na celú šírku</Button>
      </Section>

      <Section title="Polia">
        <TextField label="E-mail" placeholder="tvoj@email.sk" hint="Pošleme ti 6-miestny kód" />
        <TextField label="Heslo" type="password" defaultValue="tajne" error="Heslo je príliš krátke" />
        <div className={f.grid2}>
          <NumberField label="Váha" unit="kg" decimal defaultValue="62,5" />
          <NumberField label="Opakovania" defaultValue="8" />
        </div>
        <Select label="Cieľ" defaultValue="b">
          <option value="a">Chudnutie</option>
          <option value="b">Naberanie svalov</option>
        </Select>
        <Textarea label="Poznámka" placeholder="Čo si treba pamätať" />
      </Section>

      <Section title="Výber">
        <Checkbox checked={check} onChange={(e) => setCheck(e.currentTarget.checked)}>
          Súhlasím s obchodnými podmienkami
        </Checkbox>
        <div role="radiogroup" aria-label="Rola" className={f.stack}>
          <ChoiceTile selected={single === "c"} onSelect={() => setSingle("c")} title="Klient" trailing={<Badge tone="moss">Zadarmo</Badge>} description="Tréningy, strava a progres" />
          <ChoiceTile selected={single === "t"} onSelect={() => setSingle("t")} title="Tréner" trailing={<span className={f.muted}>od 9 € / mes</span>} description="Pre trénerov, 14 dní zadarmo" />
        </div>
        <div className={f.row}>
          {["Chudnutie", "Silový tréning", "Mobilita"].map((x) => (
            <ChoiceTile key={x} mode="multi" compact selected={multi.includes(x)} onSelect={() => setMulti((m) => (m.includes(x) ? m.filter((y) => y !== x) : [...m, x]))} title={x} />
          ))}
        </div>
      </Section>

      <Section title="Karta, značky, odznaky">
        <Card pad={16}>
          <div className={f.between}>
            <b>Tlak na lavičke</b>
            <Ticks total={4} done={3} />
          </div>
          <div className={f.between} style={{ marginTop: 16, gap: 12 }}>
            <Ticks total={18} done={7} fill />
            <span className={f.muted}>7 z 18</span>
          </div>
          <div style={{ marginTop: 16 }}>
            <Ticks total={10} done={7} size="sm" />
          </div>
        </Card>
        <div className={f.row}>
          <Badge>Neutrálny</Badge>
          <Badge tone="accent">Akcent</Badge>
          <Badge tone="amber">Čaká</Badge>
          <Badge tone="moss">Hotovo</Badge>
          <span className={f.row} style={{ gap: 6 }}>
            <StatusDot tone="accent" /> <StatusDot tone="amber" /> <StatusDot tone="moss" /> <StatusDot />
          </span>
          <Avatar name="Ján Novák" />
          <Avatar name="Lucia Kováčová" size={48} />
        </div>
        <div className={f.stack} style={{ gap: 8 }}>
          <Skeleton height={20} width="60%" />
          <Skeleton height={14} />
        </div>
      </Section>

      <Section title="Záložky a segmenty">
        <Tabs label="Ukážka" items={[{ value: "a", label: "Plán" }, { value: "b", label: "História", count: 12 }, { value: "c", label: "Poznámky" }]} value={tab} onChange={setTab} />
        <Tabs label="Segmenty" variant="segmented" items={[{ value: "x", label: "Týždeň" }, { value: "y", label: "Mesiac" }, { value: "z", label: "Rok" }]} value={seg} onChange={setSeg} />
      </Section>

      <Section title="Prázdny stav, sheet, toast">
        <Card pad={0}>
          <EmptyState icon="users" title="Zatiaľ žiadni klienti" text="Pridaj prvého klienta kódom alebo ručne." action={<Button size="sm">Pridať klienta</Button>} />
        </Card>
        <div className={f.row}>
          <Button variant="secondary" onClick={() => setSheet(true)}>
            Otvoriť sheet
          </Button>
          <Button variant="secondary" onClick={() => setDialog(true)}>
            Otvoriť dialóg
          </Button>
          <Button variant="secondary" onClick={() => toast("Uložené")}>
            Toast
          </Button>
          <Button variant="secondary" onClick={() => toast("Nepodarilo sa uložiť", "error")}>
            Toast chyba
          </Button>
        </div>
        <Sheet open={sheet} onClose={() => setSheet(false)} title="Ukážkový sheet" closeLabel="Zavrieť">
          <p>Na mobile spodný panel, od 640 px dialóg. Esc a klik na pozadie zatvoria.</p>
          <div style={{ marginTop: 16 }}>
            <Button block onClick={() => setSheet(false)}>
              Hotovo
            </Button>
          </div>
        </Sheet>
        <Dialog open={dialog} onClose={() => setDialog(false)} title="Ukážkový dialóg" closeLabel="Zavrieť">
          <p>Rovnaký komponent ako Sheet.</p>
        </Dialog>
      </Section>


      <Section title="Liquid glass (len plávajúca vrstva)">
        <Card pad={16}>
          <b style={{ fontSize: 14 }}>Pravidlá</b>
          <ul className={f.muted} style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 13, lineHeight: "20px" }}>
            <li>Sklo je len plávajúca vrstva nad obsahom, ktorý sa pod ním posúva: hlavička stránky, pás záložiek/filtrov, spodná lišta, lišty akcií, sidebar (desktop), prihlasovací panel, ovládače a značky na fotkách.</li>
            <li>Karty, zoznamy, grafy a formuláre ostávajú pevné. Sklo nikdy na skle; najviac 4 sklá na obrazovke.</li>
            <li>Hlavička stránky sa pri posune zmení na kompaktnú sklenenú lištu (názov sa zmenší, akcie ostanú), pás záložiek/filtrov sa prilepí pod ňu.</li>
            <li>Lom na okraji (SVG displacement, jeden prechod) majú len spodná lišta klienta a horná lišta trénera na mobile; ostatné sklo je blur 16 px. Nikdy sa neanimuje backdrop-filter.</li>
            <li>Text na skle: hlavný --text, vedľajší --glass-ink-2 (≥ 4.5 : 1). Pri znížení priehľadnosti / vyššom kontraste sa sklo mení na pevný povrch.</li>
          </ul>
        </Card>
        <div className={f.busy}>
          <div className={f.stripes} aria-hidden="true" />
          <div className={f.busyText}>
            <b>Rušivý obsah pod sklom</b>
            <p>Text, čísla 1 420 kcal, 7 z 18 sérií a farebné plochy. Pod lištami je zámerne čierna aj biela, aby sa dal overiť kontrast textu na skle.</p>
            <div className={f.blobs} aria-hidden="true"><i /><i /><i /></div>
          </div>
          <Glass as="header" radius={26} className={f.glassTop}>
            <b>FitPilot</b>
            <span style={{ display: "flex", gap: 4, alignItems: "center" }}>
              <GlassButton aria-label="Hľadať"><Icon name="search" /></GlassButton>
              <Avatar name="Mária Trénerová" size={32} />
            </span>
          </Glass>
          <GlassBar placement="inline" label="Ukážkové akcie" className={f.glassBar} actions={<><Button variant="ghost" size="sm">Zrušiť</Button><Button size="sm">Uložiť</Button></>}>
            <span style={{ fontSize: 14 }}>Neuložené zmeny</span>
          </GlassBar>
          <div className={f.glassTabs}>
            <TabBar
              inline
              label="Ukážka lišty"
              active="dnes"
              hrefs={{ dnes: "#", trening: "#", strava: "#", spravy: "#", profil: "#" }}
              badges={{ spravy: 2 }}
              items={[
                { key: "dnes", icon: "home", label: "nav.dnes" },
                { key: "trening", icon: "dumbbell", label: "nav.trening" },
                { key: "strava", icon: "utensils", label: "nav.strava" },
                { key: "spravy", icon: "message", label: "nav.spravy" },
                { key: "profil", icon: "user", label: "nav.profil" },
              ]}
            />
          </div>
        </div>
        <div className={f.busy} style={{ height: 140 }}>
          <div className={f.stripes} aria-hidden="true" />
          <div style={{ position: "absolute", left: 14, bottom: 14, display: "flex", gap: 6, flexWrap: "wrap" }}>
            <GlassBadge>2 porcie</GlassBadge>
            <GlassBadge>25 min</GlassBadge>
            <GlassBadge>3 / 4</GlassBadge>
          </div>
          <div style={{ position: "absolute", right: 14, top: 14, display: "flex", gap: 8 }}>
            <GlassButton aria-label="Späť"><Icon name="chevronLeft" size={20} /></GlassButton>
            <GlassButton aria-label="Ďalej"><Icon name="chevronRight" size={20} /></GlassButton>
          </div>
        </div>
        <p className={f.muted}>GlassBadge a GlassButton na fotke (tu pruhy namiesto fotky).</p>
        <div className={f.row}>
          <GlassButton aria-label="Späť"><Icon name="chevronLeft" size={20} /></GlassButton>
          <GlassButton aria-label="Pridať"><Icon name="plus" /></GlassButton>
          <span className={f.muted}>GlassButton na skle (vyššie nad obsahom)</span>
        </div>
        <Tabs label="Plávajúce segmenty" variant="segmented" floating items={[{ value: "x", label: "Týždeň" }, { value: "y", label: "Mesiac" }, { value: "z", label: "Rok" }]} value={seg} onChange={setSeg} />
        <p className={f.muted}>Sheet a toast majú tiež sklo — otvor ich vyššie.</p>
      </Section>

      <Section title="Načítavanie (kostry)">
        <p className={f.muted}>Každá trasa má loading.tsx: obal (sidebar, lišty) ostáva, obsah nahrádza kostra s tvarmi skutočnej stránky. Pulz sa pri prefers-reduced-motion vypína.</p>
        <div data-skel="overview"><PageSkeleton variant="overview" actions={1} /></div>
        <div data-skel="list"><PageSkeleton variant="list" actions={1} tabs={2} rows={4} /></div>
        <div data-skel="builder"><PageSkeleton variant="builder" actions={2} /></div>
      </Section>

      <Section title="Ikony">
        <div className={f.icons}>
          {ICONS.map((n) => (
            <span key={n} title={n} className={f.icon}>
              <Icon name={n} />
            </span>
          ))}
        </div>
      </Section>
    </div>
  );
}

export function Showcase() {
  return (
    <div className={f.page}>
      {(["light", "dark"] as const).map((th) => (
        <div key={th} className={theme.root} data-theme={th} style={{ minHeight: 0 }}>
          <ToastProvider>
            <div className={f.panel}>
              <p className={f.cap}>Téma: {th === "light" ? "svetlá" : "tmavá"}</p>
              <Demo />
            </div>
          </ToastProvider>
        </div>
      ))}
    </div>
  );
}
