# Design decisions

The choices that still shape the code, and why they were made. All date from December 2026.

## Judging answers

**A model judges answers instead of a hand-written list.** Lists rejected correct answers nobody had thought to add. The judge accepts any real member of the category. It is lenient on purpose: an answer is never rejected only because the answer key lacks it.

**Letter and spelling rules are checked in code.** Models are unreliable at them, and the check costs no quota.

**Verdicts are cached for good.** The same answer to the same prompt must not change from one player to the next. This makes verdicts consistent, not correct.

**Two free providers, then Wikipedia.** One provider's free quota ran out after about ten calls in a row. Models are tried in order, so a rate-limited or retired one hands over to the next. Wikipedia often finds the wrong article, so when models are configured it can accept an answer but not reject one.

**A misspelling gets a suggestion, not a pass.** The player confirms with Enter. A drop-down of answers was ruled out, because it would reveal the rare ones.

**One name per answer.** "git rebase" and "rebase" once split the player counts, which made common answers look rare. Counts are merged under a normalized key when they are read. The judge is also shown names already in use and asked to reuse them.

## Rating rarity

**Ratings are made before play where possible.** Rating each answer alone gave uneven results: Grok came out rarer than Claude. The vetter already asked two models for tiered lists, so those lists are kept as an answer key at no extra cost. Asking the main model again about answers a fallback had judged was rejected. It costs quota and still rates answers in isolation.

**An answer has one tier per topic.** Of 16 names rated on several prompts of one topic, 10 had different tiers. When the ratings differ, the most common one counts. The other rule tried, the open prompt's rating or else the average, gave all 10 the rarer tier. It put C# and Snapchat at 30 points instead of 10, and a third model's ratings of the 10 were closer to the common tier on 6 and to the rarer one on 3. The cost is that a name rated easy on a narrow prompt also scores low on the open one. As more prompts are rated, a tier can only move towards common.

**An answer missing from a full key gets tier 3 or higher.** Two models listing up to 30 answers each and both leaving it out suggests it is not common. A full key has 12 shared names. This number is separate from the depth rule.

**A few tiers are set by hand.** The models have not caught up with some new products. A hand-kept table for everything was rejected as too much upkeep, so the list is only for misses found in play or by checking ratings against public counts.

**Wikipedia page views do not affect scores.** Of 20 answers with a known tier, page views ranked 11 wrongly, 10 of them too rare. People rarely look up the tools they use. The ranges overlap, so no threshold fixes it.

**Scores snap to fixed levels.** Every final score is 10, 15, 30, 60, 85 or 100, so a score always has a name.

**Points are fixed for the day.** The first accepted use of an answer saves its points, and every player who gives it that day gets them. Player shares stay on screen and do not change points. Package prompts still score by downloads. The points used to blend the rating with player counts, so the same answer paid differently depending on when you played. A lower player weight was rejected. At a weight of 10, a 100-point answer drops to 85 once 1 of 2 players gives it. At 25, it drops after 2 of 4. Fixed ratings with a manual check are also the closest to Krillion's FAQ.

**Outside measures of rarity are not used.** Word frequency from `wordfreq` disagreed with our tiers on 29% of pairs over 258 answers. Stack Overflow tag counts disagreed on about 1 in 6 pairs of programming languages. Google Trends has an apply-only alpha API, and low search volumes show as 0 or as noise. Hacker News mentions and Wikipedia page views each disagree with our tiers on about 1 in 6 pairs, and page views fail on programming concepts. These counts are used offline, to find ratings worth checking by hand. They never set a score.

**Doubtful ratings are checked by hand.** A maintenance script lists answers that the two models rated two or more tiers apart. Corrections go in `data/listed-answers.json`.

## Prompts

**Prompts are topics plus twists.** Narrow topics get fewer twists, set by topic. Vague topics such as gadgets have no letter twists, because one model lists products and the other lists kinds of device, and nothing matches.

