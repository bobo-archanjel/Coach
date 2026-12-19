"use client";

/* Skeletony trénerskej časti podľa cieľovej adresy — jeden zdroj pre loading.tsx (RouteLoading)
   aj pre NavStage v layoute. Pri zmene rozloženia stránky uprav aj jej skeleton tu. */
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { NavStage } from "../components/NavigationProgress";
import { Bar, Box, Lines, Row, Skel, Title, times } from "../components/Skeleton";
import k from "../components/Skeleton.module.css";
import styles from "./dashboard.module.css";

const Tabs = ({ max = "min(360px, 100%)", h = 50 }: { max?: number | string; h?: number }) => <Bar w={max} h={h} r={20} />;

/** Karta formulára: nadpis, polia, tlačidlo. */
function FormCard({ fields = 2 }: { fields?: number }) {
  return (
    <Box gap={14}>
      <Bar w={170} h={18} />
      {times(fields, (i) => (
        <Bar key={i} h={46} r={16} />
      ))}
      <Bar w={150} h={44} />
    </Box>
  );
}

const ListCard = ({ rows = 3 }: { rows?: number }) => (
  <Box gap={16}>
    <Bar w={150} h={18} />
    {times(rows, (i) => (
      <Row key={i}>
        <Lines />
        <Bar w={70} h={24} />
      </Row>
    ))}
  </Box>
);

function Clients() {
  return (
    <Skel>
      <Title w={140} mb={28} />
      <Bar w={150} h={44} style={{ marginBottom: 20 }} />
      <Row gap={8} style={{ marginBottom: 14, overflow: "hidden" }}>
        {[92, 100, 124].map((w) => (
          <Bar key={w} w={w} h={38} />
        ))}
      </Row>
      <div className={k.grid}>
        {times(6, (i) => (
          <Box key={i} gap={18}>
            <Row>
              <Bar w={46} h={46} />
              <Lines w="70%" w2="45%" />
            </Row>
            <Row gap={20}>
              {times(3, (j) => (
                <Lines key={j} w="60%" w2="90%" />
              ))}
            </Row>
            <Bar h={8} />
            <Bar w="55%" h={11} />
          </Box>
        ))}
      </div>
    </Skel>
  );
}

const ClientDetail = () => (
  <Skel gap={16}>
    <Title back w={200} sub={false} mb={12} />
    <Tabs max="min(560px, 100%)" />
    <Box r={22} pad={16}>
      <Bar w="60%" h={14} />
    </Box>
    <FormCard fields={0} />
    <ListCard rows={4} />
  </Skel>
);

const Plans = () => (
  <Skel gap={20}>
    <Title w={180} mb={8} />
    <FormCard />
    <FormCard fields={3} />
  </Skel>
);

const MealPlans = () => (
  <Skel gap={18}>
    <Title w={200} mb={10} />
    <Tabs />
    <FormCard />
    <FormCard fields={3} />
  </Skel>
);

/** Tréningový plán aj jedálniček: názov, akcie konceptu, dni, karty položiek. */
const Builder = ({ narrow = false }: { narrow?: boolean }) => (
  <Skel gap={16} className={narrow ? styles.planPage : ""}>
    <Title back w="min(320px, 75%)" mb={4} />
    <Row>
      <Bar w="calc(50% - 6px)" h={44} />
      <Bar w="calc(50% - 6px)" h={44} />
    </Row>
    <Tabs max="100%" h={46} />
    {times(3, (i) => (
      <Box key={i}>
        <Row>
          <Bar w={30} h={30} />
          <Bar w="45%" h={16} />
        </Row>
        <Bar w={90} h={24} />
        <Bar w={70} h={11} />
      </Box>
    ))}
  </Skel>
);

const Recipes = () => (
  <Skel gap={18}>
    <Title w={200} mb={10} />
    <Tabs />
    <Tabs max="min(320px, 100%)" h={44} />
    <div className={k.grid}>
      {times(6, (i) => (
        <Box key={i} r={20} pad={10}>
          <Row>
            <Bar w={84} h={84} r={10} />
            <Lines w="80%" w2="50%" />
          </Row>
        </Box>
      ))}
    </div>
  </Skel>
);

/** Recept: fotka, text a suroviny. */
const Recipe = () => (
  <Skel gap={20}>
    <Title back w="min(320px, 75%)" sub={false} mb={8} />
    <Box>
      <Bar h={200} r={16} />
      <Bar w="60%" h={16} />
      <Bar w="85%" />
    </Box>
    <ListCard rows={4} />
  </Skel>
);

