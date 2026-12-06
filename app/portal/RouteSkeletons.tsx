"use client";

/* Skeletony klientskeho portálu podľa cieľovej adresy — jeden zdroj pre loading.tsx (RouteLoading)
   aj pre NavStage v layoute. Pri zmene rozloženia stránky uprav aj jej skeleton tu. */
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { NavStage } from "../components/NavigationProgress";
import { Bar, Box, Lines, Row, Skel, Title, times } from "../components/Skeleton";
import k from "../components/Skeleton.module.css";
import s from "./portal.module.css";

const GAP = 22; // = gap .v6Main

const Tabs = () => <Bar w="min(420px, 100%)" h={46} r={20} />;

/** Dnes: pozdrav, karta tréningu s prstencom a tlačidlom, kalendár. */
const Today = () => (
  <Skel gap={GAP}>
    <div style={{ display: "grid", gap: 10 }}>
      <Bar w={130} h={13} />
      <Bar w={210} h={34} r={12} />
      <Bar w={110} h={34} r={12} />
    </div>
    <Box pad={18}>
      <Lines w={140} w2="60%" />
    </Box>
    <Box r={30} gap={24}>
      <Row gap={18}>
        <div style={{ flex: 1, display: "grid", gap: 12 }}>
          <Bar w={100} h={12} />
          <Bar w="80%" h={26} r={10} />
          <Bar w="60%" />
        </div>
        <Bar w={96} h={96} />
      </Row>
      <Bar h={56} />
    </Box>
    <Box gap={16}>
      <Bar w={100} h={14} />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 6 }}>
        {times(14, (i) => (
          <Bar key={i} h={52} r={16} />
        ))}
      </div>
    </Box>
  </Skel>
);

const Training = () => (
  <Skel gap={GAP}>
    <Title w={240} />
    <Tabs />
    <div className={k.grid}>
      {times(2, (i) => (
        <Box key={i} gap={16}>
          <Lines w="65%" w2="35%" />
          {times(3, (j) => (
            <Bar key={j} h={50} r={18} />
          ))}
        </Box>
      ))}
    </div>
  </Skel>
);

/** Jedálniček: prepínač, makro cieľ, jedálničky. */
const MealPlan = () => (
  <Skel gap={GAP}>
    <Tabs />
    <Title w={190} />
    <Box gap={16}>
      <Bar w={90} h={13} />
      <Bar w={170} h={42} r={12} />
      <Row gap={8}>
        {times(3, (i) => (
          <Bar key={i} w="calc((100% - 16px) / 3)" h={74} r={18} />
        ))}
      </Row>
    </Box>
    <Tabs />
    <Box r={22}>
      <Row>
        <Bar w={42} h={42} r={14} />
        <Lines />
      </Row>
    </Box>
  </Skel>
);

const Recipes = () => (
  <Skel gap={GAP}>
    <Tabs />
    <Title w={150} />
    <div className={k.grid}>
      {times(6, (i) => (
        <Box key={i} r={22} pad={12}>
          <Bar h={130} r={14} />
          <Lines w="75%" w2="45%" />
        </Box>
      ))}
    </div>
  </Skel>
);

/** Strava (denník): dnešný príjem s makrami a zoznam jedál. */
const Diary = () => (
  <Skel gap={GAP}>
    <Title w={130} />
    <Box gap={16}>
      <Bar w={140} h={18} style={{ alignSelf: "center" }} />
      <Bar w={190} h={42} r={12} />
      <Bar h={9} />
      {times(3, (i) => (
        <Row key={i}>
          <Bar w={80} h={12} />
          <Bar h={8} style={{ flex: "1 1 0" }} />
          <Bar w={64} h={12} />
        </Row>
      ))}
    </Box>
    <Box gap={20}>
      {times(5, (i) => (
        <Row key={i}>
          <Bar w={34} h={34} />
          <Bar w="35%" h={15} />
          <Bar w={42} h={42} style={{ marginLeft: "auto" }} />
        </Row>
      ))}
    </Box>
  </Skel>
);

/** Chat a AI Kouč: hlavička, bubliny, pole na písanie dole (výška = .chatPage). */
const Chat = () => (
  <Skel className={s.chatPage} gap={14}>
    <Row>
      <Bar w={44} h={44} />
      <Lines w={140} w2={190} />
    </Row>
    <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-end", gap: 14, minHeight: 0, overflow: "hidden" }}>
      <Bar w="62%" h={64} r={20} />
      <Bar w="55%" h={44} r={20} style={{ alignSelf: "flex-end" }} />
      <Bar w="70%" h={84} r={20} />
      <Bar w="40%" h={44} r={20} style={{ alignSelf: "flex-end" }} />
    </div>
    <Bar h={54} />
  </Skel>
);

const Profile = () => (
  <Skel gap={14}>
    <Title back w={120} mb={8} />
    {times(4, (i) => (
      <Box key={i} gap={14} pad={18}>
        <Bar w={120} h={13} />
        <Bar h={46} r={18} />
        <Bar w="70%" />
      </Box>
    ))}
  </Skel>
);

const Achievements = () => (
  <Skel gap={GAP}>
    <Title back w={160} />
    <Box>
      <Lines w={150} w2="60%" />
      <Bar h={9} />
    </Box>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 12 }}>
      {times(8, (i) => (
        <Box key={i} r={22} pad={16}>
          <Bar w={42} h={42} />
          <Bar w="80%" h={14} />
          <Bar w="60%" h={11} />
        </Box>
      ))}
    </div>
  </Skel>
);

export function portalSkeleton(pathname: string): ReactNode {
  if (pathname.startsWith("/portal/trening")) return <Training />;
  if (pathname.startsWith("/portal/strava/recepty")) return <Recipes />;
  if (pathname.startsWith("/portal/strava")) return <MealPlan />;
  if (pathname.startsWith("/portal/dennik")) return <Diary />;
  if (pathname.startsWith("/portal/chat") || pathname.startsWith("/portal/ai-kouc")) return <Chat />;
  if (pathname.startsWith("/portal/uspechy")) return <Achievements />;
  if (pathname.startsWith("/portal/profil")) return <Profile />;
  return <Today />;
}

/** Obsah každého loading.tsx v /portal — tvar podľa adresy, na ktorú sa ide. */
export function RouteLoading() {
  return portalSkeleton(usePathname());
}

export function PortalStage({ children }: { children: ReactNode }) {
  return (
    <NavStage resolveSkeleton={(href) => portalSkeleton(new URL(href, "http://x").pathname)} skeletonClassName={s.v6Main}>
      {children}
    </NavStage>
  );
}
