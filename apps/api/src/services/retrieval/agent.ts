import type { Article, Match, Player, QueryContext, Team } from '@sports-ai/shared';
import { createEmptyContext } from '@sports-ai/prompts';
import type { SportsDataSource } from '../data-source.js';
import type { ChatMessage, LLMClient, ToolCall, ToolDefinition } from '../llm-client.js';
import { gatherKeywordContext } from './keyword.js';

export const AGENT_SYSTEM_PROMPT = `You fetch data so that another step can answer a sports question.
Call the tools to fetch what the question needs. Names in questions are often partial ("Kestrel Bay", "Ostervik"): pass them as written.
Fetch only what is relevant. If a search finds nothing, try a shorter form of the name once.
When you have what you need, or no tool can help, reply with the single word DONE. Never answer the question yourself.`;

const str = (description: string) => ({ type: 'string', description });
const tool = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []): ToolDefinition => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } },
});

export const AGENT_TOOLS: ToolDefinition[] = [
  tool('search_teams', 'Find football teams by name. Returns stadium, league, founding year and description.', { name: str('Team name or part of it') }, ['name']),
  tool('team_results', 'The last five finished matches of a team, with scores.', { team: str('Team name or part of it') }, ['team']),
  tool('team_fixtures', 'The next five scheduled matches of a team.', { team: str('Team name or part of it') }, ['team']),
  tool('search_players', 'Find players by name. Returns position, team, nationality and birth date.', { name: str('Player name or part of it') }, ['name']),
  tool('search_news', 'Search recent news articles by keywords, such as names and topics.', { keywords: str('Space separated keywords') }, ['keywords']),
  tool('latest_news', 'The ten most recent news articles.'),
  tool('cricket_matches', 'Current cricket matches. Pass a team to filter, or nothing for all.', { team: str('Optional team or country') }),
];

export interface AgentStep {
  tool: string;
  args: Record<string, unknown>;
  found: number;
}

export interface AgentResult {
  context: QueryContext;
  steps: AgentStep[];
  /** Set when the tool loop failed and the keyword rules were used instead. */
  fallback?: string;
}

type Record_ = Team | Player | Match | Article;
const keyOf = (r: Record_) => ('id' in r && r.id ? r.id : 'url' in r ? r.url : JSON.stringify(r));
const addAll = <T extends Record_>(list: T[], items: T[]) => {
  for (const item of items) if (!list.some((x) => keyOf(x) === keyOf(item))) list.push(item);
};

/** Short summaries the model reads back; the full records go into the context. */
const summarize = {
  team: (t: Team) => `${t.name} (${t.league ?? 'unknown league'})`,
  match: (m: Match) => `${m.date} ${m.homeTeam} ${m.homeScore ?? '?'}-${m.awayScore ?? '?'} ${m.awayTeam} (${m.status})`,
  player: (p: Player) => `${p.name}, ${p.position ?? 'unknown position'}, ${p.team ?? 'unknown team'}`,
  article: (a: Article) => `${a.title} (${a.source})`,
};

async function runTool(call: ToolCall, ds: SportsDataSource, context: QueryContext): Promise<{ text: string; found: number; args: Record<string, unknown> }> {
  let args: Record<string, unknown> = {};
  try {
    args = JSON.parse(call.function.arguments || '{}');
  } catch {
    return { text: 'Error: arguments were not valid JSON.', found: 0, args };
  }
  const arg = (k: string) => (typeof args[k] === 'string' ? (args[k] as string).trim() : '');

  const teamMatches = async (name: string, next: boolean) => {
    const [team] = await ds.searchTeams(name);
    if (!team) return { text: `No team found for "${name}".`, found: 0 };
    addAll(context.teams, [team]);
    const matches = next ? await ds.getTeamNextEvents(team.id) : await ds.getTeamLastEvents(team.id);
    addAll(context.matches, matches);
    return { text: matches.length ? matches.map(summarize.match).join('\n') : `No ${next ? 'fixtures' : 'results'} for ${team.name}.`, found: matches.length };
  };

  switch (call.function.name) {
    case 'search_teams': {
      const teams = (await ds.searchTeams(arg('name'))).slice(0, 3);
      addAll(context.teams, teams);
      return { text: teams.map(summarize.team).join('\n') || 'No teams found.', found: teams.length, args };
    }
    case 'team_results':
      return { ...(await teamMatches(arg('team'), false)), args };
    case 'team_fixtures':
      return { ...(await teamMatches(arg('team'), true)), args };
    case 'search_players': {
      const players = (await ds.searchPlayers(arg('name'))).slice(0, 3);
      addAll(context.players, players);
      return { text: players.map(summarize.player).join('\n') || 'No players found.', found: players.length, args };
    }
    case 'search_news': {
      const articles = (await ds.searchNews(arg('keywords'))).slice(0, 5);
      addAll(context.articles, articles);
      return { text: articles.map(summarize.article).join('\n') || 'No articles found.', found: articles.length, args };
    }
    case 'latest_news': {
      const articles = await ds.getLatestNews(10);
      addAll(context.articles, articles);
      return { text: articles.map(summarize.article).join('\n') || 'No articles found.', found: articles.length, args };
    }
    case 'cricket_matches': {
      const team = arg('team');
      const matches = team ? await ds.searchCricketMatches(team) : await ds.getLiveCricketMatches();
      addAll(context.matches, matches);
      return { text: matches.map(summarize.match).join('\n') || 'No cricket matches found.', found: matches.length, args };
    }
    default:
      return { text: `Unknown tool ${call.function.name}.`, found: 0, args };
  }
}

/**
 * Let the model choose which data to fetch, through tool calls, for up to
 * maxSteps rounds. If the provider or model cannot do tool calls, fall back
 * to the keyword rules so the question still gets data.
 */
export async function gatherAgentContext(
  query: string,
  ds: SportsDataSource,
  client: LLMClient,
  maxSteps = 4
): Promise<AgentResult> {
  const context = createEmptyContext();
  const steps: AgentStep[] = [];
  const messages: ChatMessage[] = [
    { role: 'system', content: AGENT_SYSTEM_PROMPT },
    { role: 'user', content: query },
  ];

  try {
    for (let round = 0; round < maxSteps; round++) {
      const reply = await client.chat(messages, { tools: AGENT_TOOLS, temperature: 0 });
      if (reply.toolCalls.length === 0) break;

      messages.push({ role: 'assistant', content: reply.content || null, tool_calls: reply.toolCalls });
      for (const call of reply.toolCalls) {
        const result = await runTool(call, ds, context);
        steps.push({ tool: call.function.name, args: result.args, found: result.found });
        messages.push({ role: 'tool', tool_call_id: call.id, content: result.text });
      }
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error('Agent retrieval failed, using keyword rules:', reason);
    return { context: await gatherKeywordContext(query, ds), steps, fallback: reason };
  }

  context.lastUpdated = new Date().toISOString();
  return { context, steps };
}
