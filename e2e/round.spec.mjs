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
const painted = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
const shot = (page, testInfo, name) => page.screenshot({ path: `${SHOTS}/${name}-${testInfo.project.name}.png` });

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

  const prompt = page.locator('#q');
  await expect(prompt).not.toBeEmpty();
  expect(await prompt.evaluate(el => getComputedStyle(el).fontFamily), 'the prompt must not use the pixel font').not.toMatch(/silkscreen/i);

  let answered = 0, sawPop = false;
  for (let i = 0; i < 7; i++) {
    const text = (await prompt.textContent()).trim();
    const answer = answerFor(text);
    if (!answer || i === 1) {
      await page.locator('#skip').click();
    } else {
      const before = await metres(page);
      await page.locator('#a').fill(answer);
      await page.locator('#a').press('Enter');
      if (!reduced) expect(await metres(page), 'height must not change before the block lands').toBe(before); // with reduced motion the block lands at once
      await expect.poll(() => metres(page), { message: `height after "${answer}"`, timeout: 8000 }).toBeGreaterThan(before);
      sawPop ||= (await page.locator('.pop').count()) > 0;
      answered++;
      if (answered === 1) {
        await shot(page, testInfo, 'climb');
        await page.waitForTimeout(800);
        await shot(page, testInfo, 'mid-round');
      }
    }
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

  await page.locator('#again').click();
  await expect(page.locator('#height')).toHaveText('0 m');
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
    if (i < 6) await expect(prompt).not.toHaveText(text, { timeout: 8000 });
  }

  await expect(page.locator('#end')).toBeVisible({ timeout: 12_000 });
  await expect(link).toBeVisible();
  for (const other of ['#sound', '#end']) expect(await overlaps(link, page.locator(other)), `result screen: ${other}`).toBe(false);
  await shot(page, testInfo, 'narrow-link');
});
