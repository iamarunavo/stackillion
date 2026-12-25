// Builds the pool of prompts and picks seven per day.
export const REPEAT_DAYS = 30;

/** Appended to the judge's and the vetter's system prompts for prompts with `lines: true`. */
export const PRODUCT_LINES = 'A specific model, generation, size or edition of a product counts as its product line: name "iPhone 15 Pro Max" as "iPhone" and "Apple Watch Series 9" as "Apple Watch". Keep a generation only when it is famous as its own product, like "Commodore 64" or "PlayStation 2".';

const LETTERS = 'abcdefghilmnprst'.split('');
const PACKAGE_LETTERS = 'abcdefghlmnprst'.split('');

// [template id, noun, words a Wikipedia intro may use (the judge's fallback), twists, { qualifier: wording }, options]
// Twists: 'full' = letters and all spelling rules, 'spelling' = letters and has/without, 'initial' = starting letters only,
// 'digits' = digits only, 'any' = none. Narrow or vague topics get fewer twists so every prompt has plenty of answers.
// Options: { lines: true } for topics whose answers come in models or generations, so they are named by product line (PRODUCT_LINES).
const TOPICS = [
  ['language', 'a programming language', ['programming language'], 'spelling', { web: 'used for websites', functional: 'known for functional programming' }],
  ['git', 'a Git command', ['git'], 'initial', { branches: 'for working with branches', history: 'for looking at history', remote: 'for working with a remote' }],
  ['linux', 'a Linux command', ['command', 'unix'], 'initial', { files: 'for working with files', processes: 'for managing processes', networking: 'for networking', text: 'for working with text' }],
  ['company', 'a tech company', ['company'], 'full', { hardware: 'that makes hardware', cloud: 'that sells cloud services' }],
  ['extension', 'a file extension', ['file', 'extension'], 'initial', { image: 'for images', audio: 'for audio', video: 'for video', archive: 'for archives or installers', code: 'for source code' }],
  ['http', 'an HTTP status code', ['http'], 'digits', { '2xx': 'in the 2xx class', '3xx': 'in the 3xx class', '4xx': 'in the 4xx class', '5xx': 'in the 5xx class' }],
  ['database', 'a database', ['database'], 'initial', { relational: 'that is relational', nosql: 'that is NoSQL' }],
  ['algorithm', 'an algorithm', ['algorithm'], 'full', { sorting: 'for sorting', graph: 'that works on graphs', searching: 'for searching' }],
  ['framework', 'a framework or library', ['framework', 'library'], 'initial', { javascript: 'for JavaScript', python: 'for Python', web: 'for the web', mobile: 'for mobile apps' }],
  ['editor', 'a code editor or IDE', ['editor', 'integrated development environment'], 'any', { terminal: 'that runs in a terminal', jetbrains: 'made by JetBrains' }],
  ['cloud', 'a cloud service', ['cloud'], 'full', { aws: 'from AWS', google: 'from Google', storage: 'that stores data' }],
  ['protocol', 'a network protocol', ['protocol'], 'initial', { email: 'used for email', security: 'used for security' }],
  ['htmltag', 'an HTML tag', ['html', 'element'], 'initial', { forms: 'used in forms', tables: 'used in tables', text: 'that formats text' }],
  ['app', 'an app or website', ['website', 'app', 'service', 'platform'], 'full'],
  ['gadget', 'a gadget or consumer device', ['device', 'gadget', 'smartphone', 'tablet', 'consumer'], 'any', { wearable: 'that you wear', home: 'for the home', audio: 'for listening', camera: 'that takes photos or video' }, { lines: true }],
  ['videogame', 'a video game', ['video game'], 'full'],
  ['console', 'a game console or handheld', ['console', 'handheld'], 'any', {}, { lines: true }],
  ['ai', 'an AI tool or model', ['artificial intelligence', 'language model', 'chatbot', 'machine learning'], 'full'],
  ['founder', 'a tech founder or CEO', ['entrepreneur', 'businessman', 'founder', 'chief executive'], 'full'],
  ['hardware', 'a computer hardware component', ['hardware', 'component', 'processor', 'memory', 'computer'], 'any', { storage: 'that stores data', power: 'that supplies or manages power', graphics: 'for graphics or video', networking: 'for networking' }],
  ['concept', 'a programming or computer science concept', ['programming', 'computer science', 'computing', 'software'], 'full'],
  ['retro', 'a discontinued or historic tech product', ['discontinued', 'product', 'service', 'device', 'software'], 'any', { computers: 'that was a computer', software: 'that was software or an online service', media: 'that played or stored media' }, { lines: true }],
  ['attack', 'a type of cyberattack or security threat', ['attack', 'malware', 'vulnerability', 'security', 'cyber'], 'any'],
  ['tools', 'a productivity or design tool', ['software', 'application', 'tool', 'platform'], 'initial', { design: 'for graphics or prototyping', projects: 'for managing projects', notes: 'for notes or docs' }],
  ['acronym', 'a tech acronym', ['acronym', 'abbreviation', 'stands for'], 'initial', { business: 'used in business or marketing', networking: 'used in networking', web: 'used in web development' }],
  ['social', 'a social network or streaming service', ['social', 'streaming', 'network', 'service', 'platform'], 'initial', { video: 'for video', music: 'for music', chat: 'for messaging' }],
  ['jargon', 'a tech buzzword or jargon term', ['jargon', 'term', 'slang', 'buzzword'], 'initial', { startup: 'from startup culture', agile: 'from agile or project management' }],
];

