// Answers whose tier we set by hand in data/listed-answers.json, for answers the models rate wrongly, such as new products.
import { readFileSync } from 'node:fs';
import { answerKey } from './match.js';

export const LISTED = JSON.parse(readFileSync(new URL('../data/listed-answers.json', import.meta.url), 'utf8'));

/** The verdict set by hand for the first of `names` listed under the prompt's topic, or null. */
export function listedVerdict(prompt, ...names) {
  for (const name of names) {
    const entry = LISTED.find(e => e.topics.includes(prompt.template) && answerKey(e.name) === answerKey(name));
    if (entry) return { valid: true, name: entry.name, tier: entry.tier, listed: true };
  }
  return null;
}

/**
 * Whether being listed under the topic is enough to be a right answer. A qualifier ("made by JetBrains")
 * needs the judge; letter and spelling rules do not, because the game checks those itself.
 */
export const listingSettles = prompt => Boolean(prompt.id.endsWith(':any') || prompt.letter || prompt.rule);
