import { describe, expect, it } from 'vitest';
import { gatherAgentContext } from '../src/services/retrieval/agent.js';
import { createFixtureDataSource } from '../src/services/fixture-data-source.js';
import type { ChatMessage, ChatResult, LLMClient } from '../src/services/llm-client.js';

const ds = createFixtureDataSource();
const ids = (items: Array<{ id?: string }>) => items.map((i) => i.id);

let n = 0;
const call = (name: string, args: Record<string, unknown> = {}) => ({
  id: `call_${++n}`,
  type: 'function' as const,
  function: { name, arguments: JSON.stringify(args) },
});

/** A fake model that plays back scripted replies and records what it was sent. */
function scripted(replies: ChatResult[]) {
  const seen: ChatMessage[][] = [];
  const client: LLMClient = {
    model: 'scripted',
    async chat(messages) {
      seen.push(structuredClone(messages));
      return replies.shift() ?? { content: 'DONE', toolCalls: [] };
    },
  };
  return { client, seen };
}

describe('gatherAgentContext', () => {
  it('runs the tools the model asks for and keeps their records', async () => {
    const { client, seen } = scripted([
      { content: '', toolCalls: [call('team_results', { team: 'Kestrel Bay' }), call('search_news', { keywords: 'Kestrel Bay' })] },
      { content: 'DONE', toolCalls: [] },
    ]);
    const r = await gatherAgentContext("What was Kestrel Bay's last result?", ds, client);

    expect(r.steps.map((s) => s.tool)).toEqual(['team_results', 'search_news']);
    expect(ids(r.context.teams)).toEqual(['t101']);
    expect(ids(r.context.matches)).toContain('m201');
    expect(ids(r.context.articles)).toContain('a501');

    // The second request carries the tool results back to the model.
    const toolMessages = seen[1].filter((m) => m.role === 'tool');
    expect(toolMessages).toHaveLength(2);
    expect(toolMessages[0].content).toContain('Kestrel Bay FC 2-1 Ostervik United');
  });

  it('tells the model when a search finds nothing', async () => {
    const { client, seen } = scripted([{ content: '', toolCalls: [call('search_teams', { name: 'Arsenal' })] }]);
    const r = await gatherAgentContext("Arsenal's last result", ds, client);
    expect(r.context.teams).toEqual([]);
    expect(seen[1].at(-1)?.content).toBe('No teams found.');
  });

  it('stops after the step limit', async () => {
    const loop = Array.from({ length: 10 }, () => ({ content: '', toolCalls: [call('latest_news')] }));
    const { client } = scripted(loop);
    const r = await gatherAgentContext('news', ds, client, 3);
    expect(r.steps).toHaveLength(3);
  });

  it('reports bad arguments instead of crashing', async () => {
    const bad = { id: 'x', type: 'function' as const, function: { name: 'search_teams', arguments: '{not json' } };
    const { client, seen } = scripted([{ content: '', toolCalls: [bad] }]);
    await gatherAgentContext('q', ds, client);
    expect(seen[1].at(-1)?.content).toContain('not valid JSON');
  });

  it('falls back to the keyword rules when the model cannot do tool calls', async () => {
    const client: LLMClient = { model: 'x', chat: async () => { throw new Error('tools not supported'); } };
    const r = await gatherAgentContext('When do Ostervik United play next?', ds, client);
    expect(r.fallback).toBe('tools not supported');
    expect(ids(r.context.matches)).toEqual(['m301']);
  });
});
