import { redirect } from "next/navigation";
import { localizeSystemMessage } from "@/lib/i18n/systemMessages";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "../../safeUser";
import { EmptyState, PageHeader } from "../../ui";
import { getTT } from "../_i18n-server";
import { IS_DEV_PREVIEW } from "../_preview/shell";
import { PREVIEW_MESSAGES, PREVIEW_THREADS } from "../_preview/spravy";
import { SpravyView, type Msg, type Thread } from "./SpravyView";

/* Správy /novy/trener/spravy (pôvodne app/dashboard/spravy/page.tsx — rovnaké dopyty). Vlákno cez ?client=<id>.
   Dev náhľad: ?preview=1. */

type MessageRow = { id: string; client_id: string; sender: "trainer" | "client" | "system"; body: string; created_at: string };

export default async function SpravyPage({ searchParams }: { searchParams: Promise<{ client?: string; preview?: string }> }) {
  const { client: selectedId, preview } = await searchParams;
  const { t, locale } = await getTT();

  let threads: Thread[];
  let messages: Msg[] = [];
  const isPreview = preview === "1" && IS_DEV_PREVIEW;

  if (isPreview) {
    threads = PREVIEW_THREADS;
    messages = selectedId ? PREVIEW_MESSAGES : [];
  } else {
    const {
      data: { user },
    } = await getUser();
    if (!user) redirect("/novy/prihlasenie");
    const supabase = await createClient();
    const [{ data: clients }, { data: msgRows }, { data: unreadRows }] = await Promise.all([
      supabase
        .from("clients")
        .select("id, full_name, messages(id, client_id, sender, body, created_at)")
        .eq("trainer_id", user.id)
        .order("full_name", { ascending: true })
        .order("created_at", { referencedTable: "messages", ascending: false })
        .limit(1, { referencedTable: "messages" }),
      selectedId
        ? supabase.from("messages").select("id, sender, body, created_at").eq("client_id", selectedId).order("created_at", { ascending: false }).limit(300)
        : Promise.resolve({ data: null }),
      supabase.from("messages").select("client_id").eq("sender", "client").is("read_at", null),
    ]);
    const unread = new Map<string, number>();
    for (const r of unreadRows ?? []) unread.set(r.client_id as string, (unread.get(r.client_id as string) ?? 0) + 1);
    threads = (clients ?? [])
      .map((c) => {
        const last = (c.messages as MessageRow[] | null)?.[0] ?? null;
        const body = last ? (last.sender === "system" ? localizeSystemMessage(last.body, locale) : last.body).replace(/\s+/g, " ").trim() : "";
        const cut = body.length > 64 ? `${body.slice(0, 64)}…` : body;
        return {
          id: c.id as string,
          name: c.full_name as string,
          preview: last ? `${last.sender === "trainer" ? t("spravy.you") : ""}${cut}` : null,
          at: last?.created_at ?? null,
          unread: unread.get(c.id as string) ?? 0,
        };
      })
      .sort((a, b) => (b.at ? new Date(b.at).getTime() : 0) - (a.at ? new Date(a.at).getTime() : 0));
    messages = [...(msgRows ?? [])].reverse().map((m) => ({
      id: m.id as string,
      sender: m.sender as Msg["sender"],
      body: m.sender === "system" ? localizeSystemMessage(m.body as string, locale) : (m.body as string),
      createdAt: m.created_at as string,
    }));
  }

  const selectedName = selectedId ? (threads.find((x) => x.id === selectedId)?.name ?? null) : null;
  return (
    <>
      <PageHeader title={t("spravy.title")} meta={t("spravy.subtitle")} />
      {threads.length === 0 ? (
        <div style={{ marginTop: 24 }}>
          <EmptyState icon="message" title={t("spravy.empty.title")} text={t("spravy.empty.text")} />
        </div>
      ) : (
        <SpravyView threads={threads} selectedId={selectedId ?? null} selectedName={selectedName} messages={messages} preview={isPreview} />
      )}
    </>
  );
}
