import type { Metadata } from "next";
import { translate } from "@/i18n";
import { ConversationPage } from "@/lib/conversation-page";
import { getPrefs } from "@/lib/prefs";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: translate((await getPrefs()).locale, "chat.title"), robots: { index: false, follow: false } };
}
export default function ChatPage() {
  return <ConversationPage mode="text" />;
}
