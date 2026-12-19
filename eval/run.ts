/**
 * Runs the eval questions against the fixture data.
 *
 *   npm run eval:routing                     keyword retrieval only, no model, offline
 *   npm run eval -- --mode=keyword           retrieval and answers, needs a model in .env
 *   npm run eval -- --mode=agent             the model chooses the data through tool calls
 *
 * Flags: --set=main|holdout  --label=name  --delay=ms (between questions, for rate limits)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { QueryContext } from '@sports-ai/shared';
import { createFixtureDataSource } from '../apps/api/src/services/fixture-data-source.js';
import { processQuery } from '../apps/api/src/services/query-processor.service.js';
import { gatherKeywordContext } from '../apps/api/src/services/retrieval/keyword.js';
import { gatherAgentContext, type AgentStep } from '../apps/api/src/services/retrieval/agent.js';
import { createLLMClient, isModelConfigured } from '../apps/api/src/services/llm-client.js';
import { queryLLM } from '../apps/api/src/services/llm.service.js';
import { config } from '../apps/api/src/config/app.config.js';
import { answerCorrect, contextIds, retrievalHit, type EvalQuestion } from './score.js';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const args = process.argv.slice(2);
const flag = (name: string, fallback: string) =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;

// "main" is the set the routing was built against; "holdout" was written separately and never tuned on.
const set = flag('set', 'main');
const mode = flag('mode', 'keyword') as 'keyword' | 'agent';
const withAnswers = args.includes('--answers') || mode === 'agent';
const delay = Number(flag('delay', '0'));
const label = flag('label', withAnswers ? `${mode}-${config.llm.model.replace(/[^\w.-]+/g, '_')}` : 'current');

const questions = JSON.parse(
  readFileSync(here(set === 'holdout' ? './holdout.json' : './questions.json'), 'utf8')
) as EvalQuestion[];

interface Row {
  id: string;
  category: string;
  question: string;
  retrieval: boolean | null;
  fetched: string[];
  steps?: AgentStep[];
  fallback?: string;
  answer?: string;
  correct?: boolean;
  unsupportedNumbers?: string[];
  mode?: string;
}

const pct = (n: number, d: number) => (d === 0 ? 'n/a' : `${n} of ${d} (${Math.round((100 * n) / d)}%)`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  if (withAnswers && !isModelConfigured()) {
    console.error('No model configured. Set LLM_PROVIDER and LLM_API_KEY in .env, or run npm run eval:routing.');
    process.exit(2);
  }

  const ds = createFixtureDataSource();
  const client = withAnswers ? createLLMClient() : null;
  const rows: Row[] = [];

  for (const q of questions) {
    let steps: AgentStep[] | undefined;
    let fallback: string | undefined;
    const retrieve = async (query: string): Promise<QueryContext> => {
      if (mode !== 'agent' || !client) return gatherKeywordContext(query, ds);
      const r = await gatherAgentContext(query, ds, client);
      steps = r.steps;
      fallback = r.fallback;
      return r.context;
    };

    if (!withAnswers) {
      const context = await retrieve(q.question);
      const ids = contextIds(context);
      rows.push({ id: q.id, category: q.category, question: q.question, retrieval: retrievalHit(q, ids), fetched: [...ids].sort() });
      continue;
    }

    const result = await processQuery(q.question, {
      dataSource: ds,
      retrieve,
      answer: (query, context) => queryLLM(query, context, client),
    });
    const ids = contextIds(result.context);
    rows.push({
      id: q.id,
      category: q.category,
      question: q.question,
      retrieval: retrievalHit(q, ids),
      fetched: [...ids].sort(),
      steps,
      fallback,
      answer: result.answer,
      correct: answerCorrect(q, result.answer),
      unsupportedNumbers: result.grounding?.unsupportedNumbers ?? [],
      mode: result.mode ?? 'no-data',
    });
    process.stdout.write(rows.at(-1)!.correct ? '.' : 'x');
    if (delay) await sleep(delay);
  }

  const lines: string[] = [];
  const log = (s = '') => lines.push(s);
  const scored = rows.filter((r) => r.retrieval !== null);
  const hits = scored.filter((r) => r.retrieval).length;

  log(`## ${label}, ${set} set`);
  log();
  log(`Retrieval: ${pct(hits, scored.length)} answerable questions fetched the records they need.`);

  if (withAnswers) {
    const answerable = rows.filter((r) => r.category !== 'unanswerable');
    const unanswerable = rows.filter((r) => r.category === 'unanswerable');
    const modelRows = rows.filter((r) => r.mode === 'model');
    const grounded = modelRows.filter((r) => (r.unsupportedNumbers ?? []).length === 0).length;
    const fallbacks = rows.filter((r) => r.fallback).length;
    log(`Correct answers: ${pct(answerable.filter((r) => r.correct).length, answerable.length)}`);
    log(`Says so when the data cannot answer: ${pct(unanswerable.filter((r) => r.correct).length, unanswerable.length)}`);
    log(`Answers with no number missing from the data: ${pct(grounded, modelRows.length)}`);
    if (mode === 'agent') {
      const calls = rows.reduce((n, r) => n + (r.steps?.length ?? 0), 0);
      log(`Tool calls: ${calls} in total, ${(calls / rows.length).toFixed(1)} per question. Keyword fallbacks: ${fallbacks}.`);
    }
  }

  log();
  log('| Category | Fetched what it needs |' + (withAnswers ? ' Correct |' : ''));
  log('| --- | --- |' + (withAnswers ? ' --- |' : ''));
  for (const c of [...new Set(rows.map((r) => r.category))]) {
    const inC = rows.filter((r) => r.category === c);
    const sc = inC.filter((r) => r.retrieval !== null);
    const fetched = sc.length ? `${sc.filter((r) => r.retrieval).length} of ${sc.length}` : 'n/a';
    log(`| ${c} | ${fetched} |` + (withAnswers ? ` ${inC.filter((r) => r.correct).length} of ${inC.length} |` : ''));
  }

  const misses = rows.filter((r) => r.retrieval === false || r.correct === false);
  if (misses.length) {
    log();
    log('Misses:');
    for (const r of misses) {
      const why = [r.retrieval === false ? 'retrieval' : '', r.correct === false ? 'answer' : ''].filter(Boolean).join(' and ');
      log(`* ${r.id} "${r.question}": ${why}${r.unsupportedNumbers?.length ? `, numbers not in data: ${r.unsupportedNumbers.join(', ')}` : ''}`);
    }
  }

  console.log('\n' + lines.join('\n'));
  mkdirSync(here('./results'), { recursive: true });
  const base = here(`./results/${withAnswers ? '' : 'routing-'}${label}-${set}`);
  writeFileSync(`${base}.json`, JSON.stringify({ label, set, mode, model: withAnswers ? config.llm.model : null, rows }, null, 2) + '\n');
  if (withAnswers) writeFileSync(`${base}.md`, lines.join('\n') + '\n');

  // CI gate: fail when retrieval drops below a known level.
  const min = Number(flag('min-retrieval', '0'));
  if (hits < min) {
    console.error(`\nRetrieval fell to ${hits}, below the minimum of ${min}.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
