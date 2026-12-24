// Builds the pool of prompts and picks seven per day.
import { lists } from '../data/lists.js';

export const MIN_ANSWERS = 10;
export const REPEAT_DAYS = 30;
const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');
const PACKAGE_LETTERS = 'abcdefghlmnprst'.split('');

// [template id, list, noun, { tag: wording }]
const LIST_TEMPLATES = [
  ['language', 'languages', 'a programming language', { web: 'used for websites', functional: 'known for functional programming' }],
  ['git', 'gitCommands', 'a Git command', {}],
  ['linux', 'linuxCommands', 'a Linux command', {}],
  ['company', 'companies', 'a tech company', { hardware: 'that makes hardware', cloud: 'that sells cloud services' }],
  ['extension', 'extensions', 'a file extension', { image: 'for images', audio: 'for audio', video: 'for video', archive: 'for archives or installers', code: 'for source code' }],
  ['http', 'httpCodes', 'an HTTP status code', { '2xx': 'in the 2xx class', '3xx': 'in the 3xx class', '4xx': 'in the 4xx class', '5xx': 'in the 5xx class' }],
  ['database', 'databases', 'a database', { relational: 'that is relational', nosql: 'that is NoSQL' }],
  ['algorithm', 'algorithms', 'an algorithm', { sorting: 'for sorting', graph: 'that works on graphs', searching: 'for searching' }],
  ['framework', 'frameworks', 'a framework or library', { javascript: 'for JavaScript', python: 'for Python', web: 'for the web', mobile: 'for mobile apps' }],
  ['editor', 'editors', 'a code editor or IDE', { terminal: 'that runs in a terminal' }],
  ['cloud', 'cloud', 'a cloud service', { aws: 'from AWS', google: 'from Google', storage: 'that stores data' }],
  ['protocol', 'protocols', 'a network protocol', { email: 'used for email', security: 'used for security' }],
  ['htmltag', 'htmlTags', 'an HTML tag', { forms: 'used in forms', tables: 'used in tables', text: 'that formats text' }],
];

// Open topics have no answer list: the judge decides what counts and how rare it is.
// [template id, noun, words a Wikipedia intro may use (fallback), which twists to build]
const OPEN_TEMPLATES = [
  ['app', 'an app or website', ['website', 'app', 'service', 'platform'], 'full'],
  ['gadget', 'a gadget or consumer device', ['device', 'gadget', 'smartphone', 'tablet', 'consumer'], 'full'],
  ['videogame', 'a video game', ['video game'], 'full'],
  ['console', 'a game console or handheld', ['console', 'handheld'], 'any'],
  ['ai', 'an AI tool or model', ['artificial intelligence', 'language model', 'chatbot', 'machine learning'], 'full'],
  ['founder', 'a tech founder or CEO', ['entrepreneur', 'businessman', 'founder', 'chief executive'], 'full'],
  ['hardware', 'a computer hardware component', ['hardware', 'component', 'processor', 'memory', 'computer'], 'full'],
  ['concept', 'a programming or computer science concept', ['programming', 'computer science', 'computing', 'software'], 'full'],
  ['retro', 'a discontinued or historic tech product', ['discontinued', 'product', 'service', 'device', 'software'], 'full'],
  ['attack', 'a type of cyberattack or security threat', ['attack', 'malware', 'vulnerability', 'security', 'cyber'], 'any'],
];
const OPEN_LETTERS = 'abcdefghilmnprst'.split('');
const OPEN_COUNT = 40; // middle difficulty when the day's prompts are ordered

const TASKS = {
  npm: { 'testing': ['test'], 'working with dates': ['date', 'time'], 'making HTTP requests': ['http', 'request'], 'building command line tools': ['cli', 'command line', 'terminal'], 'validating data': ['valid', 'schema'] },
  pypi: { 'testing': ['test'], 'working with data': ['data'], 'building websites': ['web', 'http'], 'machine learning': ['learning', 'neural'], 'building command line tools': ['cli', 'command line', 'command-line', 'terminal'] },
};
const REGISTRY_NAME = { npm: 'an npm package', pypi: 'a Python package' };

export function answersFor(prompt) {
  if (prompt.kind === 'open') return [];
  return lists[prompt.list].filter(item =>
    (!prompt.tag || item.tags.includes(prompt.tag)) &&
    (!prompt.letter || item.name.toLowerCase().startsWith(prompt.letter)) &&
    (!prompt.rule || twistTest(prompt.rule)(item.name.toLowerCase())));
}

