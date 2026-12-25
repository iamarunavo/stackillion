/** A valid answer for a judged prompt: no vowels (safe for "without" rules) and the marker the stub judge accepts. */
export function solve(prompt) {
  const [kind, value] = (prompt.rule ?? ':').split(':');
  let name = `${prompt.letter ?? 'z'}${kind === 'has' ? value : ''}xqk${kind === 'words' ? ' wvk' : ''}`;
  while (kind === 'long' && name.length < Number(value)) name += 'xvk';
  return kind === 'ends' ? name + value : name;
}

/** A judge that needs no network: it accepts names carrying the marker and rates them by length. */
export const stubJudge = async (_prompt, guess) =>
  guess.includes('xqk') ? { valid: true, name: guess, tier: 1 + guess.length % 5 } : { valid: false };
