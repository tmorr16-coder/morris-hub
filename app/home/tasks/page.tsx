export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { createServiceClient, getCurrentUser } from "@/lib/supabase/server";
import { getUserTimezone } from "@/lib/timezone";
import { getAllUpcomingReminders, type Reminder } from "@/lib/reminders";
import { dateIn, type TaskItem } from "@/lib/task-list";
import { IOSScreen, LargeTitle, TabBar } from "@/components/ios";
import TasksClient from "./_components/TasksClient";
import type { Todo } from "../actions";

const REPEATS: Record<string, string> = { daily: "every day", weekly: "every week", biweekly: "every 2 weeks", monthly: "every month", quarterly: "every 3 months", yearly: "every year" };

// Reminders and to-dos in one list, by when they're due.
export default async function TasksPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const tz = getUserTimezone(user.user_metadata), today = dateIn(new Date().toISOString(), tz);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const service = createServiceClient() as any;
  const cols = "id, title, completed, notes, due_date, priority, created_at";
  const [open, done, reminders] = await Promise.all([
    service.schema("hub").from("todos").select(cols).eq("user_id", user.id).eq("completed", false).order("created_at", { ascending: false }).limit(300), // scoping-ok: user-scoped read
    service.schema("hub").from("todos").select(cols).eq("user_id", user.id).eq("completed", true).order("created_at", { ascending: false }).limit(20), // scoping-ok: user-scoped read
    getAllUpcomingReminders(user.id, 365).catch(() => null as Reminder[] | null),
  ]);
  const todo = (t: Todo): TaskItem => ({ id: t.id, kind: "todo", title: t.title, at: null, date: t.due_date?.slice(0, 10) ?? null, repeats: null, high: t.priority === "high", note: t.notes ?? null, steps: [] });
  const items: TaskItem[] = [
    ...(reminders ?? []).map((r): TaskItem => {
      // Course dates are saved as plain dates; the time was added for sorting.
      const course = r.source_app === "student-success";
      return { id: r.id, kind: course ? "course_reminder" : "reminder", title: course && r.course_name ? `${r.title} (${r.course_name})` : r.title, at: course ? null : r.due_at, date: course ? r.due_at.slice(0, 10) : dateIn(r.due_at, tz), repeats: REPEATS[r.recurrence] ?? null, high: false, note: r.notes, steps: r.next_steps ?? [] };
    }),
    ...((open.data ?? []) as Todo[]).map(todo),
  ];

  return (
    <IOSScreen>
      <LargeTitle title="Tasks" />
      <TasksClient items={items} done={((done.data ?? []) as Todo[]).map(todo)} today={today} tz={tz} failed={!!open.error || !reminders} />
      <TabBar current="more" currentUserId={user.id} sourceApp="hub" />
    </IOSScreen>
  );
}