const TASKS = {
  npm: { 'testing': ['test'], 'working with dates': ['date', 'time'], 'making HTTP requests': ['http', 'request'], 'building command line tools': ['cli', 'command line', 'terminal'], 'validating data': ['valid', 'schema'] },
  pypi: { 'testing': ['test'], 'working with data': ['data'], 'building websites': ['web', 'http'], 'machine learning': ['learning', 'neural'], 'building command line tools': ['cli', 'command line', 'command-line', 'terminal'] },
};
const REGISTRY_NAME = { npm: 'an npm package', pypi: 'a Python package' };

/** Extra twists that depend only on how a name is spelled. */
export function twistTest(rule) {
  const [kind, value] = rule.split(':');
  return {
    ends: n => n.endsWith(value),
    has: n => n.includes(value),
    without: n => !n.includes(value),
    long: n => n.length >= Number(value),
    words: n => n.includes(' '),
  }[kind];
}


function spellingTwists(twists) {
  if (twists === 'initial') return [];
  if (twists === 'digits') {
    return [...'0123456789'].map(d => [`ends:${d}`, `ending in ${d}`])
      .concat([...'012345'].map(d => [`has:${d}`, `containing a ${d}`]));
  }
  const out = [];
  for (const c of 'aeiorstnldcmp') out.push([`has:${c}`, `with the letter ${c.toUpperCase()} in it`]);
  for (const c of 'aeio') out.push([`without:${c}`, `without the letter ${c.toUpperCase()}`]);
  if (twists !== 'full') return out;
  for (const n of [8, 10]) out.push([`long:${n}`, `of ${n} characters or more`]);
  out.push(['words:', 'of two or more words']);
  return out;
}

/** Every prompt the generator may use. A higher `count` is an easier prompt, so it comes earlier in the day. */
export function buildPool() {
  const pool = [];
  for (const [template, noun, category, twists, qualifiers = {}, options = {}] of TOPICS) {
    const add = (id, text, count, filter = {}) =>
      pool.push({ id: `${template}:${id}`, template, kind: 'open', text, category, count, ...options, ...filter });
    add('any', `Name ${noun}`, 100);
    for (const [tag, wording] of Object.entries(qualifiers)) add(tag, `Name ${noun} ${wording}`, 70);
    if (twists === 'any') continue;
    if (twists !== 'digits') {
      for (const letter of LETTERS) add(`letter-${letter}`, `Name ${noun} that starts with ${letter.toUpperCase()}`, 50, { letter });
    }
    for (const [rule, wording] of spellingTwists(twists)) add(rule.replace(':', '-'), `Name ${noun} ${wording}`, 40, { rule });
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
export function pickDay(date, pool, recent, avoid = new Set()) {
  const next = random(date);
  const shuffle = arr => arr.map(v => [next(), v]).sort((a, b) => a[0] - b[0]).map(p => p[1]);
  const unused = pool.filter(p => !recent.has(p.id));
  const preferred = unused.filter(p => !avoid.has(p.id));
  // Avoiding prompts must never leave a day short of seven topics.
  const fresh = new Set(preferred.map(p => p.template)).size >= 7 ? preferred : unused;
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
