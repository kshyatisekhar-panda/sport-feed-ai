import type { SportsDataSource } from './data-source.js';
import {
  searchTeams,
  searchPlayers,
  getTeamLastEvents,
  getTeamNextEvents,
} from './sports-db.service.js';
import { searchNews, getLatestNews } from './rss-feed.service.js';
import { getLiveCricketMatches, searchCricketMatches } from './cricket.service.js';

/** The real APIs: TheSportsDB, the RSS feeds and CricAPI. */
export const liveDataSource: SportsDataSource = {
  searchTeams,
  searchPlayers,
  getTeamLastEvents,
  getTeamNextEvents,
  searchNews,
  getLatestNews,
  searchCricketMatches,
  getLiveCricketMatches,
};
