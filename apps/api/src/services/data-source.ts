import type { Article, Match, Player, Team } from '@sports-ai/shared';

/**
 * Everything the query processor can fetch. The live implementation calls the
 * real APIs; the fixture implementation answers from a fixed dataset so tests
 * and the eval give the same result on every run.
 */
export interface SportsDataSource {
  searchTeams(name: string): Promise<Team[]>;
  searchPlayers(name: string): Promise<Player[]>;
  getTeamLastEvents(teamId: string): Promise<Match[]>;
  getTeamNextEvents(teamId: string): Promise<Match[]>;
  searchNews(keyword: string): Promise<Article[]>;
  getLatestNews(limit?: number): Promise<Article[]>;
  searchCricketMatches(team: string): Promise<Match[]>;
  getLiveCricketMatches(): Promise<Match[]>;
}
