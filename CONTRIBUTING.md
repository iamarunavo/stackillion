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

The game starts without keys. Package prompts work as normal. Open prompts fall back to Wikipedia, which rejects some correct answers and gives no rarity rating, so most accepted answers start at 60 points.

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

Days that are already saved do not change until a reroll. To keep one prompt out of new days, add its id, such as `"hardware:any"`, to `data/banned-prompts.json`.

## Changing the judge

The judge's instructions are in `SYSTEM` in [`lib/judge.js`](lib/judge.js).

1. Add a case to `CASES` in [`scripts/judge-check.mjs`](scripts/judge-check.mjs) that shows the problem.
2. Run only that case, by naming the guess: `npm run judge-check -- Figma`.
3. Make the change, then run the full set with `npm run judge-check`.

The full set makes about 50 model calls. They use the same provider quota as a running game but are not counted in `JUDGE_DAILY_CAP`. A free tier may allow only about 100 requests a day per model, so run the full set once, near the end.

Verdicts are saved for good. After a change, clear your local ones with `node scripts/judge-cache.mjs clear`, or only the matching ones with `node scripts/judge-cache.mjs clear figma`.

If the judge accepts a new product but gets its rarity wrong, add a line to [`data/listed-answers.json`](data/listed-answers.json) instead, with its name, tier (1 to 5) and topic ids. Restart the server afterwards.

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
