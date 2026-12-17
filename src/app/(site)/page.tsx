import { ConversationPage } from "@/lib/conversation-page";

export const dynamic = "force-dynamic";

/** Home: one large button starts a call. Writing and urgent help sit directly below it. */
export default function HomePage() {
  return <ConversationPage mode="voice" hero />;
}
