// i18n-ignore-file: DEV náhľad (vymyslené dáta)
import type { Msg, Thread } from "../spravy/SpravyView";

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

export const PREVIEW_THREADS: Thread[] = [
  { id: "p3", name: "Marek Hudák", preview: "Môžeme zajtra presunúť tréning na večer?", at: ago(12), unread: 3 },
  { id: "p1", name: "Ján Novák", preview: "Ty: Super, pridaj nabudúce 2,5 kg.", at: ago(95), unread: 2 },
  { id: "p4", name: "Zuzana Baková", preview: "Ďakujem, dnes to bolo fajn!", at: ago(60 * 26), unread: 0 },
  { id: "p2", name: "Lucia Kováčová", preview: null, at: null, unread: 0 },
];

export const PREVIEW_MESSAGES: Msg[] = [
  { id: "m1", sender: "system", body: "Marek Hudák sa pripojil k tvojim klientom.", createdAt: ago(60 * 48) },
  { id: "m2", sender: "trainer", body: "Ahoj Marek, plán na tento týždeň máš v aplikácii.", createdAt: ago(60 * 30) },
  { id: "m3", sender: "client", body: "Ďakujem! Mám otázku k štvrtkovému tréningu.", createdAt: ago(60 * 5) },
  { id: "m4", sender: "client", body: "Môžeme zajtra presunúť tréning na večer?", createdAt: ago(12) },
];
