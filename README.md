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

`npm run test:e2e` starts the server on an in-memory database and plays a full round in
Chrome three ways: desktop, phone size and reduced motion. It checks that the stack grows
only after a block lands, that prompts are not in the pixel font, and that the result panel
is complete, then leaves screenshots and an HTML report in `.verify/`. It uses the Chrome
installed on your machine; without Chrome, run `npx playwright install chromium` and
remove `channel: 'chrome'` from `playwright.config.mjs`. `npm run verify` runs the
unit tests, the day check and the browser tests together.

## How it works

| File | Job |
| --- | --- |
| `data/lists.js` | Fixed answer lists, grouped from common to rare |
| `lib/prompts.js` | Builds prompts and picks seven per day |
| `lib/match.js` | Aliases, typos and scoring |
| `lib/packages.js` | npm and PyPI lookups with a SQLite cache |
| `lib/game.js` | Sessions, the clock, checking and player counts |
| `server.js` | Serves the page and four API routes |
| `public/` | The pixel scene and animations |

The browser gets one prompt at a time and never gets an answer list. The server
owns the clock.

## Answers that are not on a list, and open topics

Ten topics have no answer list at all (apps and websites, gadgets, video games, consoles, AI tools,
founders, hardware, programming concepts, retired tech, cyberattacks). For those, and for any answer
that is not on a list, a judge decides whether the answer is real and rates how rare it is (tier 1 to 5,
or a joke flag). The rating sets the starting score, which snaps to 10, 15, 30, 60, 85 or 100. Verdicts
are cached, so a given answer always gets the same rating.

The judge tries a free-tier language model first, then Wikipedia (which can only vouch for an answer).
Set these in a git-ignored `.env` file; `npm start` reads it. Any OpenAI-compatible endpoint works.

```bash
JUDGE_BASE_URL=https://api.groq.com/openai/v1
JUDGE_MODEL=openai/gpt-oss-120b,qwen/qwen3.8-27b,openai/gpt-oss-20b
JUDGE_API_KEY=<key>
```

`JUDGE_MODEL` takes a comma-separated list. Free tiers limit each model separately (Groq's free tier
allowed 100 requests a day and 8,000 tokens a minute per model when this was written), so a rate-limited
model hands over to the next one. The model's rarity rating is then nudged by a measured signal: how much the answer's Wikipedia article is read
(daily views over the last 60 days, from the same search request). Page views can move the model's tier by one
level at most, and are ignored when the search lands on a disambiguation page or an article whose title does not
match the answer, or when Wikipedia does not answer. It measures fame, not what a player thinks of first, so
some answers will still feel off. The calibration examples in the judge's instructions keep different models on
one yardstick.

Each round allows 14 outside calls and the server 60 a minute
(`PER_SESSION` and `PER_MINUTE` in `lib/judge.js`). If every model is busy the player sees "Couldn't check
that one right now". Ratings are a model's estimate: the cache keeps them consistent, not correct, and
different models can rate the same answer a level apart.

## Known limits

- Rarity groups in `data/lists.js` are hand estimates until players answer.
- Download counts include installs as a dependency, so some obscure packages look popular. Player counts correct this over time.
- Task prompts ("a package for testing") match words in the package description,
  so some wrong answers can pass and some right ones can fail.
- "Play again" records another answer, so one person can skew the player counts.
- Sessions live in memory. A server restart ends rounds in progress.
- List answers forgive formatting (`cherry_pick`) and typos that grow with word length. A near miss gets a "Did you mean?" suggestion from the server, which also means guesses can probe for entries one at a time. Rate limiting would close that.
- A day changes at midnight UTC.
- A host behind a proxy needs `NODE_USE_ENV_PROXY=1` for package lookups.
