import Link from "next/link";
import { stripHtmlComments } from "@/lib/text/html";
import {redirect,notFound} from "next/navigation";
import {requireAdmin} from "@/lib/supabase/auth-utils";
import {securityPullSnapshot} from "@/lib/security/server";
import {MergePull,RefreshPulls,PullRefresh} from "../../PullActions";
import styles from "../../security.module.css";
export const dynamic="force-dynamic";
function stripHtmlComments(input:string){
 let previous:string;
 let current=input;
 do{
  previous=current;
  current=current.replace(/<!--[\s\S]*?-->/g,'');
 }while(current!==previous);
 return current;
}
export default async function PullReviewPage({params}:{params:Promise<{number:string}>}){
 try{await requireAdmin();}catch{redirect('/home');}
 const number=Number((await params).number);if(!Number.isInteger(number)||number<1)notFound();
 let data;try{data=await securityPullSnapshot();}catch{return <main className={styles.main}><Link className={styles.back} href="/home/admin/security">← Security</Link><h1>Review unavailable</h1><p role="alert">PR details could not be loaded. Try refreshing.</p><RefreshPulls number={number}/></main>;}
 const entry=data.pulls.find(p=>p.number===number);
 if(!entry)return <main className={styles.main}><Link className={styles.back} href="/home/admin/security">← Security</Link><h1>PR #{number}</h1><p>This PR has not synced yet. Request a refresh, then check back here.</p><RefreshPulls/><PullRefresh active/></main>;
 const p=entry.snapshot;const command=data.commands.find(c=>c.kind==='merge'&&c.pr_number===number);const pending=command?.status==='queued'||command?.status==='running';
 const incomplete=p.truncated||p.files.some(f=>f.truncated);
 const blocked=!entry.fresh||p.state!=='open'||p.draft||p.mergeable===false||incomplete||command?.status==='merged';
 return <main className={styles.main}><PullRefresh active={pending||data.commands.some(c=>c.kind==='refresh'&&(c.status==='queued'||c.status==='running'))}/><Link className={styles.back} href="/home/admin/security#pull-reviews">← Security reviews</Link><header className={styles.header}><div><p className={styles.eyebrow}>SECURITY FIX · PR #{number}</p><h1>{p.title}</h1><span className={styles.badge}>{p.state==='merged'||command?.status==='merged'?'Merged':p.draft?'Draft':pending?'Merge in progress':'Ready for review'}</span></div><RefreshPulls number={number} pending={data.commands.some(c=>c.kind==='refresh'&&(c.status==='queued'||c.status==='running'))}/><a className={`${styles.button} ${styles.primary}`} href="#merge-panel">Merge options ↓</a></header>

 <section className={styles.panel}><h2>Reported checks</h2>{p.checks.length?p.checks.map((c,i)=><p key={i}><span className={`${styles.badge} ${c.state === "success" ? styles.goodBadge : ["failure","error","timed_out","cancelled","action_required"].includes(c.state) ? styles.badBadge : ""}`}>{c.state}</span> {c.name}</p>):<p>No commit checks have reported yet. Fresh pre-merge tests will still run.</p>}<p className={styles.muted}>Checks shown here are the last synced GitHub results, separate from the fresh checks required by Merge after checks.</p></section>
 <section className={styles.panel}><h2>What this PR changes</h2><pre className={styles.description}>{stripHtmlComments(p.body).trim()||'No description provided.'}</pre></section>
 <section className={styles.panel}><h2>File changes</h2><p>Green lines are additions. Red lines are removals.</p>{p.files.map((f,i)=><details className={styles.file} open={i<3} key={f.path}><summary className={styles.summary}>{f.path} <span>+{f.additions} / −{f.deletions}</span></summary>{f.patch?<pre className={styles.diff}><code>{f.patch.split('\n').map((line,n)=><span className={line.startsWith('+')?styles.add:line.startsWith('-')?styles.remove:line.startsWith('@@')?styles.hunk:undefined} key={n}>{line||' '}</span>)}</code></pre>:<p>No text diff is available for this file.</p>}{f.truncated&&<p className={styles.issue}>This file’s diff is incomplete. Use the GitHub link to review the full change.</p>}</details>)}</section> <section id="merge-panel" className={styles.reviewPanel}><div className={styles.heading}><h2>Merge this reviewed change</h2><span>{p.changedFiles} {p.changedFiles === 1 ? "file" : "files"} · +{p.additions} / −{p.deletions}</span></div><p>Merge after checks re-tests this change against current main, then merges it if validation passes. Checks include security, voice, workout, bank sync and the production build. Changes to the reviewed versions stop the merge.</p><p className={styles.muted}>Reviewed commit {p.head.slice(0,12)} · Base {p.base.slice(0,12)} · Author {p.author}</p>{!entry.fresh&&<p role="alert" className={styles.issue}>These details are older than 15 minutes. Refresh before merging.</p>}{p.mergeable===false&&<p className={styles.issue}>This PR has conflicts and needs attention before it can merge.</p>}{incomplete&&<p className={styles.issue}>Some changes are too large or binary to show completely here. Review and merge the full change on GitHub.</p>}{command&&<p role="status" className={command.status==='blocked'?styles.issue:styles.notice}>{command.message|| (pending?'Waiting for the worker to validate and merge. GitHub checks requests every five minutes.':'')}</p>}
 {p.state==='open'&&command?.status!=='merged'&&<MergePull number={number} head={p.head} base={p.base} disabled={blocked} pending={!!pending}/>}<p><a className={styles.actionLink} href={p.url} target="_blank" rel="noreferrer">Open on GitHub ↗</a></p></section></main>;
}
