// How rare an answer is within a topic, so it has one tier on every prompt of that topic.
import { answerKey, keyedTier } from './match.js';

const mean = rows => Math.round(rows.reduce((sum, r) => sum + r.tier, 0) / rows.length);

export function createFamiliarity({ db, now = Date.now }) {
  // Not LIKE, which reads "_" as a wildcard.
  const ratings = db.prepare('SELECT prompt_id, tier FROM answer_key WHERE key = ? AND models = ? AND substr(prompt_id, 1, length(?)) = ?');
  const agreedCount = db.prepare('SELECT COUNT(*) AS n FROM answer_key WHERE prompt_id = ? AND models = 2');
  const remembered = db.prepare('SELECT tier FROM judged_tiers WHERE topic = ? AND key = ?');
  const remember = db.prepare('INSERT OR IGNORE INTO judged_tiers (topic, key, name, tier, at) VALUES (?, ?, ?, ?, ?)');

  const topicRows = (topic, key, models) => ratings.all(key, models, `${topic}:`, `${topic}:`);

  /** The tier both models gave on the topic's prompts, the open prompt's before an average of the others. */
  function agreedTier(topic, key) {
    const rows = topicRows(topic, key, 2);
    if (rows.length) return rows.find(r => r.prompt_id === `${topic}:any`)?.tier ?? mean(rows);
  }

  /**
   * The tier of a valid answer known by any of `names`, the judge's name for it first.
   * Returns undefined when nobody rated it. A judged answer keeps its first tier.
   */
  function tierFor(prompt, names, judgeTier) {
    const topic = prompt.template;
    const keys = names.map(answerKey);
    for (const key of keys) {
      const tier = agreedTier(topic, key);
      if (tier) return tier;
    }
    for (const key of keys) {
      const row = remembered.get(topic, key);
      if (row) return row.tier;
    }
    const alone = keys.map(key => topicRows(topic, key, 1)).find(rows => rows.length);
    const entry = alone ? { tier: mean(alone), models: 1 } : null;
    const tier = keyedTier(entry, judgeTier, agreedCount.get(prompt.id).n);
    if (!judgeTier) return tier;
    remember.run(topic, keys[0], names[0], tier, now());
    return remembered.get(topic, keys[0]).tier;
  }

  return { agreedTier, tierFor };
}
