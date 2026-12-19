import { describe, expect, it } from 'vitest';
import type { LLMOutput } from '@sports-ai/shared';
import { buildContextString } from '@sports-ai/prompts';
import { processQuery } from '../src/services/query-processor.service.js';
import { createFixtureDataSource } from '../src/services/fixture-data-source.js';
import { generateDataOnlyResponse, parseResponse, queryLLM } from '../src/services/llm.service.js';
import type { LLMClient } from '../src/services/llm-client.js';

const dataSource = createFixtureDataSource();
const modelSays = (output: Omit<LLMOutput, 'mode'>) => async () => ({ ...output, mode: 'model' as const });

describe('processQuery', () => {
  it('passes a grounded answer through', async () => {
    const r = await processQuery("What was Kestrel Bay FC's last result?", {
      dataSource,
      answer: modelSays({ answer: 'Kestrel Bay FC beat Ostervik United 2-1 on 6 December.', sources: ['Fixture data'], confidence: 'high' }),
    });
    expect(r.grounding?.grounded).toBe(true);
    expect(r.notes).toBeUndefined();
    expect(r.sources).toEqual(['Fixture data']);
  });

  it('warns and lowers confidence when the answer invents a number', async () => {
    const r = await processQuery('How much did Kestrel Bay pay for Oskar Lind?', {
      dataSource,
      answer: modelSays({ answer: 'Kestrel Bay paid 12 million for Oskar Lind.', sources: [], confidence: 'high' }),
    });
    expect(r.grounding?.unsupportedNumbers).toEqual(['12']);
    expect(r.confidence).toBe('low');
    expect(r.notes?.[0]).toContain('not in the fetched data: 12');
  });

  it('drops cited sources that supplied nothing', async () => {
    const r = await processQuery('Is Jonah Achterberg injured?', {
      dataSource,
      answer: modelSays({ answer: 'Yes, a wrist injury, out for six weeks.', sources: ['Northland Herald', 'BBC Sport'], confidence: 'high' }),
    });
    expect(r.sources).toEqual(['Northland Herald']);
  });

  it('answers without calling the model when nothing was found', async () => {
    let called = false;
    const r = await processQuery("What was Arsenal's last result?", {
      dataSource,
      answer: async () => {
        called = true;
        return { answer: '', sources: [], confidence: 'high' };
      },
    });
    expect(called).toBe(false);
    expect(r.answer).toContain("don't have any data");
  });
});

describe('queryLLM', () => {
  const context = { articles: [], matches: [], teams: [], players: [], standings: [], lastUpdated: '' };

  it('says so when no model is configured', async () => {
    const r = await queryLLM('anything', context, null);
    expect(r.mode).toBe('data-only');
    expect(r.notes?.[0]).toContain('No language model is configured');
  });

  it('says so when the model fails', async () => {
    const failing: LLMClient = { model: 'x', chat: async () => { throw new Error('down'); } };
    const r = await queryLLM('anything', context, failing);
    expect(r.mode).toBe('data-only');
    expect(r.notes?.[0]).toContain('did not respond');
  });

  it('parses the model JSON', async () => {
    const client: LLMClient = {
      model: 'x',
      chat: async () => ({ content: 'Sure: {"answer":"Hi","sources":["S"],"confidence":"high"}', toolCalls: [] }),
    };
    expect(await queryLLM('q', context, client)).toEqual({ answer: 'Hi', sources: ['S'], confidence: 'high', mode: 'model' });
  });
});

describe('parseResponse', () => {
  it('falls back to plain text with medium confidence', () => {
    expect(parseResponse('just text')).toEqual({ answer: 'just text', sources: [], confidence: 'medium' });
  });
});

describe('generateDataOnlyResponse', () => {
  it('never claims more than low confidence', () => {
    const r = generateDataOnlyResponse('news', {
      articles: [{ title: 'T', description: 'D', source: 'S', url: '', publishedAt: '' }],
      matches: [], teams: [], players: [], standings: [], lastUpdated: '',
    });
    expect(r.confidence).toBe('low');
    expect(r.sources).toEqual(['S']);
  });
});

describe('buildContextString', () => {
  it('includes founding year, venue and source', async () => {
    const [team] = await dataSource.searchTeams('Marlow');
    const text = buildContextString({ articles: [], matches: [], teams: [team], players: [], standings: [], lastUpdated: '' });
    expect(text).toContain('Founded: 1888');
    expect(text).toContain('[source: Fixture data]');
  });
});
