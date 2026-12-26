# Stackillion

A daily tech rarity game. Seven prompts, 25 seconds each. The rarer your correct
answer, the taller the container your crane drops on the stack.

Inspired by [Krillion](https://www.krillion.org/). The difference: package
answers are checked live against npm and PyPI.

## Run it

Needs Node 22.13 or newer. Running the game needs no packages. The browser tests use Playwright, a dev dependency (see below).

```bash
npm start
```

Open http://localhost:3000. `PORT` and `DB_PATH` change the port and database file.

```bash
npm test
npm run check
```

`npm run check` generates a year of days and fails if a prompt repeats within 30
days or a template appears twice in a day.

### Browser tests

```bash
npm ci
npm run test:e2e
```

`npm run test:e2e` starts the game with a stub judge (`e2e/server.mjs`, no network or API key) on an in-memory database and plays a full round in
Chrome three ways: desktop, phone size and reduced motion. It checks that the stack grows
only after a block lands, that prompts are not in the pixel font, and that the result panel
is complete, then leaves screenshots and an HTML report in `.verify/`. It uses the Chrome
installed on your machine; without Chrome, run `npx playwright install chromium` and
remove `channel: 'chrome'` from `playwright.config.mjs`. `npm run verify` runs the
unit tests, the day check and the browser tests together.

## How it works

| File | Job |
| --- | --- |
| `lib/prompts.js` | Builds prompts from topics and twists, and picks seven per day |
| `lib/judge.js` | Decides whether an answer is real and how rare it is |
| `lib/listed.js` | Looks up the answers whose tier is set by hand |
| `lib/llm.js` | Asks the configured model providers in order |
| `lib/limits.js` | Request limits per visitor and the daily budget of outside calls |
| `lib/depth.js` | Scores how many answers a prompt has |
| `lib/match.js` | Scoring maths |
| `lib/packages.js` | npm and PyPI lookups with a SQLite cache |
| `lib/game.js` | Sessions, the clock, checking and player counts |
| `server.js` | Serves the page and four API routes |
| `public/` | The pixel scene and animations |

The browser gets one prompt at a time. The server owns the clock.

## The judge

There are no answer lists. A prompt is a topic ("a Git command") plus an optional twist (a starting letter or a spelling rule). A judge decides whether each answer is real and rates how rare it is (tier 1 to 5, or a joke flag). The rating sets the starting score, which snaps to 10, 15, 30, 60, 85 or 100. Verdicts are cached, so a given answer always gets the same rating.

Starting letters and spelling rules are checked in code before the judge is asked. A rejected answer says "Not accepted." A misspelling gets "Did you mean X?" and the box is filled with the corrected name. Package prompts are checked against npm or PyPI instead.

Run `npm run judge-check` to ask the live judge 36 accept and reject cases and see where it disagrees. It uses your `.env` key and takes about a minute.

The judge asks a free-tier language model first, then Gemini, then Wikipedia (which can only vouch for an answer).
Set these in a git-ignored `.env` file; `npm start` reads it. Any OpenAI-compatible endpoint works for `JUDGE_*`.

```bash
JUDGE_BASE_URL=https://api.groq.com/openai/v1
JUDGE_MODEL=openai/gpt-oss-120b,qwen/qwen3.8-27b,openai/gpt-oss-20b
JUDGE_API_KEY=<key>
GEMINI_API_KEY=<key>
```

`GEMINI_MODEL` overrides the Gemini models (default `gemini-3.5-flash-lite,gemini-3.1-flash-lite`). Either provider works alone.

`JUDGE_MODEL` takes a comma-separated list. Free tiers limit each model separately (Groq's free tier
allowed 100 requests a day and 8,000 tokens a minute per model when this was written), so a rate-limited
model hands over to the next one. The calibration examples in the judge's instructions keep different models on
one yardstick. Wikipedia page views are not used for rarity. They ranked 11 of 20 answers with a known tier wrongly, and 10
of those as rarer than they are: Firebase gets fewer views than Caves of Qud, because people rarely look up tools they use.

Each round allows 14 outside calls and the server 60 a minute
(`PER_SESSION` and `PER_MINUTE` in `lib/judge.js`). If every model is busy the player sees "Couldn't check
that one right now". The server makes at most 300 outside calls a day (`JUDGE_DAILY_CAP`). After that, answers the cache has
not seen get "Today's checks are used up. Come back tomorrow."

### Tiers set by hand

The models rate new products badly. `data/listed-answers.json` sets the tier of an answer by hand, and that tier wins over the
judge, its cache and the answer key. When a playtest turns up another miss, add a line with the name, the tier and the topics it
belongs to (the first column of `TOPICS` in `lib/prompts.js`). Topics matter because Cursor is a code editor but not a Git command.
A listed answer is accepted without a model call. A prompt with a qualifier, such as "made by JetBrains", still asks the judge
whether the answer fits. Restart the server after a change.

### Limits per visitor

Each address may start 10 rounds a minute and send 20 answers a minute and 300 a day. Other requests are capped at 120 a minute.
Over a limit, the player sees "Slow down a little and try again." Behind a proxy, set `TRUST_PROXY=1` so the address comes from
`X-Forwarded-For`. Without it that header is ignored, since anyone can send it. On Fly.io, `X-Forwarded-For` can carry
addresses a visitor made up, so set `TRUST_PROXY=fly`. The address then comes from `Fly-Client-IP`, which Fly's proxy sets.

### Prompt depth

With both providers set, the server scores one prompt a minute, upcoming days first, and stops once 40 calls are spent that day (or half the daily budget, if that is less). Each
provider lists up to 30 answers with a tier. Models pad their lists, so only names both lists contain count. They are banded into easy
(tier 1 and 2), mid (3) and rare (4 and 5). A prompt needs 7 such names, 2 easy and 2 mid or rare, or new days avoid it. Days never run
short. If avoiding leaves fewer than seven topics, the avoided prompts come back. Set `VET=0` to turn scoring off.

Prompt ids in `data/banned-prompts.json` are also avoided. `prompt_stats` in the database counts accepted, rejected and skipped
answers per prompt, to find others worth banning.

```bash
npm run preview-days            # the next 14 days with each prompt's score
npm run preview-days -- --vet 5 # score 5 more prompts first
npm run preview-days -- --reroll # replace every day after today, using the latest scores
```

Ratings are a model's estimate: the cache keeps them consistent, not correct, and
different models can rate the same answer a level apart.

## Deploy

The live game runs on Fly.io. It uses one always-on `shared-cpu-1x` Machine with 256 MB of memory, in the `iad` region,
and keeps the database on a 1 GB volume. `DB_PATH` in `fly.toml` puts it at `/data/stackillion.db`. The Machine and the
volume cost about $2.34 a month, inside the Free plan's $5.

Deploy with `fly deploy`. Never use `fly launch`. It rewrites `fly.toml` and sets `auto_stop_machines = "stop"`.

The judge settings are Fly secrets: `JUDGE_BASE_URL`, `JUDGE_MODEL`, `JUDGE_API_KEY`, `GEMINI_API_KEY`, and `GEMINI_MODEL`
if you set it. `fly secrets import` reads them as `NAME=VALUE` lines from standard input.

```bash
fly ssh console -C "node /app/scripts/db-counts.mjs /data/stackillion.db" # row counts of the live database
fly ssh sftp put <file> /data/stackillion.db.restore                       # upload a database to restore
fly machine restart                                                        # the server restores it at start
```

At start the server checks the upload with SQLite's `quick_check`. If it passes, the server renames the old file to
`stackillion.db.before-restore` and the upload to `stackillion.db`. If it fails, the server renames it to
`stackillion.db.restore-rejected` and keeps the current database. `fly ssh sftp put` never overwrites a file, so delete an
upload that stopped partway before you try again: `fly ssh console -C "rm /data/stackillion.db.restore"`.

Fly takes a snapshot of the volume every day and keeps it for 5 days. There is no off-host copy yet.

## Known limits

- The judge's rarity rating is a model's estimate until players answer.
- Download counts include installs as a dependency, so some obscure packages look popular. Player counts correct this over time.
- Task prompts ("a package for testing") match words in the package description,
  so some wrong answers can pass and some right ones can fail.
- Only a browser's first round of the day adds to player counts. Clearing site data or another browser starts a new player, so one person can still skew the counts.
- Rounds survive a server restart for an hour. The request limits live in memory and reset on restart.
- The judge accepts other ways of writing a name (`cherry_pick`) and suggests a correction for a misspelling. Each new guess costs one judge call. The limits per visitor and the daily cap bound what probing can cost.
- Spellings of one answer share a count (`answerKey` in `lib/match.js`: `git rebase` and `rebase`, `Dijkstra's algorithm` and `Dijkstra`). For two unrelated names for one thing, such as an abbreviation and its full name, the judge sees the ten most common answers so far and is asked to reuse one. A model can still miss it, and the two then count separately.
- Narrow topics (hardware, Git, Linux commands, file extensions) get fewer twists, set by hand per topic in `TOPICS` in `lib/prompts.js`. The depth score is two models agreeing, not a count of real answers. It is strict. The first five prompts scored all fell short of 12 agreed names, and the best had 9.
- A day changes at midnight UTC.
- A host behind a proxy needs `NODE_USE_ENV_PROXY=1` for package lookups.
