export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import { getPreferences } from "@/lib/prefs";
import { menuChildren } from "@/app/children/_lib/children";
import { isCurrentUserAdmin } from "@/lib/supabase/auth-utils";
import { IOSScreen, LargeTitle, TabBar } from "@/components/ios";
import AppFinder, { type AppEntry } from "./_components/AppFinder";

// Every place in the platform. `find` holds the other words people use for it.
const APPS: (AppEntry & { needs?: string; admin?: boolean })[] = [
  { group: "Quick reference", title: "Bible", sub: "Read, sermon notes and research", href: "/bible/dashboard", color: "bible", icon: "Book", find: "scripture verse sermon church reading plan", needs: "bible" },
  { group: "Quick reference", title: "News", sub: "Today’s stories, with sources", href: "/news", color: "news", icon: "News", find: "headlines local sports" },
  { group: "Quick reference", title: "Panel", sub: "Ask several AIs at once", href: "/home/ask/compare", color: "family", icon: "Sparkle", find: "compare claude gemini gpt" },
  { group: "Quick reference", title: "Ask Morris", sub: "Your AI across everything", href: "/home/ask", color: "morris", icon: "Sparkle", find: "chat assistant" },

  { group: "Money", title: "Money", sub: "Free to spend, accounts and spending", href: "/finance/dashboard", color: "money", icon: "Wallet", find: "finance budget bills net worth transactions subscriptions", needs: "finance" },
  { group: "Money", title: "Retirement", sub: "How long your money lasts", href: "/finance/retirement", color: "money", icon: "Chart", find: "401k social security", needs: "finance" },
  { group: "Money", title: "Taxes", sub: "Estimate and strategy", href: "/finance/tax", color: "money", icon: "Checklist", find: "irs refund withholding", needs: "finance" },
  { group: "Money", title: "Investments", sub: "Holdings and research", href: "/investments", color: "investments", icon: "TrendUp", find: "stocks portfolio paper trading", needs: "investments" },

  { group: "Plan and grow", title: "Travel", sub: "Plan, book, pack and go", href: "/travel", color: "travel", icon: "Plane", find: "trip flight hotel points loyalty" },
  { group: "Plan and grow", title: "Career", sub: "Goals, people and wins", href: "/career", color: "career", icon: "Briefcase", find: "mentor goals certification resume advisor", needs: "career" },
  { group: "Plan and grow", title: "Student success", sub: "Courses and exam prep", href: "/home/me/courses", color: "career", icon: "Book", find: "lsat school class", needs: "student-success" },
  { group: "Plan and grow", title: "Children", sub: "Schoolwork and Buddy", href: "/children", color: "children", icon: "People", find: "kids homework tutor" },

  { group: "You", title: "Tasks and reminders", sub: "To-dos, bills and appointments", href: "/home/tasks", color: "orange", icon: "Checklist", find: "todo list" },
  { group: "You", title: "Journal", sub: "Notes to yourself", href: "/home/journal", color: "family", icon: "Compose", find: "diary note" },
  { group: "You", title: "Me", sub: "Your profile and progress", href: "/home/me", color: "morris", icon: "Person", find: "profile" },

  { group: "Account", title: "Settings", sub: "Connections, appearance and voice", href: "/settings", color: "grey", icon: "Gear", find: "theme dark mode integrations" },
  { group: "Account", title: "Family and sharing", sub: "Who sees what", href: "/home/settings/family", color: "grey", icon: "People", find: "invite members" },
  { group: "Account", title: "Admin", sub: "Access, approvals and invites", href: "/home/admin", color: "grey", icon: "Person", find: "", admin: true },
];

export default async function AppsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/");

  const [prefs, isAdmin, kids] = await Promise.all([getPreferences(user.id), isCurrentUserAdmin(), menuChildren(user.id, new Date()).catch(() => [])]);
  const access = prefs.app_access;
  const kidLinks: AppEntry[] = kids.map((k) => ({ group: "Quick reference", title: k.name, sub: "This week, jobs and progress", href: `/children/${k.id}`, color: "children", icon: "Person", find: "child buddy school homework spelling" }));
  const apps = APPS
    .filter((a) => (!a.needs || !access?.length || access.includes(a.needs)) && (!a.admin || isAdmin))
    .map(({ group, title, sub, href, color, icon, find }) => ({ group, title, sub, href, color, icon, find }));

  return (
    <IOSScreen>
      <LargeTitle title="Apps" avatarInitial={(user.user_metadata?.full_name || user.email || "?")[0]?.toUpperCase()} />
      <AppFinder apps={[...kidLinks, ...apps]} />
      <TabBar current="more" currentUserId={user.id} sourceApp="hub" />
    </IOSScreen>
  );
}