/** Extra twists that depend only on how a name is spelled. */
export function twistTest(rule) {
  const [kind, value] = rule.split(':');
  return {
    ends: n => n.endsWith(value),
    has: n => n.includes(value),
    without: n => !n.includes(value),
    short: n => n.length <= Number(value),
    long: n => n.length >= Number(value),
    words: n => n.includes(' '),
  }[kind];
}

function spellingTwists(template) {
  if (template === 'http') {
    return [...'0123456789'].map(d => [`ends:${d}`, `ending in ${d}`])
      .concat([...'012345'].map(d => [`has:${d}`, `containing a ${d}`]));
  }
  const out = [];
  for (const c of 'aeiorstnldcmp') out.push([`has:${c}`, `with the letter ${c.toUpperCase()} in it`]);
  for (const c of 'aeio') out.push([`without:${c}`, `without the letter ${c.toUpperCase()}`]);
  for (const c of 'elnrsty') out.push([`ends:${c}`, `that ends with ${c.toUpperCase()}`]);
  for (const n of [3, 4]) out.push([`short:${n}`, `of ${n} characters or fewer`]);
  for (const n of [8, 10]) out.push([`long:${n}`, `of ${n} characters or more`]);
  out.push(['words:', 'of two or more words']);
  return out;
}

/** Every prompt the generator may use. `count` is the number of known answers. */
export function buildPool() {
  const pool = [];
  for (const [template, list, noun, tags] of LIST_TEMPLATES) {
    const add = (id, text, filter) => {
      const prompt = { id: `${template}:${id}`, template, kind: 'list', list, text, ...filter };
      prompt.count = answersFor(prompt).length;
      if (prompt.count >= MIN_ANSWERS) pool.push(prompt);
    };
    add('any', `Name ${noun}`, {});
    for (const [tag, wording] of Object.entries(tags)) add(tag, `Name ${noun} ${wording}`, { tag });
    for (const letter of LETTERS) {
      add(`letter-${letter}`, `Name ${noun} that starts with ${letter.toUpperCase()}`, { letter });
    }
    for (const [rule, wording] of spellingTwists(template)) {
      add(rule.replace(':', '-'), `Name ${noun} ${wording}`, { rule });
    }
  }
  for (const [template, noun, category, twists] of OPEN_TEMPLATES) {
    const add = (id, text, filter) =>
      pool.push({ id: `${template}:${id}`, template, kind: 'open', text, category, count: OPEN_COUNT, ...filter });
    add('any', `Name ${noun}`, {});
    if (twists !== 'full') continue;
    for (const letter of OPEN_LETTERS) add(`letter-${letter}`, `Name ${noun} that starts with ${letter.toUpperCase()}`, { letter });
    for (const [rule, wording] of spellingTwists(template)) {
      if (/^(short|ends):/.test(rule)) continue; // too hard to meet for names in an open topic
      add(rule.replace(':', '-'), `Name ${noun} ${wording}`, { rule });
    }
  }
  for (const registry of ['npm', 'pypi']) {
    const add = (id, text, filter, count) =>
      pool.push({ id: `package:${registry}-${id}`, template: 'package', kind: 'package', registry, text, count, ...filter });
    add('any', `Name ${REGISTRY_NAME[registry]}`, {}, 1000);
    for (const [task, words] of Object.entries(TASKS[registry])) {
      add(task.replace(/ /g, '-'), `Name ${REGISTRY_NAME[registry]} for ${task}`, { words }, 40);
    }
    for (const letter of PACKAGE_LETTERS) {
      add(`letter-${letter}`, `Name ${REGISTRY_NAME[registry]} that starts with ${letter.toUpperCase()}`, { letter }, 60);
    }
  }
  return pool;
}

function random(seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/**
 * Picks seven prompts from seven different templates, none used in `recent`.
 * Ordered easiest first: more known answers means easier.
 */
export function pickDay(date, pool, recent) {
  const next = random(date);
  const shuffle = arr => arr.map(v => [next(), v]).sort((a, b) => a[0] - b[0]).map(p => p[1]);
  const fresh = pool.filter(p => !recent.has(p.id));
  // Templates with more unused prompts are drawn more often, so none runs dry.
  const left = new Map();
  for (const p of fresh) left.set(p.template, (left.get(p.template) || 0) + 1);
  const templates = [...left].map(([t, n]) => [next() ** (1 / Math.min(n, 30)), t]).sort((a, b) => b[0] - a[0]).map(p => p[1]);
  // Always include a package prompt: it is the part that checks live sources.
  templates.sort((a, b) => (b === 'package') - (a === 'package'));
  if (templates.length < 7) throw new Error(`only ${templates.length} templates left for ${date}`);
  const day = templates.slice(0, 7).map(t => shuffle(fresh.filter(p => p.template === t))[0]);
  return day.sort((a, b) => b.count - a.count);
}
