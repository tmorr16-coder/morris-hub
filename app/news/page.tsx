export const dynamic = "force-dynamic";
export const maxDuration = 60;

import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { getPreferences } from "@/lib/prefs";
import { getUserTimezone } from "@/lib/timezone";
import { NEWS_SECTIONS, sectionNews, type NewsSection, type Story } from "@/lib/news-sections";
import { LargeTitle, Group, Cell, IconBadge, Icons } from "@/components/ios";
import { renderWidget } from "@/app/home/_lib/renderWidget";
import { WIDGET_LABELS } from "@/app/home/settings/_components/SettingsForm";
import { StoryCard } from "./_components/StoryCard";

// Sources and teams a person set up themselves. They have a tab here whether or
// not the matching widget is turned on for Today.
const FOLLOWING = ["news_subscriptions", "news", "city_news", "lly_news", "sports"] as const;

async function savedStories(userId: string): Promise<Story[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createServiceClient() as any;
  const { data } = await db.schema("hub").from("saved_news").select("url, headline, source, summary")
    .eq("user_id", userId) // scoping-ok: user-scoped read
    .order("created_at", { ascending: false }).limit(100);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((data ?? []) as any[]).map((r) => ({ ...r, when: "" }));
}

async function Stories({ section, topic, place, day, tz, userId, retry }: { section: NewsSection | null; topic: string; place: string; day: string; tz: string; userId: string; retry: string }) {
  const [news, saved] = await Promise.all([sectionNews(section, place, topic, day), savedStories(userId)]);
  if (!news) return (
    <div className="stack"><p className="ios-subhead" role="alert">The news didn’t load this time.</p><Link className="btn2" href={retry} prefetch={false}>Try again</Link></div>
  );
  const kept = new Set(saved.map((s) => s.url));
  return (
    <>
      <p className="ios-subhead" style={{ color: "var(--ios-label-2)", fontSize: 14 }}>
        Updated {new Date(news.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz })}
      </p>
      <div className="ios-list" style={{ margin: 0 }}>{news.stories.map((s, i) => <StoryCard key={s.url} story={s} lead={i === 0} saved={kept.has(s.url)} />)}</div>
      <p className="ios-footnote" style={{ color: "var(--ios-label-2)" }}>Summaries are written by AI. Open the source for the full story.</p>
    </>
  );
}

function Loading() {
  return (
    <div className="ios-list" style={{ margin: 0 }} aria-busy="true">
      <p className="story ios-subhead" aria-live="polite">Finding today’s stories. This can take up to a minute.</p>
      {[86, 72, 90].map((w) => <div key={w} className="story" aria-hidden="true"><span className="ios-tile-pending" style={{ height: 16, width: `${w}%`, borderRadius: 8, background: "var(--ios-fill)" }} /></div>)}
    </div>
  );
}

export default async function NewsPage({ searchParams }: { searchParams: Promise<{ s?: string; q?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const { s, q } = await searchParams;
  const topic = typeof q === "string" ? q.trim().slice(0, 80) : "";
  const special = s === "Following" || s === "Saved" ? s : null;
  const section: NewsSection | null = topic || special ? null : (NEWS_SECTIONS.find((x) => x === s) ?? "Top");
  const prefs = await getPreferences(user.id);
  const tz = getUserTimezone(user.user_metadata);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
  const place = prefs.city_names[0] ?? "";
  const here = topic ? `/news?q=${encodeURIComponent(topic)}` : `/news?s=${section}`;

  const tab = (label: string, on: boolean) => <Link key={label} href={`/news?s=${label}`} className={`ios-chip${on ? " is-selected" : ""}`} aria-current={on ? "page" : undefined}>{label}</Link>;

  return (
    <div className="ios-scroll" style={{ "--section": "#B4480F" } as React.CSSProperties}>
      <LargeTitle title="News" />
      <div className="page-pad wide stack">
        <nav className="chip-scroll" aria-label="Sections">
          {topic && <span className="ios-chip is-selected" aria-current="page">{topic}</span>}
          {/* Your own tabs sit next to Top, where they can be seen without scrolling. */}
          {tab("Top", section === "Top")}
          {tab("Local", section === "Local")}
          {tab("Saved", special === "Saved")}
          {tab("Following", special === "Following")}
          {NEWS_SECTIONS.slice(2).map((x) => tab(x, x === section))}
        </nav>

        {special === "Saved" ? <Saved userId={user.id} />
          : special === "Following" ? <Following prefs={prefs} user={user} tz={tz} />
          : section === "Local" && !place ? (
            <div className="stack"><p className="ios-subhead">Add your city to see local news.</p><Link className="btn2 btn2--primary" href="/home/settings/news">Add my city</Link></div>
          ) : (
            <Suspense key={here} fallback={<Loading />}>
              <Stories section={section} topic={topic} place={place} day={day} tz={tz} userId={user.id} retry={here} />
            </Suspense>
          )}

        <form action="/news" className="inline-form">
          <label className="field-lg field-lg--sm"><span>Search the news</span><input name="q" defaultValue={topic} autoComplete="off" maxLength={80} placeholder="Colts, cycling, HBCUs" /></label>
          <button type="submit" className="btn2">Search</button>
        </form>
      </div>
    </div>
  );
}

async function Saved({ userId }: { userId: string }) {
  const list = await savedStories(userId);
  return list.length
    ? <div className="ios-list" style={{ margin: 0 }}>{list.map((x) => <StoryCard key={x.url} story={x} saved />)}</div>
    : <p className="ios-subhead">Nothing saved yet. Tap Save on a story to keep it here.</p>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function Following({ prefs, user, tz }: { prefs: Awaited<ReturnType<typeof getPreferences>>; user: any; tz: string }) {
  const ctx = { prefs, todos: [], reminders: null, userTz: tz, activeCareerGoals: 0, user };
  const chosen = FOLLOWING.filter((w) => prefs.visible_widgets.includes(w));
  return (
    <div style={{ margin: "0 calc(var(--ios-gutter) * -1)" }}>
      {chosen.map((w) => {
        const widget = renderWidget(w, ctx);
        return widget && (
          <section key={w} aria-label={WIDGET_LABELS[w]} style={{ marginBottom: 18 }}>
            <h2 className="ios-group-header">{WIDGET_LABELS[w]}</h2>
            <div style={{ padding: "0 16px" }}>{widget}</div>
          </section>
        );
      })}
      <Group>
        <Cell lead={<IconBadge color="var(--ios-news)"><Icons.NewsIcon /></IconBadge>} title="Choose sources, topics and teams" href="/home/settings/news" />
      </Group>
    </div>
  );
}
