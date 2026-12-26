import { mkdirSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { buildPool } from '../lib/prompts.js';
import { solve } from './support.mjs';

const SHOTS = '.verify';
mkdirSync(SHOTS, { recursive: true });

const pool = buildPool();
// An answer the stub judge accepts. Package prompts are skipped so a run never needs the registries.
const answerFor = text => {
  const prompt = pool.find(p => p.text === text);
  return prompt?.kind === 'open' ? solve(prompt) : null;
};
const metres = async page => Number((await page.locator('#height').textContent()).replace(/\D/g, ''));
/** Waits for the height to finish counting up to the score. */
const heightSettled = page => expect.poll(async () => await metres(page) - 10 * parseInt(await page.locator('#score').textContent())).toBe(0);
const painted = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
const shot = (page, testInfo, name) => page.screenshot({ path: `${SHOTS}/${name}-${testInfo.project.name}.png` });

/**
 * Records in the page whether #height changed while the newest block was still falling, so a slow run can't miss it.
 * A block's tag first shows when it lands; the climb can hide it again a frame later.
 */
const watchHeight = page => page.evaluate(() => {
  const height = document.getElementById('height'), tags = document.getElementById('tags');
  const blocks = tags.childElementCount, start = height.textContent;
  let landed = false;
  window.heightMovedEarly = false;
  window.heightWatch?.disconnect();
  window.heightWatch = new MutationObserver(() => {
    landed ||= tags.childElementCount > blocks && !tags.lastElementChild.hidden;
    if (height.textContent !== start && !landed) window.heightMovedEarly = true;
  });
  window.heightWatch.observe(height, { childList: true, characterData: true, subtree: true });
  window.heightWatch.observe(tags, { attributes: true, attributeFilter: ['hidden'], subtree: true });
});

/** Starts a round and returns the parts a pause test needs, with a count of the prompts asked for. */
async function startRound(page) {
  const asked = { count: 0 };
  page.on('request', r => { if (r.url().endsWith('/api/next')) asked.count++; });
  await page.goto('/');
  await page.locator('#start').click();
  await expect(page.locator('#skip')).toBeEnabled();
  return { asked, prompt: page.locator('#q'), climb: page.locator('#climb'), input: page.locator('#a') };
}

test('the title screen offers the game', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Stackillion' })).toBeVisible();
  await expect(page.locator('#start')).toBeVisible();
  await painted(page);
  await shot(page, testInfo, 'title');
});

