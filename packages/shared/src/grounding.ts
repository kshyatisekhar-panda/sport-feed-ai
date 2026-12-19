import type { QueryContext } from './types.js';

export interface GroundingReport {
  /** Numbers in the answer that appear nowhere in the fetched data or the question. */
  unsupportedNumbers: string[];
  /** Cited sources that did not supply any of the fetched data. */
  unknownSources: string[];
  grounded: boolean;
}

const NUMBER = /\d+(?:[.,]\d+)*/g;
const normalize = (n: string) => n.replace(/,(?=\d{3}\b)/g, '').replace(/^0+(?=\d)/, '');

/** Every number in a text, normalised ("18,000" becomes "18000"). */
export function numbersIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.match(NUMBER) ?? []) {
    out.add(normalize(raw));
    // A date or time like 2026-12-20 or 15:00 also supplies its parts.
    for (const part of raw.split(/[.,]/)) out.add(normalize(part));
  }
  return out;
}

/** Source names that supplied data to this context. */
export function contextSources(context: QueryContext): string[] {
  const names = [
    ...context.articles.map((a) => a.source),
    ...context.matches.map((m) => m.source),
    ...context.teams.map((t) => t.source),
    ...context.players.map((p) => p.source),
  ].filter((s): s is string => Boolean(s));
  return [...new Set(names)];
}

/**
 * Checks an answer against the data it was written from. It cannot judge
 * meaning, but a number that is not in the data, such as an invented score
 * or fee, is a clear sign the model went beyond its sources.
 */
export function checkGrounding(
  answer: string,
  sources: string[],
  context: QueryContext,
  dataText: string,
  query = ''
): GroundingReport {
  // A date supplies its year and day. The month number is left out because
  // answers name months in words, and "12" from every December date would
  // otherwise excuse any invented 12.
  const data = dataText.replace(/\b(\d{4})-\d{2}-(\d{2})/g, '$1 $2');
  const allowed = numbersIn(`${data}\n${query}`);
  // Ignore list numbering at the start of a line ("1. ...").
  const body = answer.replace(/^\s*\d+[.)]\s/gm, '');
  const unsupportedNumbers = dedupeParts(
    [...numbersIn(body)].filter((n) => !allowed.has(n)),
    body
  );

  const known = contextSources(context).map((s) => s.toLowerCase());
  const unknownSources = sources.filter((s) => {
    const c = s.toLowerCase();
    return !known.some((k) => c.includes(k) || k.includes(c));
  });

  return {
    unsupportedNumbers,
    unknownSources,
    grounded: unsupportedNumbers.length === 0 && unknownSources.length === 0,
  };
}

/** Report "18.5" once rather than "18.5", "18" and "5". */
function dedupeParts(numbers: string[], body: string): string[] {
  const whole = new Set((body.match(NUMBER) ?? []).map(normalize));
  return numbers.filter((n) => whole.has(n) || !numbers.some((m) => m !== n && whole.has(m) && m.split(/[.,]/).includes(n)));
}
