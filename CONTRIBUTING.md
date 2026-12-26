# Contributing

The [README](README.md) explains how the game works. This page covers making a change.

## Set-up

You need Node 22.13 or newer. The browser tests also need Google Chrome.

```bash
git clone https://github.com/iamarunavo/stackillion.git
cd stackillion
npm ci       # Playwright, for the browser tests only
npm start    # http://localhost:3000
```

### Running without API keys

The game starts without keys. Package prompts work as normal. Open prompts fall back to Wikipedia, which rejects some correct answers and gives no rarity rating, so most accepted answers start at 60 points. Hand-written prompts accept only listed answers.

To work on the page without any network calls to a judge, use the test server. It accepts any answer that contains `xqk` and follows the prompt's letter or spelling rule:

```bash
PORT=3100 node e2e/server.mjs
```

In PowerShell, run `$env:PORT=3100; node e2e/server.mjs`.

To use the real judge, add keys to `.env` as shown in the [quick start](README.md#quick-start). Never commit that file.

## Tests

Run `npm run verify` before you open a pull request. It runs the unit tests, the year-long day check and the browser tests. If you change the page, look at the screenshots it leaves in `.verify/`.

For a bug, write a test that fails first, then fix it. Unit tests must not use the network: pass a fake `fetcher` or `judge`, as the existing tests do.

## Branches, commits and pull requests

- Do not commit to `main`. Name branches `type/topic`, for example `fix/rarity-page-views`. Types are `feat`, `fix`, `refactor`, `test`, `docs` and `chore`.
- Title commits and pull requests `type(scope): subject`, for example `fix(judge): stop page views rating common answers as rare`.
- Keep commits small. Each one should pass the tests, with a fix and its test together.
- In the pull request, say why, what changed and how you checked it. Leave unrelated changes for another branch.

## Adding a topic or twist

Topics are rows in `TOPICS` in [`lib/prompts.js`](lib/prompts.js):

```js
['database', 'a database', ['database'], 'initial', { relational: 'that is relational', nosql: 'that is NoSQL' }],
```

The parts are:

1. The topic id. Saved scores and player counts use it, so do not rename an existing one.
2. The words after "Name" in the prompt.
3. Words the Wikipedia fallback looks for in an article's opening.
4. The automatic twists: `full` (letters and all spelling rules), `spelling` (letters, with and without a letter), `initial` (starting letters), `digits`, or `any` (none). Give narrow or vague topics fewer twists.
5. Hand-written twists, as `id: 'wording'`. Leave it out if there are none.
6. Optional settings. `{ lines: true }` is for products with many models, so that "iPhone 15 Pro Max" counts as "iPhone".

Then check it:

```bash
npm test
npm run check
npm run preview-days -- --reroll   # rebuild your local days after today
npm run preview-days -- --vet 5    # score 5 prompts; needs both providers and uses quota
```

Days that are already saved do not change until a reroll.

## Adding or removing a prompt

Hand-written prompts are in [`data/prompts.json`](data/prompts.json), one per line:

```json
{"topic":"device","id":"usb","twist":"object","casual":true,"text":"Name a type of device with a USB port"},
```

- `topic`: a day takes each topic once, so reuse an existing topic where it fits. Answers to `device`, `part` and `product` are named by product line.
- `id`: unique within the topic. Saved data uses `topic:id`, here `device:usb`, so do not rename one.
- `twist`: one of `plain`, `object`, `does`, `not`, `when`, `pick`, `look`, `place` or `pop`.
- `casual`: `true` if a non-programmer can answer it.
- `text`: starts with "Name " and is unique. Write it so that nobody can argue about what fits.

The last line has no comma. A model has to judge these prompts, so try a right and a wrong answer in `judge-check` (see below).

To remove a prompt, delete its line. To keep any prompt out of new days, including a generated one, add its id to [`data/banned-prompts.json`](data/banned-prompts.json):

```json
["hardware:any", "web:browser"]
```

A saved day holds its own copy of each prompt. The server swaps banned prompts out of days after today after its next vetting. If the vetter is off, run `npm run preview-days -- --reroll`. A deleted prompt that is not banned stays in saved days until a reroll.

Check the result:

```bash
npm test
npm run check
npm run judge-check -- <guesses>   # only your new cases; uses quota
```

## Correcting a rating

1. Run `node scripts/review-tiers.mjs`. It lists answers on today's and later days that the two models rated two or more tiers apart. It reads `DB_PATH`, or `stackillion.db`, and changes nothing. On Fly, use `fly ssh console -C "node /app/scripts/review-tiers.mjs"`.
2. Add a line to [`data/listed-answers.json`](data/listed-answers.json) with the name, the tier (1 to 5) and the topic ids:

   ```json
   { "name": "Grok", "tier": 2, "topics": ["ai", "app"] }
   ```

   Tiers 1 to 5 score 10, 30, 60, 85 and 100 points. On a prompt with no qualifier, or with only a letter or spelling rule, a listed name is accepted without asking the judge. List only names that belong to the topic.
3. Run `npm test`, `npm run check` and `npm run judge-check -- <name>`, then restart or deploy.

Points already given today do not change. The correction counts from the next day.

## Changing the judge

The judge's instructions are in `SYSTEM` in [`lib/judge.js`](lib/judge.js).

1. Add a case to `CASES` in [`scripts/judge-check.mjs`](scripts/judge-check.mjs) that shows the problem.
2. Run only that case, by naming the guess: `npm run judge-check -- Figma`.
3. Make the change, then run the full set with `npm run judge-check`.

The full set makes about 80 model calls. They use the same provider quota as a running game but are not counted in `JUDGE_DAILY_CAP`. A free tier may allow only about 100 requests a day per model, so run the full set once, near the end.

Verdicts are saved for good. After a change, clear your local ones with `node scripts/judge-cache.mjs clear`, or only the matching ones with `node scripts/judge-cache.mjs clear figma`.

If the judge accepts an answer but gets its rarity wrong, [correct the rating](#correcting-a-rating) instead.

## Comments in code

Comment on intent that is not obvious, limits set by an outside service, and what a public function promises. Do not describe what the next line does or what you changed. If code needs a long explanation, simplify the code.

## Reporting a bad verdict

Open an issue with:

- the exact prompt and the date
- what you typed
- what the game said, including the points
- what you expected, with a link if the answer is obscure

## License

Contributions are accepted under the same [MIT license](LICENSE) as the project.
