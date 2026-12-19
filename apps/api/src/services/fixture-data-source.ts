import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Article, Match, Player, Team } from '@sports-ai/shared';
import { filterArticles, type SportsDataSource } from './data-source.js';
import { filterCricketMatches } from './cricket.service.js';

export interface FixtureArticle extends Article {
  id: string;
}

export interface Fixtures {
  teams: Team[];
  matches: Match[];
  players: Player[];
  articles: FixtureArticle[];
  cricketMatches: Match[];
}

export const DEFAULT_FIXTURES_PATH = fileURLToPath(
  new URL('../../fixtures/sports.json', import.meta.url)
);

export const FIXTURE_SOURCE = 'Fixture data';

export function loadFixtures(path: string = DEFAULT_FIXTURES_PATH): Fixtures {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Fixtures;
  const tag = <T extends { source?: string }>(items: T[]) =>
    items.map((i) => ({ ...i, source: i.source ?? FIXTURE_SOURCE }));
  return {
    teams: tag(raw.teams),
    matches: tag(raw.matches),
    players: tag(raw.players),
    articles: raw.articles,
    cricketMatches: tag(raw.cricketMatches),
  };
}

const includes = (text: string | undefined, query: string) =>
  query.trim().length > 0 && (text ?? '').toLowerCase().includes(query.trim().toLowerCase());

const byDateDesc = (a: { date: string }, b: { date: string }) => b.date.localeCompare(a.date);
const byDateAsc = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);

/**
 * Answers every lookup from a fixed dataset. Searches behave like the live
 * APIs: a team or player search matches names that contain the search text.
 */
export function createFixtureDataSource(fixtures: Fixtures = loadFixtures()): SportsDataSource {
  const teamName = (id: string) => fixtures.teams.find((t) => t.id === id)?.name;
  const playsIn = (id: string) => (m: Match) => {
    const name = teamName(id);
    return name !== undefined && (m.homeTeam === name || m.awayTeam === name);
  };

  return {
    async searchTeams(name) {
      return fixtures.teams.filter((t) => includes(t.name, name));
    },
    async searchPlayers(name) {
      return fixtures.players.filter((p) => includes(p.name, name));
    },
    async getTeamLastEvents(teamId) {
      return fixtures.matches
        .filter((m) => m.status === 'finished' && playsIn(teamId)(m))
        .sort(byDateDesc)
        .slice(0, 5);
    },
    async getTeamNextEvents(teamId) {
      return fixtures.matches
        .filter((m) => m.status === 'scheduled' && playsIn(teamId)(m))
        .sort(byDateAsc)
        .slice(0, 5);
    },
    async searchNews(keyword) {
      return filterArticles(fixtures.articles, keyword);
    },
    async getLatestNews(limit = 20) {
      return [...fixtures.articles]
        .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
        .slice(0, limit);
    },
    async searchCricketMatches(team) {
      return filterCricketMatches(fixtures.cricketMatches, team);
    },
    async getLiveCricketMatches() {
      return fixtures.cricketMatches;
    },
  };
}
