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

/**
 * Keep articles whose title or description contains any of the words, most
 * matching words first. Words shorter than three letters are ignored.
 */
export function filterArticles<T extends Article>(articles: T[], keywords: string): T[] {
  const words = [
    ...new Set(
      keywords
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter((w) => w.length > 2)
    ),
  ];
  if (words.length === 0) return [];

  return articles
    .map((article) => {
      const text = `${article.title} ${article.description}`.toLowerCase();
      return { article, hits: words.filter((w) => text.includes(w)).length };
    })
    .filter((s) => s.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .map((s) => s.article);
}
