import { Suspense, type ReactNode } from "react";
import { StravaSegment } from "./StravaSegment";

/* /portal/strava/* — prepínač Jedálniček | Recepty nad obsahom (knižnica receptov: /portal/strava/recepty). */

export default function StravaLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Suspense fallback={null}>
        <StravaSegment />
      </Suspense>
      {children}
    </>
  );
}
