# SportsFeed AI

Ask a sports question in plain language and get an answer written only from live sports data: TheSportsDB, sports news feeds and CricAPI. The model never answers from memory, and every answer is checked against the data it was given.

## How it answers

```
question
  -> retrieval     keyword rules, or agent mode where the model picks tools
  -> answer        the model writes from the fetched data only
  -> check         every number must be in the data, every source must have supplied it
  -> chat          answer, sources, confidence and any warning
```

* **Retrieval.** Keyword mode finds the teams and players named in the question, then fetches their results, fixtures and related news. Agent mode (`QUERY_MODE=agent`) gives the model seven tools and lets it decide what to fetch, for up to four rounds. If the model cannot do tool calls, it falls back to the keyword rules.
* **Answer.** The prompt tells the model to use only the fetched data and to say so when the data does not cover the question.
* **Grounding check.** A number in the answer that is not in the fetched data, such as an invented score or fee, lowers the confidence to low and shows a warning under the answer. Cited sources that supplied nothing are removed.
* **No model, no pretending.** Without a model, or when it fails, the app shows the fetched data and says that no answer was written.

## Measured

The eval runs against a fixed dataset of invented clubs, players and news (`apps/api/fixtures/sports.json`). Because none of it exists, a model can only answer from the data, never from memory.

There are two question sets. The main set (32 questions) was used while fixing the retrieval. The holdout set (24 questions) was written separately, in different wording, and never tuned on. Both include questions the data cannot answer.

**Retrieval: answerable questions that fetched the records they need**

| | Main set | Holdout set |
| --- | --- | --- |
| Original keyword rules | 11 of 27 | 6 of 20 |
| Current keyword rules | 27 of 27 | 18 of 20 |

The original rules failed for reasons the eval made visible:

* "ind" in "find" and "wi" in "win" sent football questions to cricket.
* The whole question was sent as one team search, so "Kestrel Bay last match" found no team.
* Upcoming fixtures were never fetched.
* A team's founding year never reached the model.

The two holdout misses are honest gaps: searching by stadium is not supported, and "kick off" is not read as a fixtures question.

Answer quality depends on the model. Run `npm run eval` with a model configured to measure correct answers, refusals on unanswerable questions and grounding for your model, in either mode.

## Run it

Needs Node.js 20.12 or newer.

```bash
npm install
cp .env.example .env        # then set LLM_PROVIDER and LLM_API_KEY
npm run build:packages
npm run dev:api             # API on port 3001
npm run dev:web             # chat on http://localhost:3000
```

Set `DATA_SOURCE=fixtures` in `.env` to run the whole app on the invented test data, offline.

### Models

Any OpenAI compatible API works. Set `LLM_PROVIDER` to `groq`, `openrouter`, `together`, `openai`, `ollama` or `custom`, plus `LLM_API_KEY` and optionally `LLM_MODEL`. Agent mode needs a model that supports tool calls.

### Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `LLM_PROVIDER` | `groq` | Which API to call |
| `LLM_API_KEY` | | Key for that API (not needed for Ollama) |
| `LLM_MODEL` | per provider | Model name |
| `QUERY_MODE` | `keyword` | `keyword` rules or `agent` tool calls |
| `DATA_SOURCE` | `live` | `live` APIs or `fixtures` test data |
| `SPORTSDB_API_KEY` | `3` | TheSportsDB key (3 is the free tier) |
| `CRICKET_API_KEY` | | CricAPI key. Without it there is no cricket data |
| `CACHE_TTL` | `300` | Seconds to cache API responses |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed origin for the web app |

## Tests and eval

```bash
npm test                     # unit tests, no network, no model
npm run eval:routing         # retrieval eval, offline
npm run eval:routing -- --set=holdout
npm run eval -- --mode=keyword     # answers too, needs a model
npm run eval -- --mode=agent       # agent mode, needs a model with tool calls
```

Results are written to `eval/results/`. CI runs the type check, the unit tests and both retrieval evals on every pull request, and fails if retrieval drops.

## Project layout

```
apps/api/            Express API
  fixtures/          invented test data
  src/services/
    retrieval/       keyword rules and agent mode
    llm-client.ts    OpenAI compatible client with tool calls
    llm.service.ts   answer step
    query-processor.service.ts   retrieval, answer and grounding check
  test/
apps/web/            Next.js chat
packages/shared/     types and the grounding check
packages/prompts/    prompts and context formatting
eval/                questions, scoring and runner
```

## Limits

* The grounding check catches numbers, not words. A wrong team name or a made up quote passes it.
* Numbers written as words ("twice", "six weeks") are not checked.
* Answer scoring looks for expected facts in the text. It can miss a correct answer phrased in an unexpected way.
* News comes from public feeds and is matched by keywords, so recall depends on headline wording.

## License

MIT
