import type { QueryContext, LLMOutput } from '@sports-ai/shared';
import { buildPrompt, getSystemPrompt } from '@sports-ai/prompts';
import { config } from '../config/app.config.js';
import { createLLMClient, isModelConfigured, type LLMClient } from './llm-client.js';

const NO_MODEL_NOTE =
  'No language model is configured, so this shows the fetched data without a written answer.';
const MODEL_FAILED_NOTE =
  'The language model did not respond, so this shows the fetched data without a written answer.';

/**
 * Ask the model to answer from the context. Without a model, or when the
 * model fails, return the fetched data itself and say so.
 */
export async function queryLLM(
  userQuery: string,
  context: QueryContext,
  client: LLMClient | null = isModelConfigured() ? createLLMClient() : null
): Promise<LLMOutput> {
  if (!client) {
    return { ...generateDataOnlyResponse(userQuery, context), notes: [NO_MODEL_NOTE] };
  }

  try {
    const { content } = await client.chat([
      { role: 'system', content: getSystemPrompt() },
      { role: 'user', content: buildPrompt(userQuery, context) },
    ]);
    return { ...parseResponse(content), mode: 'model' };
  } catch (error) {
    console.error('LLM query failed:', error);
    return { ...generateDataOnlyResponse(userQuery, context), notes: [MODEL_FAILED_NOTE] };
  }
}

/**
 * List the fetched data without a model
 */
export function generateDataOnlyResponse(
  userQuery: string,
  context: QueryContext
): LLMOutput {
  const query = userQuery.toLowerCase();
  const sources: string[] = [];

  // Collect available sources
  context.articles.slice(0, 3).forEach((a) => {
    if (!sources.includes(a.source)) {
      sources.push(a.source);
    }
  });

  // Generate response based on available data
  let answer = '';

  // Check if we have news articles
  if (context.articles.length > 0) {
    const topArticles = context.articles.slice(0, 3);
    answer = `Here's what I found:\n\n`;
    topArticles.forEach((article, index) => {
      answer += `${index + 1}. **${article.title}** (${article.source})\n`;
      if (article.description) {
        answer += `   ${article.description.slice(0, 150)}${article.description.length > 150 ? '...' : ''}\n`;
      }
      answer += '\n';
    });
  }

  // Check for team information
  if (context.teams.length > 0 && (query.includes('team') || query.includes('club'))) {
    const team = context.teams[0];
    answer += `\n**${team.name}**`;
    if (team.country) answer += ` (${team.country})`;
    if (team.league) answer += ` - ${team.league}`;
    if (team.stadium) answer += `\nStadium: ${team.stadium}`;
    if (team.founded) answer += `\nFounded: ${team.founded}`;
    answer += '\n';
  }

  // Check for player information
  if (context.players.length > 0 && (query.includes('player') || query.includes('who'))) {
    const player = context.players[0];
    answer += `\n**${player.name}**`;
    if (player.position) answer += ` - ${player.position}`;
    if (player.team) answer += ` (${player.team})`;
    if (player.nationality) answer += `\nNationality: ${player.nationality}`;
    answer += '\n';
  }

  // Check for match information - show all matches in table format
  if (context.matches.length > 0) {
    const isResultQuery = query.includes('result') || query.includes('score') ||
                          query.includes('game') || query.includes('match') ||
                          query.includes('last') || query.includes('recent');

    if (isResultQuery) {
      // Show matches in a table format
      answer += `\n**Recent Match Results:**\n\n`;
      answer += `| Date | Home | Score | Away | Competition |\n`;
      answer += `|------|------|-------|------|-------------|\n`;
      context.matches.slice(0, 5).forEach((match) => {
        const score = match.homeScore !== null && match.awayScore !== null
          ? `${match.homeScore} - ${match.awayScore}`
          : 'TBD';
        const date = match.date ? match.date.slice(0, 10) : '-';
        answer += `| ${date} | ${match.homeTeam} | ${score} | ${match.awayTeam} | ${match.league} |\n`;
      });
    } else {
      // Simple list format
      answer += `\n**Recent Matches:**\n`;
      context.matches.slice(0, 5).forEach((match) => {
        const score = match.homeScore !== null && match.awayScore !== null
          ? `${match.homeScore} - ${match.awayScore}`
          : 'vs';
        answer += `- ${match.homeTeam} ${score} ${match.awayTeam} (${match.league})\n`;
      });
    }
  }

  // Fallback if no data
  if (!answer) {
    answer =
      "I found some information but couldn't generate a detailed response. Please check the available sources for more details.";
  }

  return {
    answer: answer.trim(),
    sources,
    confidence: 'low',
    mode: 'data-only',
  };
}

/**
 * Parse LLM response into structured output
 */
export function parseResponse(response: string): LLMOutput {
  // Try to extract JSON from response
  const jsonMatch = response.match(/\{[\s\S]*"answer"[\s\S]*\}/);

  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        answer: parsed.answer || response,
        sources: Array.isArray(parsed.sources) ? parsed.sources : [],
        confidence: validateConfidence(parsed.confidence),
      };
    } catch {
      // JSON parsing failed, fall through to plain text handling
    }
  }

  // Fallback: treat entire response as answer
  return {
    answer: response.trim(),
    sources: [],
    confidence: 'medium',
  };
}

/**
 * Validate confidence level
 */
function validateConfidence(value: unknown): LLMOutput['confidence'] {
  if (value === 'high' || value === 'medium' || value === 'low') {
    return value;
  }
  return 'medium';
}

/**
 * Check if LLM service is available
 */
export async function checkLLMHealth(): Promise<boolean> {
  if (!isModelConfigured()) return false;
  if (config.llm.provider !== 'ollama') return true;

  // Local Ollama: check that it is running.
  try {
    const response = await fetch(`${config.llm.baseUrl.replace(/\/v1$/, '')}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
