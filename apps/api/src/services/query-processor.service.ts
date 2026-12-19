import type { QueryContext, QueryResponse, ConfidenceLevel, LLMOutput } from '@sports-ai/shared';
import { calculateConfidence, extractSources } from '@sports-ai/shared';
import type { SportsDataSource } from './data-source.js';
import { liveDataSource } from './live-data-source.js';
import { queryLLM } from './llm.service.js';
import { gatherKeywordContext } from './retrieval/keyword.js';

export interface QueryDeps {
  dataSource: SportsDataSource;
  answer: (query: string, context: QueryContext) => Promise<LLMOutput>;
}

const defaultDeps: QueryDeps = { dataSource: liveDataSource, answer: queryLLM };

/**
 * Gather context data based on query
 */
export async function gatherContext(
  query: string,
  ds: SportsDataSource = liveDataSource
): Promise<QueryContext> {
  return gatherKeywordContext(query, ds);
}

/**
 * Process a user query and return a response
 */
export async function processQuery(
  query: string,
  deps: QueryDeps = defaultDeps
): Promise<QueryResponse> {
  // Gather context from various sources
  const context = await gatherContext(query, deps.dataSource);

  // Check if we have any data
  const hasData =
    context.articles.length > 0 ||
    context.matches.length > 0 ||
    context.teams.length > 0 ||
    context.players.length > 0;

  if (!hasData) {
    return {
      answer:
        "I couldn't find any relevant information for your query. Please try rephrasing or asking about a specific team, player, or match.",
      sources: [],
      confidence: 'low',
    };
  }

  // Query the LLM with context
  const llmResponse = await deps.answer(query, context);

  // Calculate confidence based on data quality
  const dataConfidence = calculateConfidence(context.articles, context.matches);

  // Use the lower of LLM confidence and data confidence
  const confidenceOrder: Record<ConfidenceLevel, number> = { high: 3, medium: 2, low: 1 };
  const finalConfidence: ConfidenceLevel =
    confidenceOrder[llmResponse.confidence] <= confidenceOrder[dataConfidence]
      ? llmResponse.confidence
      : dataConfidence;

  // Extract sources if not provided by LLM
  const sources =
    llmResponse.sources.length > 0
      ? llmResponse.sources
      : extractSources(context.articles);

  return {
    answer: llmResponse.answer,
    sources,
    confidence: finalConfidence,
  };
}
