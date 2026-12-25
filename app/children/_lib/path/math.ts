// Math skills for a child's own path, first grade up through fourth.
//
// The first sixteen are the rungs the daily pages already use (workbook.ts).
// These carry on from there. Every skill makes its own problems, and every
// problem comes with the short steps that solve it: the steps are the worked
// example before a new skill, the hint after a second miss (all but the last
// one), and the explanation after a third. No lesson is longer than that.

import { MATH_SKILLS, demoFor, int, rng } from "../workbook";
import type { PathProblem, PathSkill } from "./types";

type R = () => number;
const X = "\u00D7", D = "\u00F7", M = "\u2212", BOX = "\u25A1";
const pick = <T,>(r: R, list: readonly T[]): T => list[int(r, 0, list.length - 1)];
const num = (display: string, say: string, answer: number, steps: string[], more: Partial<PathProblem> = {}): PathProblem => ({ kind: "number", display, say, answer: String(answer), steps, ...more });
/** Choices in a mixed-up order, always holding the answer once. */
export function mix(r: R, answer: string, others: string[]): string[] {
  const out = [answer, ...new Set(others.filter((o) => o !== answer))];
  for (let i = out.length - 1; i > 0; i--) { const j = int(r, 0, i); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
const choose = (r: R, display: string, say: string, answer: string, others: string[], steps: string[], more: Partial<PathProblem> = {}): PathProblem => ({ kind: "choice", display, say, answer, choices: mix(r, answer, others), steps, ...more });

const NAMES = ["Sam", "Mia", "Ben", "Zoe", "Leo", "Ava"];
const THINGS = ["apples", "stickers", "marbles", "books", "shells"];
const half = (n: number) => (n === 2 ? "half" : n === 3 ? "third" : n === 4 ? "quarter" : n === 5 ? "fifth" : n === 6 ? "sixth" : n === 8 ? "eighth" : `${n}th`);
const frac = (a: number, b: number) => `${a}/${b}`;
const sayFrac = (a: number, b: number) => `${a} ${b === 2 && a > 1 ? "halves" : half(b) + (a === 1 ? "" : "s")}`;

/** The daily pages' rungs, in this path's shape. */
const firstGrade: PathSkill[] = MATH_SKILLS.map((k, i) => ({
  id: `m${i + 1}`,
  grade: i < 12 ? 1 : 2,
  title: k.title,
  goal: k.goal,
  make: (r) => {
    const f = k.make(r);
    const dots = f.hint.kind === "dots" ? { a: f.hint.a, b: f.hint.b, op: f.hint.op } : undefined;
    // The rung's own idea in a line or two, then its hint, then the answer.
    return num(f.display, f.say, f.answer, [...k.teach.slice(0, 1), f.hint.kind === "text" ? f.hint.text : "Count the dots.", `The answer is ${f.answer}.`], { dots });
  },
  example: (seed, avoid) => demoFor(i + 1, seed, avoid),
}));

const skill = (id: string, grade: number, title: string, goal: string, make: (r: R) => PathProblem): PathSkill => ({ id, grade, title, goal, make });
const table = (r: R, sides: number[]): { a: number; b: number } => { const a = pick(r, sides), b = int(r, 2, 9); return r() < 0.5 ? { a, b } : { a: b, b: a }; };
const times = ({ a, b }: { a: number; b: number }): PathProblem => {
  // Work from the smaller side, one group less, which is how facts are built up.
  const small = Math.min(a, b), big = Math.max(a, b);
  return num(`${a} ${X} ${b} =`, `${a} times ${b}`, a * b, [
    `This is ${small} groups of ${big}.`,
    `${small - 1} group${small === 2 ? "" : "s"} of ${big} is ${(small - 1) * big}. Add one more ${big}.`,
    `${(small - 1) * big} and ${big} is ${a * b}.`,
  ]);
};
const clockText = (h: number, m: number) => `${h}:${String(m).padStart(2, "0")}`;

const beyond: PathSkill[] = [
  // ── Second grade ──────────────────────────────────────────────────────────
  skill("m17", 2, "Skip counting", "I can count by 2s, 5s and 10s", (r) => {
    const by = pick(r, [2, 5, 10]), start = by * int(r, 1, 8);
    return num(`${start}, ${start + by}, ${start + 2 * by}, ${BOX}`, `${start}, ${start + by}, ${start + 2 * by}. What comes next?`, start + 3 * by, [
      `Look at the jump from ${start} to ${start + by}. It is ${by}.`, `Make the same jump from ${start + 2 * by}.`, `${start + 2 * by} and ${by} is ${start + 3 * by}.`]);
  }),
  skill("m18", 2, "Adding with a new ten", "I can add when the ones pass 10", (r) => {
    const o1 = int(r, 3, 9), o2 = int(r, 11 - o1, 9), t1 = int(r, 1, 5), t2 = int(r, 1, 8 - t1), a = t1 * 10 + o1, b = t2 * 10 + o2;
    return num(`${a} + ${b} =`, `${a} plus ${b}`, a + b, [`Add the ones: ${o1} and ${o2} is ${o1 + o2}.`, `That is 1 ten and ${o1 + o2 - 10} ones. Now add all the tens: ${t1}, ${t2} and 1 more.`, `${t1 + t2 + 1} tens and ${o1 + o2 - 10} ones is ${a + b}.`]);
  }),
  skill("m19", 2, "Taking away with a trade", "I can trade a ten to take away", (r) => {
    const o1 = int(r, 0, 7), o2 = int(r, o1 + 1, 9), t1 = int(r, 3, 9), t2 = int(r, 1, t1 - 2), a = t1 * 10 + o1, b = t2 * 10 + o2;
    return num(`${a} ${M} ${b} =`, `${a} take away ${b}`, a - b, [`${o1} ones is not enough to take away ${o2}. Trade 1 ten for 10 ones.`, `Now there are ${t1 - 1} tens and ${o1 + 10} ones. ${o1 + 10} take away ${o2} is ${o1 + 10 - o2}.`, `${t1 - 1} tens take away ${t2} tens is ${t1 - 1 - t2} tens. The answer is ${a - b}.`]);
  }),
  skill("m20", 2, "Hundreds, tens and ones", "I can build a big number", (r) => {
    const h = int(r, 1, 9), t = int(r, 0, 9), o = int(r, 0, 9), n = h * 100 + t * 10 + o;
    return num(`${h} hundreds, ${t} tens, ${o} ones`, `${h} hundreds, ${t} tens and ${o} ones. What number is it?`, n, [`${h} hundreds is ${h * 100}.`, `${t} tens is ${t * 10}. Put it with the ${h * 100}, then add the ${o}.`, `The number is ${n}.`]);
  }),
  skill("m21", 2, "Which is more?", "I can compare big numbers", (r) => {
    const a = int(r, 101, 989);
    const swap = Number(`${String(a)[0]}${String(a)[2]}${String(a)[1]}`);
    const b = swap !== a && r() < 0.6 ? swap : a + pick(r, [-10, 10, -1, 1, -100, 100].filter((d) => a + d >= 100 && a + d <= 999));
    const big = Math.max(a, b), place = String(a)[0] !== String(b)[0] ? "hundreds" : String(a)[1] !== String(b)[1] ? "tens" : "ones";
    return choose(r, "Which number is more?", `Which number is more, ${a} or ${b}?`, String(big), [String(Math.min(a, b))], [`Look at the hundreds first, then the tens, then the ones.`, `The first place they are different is the ${place}.`, `${big} has more ${place}, so it is more.`]);
  }),
  skill("m22", 2, "Adding hundreds", "I can add three-digit numbers", (r) => {
    const h1 = int(r, 1, 5), h2 = int(r, 1, 8 - h1), x = int(r, 11, 60), y = int(r, 11, 99 - x > 11 ? 99 - x : 12), a = h1 * 100 + x, b = h2 * 100 + y;
    return num(`${a} + ${b} =`, `${a} plus ${b}`, a + b, [`Add the hundreds: ${h1 * 100} and ${h2 * 100} is ${(h1 + h2) * 100}.`, `Then add the rest: ${x} and ${y} is ${x + y}.`, `${(h1 + h2) * 100} and ${x + y} is ${a + b}.`]);
  }),
  skill("m23", 2, "Taking away hundreds", "I can take away three-digit numbers", (r) => {
    const h1 = int(r, 3, 9), h2 = int(r, 1, h1 - 1), x = int(r, 40, 99), y = int(r, 11, x - 5), a = h1 * 100 + x, b = h2 * 100 + y;
    return num(`${a} ${M} ${b} =`, `${a} take away ${b}`, a - b, [`Take away the hundreds: ${h1 * 100} take away ${h2 * 100} is ${(h1 - h2) * 100}.`, `Then the rest: ${x} take away ${y} is ${x - y}.`, `${(h1 - h2) * 100} and ${x - y} is ${a - b}.`]);
  }),
  skill("m24", 2, "Counting coins", "I can count money", (r) => {
    const q = int(r, 0, 3), d = int(r, 0, 4), n = int(r, 0, 3), p = int(r, q + d + n === 0 ? 2 : 0, 4), total = q * 25 + d * 10 + n * 5 + p;
    const parts = ([[q, "quarter", 25], [d, "dime", 10], [n, "nickel", 5], [p, "penny", 1]] as [number, string, number][]).filter(([k]) => k > 0);
    const name = (k: number, w: string) => `${k} ${k === 1 ? w : w === "penny" ? "pennies" : `${w}s`}`;
    const text = parts.map(([k, w]) => name(k, w)).join(", ");
    return num(`${text}. How many cents?`, `${text}. How many cents?`, total, ["A quarter is 25. A dime is 10. A nickel is 5. A penny is 1.", parts.map(([k, w, v]) => `${name(k, w)}: ${k * v}`).join(". ") + ". Add them up.", `It is ${total} cents.`]);
  }),
  skill("m25", 2, "Telling time", "I can read a clock", (r) => {
    const h = int(r, 1, 12), m = 5 * int(r, 0, 11), wrongH = (h % 12) + 1;
    const mixed = clockText(m === 0 ? 12 : m / 5, (h % 12) * 5);     // the two hands read the wrong way round
    return choose(r, "What time is it?", "What time is it?", clockText(h, m), [clockText(wrongH, m), clockText(h, (m + 15) % 60), mixed], [
      m === 0 ? "The long hand points to 12, so it is exactly on the hour." : `The long hand shows minutes. Count by 5s from the 12 to the ${m / 5}.`,
      m === 0 ? "The short hand shows the hour." : `That is ${m} minutes. The short hand shows the hour. It has gone past the ${h}.`, `It is ${clockText(h, m)}.`], { clock: { h, m } });
  }),
  skill("m26", 2, "Equal groups", "I can count equal groups", (r) => {
    const g = int(r, 2, 5), e = int(r, 2, 6), thing = pick(r, THINGS);
    return num(`${g} bags. ${e} ${thing} in each. How many?`, `There are ${g} bags with ${e} ${thing} in each. How many ${thing} are there?`, g * e, [`Each bag has the same number: ${e}.`, `Count by ${e}, ${g} times. Start with ${e}, then ${e * 2}.`, `${Array.from({ length: g }, (_, i) => e * (i + 1)).join(", ")}. There are ${g * e}.`]);
  }),
  // ── Third grade ───────────────────────────────────────────────────────────
  skill("m27", 3, "Times 2, 5 and 10", "I can multiply by 2, 5 and 10", (r) => times(table(r, [2, 5, 10]))),
  skill("m28", 3, "Times 3 and 4", "I can multiply by 3 and 4", (r) => times(table(r, [3, 4]))),
  skill("m29", 3, "Times 6, 7, 8 and 9", "I can multiply by 6, 7, 8 and 9", (r) => times(table(r, [6, 7, 8, 9]))),
  skill("m30", 3, "Missing number: times", "I can find the missing number", (r) => {
    const a = int(r, 2, 9), b = int(r, 2, 9);
    return num(`${BOX} ${X} ${a} = ${a * b}`, `What times ${a} makes ${a * b}?`, b, [`Count by ${a} until you get to ${a * b}.`, `Keep track of how many jumps you make: ${a}, ${a * 2}, and so on.`, `It takes ${b} jumps, so the box is ${b}.`]);
  }),
  skill("m31", 3, "Dividing", "I can divide", (r) => {
    const a = int(r, 2, 9), b = int(r, 2, 9);
    return num(`${a * b} ${D} ${a} =`, `${a * b} divided by ${a}`, b, [`Dividing means sharing into equal groups.`, `Turn it around: ${a} times what makes ${a * b}?`, `${a} times ${b} is ${a * b}. So the answer is ${b}.`]);
  }),
  skill("m32", 3, "Naming fractions", "I can name a fraction", (r) => {
    const parts = pick(r, [2, 3, 4, 6, 8]), shaded = int(r, 1, parts - 1);
    return choose(r, "How much is colored in?", "How much of the bar is colored in?", frac(shaded, parts), [frac(parts - shaded, parts), frac(shaded, parts + 1), shaded > 1 ? frac(1, parts) : frac(parts, parts)], [`Count all the parts. That number goes on the bottom.`, `There are ${parts} parts. Now count the colored ones for the top.`, `${shaded} out of ${parts} is ${frac(shaded, parts)}.`], { bar: { parts, shaded } });
  }),
  skill("m33", 3, "Comparing fractions", "I can tell which fraction is more", (r) => {
    if (r() < 0.5) {
      const b = pick(r, [4, 6, 8]), x = int(r, 1, b - 2), y = int(r, x + 1, b - 1);
      return choose(r, "Which is more?", `Which is more, ${sayFrac(x, b)} or ${sayFrac(y, b)}?`, frac(y, b), [frac(x, b)], ["The bottom numbers match, so the pieces are the same size.", "Now just see who has more pieces. Look at the top numbers.", `${y} pieces is more than ${x}, so ${frac(y, b)} is more.`]);
    }
    const [small, big] = pick(r, [[2, 3], [2, 4], [3, 4], [3, 6], [4, 6], [4, 8], [6, 8], [2, 8]] as const);
    return choose(r, "Which is more?", `Which is more, ${sayFrac(1, small)} or ${sayFrac(1, big)}?`, frac(1, small), [frac(1, big)], ["Both have 1 piece. The bottom number says how many pieces the whole was cut into.", `Cutting into ${big} pieces makes smaller pieces than cutting into ${small}.`, `So ${frac(1, small)} is more.`]);
  }),
  skill("m34", 3, "Area", "I can find the area of a rectangle", (r) => {
    const w = int(r, 2, 9), h = int(r, 2, 9);
    return num(`${w} long and ${h} wide. What is the area?`, `A rectangle is ${w} long and ${h} wide. What is the area?`, w * h, ["Area is how many squares fit inside.", `There are ${h} rows with ${w} squares in each row.`, `${h} times ${w} is ${w * h}.`]);
  }),
  skill("m35", 3, "Rounding", "I can round a number", (r) => {
    const ten = r() < 0.6, unit = ten ? 10 : 100;
    let n = ten ? int(r, 11, 98) : int(r, 110, 890);
    if (n % unit === 0) n += ten ? 3 : 40;
    const low = Math.floor(n / unit) * unit, answer = Math.round(n / unit) * unit;
    return num(`Round ${n} to the nearest ${unit}`, `Round ${n} to the nearest ${unit === 10 ? "ten" : "hundred"}.`, answer, [`${n} is between ${low} and ${low + unit}.`, `Halfway is ${low + unit / 2}. At halfway or past it, go up. Before it, go down.`, `So ${n} rounds to ${answer}.`]);
  }),
  skill("m36", 3, "Two-step stories", "I can solve a two-step story", (r) => {
    const who = pick(r, NAMES), thing = pick(r, THINGS), g = int(r, 2, 5), e = int(r, 2, 6), more = r() < 0.5, c = int(r, 1, more ? 9 : g * e - 1), total = more ? g * e + c : g * e - c;
    const story = `${who} has ${g} boxes of ${e} ${thing} and ${more ? `finds ${c} more` : `gives away ${c}`}. How many now?`;
    return num(story, story, total, [`First find how many are in the boxes: ${g} times ${e}.`, `That is ${g * e}. Then ${more ? `add the ${c} more` : `take away the ${c}`}.`, `${g * e} ${more ? "plus" : "take away"} ${c} is ${total}.`]);
  }),
  // ── Fourth grade ──────────────────────────────────────────────────────────
  skill("m37", 4, "Multiplying a bigger number", "I can multiply a two-digit number", (r) => {
    const t = int(r, 1, 9), o = int(r, 1, 9), b = int(r, 2, 9), a = t * 10 + o;
    return num(`${a} ${X} ${b} =`, `${a} times ${b}`, a * b, [`Break ${a} into ${t * 10} and ${o}.`, `${t * 10} times ${b} is ${t * 10 * b}. ${o} times ${b} is ${o * b}. Add them.`, `${t * 10 * b} and ${o * b} is ${a * b}.`]);
  }),
  skill("m38", 4, "What is left over", "I can find what is left over", (r) => {
    const b = int(r, 3, 9), q = int(r, 2, 9), rem = int(r, 1, b - 1), a = b * q + rem;
    return num(`Share ${a} into groups of ${b}. How many are left over?`, `Share ${a} into groups of ${b}. How many are left over?`, rem, [`Find the biggest number in the ${b} times table that is not more than ${a}.`, `${b} times ${q} is ${b * q}. How far is that from ${a}?`, `${a} take away ${b * q} is ${rem}. So ${rem} ${rem === 1 ? "is" : "are"} left over.`]);
  }),
  skill("m39", 4, "Equal fractions", "I can make an equal fraction", (r) => {
    const [a, b] = pick(r, [[1, 2], [1, 3], [2, 3], [1, 4], [3, 4], [2, 5], [3, 5]] as const), k = int(r, 2, 5);
    return num(`${a}/${b} = ${BOX}/${b * k}`, `${sayFrac(a, b)} equals how many ${half(b * k)}s?`, a * k, [`The bottom went from ${b} to ${b * k}. What was it multiplied by?`, `It was multiplied by ${k}. Do the same thing to the top.`, `${a} times ${k} is ${a * k}. So ${a}/${b} is ${a * k}/${b * k}.`]);
  }),
  skill("m40", 4, "Adding fractions", "I can add fractions", (r) => {
    const b = pick(r, [5, 6, 8, 10]), x = int(r, 1, b - 2), y = int(r, 1, b - 1 - x);
    return choose(r, `${x}/${b} + ${y}/${b} =`, `${sayFrac(x, b)} plus ${sayFrac(y, b)}`, frac(x + y, b), [frac(x + y, b * 2), frac(x + y + 1, b), x === y ? frac(x, b) : frac(Math.abs(x - y), b)], ["The pieces are the same size, so the bottom number stays the same.", `Add only the tops: ${x} and ${y}.`, `${x} and ${y} is ${x + y}, so it is ${frac(x + y, b)}.`]);
  }),
  skill("m41", 4, "Two big numbers multiplied", "I can multiply two-digit numbers", (r) => {
    const a = int(r, 11, 49), t = int(r, 1, 4), o = int(r, 1, 9), b = t * 10 + o;
    return num(`${a} ${X} ${b} =`, `${a} times ${b}`, a * b, [`Break ${b} into ${t * 10} and ${o}.`, `${a} times ${t * 10} is ${a * t * 10}. ${a} times ${o} is ${a * o}. Add them.`, `${a * t * 10} and ${a * o} is ${a * b}.`]);
  }),
  skill("m42", 4, "Comparing decimals", "I can compare decimals", (r) => {
    const x = int(r, 1, 8), y = pick(r, [int(r, 1, 9), int(r, 11, 99)].filter((v) => v !== x * 10)), a = `0.${x}`, b = `0.${String(y).padStart(2, "0")}`;
    const more = x * 10 > y ? a : b;
    return choose(r, "Which is more?", `Which is more, ${a} or ${b}?`, more, [more === a ? b : a], [`Give them the same number of digits. ${a} is the same as ${a}0.`, `Now compare ${x * 10} hundredths with ${y} hundredths.`, `${Math.max(x * 10, y)} hundredths is more, so it is ${more}.`]);
  }),
  skill("m43", 4, "Which part first?", "I can do the steps in the right order", (r) => {
    const a = int(r, 2, 9), b = int(r, 2, 9), c = int(r, 1, 20), front = r() < 0.6;
    return num(front ? `${c} + ${a} ${X} ${b} =` : `${a} ${X} ${b} + ${c} =`, front ? `${c} plus ${a} times ${b}` : `${a} times ${b}, plus ${c}`, a * b + c, ["Multiply before you add, even when the adding comes first.", `${a} times ${b} is ${a * b}. Now add ${c}.`, `${a * b} and ${c} is ${a * b + c}.`]);
  }),
];

export const MATH_PATH: PathSkill[] = [...firstGrade, ...beyond];
export { rng };
