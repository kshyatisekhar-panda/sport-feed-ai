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
const args = process.argv.slice(2);
const flag = (name: string, fallback: string) =>
  args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const label = flag('label', 'current');
// "main" is the set the routing was built against; "holdout" was written separately and never tuned on.
const set = flag('set', 'main');
const questions = JSON.parse(
  readFileSync(here(set === 'holdout' ? './holdout.json' : './questions.json'), 'utf8')
) as EvalQuestion[];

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

  console.log(`\nRetrieval (${label}, ${set} set): ${hits} of ${scored.length} questions fetched the records they need\n`);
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
  const out = here(`./results/routing-${label}-${set}.json`);
  writeFileSync(out, JSON.stringify({ label, set, hits, total: scored.length, rows }, null, 2) + '\n');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
