# Stackillion

A daily tech trivia game where a correct answer scores more when fewer people would think of it.

**Play it: [stackillion.fly.dev](https://stackillion.fly.dev)**

![A round in progress: the prompt is in a slim bar at the top, five answered blocks are stacked in the middle, and the Climb button waits below the height and score](docs/images/mid-round.png)

![The result screen: rank, total score and the points for each of the seven answers](docs/images/result.png)

Everyone gets the same seven prompts each day. It is written in plain JavaScript and runs on Node with nothing else to install. The idea comes from [Krillion](https://krillion.io/).

**Contents:** [Features](#features) · [How a round works](#how-a-round-works) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Scoring](#scoring) · [Prompts](#prompts) · [Configuration](#configuration) · [Project structure](#project-structure) · [Testing](#testing) · [Deployment](#deployment) · [Running it day to day](#running-it-day-to-day) · [Limitations](#limitations) · [Results](#results) · [What I learned](#what-i-learned) · [Contributing](#contributing) · [License](#license)

## Features

**Playing**

- Seven new prompts a day, the same for everyone, starting at 12:00 am Eastern
- Mostly questions about meaning, such as "Name an app with a blue icon", with at most one letter prompt a day
- At least two prompts a day that need no programming knowledge
- Rarer answers score more, and the same answer scores the same for everyone that day
- Typo suggestions, retries until the clock runs out, and a last submission when it does
- Pixel-art tower, a duck that changes hats with your rank, sound you can switch off, and support for reduced motion
- Works on phones, and a reload picks up the round where you left it

**Behind the scenes**

- An AI judge that accepts real answers beyond any fixed list, with a second AI provider and Wikipedia as backups
- Live npm and PyPI lookups for package prompts
- Prompts are checked for enough good answers before they are played when possible, and weak ones are replaced without anyone stepping in
- No packages needed to run it, and one SQLite file for all data

## How a round works

1. You see a prompt, such as "Name a Git command" or "Name an npm package that starts with C", in the centre of the screen, and have 25 seconds to answer.
2. A wrong answer costs nothing but time, so you can try again until the clock runs out. A close misspelling gets "Did you mean X?" When the clock runs out, text in the answer box is submitted once. If it is wrong or empty, the prompt is a miss.
3. A correct answer drops a block on your stack. The prompt moves to a slim bar at the top so you can see the block land. Rarer answers score more and make taller blocks. A skip or a miss scores 0.
4. The game shows what share of players gave your answer, or "Nobody else has said this yet." The share does not change your points. The game then waits until you click **▲ Climb**. The clock does not run during the pause. After the last prompt, the button says **▲ See your stack**.
5. The result screen shows your total out of 700, your rank and your last 14 days. You get one round a day. A new stack starts at 12:00 am in New York (Eastern time), and the screen counts down to it.

Reloading the page never restarts a round. It carries on from the same prompt, and an open prompt's clock keeps running.

This diagram shows the states of a round. The clock runs only while a prompt is open or an answer is being checked.

```mermaid
stateDiagram-v2
    state "Prompt open, 25 s clock" as Open
    state "Checking the answer" as Checking
    state "Block lands, clock stopped" as Landed
    state "Waiting for the player" as Paused
    state "Result screen" as Result
    [*] --> Open: Start stacking
    Open --> Checking: submit, or time up with text typed
    Checking --> Open: not accepted, time left
    Checking --> Landed: accepted, or missed at time up
    Open --> Landed: skip, or time up with an empty box
    Landed --> Paused
    Paused --> Open: ▲ Climb
    Paused --> Result: ▲ See your stack
    Result --> [*]
```

## Quick start

You need Node 22.13 or newer.

```bash
git clone https://github.com/iamarunavo/stackillion.git
cd stackillion
npm start
```

Open <http://localhost:3000>. The database file is created on the first start.

Without API keys, the game checks answers against Wikipedia only. That rejects some correct answers and cannot rate rarity. For the full game, get a key from Groq or another provider with an OpenAI-style API, a Gemini key, or both, and put them in a `.env` file. Git ignores that file.

```bash
JUDGE_BASE_URL=https://api.groq.com/openai/v1
JUDGE_MODEL=openai/gpt-oss-120b,qwen/qwen3.8-27b,openai/gpt-oss-20b
JUDGE_API_KEY=<key>
GEMINI_API_KEY=<key>
VET=0
```

`VET=0` stops the background prompt checker, which would otherwise use some of your free quota.

## How it works

One Node process serves the page, runs the rules and stores everything in one SQLite file. The browser draws the game. It never receives upcoming prompts, answer lists or API keys.

```mermaid
flowchart LR
    Browser["Browser<br/>public/"] -->|"4 POST routes"| Server["HTTP server<br/>server.js"]
    Server --> Game["Rules, clock, scoring<br/>lib/game.js"]
    Game --> Judge["Judge<br/>lib/judge.js"]
    Game --> Packages["Package lookup<br/>lib/packages.js"]
    Checker["Prompt checker, once a minute<br/>lib/depth.js"] --> Models
    Judge --> Models["Groq, then Gemini<br/>lib/llm.js"]
    Judge --> Wiki["Wikipedia"]
    Packages --> Registries["npm and PyPI"]
    Game --> DB[("SQLite")]
    Judge --> DB
    Packages --> DB
    Checker --> DB
```

There are two kinds of prompt. **Open** prompts go to the judge, which is an AI model. **Package** prompts are looked up in npm or PyPI. The four routes are `/api/start`, `/api/next`, `/api/answer` and `/api/skip`.

### Checking one answer

This is the path of an answer to an open prompt. The AI is asked only when no saved result settles the answer. Letter and spelling rules are checked in code first, because AI models often get them wrong.

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant L as Listed tiers
    participant C as Cache
    participant M as Groq, then Gemini
    participant W as Wikipedia
    participant K as Answer key
    B->>S: POST /api/answer
    S->>S: check clock, letter and spelling rules
    S->>L: tier set by hand?
    alt listed, and the topic alone settles it
        L-->>S: valid, with tier
    else
        S->>C: judged before?
        opt not cached
            S->>M: real? how rare?
            opt every model failed
                S->>W: matching article?
            end
            S->>C: save the decision
        end
        S->>K: tier rated before play?
    end
    S->>S: turn into points, keep the day's first points
    S-->>B: accepted with points, or not accepted
```

- **Listed tiers** are a short file, [`data/listed-answers.json`](data/listed-answers.json), for products too new for the models to rate well.
- **The cache** keeps each decision for good, so the same answer to the same prompt is always judged the same way.
- **Models** are tried in the order configured, with 3 seconds for each. If one is out of quota, slow or gives an unusable reply, the next is asked.
- **Wikipedia** can only accept an answer when models are configured. If it finds no match, the player sees "Couldn't check that one right now" and can try again. That is not saved.
- **The answer key** holds answers that two models rated before anyone played the prompt. See [Prompts](#prompts).

### What is stored

Everything is in one SQLite file: each day's prompts, rounds in progress, what players answered, the points each answer got that day, saved judge decisions and the results of the prompt checks. No names or email addresses are stored. A player is a random id kept in their browser.

<details>
<summary>Database tables</summary>

Tables are linked by prompt id and date. There are no foreign keys, because prompts are built in code and from [`data/prompts.json`](data/prompts.json), then copied into `days` as JSON.

```mermaid
erDiagram
    days ||--o{ plays : "date"
    days ||--o{ answer_points : "date"
    days }o--o{ answers : "prompt ids"
    days }o--o{ prompt_stats : "prompt ids"
    days }o--o{ depth : "prompt ids"
    depth ||--o{ answer_key : "prompt_id"
    days {
        text date PK
        text prompts "seven prompts, JSON"
    }
    plays {
        text date PK
        text player PK "random browser id"
        text session "that day's round"
    }
    answers {
        text prompt_id PK
        text answer PK
        int count
    }
    answer_points {
        text date PK
        text prompt_id PK
        text key PK "answer, spelling evened out"
        int points "fixed for that day"
    }
    prompt_stats {
        text prompt_id PK
        int accepted
        int rejected
        int skipped
    }
    depth {
        text prompt_id PK
        int agreed
        int easy
        int mid
        int rare
        text models
        int tries
        int at
        int keyed
    }
    answer_key {
        text prompt_id PK
        text key PK
        text name
        int tier
        int models "1 or 2"
    }
    sessions {
        text id PK
        text data "round state, JSON"
        int created
    }
    cache {
        text key PK
        text value
        int fetched_at
    }
```

`sessions` keeps a round for a day, so a reload or a server restart does not end it, and `plays` links each player to their round. `answers` counts what players said, which gives the share on screen. `answer_points` holds the points each answer scored on a day, for seven days. `cache` holds judge decisions, package records and the daily count of judge calls.

</details>

## Scoring

An accepted answer always scores one of six values:

| Points | Name | How rare the AI rates it |
| --- | --- | --- |
| 10 | Boilerplate | 1: almost everyone names it first |
| 15 | Too clever | Predictable joke answers, flagged by the judge |
| 30 | Stack Overflow | 2: very well known |
| 60 | Side project | 3: known to most people interested in the topic |
| 85 | Legacy code | 4: known mainly to enthusiasts |
| 100 | 1 in a stackillion | 5: known mostly to specialists |

Points come from the rarity rating alone, given as a tier from 1 (common) to 5 (rare). The first time an answer is accepted on a day, its points are saved, and everyone who gives it that day gets the same number. A later rating or a hand correction counts from the next day.

This diagram shows where the points come from. A rating that two models made before play wins over the judge's rating at the moment of the answer.

```mermaid
flowchart TD
    A["Accepted answer"] --> P{"Package prompt?"}
    P -->|yes| D["Points from weekly downloads"]
    P -->|no| H{"Tier set by hand?"}
    H -->|yes| T["Use that tier"]
    H -->|no| J{"Joke answer?"}
    J -->|yes| F["Start at 15"]
    J -->|no| K{"On the answer key?"}
    K -->|"from both models"| T
    K -->|"from one model"| V["Average the key's tier and the judge's"]
    K -->|no| O["Judge's tier; at least 3<br/>if the key is full"]
    D --> B["Round to the nearest of the six values"]
    T --> B
    F --> B
    V --> B
    O --> B
    B --> S{"Already scored today?"}
    S -->|yes| R["Give the saved points"]
    S -->|no| N["Save these points for today"]
```

- **Full answer key:** at least 12 answers that both models named. If neither model listed your answer, it is probably not common, so it gets tier 3 or higher.
- **No rating:** an answer accepted by Wikipedia has no tier. If it is not on the key, it starts at 60 points.
- **Packages:** 100 weekly downloads or fewer start at 100 points, and 100 million or more start at 10. A package with fewer than 50 weekly downloads is not accepted.
- **Player shares:** the game counts what players answer and shows the share. Different spellings of one answer share a count, so "git rebase" and "rebase" are the same. Only a browser's first round of the day is counted.

The round total sets your rank: Boilerplate from 0, Stack Overflow from 151, Side project from 251, Legacy code from 351 and 1 in a stackillion from 450.

## Prompts

A prompt is a topic plus, usually, a twist. "Name a tech acronym" is a topic. "That starts with A" is a twist. The pool holds 800 prompts from two places:

- [`lib/prompts.js`](lib/prompts.js) combines 27 topics with starting letters, spelling rules and extra conditions, and adds npm and PyPI prompts. That gives 643 prompts.
- [`data/prompts.json`](data/prompts.json) has 157 hand-written prompts with twists about meaning, such as "Name a type of device with a USB port" or "Name an Apple product that isn't an iPhone".

Each day has seven prompts that follow one mix, checked by [`lib/days.js`](lib/days.js):

- seven different topics
- at most one letter or spelling prompt, on about half the days
- at most one package prompt, on about a third of the days
- at most two prompts of one twist
- at least two prompts that a non-programmer can answer

No prompt repeats within 30 days. Days are generated two weeks ahead and saved.

Some combinations have too few good answers. "Hardware starting with M" was one. A background prompt checker finds them. It asks two AI providers to list up to 30 answers each, with tiers. One model alone pads its list with weak answers, so only names that both give are counted. This is the depth check.

```mermaid
flowchart TD
    Timer["Every minute"] --> Budget{"Under 40 calls today?"}
    Budget -->|no| Timer
    Budget -->|yes| Next["Pick an unchecked prompt,<br/>upcoming days first"]
    Next --> Ask["Ask both providers for answers"]
    Ask --> Both{"Both replied?"}
    Both -->|no| Pause["Pause for 15 minutes"]
    Both -->|yes| Save["Save the result and the answer key"]
    Save --> Deep{"Enough good answers?"}
    Deep -->|yes| Use["Used in new days"]
    Deep -->|no| Avoid["Avoided, and checked once more<br/>after a day"]
    Save --> Swap["Swap failed or banned prompts<br/>out of days after today"]
```

A prompt passes with 7 shared names, including 2 easy ones (tier 1 or 2) and 2 harder ones (tier 3 to 5). The better of its two results is kept. The two lists also become the answer key used in scoring.

The checker needs both providers. It stops once the day's AI calls, players' included, reach 40, or half of `JUDGE_DAILY_CAP` if that is lower. A busy day therefore checks fewer prompts. Prompt ids in [`data/banned-prompts.json`](data/banned-prompts.json) are avoided as well. If a day cannot be filled without them, the avoided ones are allowed back.

When it starts and after each check, the server swaps prompts that failed the depth check, or are banned, out of days after today. Today's set never changes. A swap can leave three or more prompts of one twist, but never two spelling prompts, a repeated topic, or a repeat within 30 days.

## Configuration

`npm start` reads these from the environment or from `.env`. All of them are optional.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Port the server listens on |
| `DB_PATH` | `stackillion.db` | Path of the SQLite file |
| `JUDGE_BASE_URL` | none | Address of an OpenAI-style API. Used only when the next two are also set |
| `JUDGE_MODEL` | none | Model names, separated by commas, in the order to try them |
| `JUDGE_API_KEY` | none | Key for that API |
| `GEMINI_API_KEY` | none | Turns on Gemini as the second provider. It also works alone |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite,gemini-3.1-flash-lite` | Gemini models, in the order to try them |
| `JUDGE_DAILY_CAP` | `300` | AI calls allowed per game day (New York date) |
| `VET` | on | `0` turns the prompt checker off. It runs only when both providers are set |
| `TRUST_PROXY` | off | Where the visitor's address comes from. `1` uses `X-Forwarded-For`, `fly` uses `Fly-Client-IP`, and anything else uses the connection |
| `E2E_PORT` | `3187` | Port for the browser tests |

Fixed limits: each address may start 10 rounds a minute, and send 20 answers a minute and 300 a day. A round may use 14 judge calls, and the whole server 60 a minute. Cached answers and package lookups do not count as judge calls. A judge call counts once, even if several models are tried.

## Project structure

| Path | Contents |
| --- | --- |
| `server.js` | HTTP server, request limits, start-up and the prompt checker's timer |
| `lib/game.js` | Rounds, the clock, saved days, player counts and answer checking |
| `lib/judge.js` | Decides whether an answer is real and how rare it is |
| `lib/llm.js` | Calls the model providers in order |
| `lib/listed.js` | Looks up the tiers set by hand |
| `lib/match.js` | Points and name matching |
| `lib/packages.js` | npm and PyPI lookups |
| `lib/prompts.js` | Topics, twists and the prompt pool |
| `lib/days.js` | The daily pick and the mix rules |
| `lib/depth.js` | The prompt checker and its pass rule |
| `lib/limits.js` | Request limits and the daily call budget |
| `lib/restore.js` | Swaps in an uploaded database at start-up |
| `public/` | The page, canvas animation, sound and result screen |
| `public/day.js` | The game day in New York, used by the page and the server |
| `data/` | Hand-written prompts, tiers set by hand and banned prompts |
| `test/`, `e2e/` | Unit tests and browser tests |
| `docs/` | [Design decisions](docs/decisions.md) and images |

## Testing

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests. No network or keys needed |
| `npm run check` | Generates 365 days and fails if a prompt repeats within 30 days or a day breaks the mix |
| `npm run test:e2e` | Plays full rounds in Chrome at desktop size, at phone size and with reduced motion, using a fake judge. Run `npm ci` first |
| `npm run verify` | All three of the above |
| `npm run judge-check` | Sends about 80 known answers to the real judge and lists the ones it gets wrong. Uses your API quota |

The browser tests use the Chrome installed on your machine. They save screenshots and a report in `.verify/`, which Git ignores.

## Deployment

The live game runs on [Fly.io](https://fly.io) as one always-on machine with 256 MB of memory, in the `iad` region. The database is on a 1 GB volume mounted at `/data`. By Fly's prices in December 2026, that costs about $2.34 a month.

[`fly.toml`](fly.toml) and the [`Dockerfile`](Dockerfile) hold the setup. The provider settings (`JUDGE_BASE_URL`, `JUDGE_MODEL`, `JUDGE_API_KEY`, `GEMINI_API_KEY` and, if used, `GEMINI_MODEL`) are stored as Fly secrets.

```bash
fly deploy --ha=false
```

`--ha=false` keeps it to one machine, which the single SQLite file needs. Do not run `fly launch`: it can rewrite `fly.toml` so that the machine stops when idle.

### Restoring a database

Upload the file next to the live one, then restart:

```bash
fly ssh sftp put <file> /data/stackillion.db.restore
fly machine restart
```

At start-up the server runs SQLite's `quick_check` on the upload. If it passes, it replaces the database and the old file is kept as `stackillion.db.before-restore`. If it fails, it is renamed `stackillion.db.restore-rejected` and nothing else changes. `sftp put` does not overwrite a file, so delete a partial upload before trying again.

## Running it day to day

| Task | Command |
| --- | --- |
| Deploy the checked-out code | `fly deploy --ha=false` |
| Read the logs | `fly logs` |
| See the next 14 days and their check results | `fly ssh console -C "node /app/scripts/preview-days.mjs"` |
| Replace every day after today | `fly ssh console -C "node /app/scripts/preview-days.mjs --reroll"` |
| List answers the two models rated far apart | `fly ssh console -C "node /app/scripts/review-tiers.mjs"` |
| Count the rows in each table | `fly ssh console -C "node /app/scripts/db-counts.mjs /data/stackillion.db"` |

The server swaps out failed and banned prompts by itself when it starts and after each check. Reroll after changing topics or prompts. Today's prompts never change. For a local database, use `npm run preview-days` and `npm run preview-days -- --reroll`.

## Limitations

- **Free model quotas.** The judge runs on free tiers. When the main model's quota runs out, a smaller model takes over, and its decisions can be worse. After 300 judge calls in a day, open prompts accept only answers the game has already judged or has listed, until the next game day.
- **Hand-written prompts need a model.** Wikipedia cannot check "a device with a USB port". With no model available, these prompts accept nothing new.
- **Ratings are estimates.** Two models can rate the same answer differently. The cache makes a rating consistent, not correct. A real answer can also be rejected.
- **Some answer keys are thin or missing.** About 20 prompts are checked a day, soonest days first, so a new prompt can be played before it is checked. Some prompts have few shared answers. The judge's rating then stands alone.
- **A rating stays for the day.** If an answer's first rating of the day is wrong, everyone who gives it that day gets the same points.
- **Package scores follow downloads.** Downloads include installs as a dependency, so an obscure package can look popular. Prompts such as "a package for testing" match words in the package's description, which can be wrong both ways.
- **One server, one disk, one region.** If it goes down, the game is down. Fly takes daily snapshots of the volume, but there is no copy outside Fly. Request limits are kept in memory and reset on a restart.
- **No accounts.** Your history and player id are in the browser's `localStorage`. Clearing it, or using another browser, makes you a new player. That allows a second round on the same day, so one person can skew the player shares.
- **Few players so far.** The shares on screen do not say much yet.
- **English only.**

## Results

Measured during development:

- **Rarity from Wikipedia page views did not work.** Of 20 answers with a known tier, page views ranked 11 wrongly, 10 of them as too rare. They were removed.
- **The pass rule for prompts was set from data.** I labelled 36 checked prompts as broad or narrow, then changed the rule so that 22 of 37 pass, up from 9. Every prompt labelled narrow still fails.
- **The prompt checker stopped wasting quota.** With one provider out of quota, it had spent 82 calls to get 2 scores. It now counts only calls that were answered and pauses after a miss.
- **New products are rated sensibly.** Both models rated Grok as rare. A four-line list fixed that: it went from 85 points to 30, with no model call.

The reasons behind the main choices are in [docs/decisions.md](docs/decisions.md).

## What I learned

I thought a trivia game would be a small project. There was a lot more to consider than I expected.

- Plan before building. Writing a short plan for each feature, and splitting it into steps I could finish and test, made the big changes manageable. Deciding what to leave out was part of the plan too.
- Simulate a scoring rule before shipping it. When players' counts moved the score, the same answer paid differently depending on when you played. A simulation showed me that before release.
- Play your own game. Every test was passing when I played a round and saw Dijkstra scored as a rare answer. The tests couldn't tell me the scoring felt wrong.
- Measure before trusting an idea. Using Wikipedia page views for rarity sounded sensible until I checked it against 20 answers and it got 11 wrong.
- Free services have limits, and the limits shape the design. I had to add caching, a daily budget and a second provider just to keep the judge answering.
- Getting it online is its own job. Keys, backups, restarts and cost all needed thinking about before anyone else could play.

If I started again, I would test the riskiest part first, which here was whether a model could judge answers fairly on a free plan.

## Contributing

Bug reports, wrong decisions and new topics are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
