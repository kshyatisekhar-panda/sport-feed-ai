import { describe, expect, it } from 'vitest';
import {
  detectIntent,
  extractKeywords,
  gatherKeywordContext,
  nameCandidates,
  tokenize,
} from '../src/services/retrieval/keyword.js';
import { createFixtureDataSource } from '../src/services/fixture-data-source.js';
import { filterArticles } from '../src/services/data-source.js';

const ds = createFixtureDataSource();
const ids = (items: Array<{ id?: string }>) => items.map((i) => i.id);

describe('tokenize', () => {
  it('drops possessives and punctuation', () => {
    expect(tokenize("Kestrel Bay's last game?")).toEqual(['kestrel', 'bay', 'last', 'game']);
  });
});

describe('detectIntent', () => {
  it('does not read cricket abbreviations inside other words', () => {
    // "find" contains "ind" and "win" contains "wi"; both used to route to cricket.
    expect(detectIntent("Find the score from Kestrel Bay's last game")).toBe('match');
    expect(detectIntent('Did Marlow Athletic win at the weekend?')).toBe('match');
  });

  it('detects cricket from terms and from nations with a score word', () => {
    expect(detectIntent('Who won the T20 final?')).toBe('cricket');
    expect(detectIntent('India vs Australia score')).toBe('cricket');
  });

  it('detects fixtures, news and team questions', () => {
    expect(detectIntent('When do Ostervik United play next?')).toBe('fixtures');
    expect(detectIntent('Is Jonah Achterberg injured?')).toBe('news');
    expect(detectIntent('What stadium does Halverton City play at?')).toBe('team');
  });
});

describe('nameCandidates', () => {
  it('returns phrases between stop words, longest first', () => {
    expect(nameCandidates('Did Kestrel Bay win at the weekend?')).toEqual(['kestrel bay', 'kestrel', 'bay']);
  });

  it('keeps separate names apart', () => {
    const c = nameCandidates('Pinecrest Rangers vs Ostervik United score');
    expect(c.slice(0, 2)).toEqual(['pinecrest rangers', 'ostervik united']);
  });
});

describe('extractKeywords', () => {
  it('keeps content words only', () => {
    expect(extractKeywords('Who is the new Pinecrest Rangers coach?')).toEqual(['pinecrest', 'rangers']);
  });
});

describe('filterArticles', () => {
  const a = (title: string) => ({ title, description: '', source: 'X', url: '', publishedAt: '' });

  it('ranks articles by how many words they contain', () => {
    const out = filterArticles([a('Rangers sign striker'), a('Pinecrest Rangers new coach'), a('Weather')], 'pinecrest rangers coach');
    expect(out.map((x) => x.title)).toEqual(['Pinecrest Rangers new coach', 'Rangers sign striker']);
  });

  it('returns nothing for short or empty keywords', () => {
    expect(filterArticles([a('Anything')], 'a an')).toEqual([]);
  });
});

describe('gatherKeywordContext', () => {
  it('finds a team from a partial name and fetches its last matches', async () => {
    const ctx = await gatherKeywordContext('How did Kestrel Bay do in their last match?', ds);
    expect(ids(ctx.teams)).toEqual(['t101']);
    expect(ids(ctx.matches)).toContain('m201');
  });

  it('fetches upcoming fixtures for a fixtures question', async () => {
    const ctx = await gatherKeywordContext('When do Ostervik United play next?', ds);
    expect(ids(ctx.matches)).toEqual(['m301']);
  });

  it('fetches both teams for a head to head question', async () => {
    const ctx = await gatherKeywordContext('Who won between Marlow Athletic and Kestrel Bay?', ds);
    expect(ids(ctx.teams).sort()).toEqual(['t101', 't103']);
    expect(ids(ctx.matches)).toContain('m202');
  });

  it('finds a player and the news about them', async () => {
    const ctx = await gatherKeywordContext('Is Jonah Achterberg injured?', ds);
    expect(ids(ctx.players)).toEqual(['p402']);
    expect(ids(ctx.articles)).toContain('a502');
  });

  it('does not fall back to unrelated cricket matches when a named nation has none', async () => {
    const ctx = await gatherKeywordContext('What was the score in India vs Australia?', ds);
    expect(ctx.matches).toEqual([]);
  });

  it('returns nothing for a team that is not in the data', async () => {
    const ctx = await gatherKeywordContext("What was Arsenal's last result?", ds);
    expect([...ctx.teams, ...ctx.matches, ...ctx.players, ...ctx.articles]).toEqual([]);
  });
});
