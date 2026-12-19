import { describe, expect, it } from 'vitest';
import { checkGrounding, contextSources, numbersIn } from '../src/grounding.js';
import type { QueryContext } from '../src/types.js';

const context: QueryContext = {
  articles: [{ title: 'Stadium to grow', description: 'Capacity rises to 18,000 by 2028.', source: 'Northland Herald', url: '', publishedAt: '2026-12-03' }],
  matches: [{ id: 'm1', homeTeam: 'A', awayTeam: 'B', homeScore: 2, awayScore: 1, date: '2026-12-06', status: 'finished', league: 'L', source: 'TheSportsDB' }],
  teams: [],
  players: [],
  standings: [],
  lastUpdated: '',
};
const data = 'A 2 - 1 B (L, finished, 2026-12-06). Capacity rises to 18,000 by 2028.';

describe('numbersIn', () => {
  it('normalises thousands separators and splits dates', () => {
    expect(numbersIn('18,000 on 2026-12-20')).toEqual(new Set(['18000', '18', '0', '2026', '12', '20']));
  });
});

describe('checkGrounding', () => {
  it('accepts an answer whose numbers all come from the data', () => {
    const r = checkGrounding('A beat B 2-1 on 6 December. Capacity will be 18000.', ['TheSportsDB'], context, data);
    expect(r).toEqual({ unsupportedNumbers: [], unknownSources: [], grounded: true });
  });

  it('flags an invented score', () => {
    const r = checkGrounding('A won 3-1.', [], context, data);
    expect(r.unsupportedNumbers).toEqual(['3']);
    expect(r.grounded).toBe(false);
  });

  it('reports a decimal once, not its parts', () => {
    const r = checkGrounding('The fee was 4.5 million.', [], context, data);
    expect(r.unsupportedNumbers).toEqual(['4.5']);
  });

  it('ignores list numbering and numbers from the question', () => {
    const r = checkGrounding('1. A beat B\n2. Over the last 5 games', [], context, data, 'last 5 games');
    expect(r.unsupportedNumbers).toEqual([]);
  });

  it('flags sources that supplied nothing', () => {
    const r = checkGrounding('A beat B 2-1.', ['BBC Sport', 'Northland Herald article'], context, data);
    expect(r.unknownSources).toEqual(['BBC Sport']);
  });
});

describe('contextSources', () => {
  it('lists each source once', () => {
    expect(contextSources(context)).toEqual(['Northland Herald', 'TheSportsDB']);
  });
});
