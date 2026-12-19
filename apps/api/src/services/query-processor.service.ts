import type { QueryContext, QueryResponse, ConfidenceLevel, LLMOutput } from '@sports-ai/shared';
import {
  calculateConfidence,
  checkGrounding,
  contextSources,
  type GroundingReport,
} from '@sports-ai/shared';
import { buildContextString } from '@sports-ai/prompts';
import type { SportsDataSource } from './data-source.js';
import { liveDataSource } from './live-data-source.js';
import { createFixtureDataSource } from './fixture-data-source.js';
import { config } from '../config/app.config.js';
import { queryLLM } from './llm.service.js';
import { gatherKeywordContext } from './retrieval/keyword.js';
import { gatherAgentContext } from './retrieval/agent.js';
import { createLLMClient, isModelConfigured } from './llm-client.js';

export interface QueryDeps {
  dataSource: SportsDataSource;
  /** Fetch the data for a question. Defaults to the keyword rules. */
  retrieve?: (query: string, ds: SportsDataSource) => Promise<QueryContext>;
  answer: (query: string, context: QueryContext) => Promise<LLMOutput>;
}

const defaultDeps: QueryDeps = {
  dataSource: config.dataSource === 'fixtures' ? createFixtureDataSource() : liveDataSource,
  // Agent mode needs a model; without one the keyword rules are used.
  retrieve:
    config.queryMode === 'agent' && isModelConfigured()
      ? async (q, ds) => (await gatherAgentContext(q, ds, createLLMClient())).context
      : gatherKeywordContext,
  answer: (q, c) => queryLLM(q, c),
};

/**
 * Gather context data based on query
 */
export async function gatherContext(
  query: string,
  ds: SportsDataSource = liveDataSource
): Promise<QueryContext> {
  return gatherKeywordContext(query, ds);
}

export interface ProcessedQuery extends QueryResponse {
  context: QueryContext;
  grounding?: GroundingReport;
}

const CONFIDENCE_ORDER: Record<ConfidenceLevel, number> = { high: 3, medium: 2, low: 1 };
const lower = (a: ConfidenceLevel, b: ConfidenceLevel) =>
  CONFIDENCE_ORDER[a] <= CONFIDENCE_ORDER[b] ? a : b;

/**
 * Process a user query: fetch data, answer from it, then check the answer
 * against the data.
 */
export async function processQuery(
  query: string,
  deps: QueryDeps = defaultDeps
): Promise<ProcessedQuery> {
  const retrieve = deps.retrieve ?? gatherKeywordContext;
  const context = await retrieve(query, deps.dataSource);

  const hasData =
    context.articles.length > 0 ||
    context.matches.length > 0 ||
    context.teams.length > 0 ||
    context.players.length > 0;

  if (!hasData) {
    return {
      answer:
        "I don't have any data that covers this question. Try asking about a specific team, player, or match.",
      sources: [],
      confidence: 'low',
      context,
    };
  }

  const output = await deps.answer(query, context);
  const notes = [...(output.notes ?? [])];
  let confidence = lower(output.confidence, calculateConfidence(context.articles, context.matches));
  let sources = output.sources.length > 0 ? output.sources : contextSources(context);
  let grounding: GroundingReport | undefined;

  if (output.mode === 'model') {
    grounding = checkGrounding(output.answer, sources, context, buildContextString(context), query);
    if (grounding.unsupportedNumbers.length > 0) {
      confidence = 'low';
      notes.push(
        `This answer contains numbers that are not in the fetched data: ${grounding.unsupportedNumbers.join(', ')}. Treat them as unverified.`
      );
    }
    if (grounding.unknownSources.length > 0) {
      // Show only sources that actually supplied data.
      sources = sources.filter((s) => !grounding!.unknownSources.includes(s));
      if (sources.length === 0) sources = contextSources(context);
    }
  }

  return {
    answer: output.answer,
    sources,
    confidence,
    mode: output.mode,
    ...(notes.length > 0 ? { notes } : {}),
    context,
    grounding,
  };
}
