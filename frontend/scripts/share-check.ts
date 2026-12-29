import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIELDS, packStory, PLAYED, unpackStory } from '../lib/wrapped/share';
import { TOKENS } from '../lib/wrapped/story';

/**
 * Checks shared links (lib/wrapped/share): every reader's story comes back out of
 * its link as it went in, the link carries everything the book shows, old links
 * still open, and broken or tampered ones are turned away.
 */

/** A link made when version 1 shipped. If this fails, every link people have kept is broken: undo it, or add a version. */
const DAY_ONE = '11VtNa8MwDL3rV-TSW7ZYcrOkxx3GoN2gjJUezTYC674CKbvs1-_J2ZK2SUsTSKGEgCGWQbEsW8_v6UsyITZhEltK7JYgCAgJpcTEKS2KNWq3YKaqkeD2G7Dwv4qv-cXQAkZ9_JBIsqgc0N1lTkdzI0ltHDPEW1eWRzJxF07_eq67ZP6l_kal953tPP7QWl-1OIXsulz9KHiAfjc4sL-us6e2fi2JAZDlM4JkqXEzW30ilQJZpnmBw75fefMie4PuAgy4KfiUwTUqE8i8yttIsG28yPAFvF9QaegeycxTfwHRqv6xmgdJK5GkcENbyUktZUS7IZHkcWW9T57JoQkFHQ0ixzJmuUY9aXr5gCd4zD_eYUQkKCNLnRmwTgTDMAB7DSj_7V_j4zewgSDonmSJDhB1NzJQD-r12fOHEKIV2nyYzamBvEXo3Gj69Xfay4CB6CbH04uQ6nceQ_wL9kuy';

/** Every token the book's screens and end cards name: in text, "show when" and "fill from" */
function bookTokens() {
  const book = readFileSync(join(__dirname, '../designs/diorama/p_9u4o5t4fpq.json'), 'utf8');
  const ids = new Set(TOKENS.map((t) => t.id));
  return [...new Set([...book.matchAll(/\{(\w+)\}|"token":\s*"(\w+)"/g)].map((m) => m[1] ?? m[2]))].filter((id) => ids.has(id));
}

export function checkShare(readers: { label: string; tokens: Record<string, string> }[]): number {
  const problems: string[] = [];
  const carried = new Set<string>(FIELDS);
  for (const id of bookTokens()) if (!carried.has(id) && !PLAYED.has(id)) problems.push(`the book shows {${id}}, which links don't carry: add it to the end of FIELDS`);

  let longest = 0;
  for (const { label, tokens } of readers) {
    const link = packStory(tokens);
    longest = Math.max(longest, link.length);
    const back = unpackStory(`#${link}`);
    if (!back) {
      problems.push(`${label}: the link doesn't open`);
      continue;
    }
    for (const id of FIELDS) if (back[id] !== tokens[id]) problems.push(`${label}: {${id}} went in as "${tokens[id]}" and came out as "${back[id]}"`);
    for (const t of TOKENS) if (!(t.id in back)) problems.push(`${label}: {${t.id}} is missing, so a sample reader's would show`);
    if (link.length > 1500) problems.push(`${label}: the link is ${link.length} characters`);
  }

  const old = unpackStory(DAY_ONE);
  if (old?.top1Title !== 'The Left Hand of Darkness' || old.archetype === '') problems.push('a link from day one no longer opens as it was');

  const { tokens } = readers[0];
  const good = packStory(tokens);
  for (const bad of ['', '#', 'nonsense', good.slice(0, -1), good.slice(0, 200), good.replace(/^1/, '2'), 'A'.repeat(20_000)]) if (unpackStory(bad)) problems.push(`a broken link opened: ${bad.slice(0, 40)}`);
  if (unpackStory(packStory({ ...tokens, top1Cover: 'https://example.com/x.jpg' }))?.top1Cover) problems.push('a picture from an unknown site got through');

  for (const p of problems) console.log(`  ✗ ${p}`);
  console.log(`\n── Shared links · ${readers.length} readers, longest ${longest} characters`);
  return problems.length;
}
