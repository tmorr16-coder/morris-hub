/** From October the year worth planning is the next one. */
export const planYear = (today: string) => Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) >= 10 ? 1 : 0);
export interface YearPlan { year: number; proud: string; stop: string; focus: string[]; done: boolean }
