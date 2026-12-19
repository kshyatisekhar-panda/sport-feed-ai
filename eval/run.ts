/**
 * Runs the eval questions against the fixture data.
 *
 *   npm run eval:routing   retrieval only, no model, runs offline
 *   npm run eval           retrieval and answers, needs a model in .env
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createFixtureDataSource } from '../apps/api/src/services/fixture-data-source.js';
import { gatherContext } from '../apps/api/src/services/query-processor.service.js';
import { contextIds, retrievalHit, type EvalQuestion } from './score.js';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const questions = JSON.parse(readFileSync(here('./questions.json'), 'utf8')) as EvalQuestion[];

const args = new Set(process.argv.slice(2));
const label = [...args].find((a) => a.startsWith('--label='))?.slice('--label='.length) ?? 'current';

interface Row {
  id: string;
  category: string;
  question: string;
  retrieval: boolean | null;
  fetched: string[];
}

async function main() {
  const ds = createFixtureDataSource();
  const rows: Row[] = [];

  for (const q of questions) {
    const context = await gatherContext(q.question, ds);
    const ids = contextIds(context);
    rows.push({
      id: q.id,
      category: q.category,
      question: q.question,
      retrieval: retrievalHit(q, ids),
      fetched: [...ids].sort(),
    });
  }

  const scored = rows.filter((r) => r.retrieval !== null);
  const hits = scored.filter((r) => r.retrieval).length;

  console.log(`\nRetrieval (${label}): ${hits} of ${scored.length} questions fetched the records they need\n`);
  const categories = [...new Set(scored.map((r) => r.category))];
  console.log('| Category | Fetched what it needs |');
  console.log('| --- | --- |');
  for (const c of categories) {
    const inC = scored.filter((r) => r.category === c);
    console.log(`| ${c} | ${inC.filter((r) => r.retrieval).length} of ${inC.length} |`);
  }
  console.log('\nMisses:');
  for (const r of scored.filter((r) => !r.retrieval)) {
    console.log(`  ${r.id} ${r.question}  (fetched: ${r.fetched.join(', ') || 'nothing'})`);
  }

  mkdirSync(here('./results'), { recursive: true });
  const out = here(`./results/routing-${label}.json`);
  writeFileSync(out, JSON.stringify({ label, hits, total: scored.length, rows }, null, 2) + '\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
