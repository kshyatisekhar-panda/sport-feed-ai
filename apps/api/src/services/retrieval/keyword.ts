import type { Match, Player, QueryContext, Team } from '@sports-ai/shared';
import { createEmptyContext } from '@sports-ai/prompts';
import type { SportsDataSource } from '../data-source.js';

export type Intent = 'news' | 'team' | 'player' | 'match' | 'fixtures' | 'cricket' | 'general';

/** Words that never belong to a team or player name. */
const STOP_WORDS = new Set([
  'a', 'about', 'after', 'against', 'all', 'an', 'and', 'any', 'are', 'at', 'be', 'between',
  'biography', 'by', 'can', 'club', 'coach', 'cricket', 'current', 'day', 'did', 'do', 'does',
  'final', 'find', 'fixture', 'fixtures', 'for', 'founded', 'from', 'game', 'games', 'get',
  'give', 'goals', 'had', 'has', 'have', 'he', 'headline', 'headlines', 'her', 'his', 'how',
  'in', 'info', 'injured', 'injury', 'is', 'it', 'last', 'latest', 'league', 'list', 'lost',
  'manager', 'many', 'match', 'matches', 'me', 'much', 'new', 'news', 'next', 'of', 'on',
  'or', 'pay', 'paid', 'play', 'played', 'player', 'players', 'playing', 'plays', 'please',
  'position', 'previous', 'profile', 'recent', 'result', 'results', 'say', 'said', 'schedule',
  'score', 'scored', 'scores', 'season', 'show', 'signed', 'signing', 'squad', 'stadium',
  'stats', 'tell', 'that', 'the', 'their', 'them', 'they', 'this', 'to', 'today', 'team',
  'transfer', 'transfers', 'up', 'upcoming', 'update', 'updates', 'versus', 'vs', 'was',
  'weekend', 'were', 'what', 'when', 'where', 'which', 'who', 'whom', 'why', 'will', 'win',
  'with', 'won', 'yesterday', 'you',
]);

/** Cricket nations and their usual abbreviations, matched as whole words only. */
const CRICKET_NATIONS = [
  'india', 'ind', 'australia', 'aus', 'england', 'eng', 'south africa', 'rsa', 'pakistan',
  'pak', 'new zealand', 'nz', 'west indies', 'windies', 'bangladesh', 'sri lanka',
  'afghanistan', 'afg', 'ireland', 'zimbabwe', 'zim',
];
const CRICKET_TERMS = ['cricket', 'ipl', 'odi', 'odis', 't20', 't20i', 'test match', 'innings', 'wicket', 'wickets', 'bcci', 'icc'];