**Most prompts should not be spelling puzzles.** A player found the game narrow because every prompt had a letter rule. Our schedule had 3 to 7 letter or spelling prompts a day. In 360 Krillion prompts over 52 days, about 11% were spelling prompts, and 46 of the 52 days had at most one. A day now has at most one, on about half the days. A cap of two was rejected because it is still above Krillion's rate.

**Twists about meaning are written by hand.** 157 prompts in `data/prompts.json` add nine kinds of twist. A day takes at most two of one kind and at least two prompts for non-programmers, with a package prompt on about a third of days. We did not copy Krillion's prompts.

**The day starts at 12:00 am in New York.** It follows summer time, so one day a year has 25 hours and one has 23.

**Product lines, not models.** For gadgets, consoles and retro products, "iPhone 15 Pro Max" counts as "iPhone". Telling the judge "never a model" made it reject models, so the rule says what a model counts as.

**Depth is measured by agreement.** One model asked for 30 answers pads the list with variants. Checking names against Wikipedia was noisy and rate-limited. Names that two providers both give were the most reliable signal.

**The depth rule is 7 shared names, 2 easy and 2 harder.** It was set from 36 prompts labelled broad or narrow. The first guess, 12 shared names, rejected good prompts such as "an app that starts with S". A separate minimum for rare names was dropped, because that prompt had 13 shared names and none rare.

**A failed prompt gets one more try.** Early scores taken when quota was nearly gone were noise: broad prompts went from 1 shared name to between 9 and 12 when scored again. A failing prompt is avoided at once, scored again after a day, and keeps the better score.

**Weak prompts are swapped out unattended.** When it starts and after each vetting, the server replaces failed and banned prompts in days after today. Manual rerolls were rejected, because the game has to run without anyone watching. A swap can leave three or more prompts of one twist, but never two spelling prompts, a repeated topic, or a repeat within 30 days.

**Today's prompts never change.** Everyone must play the same set, so a swap or a reroll replaces only later days.

## Quota and fair play

**One daily budget of 300 calls, kept in the database.** The judge and the vetter share it, and a restart does not reset it.

**The vetter stops at 40 calls.** It shares the main model's free daily requests with players, and players come first. It counts only answered calls and pauses for 15 minutes after a miss.

**One round a day for each browser.** The server links a random id in `localStorage` to that day's round, so starting again returns the same round with its clock still running. Limiting by address was rejected, because people on one network share it. Clearing the browser's data still gets a new round, which only accounts would prevent.

**The proxy header is trusted only when configured.** Anyone can send `X-Forwarded-For`. On Fly.io the server reads `Fly-Client-IP`, which Fly's proxy sets.

## Platform

**Node built-ins only, with SQLite.** One process and one file are enough for this load. The only development dependency is Playwright.

**Fly.io, one machine, always on.** The game needs a process that keeps running for the vetter, and a disk that survives deploys. Serverless hosts lack the disk, and free tiers elsewhere sleep or wipe it. The cost was about $2.34 a month, within Fly's $5 free allowance at the time.

**Merging to `main` deploys.** GitHub Actions runs the unit tests, the browser tests and a build of the Docker image first, and deploys only if all pass. The deploy compares `main` with the commit that is live, not with the last push, so a failed deploy is picked up by the next one. Changes to docs and tests alone do not restart the game.

**A database is restored at start-up.** Replacing a SQLite file while it is open is unsafe, so an upload waits next to it and is checked and swapped in at the next start.

## Interface

**The prompt is centred until a block drops, then moves to the top.** In the corner it was easy to miss. Keeping it centred all the time, with the tower pushed lower, was rejected because it hides too much of the tower.

**The server owns the clock and sends one prompt at a time.** The browser cannot see prompts early or stop the timer.

**Sounds are made in code.** There are no audio files to license or download. Countdown and ticking sounds were removed after play-testing. Sound has its own switch, separate from the reduced-motion setting.
