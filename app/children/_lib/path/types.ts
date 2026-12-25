/** The child's own path: what a skill and a problem look like. */

export type PathSubject = "math" | "reading";

export interface PathProblem {
  /** "number" is typed or written; "choice" is one tap. */
  kind: "number" | "choice";
  /** What is on the page. Never holds the answer. */
  display: string;
  /** What Buddy says. For a listening problem this is the only place the word is. */
  say: string;
  /** What the screen may write when `say` gives the answer away. */
  written?: string;
  answer: string;
  choices?: string[];
  /** Short steps that solve this very problem. The last one holds the answer. */
  steps: string[];
  /** A few sentences to read before the question. */
  passage?: string;
  dots?: { a: number; b: number; op: "+" | "-" };
  clock?: { h: number; m: number };
  bar?: { parts: number; shaded: number };
}

export interface PathItem extends PathProblem { id: string; skill: string }

export interface PathExample {
  problem: string; steps: string[]; result: string;
  /** Everything the problem needs on the page, so the example can be followed. */
  choices?: string[]; dots?: PathProblem["dots"]; clock?: PathProblem["clock"]; bar?: PathProblem["bar"];
}

export interface PathSkill {
  id: string;
  /** The US grade where this is usually taught. */
  grade: number;
  title: string;                       // for parents
  goal: string;                        // for the child: "I can…"
  make: (r: () => number) => PathProblem;
  /** The daily pages' own worked example, where there is one. */
  example?: (seed: number, avoid: string[]) => PathExample;
}