/** Lower case words, with possessive 's removed. */
export function tokenize(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

const hasPhrase = (words: string[], phrase: string) => {
  const parts = phrase.split(' ');
  return words.some((_, i) => parts.every((p, j) => words[i + j] === p));
};
const hasAny = (words: string[], list: string[]) => list.some((p) => hasPhrase(words, p));

/** Content words, without stop words, for news search. */
export function extractKeywords(query: string): string[] {
  return [...new Set(tokenize(query).filter((w) => w.length > 2 && !STOP_WORDS.has(w)))];
}

/**
 * Possible names in the query: runs of words between stop words, and every
 * shorter phrase inside them, longest first. "Did Kestrel Bay win" gives
 * "kestrel bay", "kestrel", "bay".
 */
export function nameCandidates(query: string, max = 8): string[] {
  const runs: string[][] = [[]];
  for (const w of tokenize(query)) {
    if (STOP_WORDS.has(w)) runs.push([]);
    else runs[runs.length - 1].push(w);
  }
  const out: string[] = [];
  for (const run of runs.filter((r) => r.length > 0)) {
    for (let len = run.length; len >= 1; len--) {
      for (let i = 0; i + len <= run.length; i++) {
        const phrase = run.slice(i, i + len).join(' ');
        if (phrase.length >= 3 && !out.includes(phrase)) out.push(phrase);
      }
    }
  }
  return out.sort((a, b) => b.split(' ').length - a.split(' ').length).slice(0, max);
}

export function detectIntent(query: string): Intent {
  const w = tokenize(query);

  if (hasAny(w, CRICKET_TERMS)) return 'cricket';
  if (hasAny(w, CRICKET_NATIONS) && hasAny(w, ['score', 'scores', 'vs', 'versus', 'match'])) {
    return 'cricket';
  }
  if (hasAny(w, ['next', 'upcoming', 'fixture', 'fixtures', 'schedule'])) return 'fixtures';
  if (hasAny(w, ['news', 'headline', 'headlines', 'update', 'updates', 'injured', 'injury', 'transfer', 'transfers', 'coach', 'manager', 'signed', 'signing'])) {
    return 'news';
  }
  if (hasAny(w, ['score', 'scores', 'result', 'results', 'match', 'matches', 'game', 'games', 'vs', 'versus', 'last', 'recent', 'won', 'win', 'lost', 'beat', 'draw'])) {
    return 'match';
  }
  if (hasAny(w, ['player', 'position', 'profile', 'biography', 'stats', 'who is'])) return 'player';
  if (hasAny(w, ['team', 'club', 'squad', 'stadium', 'founded', 'league'])) return 'team';
  if (hasAny(w, ['latest'])) return 'news';
  return 'general';
}

/** The longest name candidates that find teams and players, up to two teams. */
async function resolveNames(candidates: string[], ds: SportsDataSource) {
  const teams: Team[] = [];
  const players: Player[] = [];
  const used: string[] = [];

  for (const name of candidates) {
    // Skip phrases inside a name already found ("bay" after "kestrel bay").
    if (used.some((u) => u.includes(name))) continue;
    const [t, p] = await Promise.all([
      teams.length < 2 ? ds.searchTeams(name) : Promise.resolve([]),
      players.length === 0 ? ds.searchPlayers(name) : Promise.resolve([]),
    ]);
    const newTeams = t.filter((x) => !teams.some((y) => y.id === x.id));
    if (newTeams.length > 0) {
      teams.push(newTeams[0]);
      used.push(name);
    }
    if (p.length > 0 && players.length === 0) {
      players.push(...p.slice(0, 3));
      used.push(name);
    }
    if (teams.length >= 2 && players.length > 0) break;
  }
  return { teams, players };
}

const dedupe = (matches: Match[]) =>
  matches.filter((m, i) => matches.findIndex((x) => x.id === m.id) === i);

/**
 * Fetch the data a question needs with keyword rules: find named teams and
 * players first, then add their matches, fixtures and related news.
 */
export async function gatherKeywordContext(
  query: string,
  ds: SportsDataSource
): Promise<QueryContext> {
  const context = createEmptyContext();
  const intent = detectIntent(query);
  const keywords = extractKeywords(query);
  const candidates = nameCandidates(query);

  try {
    if (intent === 'cricket') {
      const words = tokenize(query);
      const found = await Promise.all(candidates.map((c) => ds.searchCricketMatches(c)));
      context.matches = dedupe(found.flat());
      // Show all current matches only when the question names no team.
      if (context.matches.length === 0 && !hasAny(words, CRICKET_NATIONS)) {
        context.matches = await ds.getLiveCricketMatches();
      }
      context.articles = (await ds.searchNews([...keywords, 'cricket'].join(' '))).slice(0, 5);
    } else {
      const { teams, players } = await resolveNames(candidates, ds);
      context.teams = teams;
      context.players = players;

      const wantsResults = intent === 'match' || intent === 'general' || intent === 'team';
      const wantsFixtures = intent === 'fixtures' || intent === 'general' || intent === 'team';
      const matchLists = await Promise.all(
        teams.flatMap((t) => [
          wantsResults ? ds.getTeamLastEvents(t.id) : Promise.resolve([]),
          wantsFixtures ? ds.getTeamNextEvents(t.id) : Promise.resolve([]),
        ])
      );
      context.matches = dedupe(matchLists.flat());

      const named = teams.length > 0 || players.length > 0;
      if (intent === 'news' && !named && keywords.length === 0) {
        context.articles = await ds.getLatestNews(10);
      } else if (keywords.length > 0) {
        context.articles = (await ds.searchNews(keywords.join(' '))).slice(0, 5);
      }
      if (intent === 'news' && context.articles.length === 0 && !named) {
        context.articles = await ds.getLatestNews(10);
      }
    }
  } catch (error) {
    console.error('Error gathering context:', error);
  }

  context.lastUpdated = new Date().toISOString();
  return context;
}