test('a full round: the stack grows after each landing and the result panel is complete', async ({ page }, testInfo) => {
  const reduced = testInfo.project.name === 'reduced-motion';
  await page.goto('/');
  await page.locator('#start').click();

  const prompt = page.locator('#q'), climb = page.locator('#climb');
  await expect(prompt).not.toBeEmpty();
  expect(await prompt.evaluate(el => getComputedStyle(el).fontFamily), 'the prompt must not use the pixel font').not.toMatch(/silkscreen/i);

  let answered = 0, sawPop = false;
  for (let i = 0; i < 7; i++) {
    const text = (await prompt.textContent()).trim();
    const answer = answerFor(text);
    if (!answer || i === 1) {
      await page.locator('#skip').click();
    } else {
      await heightSettled(page); // an early Climb leaves the last count running
      const before = await metres(page);
      await page.locator('#a').fill(answer);
      await watchHeight(page);
      await page.locator('#a').press('Enter');
      await expect.poll(() => metres(page), { message: `height after "${answer}"`, timeout: 8000 }).toBeGreaterThan(before);
      expect(await page.evaluate(() => window.heightMovedEarly), 'height must not change before the block lands').toBe(false);
      sawPop ||= (await page.locator('.pop').count()) > 0;
      answered++;
      if (answered === 1) {
        await shot(page, testInfo, 'climb');
        await page.waitForTimeout(800);
        await shot(page, testInfo, 'mid-round');
        await page.waitForTimeout(1000); // the climb is over, so the stack is back above the dock
        await shot(page, testInfo, 'pause');
      }
    }
    await expect(climb).toHaveText(i < 6 ? '▲ Climb' : '▲ See your stack');
    await expect(page.locator('#end')).toBeHidden();
    if (i === 6) await heightSettled(page);
    await climb.click();
    if (i < 6) await expect(prompt).not.toHaveText(text, { timeout: 8000 });
  }
  expect(answered, 'today has no judged prompt to answer').toBeGreaterThan(0);
  expect(sawPop, reduced ? 'the +N m pop showed under reduced motion' : 'the +N m pop never showed').toBe(!reduced);

  const score = (await page.locator('#score').textContent()).trim();
  await expect(page.locator('#end')).toBeVisible({ timeout: 12_000 });
  await expect(page.locator('#when')).toHaveText(/^Stack #\d+/);
  await expect(page.locator('#rank')).not.toBeEmpty();
  await expect(page.locator('#total')).toContainText(score); // the count-up has finished
  await expect(page.locator('#total')).toContainText(/\d[\d,]* m/);
  await expect(page.locator('#log li')).toHaveCount(7);
  await expect(page.locator('#ladder li')).toHaveCount(5);
  await expect(page.locator('#ladder li.on')).toHaveCount(1);
  await expect(page.locator('#histNote')).not.toBeEmpty();

  await page.waitForTimeout(reduced ? 200 : 2200); // let the racks finish booting before the picture
  await shot(page, testInfo, 'result');
  const sideways = await page.evaluate(() => {
    const end = document.getElementById('end');
    return document.documentElement.scrollWidth > innerWidth || end.scrollWidth > end.clientWidth;
  });
  expect(sideways, 'the result panel scrolls sideways').toBe(false);
  await page.locator('#end').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await shot(page, testInfo, 'result-scrolled');

  await expect(page.locator('#nextStack')).toHaveText(/^Next stack in \d/);
  await expect(page.locator('#again')).toBeHidden();
  const total = await page.locator('#total').textContent();
  await page.reload();
  await expect(page.locator('#start')).toHaveText("▲ See today's stack");
  await page.locator('#start').click();
  await expect(page.locator('#end')).toBeVisible();
  await expect(page.locator('#log li')).toHaveCount(7);
  await expect(page.locator('#total')).toHaveText(total);
  await expect(page.locator('#dock')).toBeHidden();
});

test('a reload in the middle of a round carries on from the same place', async ({ page }) => {
  const { climb } = await startRound(page);
  await page.locator('#skip').click();
  await climb.click();
  await expect(page.locator('#num')).toHaveText('Prompt 2 of 7');
  await page.reload();
  await expect(page.locator('#start')).toHaveText('▲ Carry on');
  await page.locator('#start').click();
  await expect(page.locator('#num')).toHaveText('Prompt 2 of 7');
  await expect(page.locator('.tag:visible')).toHaveText(['missed']);
});

test('the result screen offers the new stack once the day has turned', async ({ page }) => {
  await page.route('**/api/start', async route => {
    const reply = await (await route.fetch()).json();
    const results = Array.from({ length: 7 }, () => ({ name: null, points: 0 }));
    await route.fulfill({ json: { ...reply, date: '2026-12-24', results } });
  });
  await page.goto('/');
  await page.locator('#start').click();
  await expect(page.locator('#nextStack')).toHaveText("Today's stack is ready.");
  await page.unroute('**/api/start');
  await page.locator('#again').click();
  await expect(page.locator('#num')).toHaveText('Prompt 1 of 7');
  await expect(page.locator('#height')).toHaveText('0 m');
});

test('the round waits after a prompt, with no clock, until Climb is clicked', async ({ page }) => {
  const { asked, prompt, climb, input } = await startRound(page);
  const text = await prompt.textContent();
  const dockBefore = await page.locator('#dock').boundingBox();
  await page.waitForTimeout(1200); // use up some of this prompt's clock
  await page.locator('#skip').click();
  await expect(climb).toBeFocused();
  await expect(input).toBeHidden();
  await expect(page.locator('#time')).toBeEmpty();
  expect(await page.locator('#dock').boundingBox(), 'the dock must not move or resize').toEqual(dockBefore);
  expect((await climb.boundingBox()).height).toBeGreaterThanOrEqual(44);

  await page.waitForTimeout(3500); // long enough that any automatic move would have happened
  await expect(prompt).toHaveText(text);
  await expect(page.locator('#msg')).toHaveText('Skipped.');
  await expect(climb).toBeVisible();
  expect(asked.count, 'the next prompt was asked for during the pause').toBe(1);

  const reply = page.waitForResponse('**/api/next');
  await climb.click();
  expect((await (await reply).json()).remaining).toBeGreaterThan(24.9);
  await expect(page.locator('#num')).toHaveText('Prompt 2 of 7');
  await expect(page.locator('#time')).toHaveText(/^2[45]s$/);
  await expect(climb).toBeHidden();
  await expect(input).toBeFocused();
  expect(await page.locator('#dock').boundingBox()).toEqual(dockBefore);
});

test('Enter climbs, but the Enter that dropped the block does not, even held down', async ({ page }) => {
  const { asked, prompt, climb, input } = await startRound(page);
  for (let i = 0; !answerFor((await prompt.textContent()).trim()); i++) {
    await page.locator('#skip').click();
    await climb.click();
    await expect(page.locator('#num')).toHaveText(`Prompt ${i + 2} of 7`);
  }
  const before = asked.count;
  await input.fill(answerFor((await prompt.textContent()).trim()));
  await page.keyboard.down('Enter');
  await expect(climb).toBeFocused();
  for (let i = 0; i < 5; i++) await page.keyboard.down('Enter'); // a second down without an up is a key repeat
  await page.keyboard.up('Enter');
  await page.waitForTimeout(300);
  await expect(climb).toBeVisible();
  expect(asked.count).toBe(before);

  await page.keyboard.press('Enter');
  await expect(input).toBeFocused();
  await expect.poll(() => asked.count).toBe(before + 1);
});

test('a double click on Skip or Climb counts once', async ({ page }) => {
  const { asked, climb } = await startRound(page);
  const middle = async target => { const b = await target.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const [x, y] = await middle(page.locator('#skip'));
  await page.mouse.dblclick(x, y, { delay: 60 });
  await expect(climb).toBeVisible();
  await page.waitForTimeout(700); // past the system double-click time
  await expect(climb).toBeVisible();
  expect(asked.count).toBe(1);

  await page.mouse.dblclick(x, y, { delay: 60 }); // the right end of Climb covers Skip
  await expect(page.locator('#num')).toHaveText('Prompt 2 of 7');
  await page.waitForTimeout(700);
  await expect(page.locator('#skip')).toBeVisible();
  expect(asked.count).toBe(2);
});

/** Starts a round on a prompt the stub judge can answer, with only two seconds on its clock. */
async function startShortRound(page) {
  await page.route('**/api/next', async route => {
    const response = await route.fetch(), json = await response.json();
    if (answerFor(json.text)) json.remaining = 2; // package prompts keep their clock, so they can be skipped
    await route.fulfill({ response, json });
  });
  const guesses = [];
  page.on('request', r => { if (r.url().endsWith('/api/answer')) guesses.push(r.postDataJSON().guess); });
  const round = await startRound(page);
  let text = await round.prompt.textContent();
  for (let i = 0; !answerFor(text); i++) {
    await page.locator('#skip').click();
    await round.climb.click();
    await expect(page.locator('#num')).toHaveText(`Prompt ${i + 2} of 7`);
    text = await round.prompt.textContent();
  }
  return { ...round, guesses, valid: answerFor(text), asks: round.asked.count, msg: page.locator('#msg'), score: page.locator('#score') };
}

/** Holds each answer back until the clock is over; the server still gets it in time. */
const slowAnswers = (page, reply) => page.route('**/api/answer', async route => {
  const response = await route.fetch();
  await new Promise(done => setTimeout(done, 3000));
  await route.fulfill({ response, ...reply });
});

test('a valid answer left in the box is submitted when time runs out', async ({ page }) => {
  const { climb, input, guesses, valid, score } = await startShortRound(page);
  await input.fill(valid);
  await expect(climb).toBeFocused();
  await expect(score).not.toHaveText('0 pts');
  expect(guesses).toEqual([valid]);
});

test('a wrong answer left in the box ends the prompt after one check', async ({ page }) => {
  const { climb, input, guesses, msg, score } = await startShortRound(page);
  await input.fill('visual studio code');
  await expect(climb).toBeFocused();
  await expect(msg).toHaveText('Out of time.');
  await expect(score).toHaveText('0 pts');
  expect(guesses).toEqual(['visual studio code']);
});

test('an empty box ends the prompt with no check', async ({ page }) => {
  const { climb, guesses, msg } = await startShortRound(page);
  await expect(climb).toBeFocused();
  await expect(msg).toHaveText('Out of time.');
  expect(guesses).toEqual([]);
});

test('a rejected guess still in the box is not checked again', async ({ page }) => {
  const { climb, input, guesses, msg } = await startShortRound(page);
  await input.fill('visual studio code');
  await input.press('Enter');
  await expect(climb).toBeFocused();
  await expect(msg).toHaveText('Out of time.');
  expect(guesses).toEqual(['visual studio code']);
});

test('a failed check when time runs out ends the prompt', async ({ page }) => {
  await page.route('**/api/answer', route => route.fulfill({ status: 500, json: { error: 'boom' } }));
  const { climb, input, guesses, valid, msg } = await startShortRound(page);
  await input.fill(valid);
  await expect(climb).toBeFocused();
  await expect(msg).toHaveText('Out of time.');
  expect(guesses).toEqual([valid]);
});

test('a check that outlasts the clock is sent once and its accepted result scores', async ({ page }) => {
  await slowAnswers(page);
  const { climb, input, guesses, valid, score } = await startShortRound(page);
  await input.fill(valid);
  await input.press('Enter');
  await expect(climb).toBeFocused();
  await expect(score).not.toHaveText('0 pts');
  expect(guesses).toEqual([valid]);
});

test('a suggestion that arrives after the clock ended is not submitted', async ({ page }) => {
  await slowAnswers(page, { json: { correct: false, suggestion: 'another name' } });
  const { climb, input, guesses, msg } = await startShortRound(page);
  await input.fill('visual studio code');
  await input.press('Enter');
  await expect(climb).toBeFocused();
  await expect(msg).toHaveText('Out of time.');
  expect(guesses).toEqual(['visual studio code']);
});

test('typing on after an answer was taken at time-up does not press Climb', async ({ page }) => {
  await slowAnswers(page); // the result arrives while the player is still typing
  const { asked, asks, climb, input, guesses, valid, score } = await startShortRound(page);
  await input.fill(valid);
  await expect.poll(() => guesses.length, { intervals: [50] }).toBe(1);
  await input.pressSequentially(' and more words typed late, long after the clock ran out ', { delay: 90 });
  await expect(climb).toBeFocused();
  await expect(score).not.toHaveText('0 pts');
  expect(asked.count).toBe(asks);
  expect(guesses).toEqual([valid]);
});

test('running out of time while typing pauses without climbing', async ({ page }) => {
  const { asked, asks, climb, input, msg } = await startShortRound(page);
  await input.pressSequentially('visual studio code and more ', { delay: 90 });
  await expect(climb).toBeFocused();
  await expect(msg).toHaveText('Out of time.');
  expect(asked.count).toBe(asks);
});

test('a session that expired during the pause shows the error and does not hang', async ({ page }) => {
  const { climb } = await startRound(page);
  await page.locator('#skip').click();
  await expect(climb).toBeFocused();
  await page.route('**/api/next', route => route.fulfill({ status: 409, json: { error: 'unknown session' } }));
  await climb.click();
  await expect(page.locator('#msg')).toHaveText('Lost the game server (unknown session). Reload to carry on.');
  await expect(climb).toBeVisible();

  await page.unroute('**/api/next');
  await climb.click(); // a passing fault can be retried
  await expect(page.locator('#num')).toHaveText('Prompt 2 of 7');
});

test('misses in a row share one label', async ({ page }) => {
  await page.goto('/');
  await page.locator('#start').click();
  for (let i = 0; i < 2; i++) {
    await expect(page.locator('#skip')).toBeEnabled();
    await page.locator('#skip').click();
    await expect(page.locator('#climb')).toBeVisible({ timeout: 8000 });
    if (i === 0) await expect(page.locator('.tag:visible')).toHaveText(['missed']);
    if (i === 0) await page.locator('#climb').click();
  }
  await expect(page.locator('.tag:visible')).toHaveText(['missed ×2']);
});

test('bright parts of the scene are drawn into the glow layer', async ({ page }) => {
  await page.goto('/');
  await painted(page);
  const lit = await page.evaluate(() => {
    const glow = document.getElementById('glow');
    const pixels = glow.getContext('2d').getImageData(0, 0, glow.width, glow.height).data;
    return pixels.some((value, i) => i % 4 === 3 && value > 0);
  });
  expect(lit, 'the glow canvas is empty or missing').toBe(true);
});

test('the sound button mutes the game, keeps typing in the answer box, and is remembered', async ({ page }) => {
  await page.addInitScript(() => {
    window.sounds = 0;
    for (const name of ['createOscillator', 'createBufferSource']) {
      const make = AudioContext.prototype[name];
      AudioContext.prototype[name] = function () { window.sounds++; return make.call(this); };
    }
  });
  const sounds = () => page.evaluate(() => window.sounds);
  await page.goto('/');
  const button = page.locator('#sound'), prompt = page.locator('#q');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#start').click();
  await expect(prompt).not.toBeEmpty();
  await expect.poll(sounds, { message: 'Start made no sound' }).toBeGreaterThan(0);

  await page.locator('#a').fill('ab');
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.type('c');
  await expect(page.locator('#a'), 'typing after the sound button must reach the answer box').toHaveValue('abc');

  const before = await sounds(), text = await prompt.textContent();
  await page.locator('#skip').click();
  await page.locator('#climb').click();
  await expect(prompt).not.toHaveText(text, { timeout: 8000 });
  expect(await sounds(), 'a muted miss and prompt made sound').toBe(before);

  await page.reload();
  await expect(page.locator('#sound')).toHaveAttribute('aria-pressed', 'false');
});

const overlaps = async (one, other) => {
  const a = await one.boundingBox(), b = await other.boundingBox();
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
};

test('the side link opens the scoring and limits page', async ({ page }, testInfo) => {
  await page.goto('/');
  const link = page.getByRole('link', { name: 'How scoring works' });
  await expect(link).toHaveAttribute('href', '/about.html');
  await link.click();
  await expect(page.getByRole('heading', { name: 'How scoring works' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Known limits' })).toBeVisible();
  const limits = page.getByRole('list', { name: 'Known limits' }).getByRole('listitem');
  await expect(limits).toContainText([/Either can be wrong/, /real answer can be rejected/, /daily limit/, /few players/, /download counts/]);
  await expect(limits).toHaveCount(5);
  await shot(page, testInfo, 'about');
  await page.getByRole('link', { name: 'Back to the game' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('#start')).toBeVisible();
});

test('on a narrow screen the side link stays clear of the controls and hides during a round', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  const link = page.locator('#about'), prompt = page.locator('#q');
  await expect(link).toBeVisible();
  for (const other of ['#sound', '#start']) expect(await overlaps(link, page.locator(other)), `title screen: ${other}`).toBe(false);

  await page.locator('#start').click();
  for (let i = 0; i < 7; i++) {
    await expect(page.locator('#skip')).toBeEnabled();
    await expect(prompt).not.toBeEmpty();
    await expect(link, `prompt ${i + 1}`).toBeHidden();
    const text = await prompt.textContent();
    await page.locator('#skip').click();
    await page.locator('#climb').click();
    if (i < 6) await expect(prompt).not.toHaveText(text, { timeout: 8000 });
  }

  await expect(page.locator('#end')).toBeVisible({ timeout: 12_000 });
  await expect(link).toBeVisible();
  for (const other of ['#sound', '#end']) expect(await overlaps(link, page.locator(other)), `result screen: ${other}`).toBe(false);
  await shot(page, testInfo, 'narrow-link');
});

/** The card's place once its animations and the fonts have settled. */
const cardPlace = page => page.evaluate(async () => {
  const card = document.getElementById('card');
  await document.fonts.ready;
  await Promise.allSettled(card.getAnimations({ subtree: true }).map(a => a.finished));
  const { left, top, right, bottom } = card.getBoundingClientRect();
  return { left, top, right, bottom };
});
const UP = /(^|\s)up(\s|$)/;

async function expectCentred(page) {
  const card = page.locator('#card');
  await expect(card).toBeVisible();
  await expect(card).not.toHaveClass(UP);
  const { width, height } = page.viewportSize();
  await expect(async () => {
    const { left, top, right } = await cardPlace(page);
    expect(Math.abs((left + right) / 2 - width / 2), 'distance from the middle of the window').toBeLessThanOrEqual(2);
    expect(top, 'top of the centred card').toBeGreaterThan(height * .12);
  }).toPass({ timeout: 5000 });
}

async function expectUp(page) {
  await expect(page.locator('#card')).toHaveClass(UP);
  await expect.poll(async () => (await cardPlace(page)).top, { message: 'top of the raised card' }).toBeLessThan(24);
}

test('the prompt is centred while answering and moves up when a block drops', async ({ page }) => {
  const { prompt, climb, input } = await startRound(page);
  await expectCentred(page);
  const climbToNext = async () => {
    const text = await prompt.textContent();
    await climb.click();
    await expect(prompt).not.toHaveText(text);
    await expectCentred(page);
  };
  while (!answerFor(await prompt.textContent())) {
    await page.locator('#skip').click();
    await climbToNext();
  }

  const before = await cardPlace(page);
  await input.fill('wrong');
  await input.press('Enter');
  await expect(page.locator('#f')).toHaveClass(/shake/); // the answer was turned down
  await expect(page.locator('#card')).not.toHaveClass(UP);
  expect(await cardPlace(page), 'a wrong answer moved the card').toEqual(before);

  await input.fill(answerFor(await prompt.textContent()));
  await input.press('Enter');
  await expectUp(page);
  await climbToNext();

  await page.locator('#skip').click();
  await expectUp(page);
  await climbToNext();
});

test('the longest prompt fits at 320 px', async ({ page }) => {
  const longest = pool.map(p => p.text).reduce((a, b) => (b.length > a.length ? b : a));
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route('**/api/next', async route => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), text: longest } });
  });
  const { prompt, climb } = await startRound(page);
  const expectFits = async state => {
    await expect(prompt).toHaveText(longest);
    await cardPlace(page); // wait for the card to stop moving
    const { sideways, clipped } = await page.evaluate(() => {
      const card = document.getElementById('card'), q = document.getElementById('q');
      const text = document.createRange();
      text.selectNodeContents(q);
      const box = card.getBoundingClientRect(), t = text.getBoundingClientRect();
      const cut = el => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
      return {
        sideways: document.documentElement.scrollWidth > 320 || box.left < 0 || box.right > 320,
        clipped: cut(q) || cut(card) || t.left < box.left || t.right > box.right || t.top < box.top || t.bottom > box.bottom,
      };
    });
    expect(sideways, `${state}: the page scrolls sideways`).toBe(false);
    expect(clipped, `${state}: the prompt is cut off`).toBe(false);
    for (const other of ['#dock', '#sound']) expect(await overlaps(page.locator('#card'), page.locator(other)), `${state}: the card covers ${other}`).toBe(false);
  };
  await expect(page.locator('#card')).not.toHaveClass(UP);
  await expectFits('centred');
  await page.locator('#skip').click();
  await expect(climb).toBeVisible();
  await expectUp(page);
  await expectFits('raised');
});

