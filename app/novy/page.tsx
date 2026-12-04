import { redirect } from "next/navigation";

/** /novy → vstupná obrazovka prihlásenia (zachová dev náhľad ?krok=). */
export default async function NovyIndex({ searchParams }: { searchParams: Promise<{ krok?: string }> }) {
  const { krok } = await searchParams;
  redirect(krok ? `/novy/prihlasenie?krok=${encodeURIComponent(krok)}` : "/novy/prihlasenie");
}
