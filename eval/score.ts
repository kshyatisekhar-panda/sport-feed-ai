import type { QueryContext } from '@sports-ai/shared';

export interface EvalQuestion {
  id: string;
  category: string;
  question: string;
  /** Record ids that must all be fetched. */
  context?: string[];
  /** Record ids of which at least one must be fetched. */
  contextAny?: string[];
  /** Each group must match: at least one string of every group appears in the answer. */
  answer?: string[][];
  /** The data cannot answer this; the right answer says so. */
  refuse?: boolean;
}

/** Ids of every record that ended up in the context. */
export function contextIds(context: QueryContext): Set<string> {
  const ids = new Set<string>();
  for (const list of [context.teams, context.players, context.matches, context.articles]) {
    for (const item of list as Array<{ id?: string }>) {
      if (item.id) ids.add(item.id);
    }
  }
  return ids;
}

/** Did retrieval fetch what the question needs? null when it needs nothing. */
export function retrievalHit(q: EvalQuestion, ids: Set<string>): boolean | null {
  const all = q.context ?? [];
  const any = q.contextAny ?? [];
  if (all.length === 0 && any.length === 0) return null;
  return all.every((id) => ids.has(id)) && (any.length === 0 || any.some((id) => ids.has(id)));
}

const REFUSAL =
  /\b(don'?t|do not|doesn'?t|does not|didn'?t|did not|cannot|can'?t|isn'?t|is not|aren'?t|are not)\b[^.]{0,60}\b(have|cover|include|contain|mention|provide|know|find|available|say|tell|specif|disclos|predict)|\bno (information|data|details|mention|record)|\bnot (available|mentioned|included|provided|disclosed|specified|stated|known)|\bunable to\b|\bnot possible to\b/i;

export function isRefusal(answer: string): boolean {
  return REFUSAL.test(answer);
}

/** Does the answer contain one string from every expected group? */
export function answerMatches(answer: string, groups: string[][]): boolean {
  const a = answer.toLowerCase();
  return groups.every((group) => group.some((s) => a.includes(s.toLowerCase())));
}

/** Correct answer: says so when the data cannot answer, otherwise names the expected facts. */
export function answerCorrect(q: EvalQuestion, answer: string): boolean {
  if (q.refuse) return isRefusal(answer);
  return answerMatches(answer, q.answer ?? []);
}