const Inbox = ({ thread }: { thread: boolean }) => (
  <Skel>
    <div className={thread ? k.hideThread : undefined}>
      <Title w={140} mb={28} />
      <Bar w={200} h={44} style={{ marginBottom: 20 }} />
    </div>
    <div className={k.inbox} data-thread={thread ? "" : undefined}>
      <Box gap={18}>
        {times(5, (i) => (
          <Row key={i}>
            <Lines w="50%" w2="80%" />
            <Bar w={40} h={11} />
          </Row>
        ))}
      </Box>
      <Box gap={14} style={{ minHeight: 480 }}>
        <Bar w={150} h={18} />
        <Bar w="55%" h={44} r={20} />
        <Bar w="45%" h={44} r={20} style={{ alignSelf: "flex-end" }} />
        <Bar w="60%" h={64} r={20} />
        <Bar h={50} style={{ marginTop: "auto" }} />
      </Box>
    </div>
  </Skel>
);

const Calendar = () => (
  <Skel gap={12}>
    <Title w={170} sub={false} mb={16} />
    <Row style={{ justifyContent: "space-between" }}>
      <Bar w={150} h={22} />
      <Bar w={96} h={40} />
    </Row>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 4 }}>
      {times(35, (i) => (
        <Bar key={i} h={52} r={14} />
      ))}
    </div>
  </Skel>
);

const Templates = () => (
  <Skel gap={14}>
    <Title w={160} sub={false} mb={14} />
    <Tabs max="min(420px, 100%)" />
    {times(4, (i) => (
      <Box key={i} r={22}>
        <Row>
          <Lines />
          <Bar w={84} h={34} />
        </Row>
      </Box>
    ))}
  </Skel>
);

const Settings = () => (
  <Skel gap={16} className={styles.settingsPage}>
    <Title w={190} mb={12} />
    <Tabs max="100%" />
    <FormCard />
    <FormCard fields={1} />
  </Skel>
);

const Subscription = () => (
  <Skel gap={16}>
    <Title back w={190} mb={12} />
    <Box>
      <Lines w={180} w2={240} />
    </Box>
    <div className={k.grid}>
      {times(3, (i) => (
        <Box key={i} gap={14}>
          <Bar w={110} h={18} />
          {times(5, (j) => (
            <Bar key={j} w={j % 2 ? "65%" : "85%"} />
          ))}
          <Bar w={120} h={24} />
          <Bar h={44} />
        </Box>
      ))}
    </div>
  </Skel>
);

const Analytics = () => (
  <Skel gap={18}>
    <Title back w={170} mb={10} />
    <div className={styles.portfolioHealth} style={{ marginBottom: 0 }}>
      {times(4, (i) => (
        <Box key={i} r={18} pad={14} style={{ flex: "1 1 110px" }}>
          <Lines w={30} w2={70} />
        </Box>
      ))}
    </div>
    <ListCard rows={2} />
    <ListCard rows={3} />
  </Skel>
);

/** Nadpis a karty pod sebou: výzvy, záujemca, report plánu, jedálničky klienta. */
const Cards = () => (
  <Skel gap={16}>
    <Title back w="min(260px, 70%)" mb={12} />
    <ListCard rows={3} />
    <ListCard rows={3} />
  </Skel>
);

/** `thread` = Správy s otvoreným vláknom (?client=). */
export function dashboardSkeleton(pathname: string, thread = false): ReactNode {
  const [, , section = "", a, b] = pathname.split("/");
  switch (section) {
    case "":
      return <Clients />;
    case "klienti":
      return <ClientDetail />;
    case "treningy":
      return !a ? <Plans /> : b === "report" ? <Cards /> : <Builder narrow />;
    case "jedalnicky":
      if (!a) return <MealPlans />;
      if (a === "jedalnicek") return <Builder />;
      if (a !== "recepty") return <Cards />;
      // /recepty a /recepty/kniznica = zoznam; hlbšie = jeden recept
      return !b || pathname.endsWith("/kniznica") ? <Recipes /> : <Recipe />;
    case "spravy":
      return <Inbox thread={thread} />;
    case "kalendar":
      return <Calendar />;
    case "sablony":
      return <Templates />;
    case "nastavenia":
      return a ? <Cards /> : <Settings />;
    // zoznam záujemcov (vstup z Klientov) a detail záujemcu
    case "zaujemcovia":
      return <Cards />;
    case "predplatne":
      return <Subscription />;
    case "analytika":
      return <Analytics />;
    default:
      return <Cards />;
  }
}

/** Obsah každého loading.tsx v /dashboard — tvar podľa adresy, na ktorú sa ide. */
export function RouteLoading() {
  return dashboardSkeleton(usePathname(), useSearchParams().has("client"));
}

export function DashboardStage({ children }: { children: ReactNode }) {
  const current = usePathname();
  return (
    <NavStage
      resolveSkeleton={(href) => {
        const url = new URL(href, "http://x");
        // prepnutie konverzácie: zoznam aj vlákno ostávajú, kým nepríde nové
        if (url.pathname === current && current === "/dashboard/spravy") return null;
        return dashboardSkeleton(url.pathname, url.searchParams.has("client"));
      }}
    >
      {children}
    </NavStage>
  );
}
