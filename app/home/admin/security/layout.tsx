import { TabBar } from "@/components/ios";
import { getCurrentUserId } from "@/lib/supabase/auth-utils";

/** Gives the security pages the side menu on a computer. They have no bar on a phone. */
export default async function SecurityLayout({ children }: { children: React.ReactNode }) {
  const userId = await getCurrentUserId();
  return <div data-ui="ios" className="no-bar">{children}{userId && <TabBar current="more" currentUserId={userId} sourceApp="hub" />}</div>;
}