test('the prompt stays in view above a phone keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const view = Object.assign(new EventTarget(), { width: 390, height: 844, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: view, configurable: true });
  });
  await startRound(page);
  await page.evaluate(() => {
    Object.assign(visualViewport, { height: 500, offsetTop: 344, pageTop: 344 });
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await expect(async () => {
    const { top, bottom } = await cardPlace(page);
    expect(top, 'top of the card').toBeGreaterThanOrEqual(344);
    expect(bottom, 'bottom of the card').toBeLessThanOrEqual(844);
  }).toPass({ timeout: 5000 });
  expect(await overlaps(page.locator('#card'), page.locator('#dock')), 'the card covers the answer box').toBe(false);
});

test('a reload keeps the prompt centred', async ({ page }) => {
  const { prompt, climb } = await startRound(page);
  const carryOn = async () => {
    await page.reload();
    await expect(page.locator('#start')).toHaveText('▲ Carry on');
    await page.locator('#start').click();
    await expect(page.locator('#skip')).toBeEnabled();
    await expectCentred(page);
  };
  const text = await prompt.textContent();
  await carryOn();
  await expect(prompt).toHaveText(text);

  await page.locator('#skip').click();
  await expect(climb).toBeVisible();
  await carryOn(); // from the pause, a reload opens the next prompt
  await expect(prompt).not.toHaveText(text);
});

test('a failed request for the next prompt, then a retry, ends centred', async ({ page }) => {
  const { prompt, climb } = await startRound(page);
  const text = await prompt.textContent();
  await page.locator('#skip').click();
  await expect(climb).toBeVisible();
  await page.route('**/api/next', route => route.fulfill({ status: 500, json: { error: 'something went wrong' } }));
  await climb.click();
  await expect(page.locator('#msg')).toHaveText(/^Lost the game server/);
  await expectUp(page);

  await page.unroute('**/api/next');
  await climb.click();
  await expect(prompt).not.toHaveText(text);
  await expectCentred(page);
});
