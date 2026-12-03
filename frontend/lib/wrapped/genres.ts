/**
 * Open Library subjects are free-form ("Fiction, fantasy, epic", "nyt:hardcover-fiction=…",
 * "Women marine biologists"). This maps them onto a small set of genres a reader would
 * recognize. Order matters only for tie-breaking: earlier genres win when counts are equal.
 */
const GENRES: [name: string, pattern: RegExp][] = [
  ['Fantasy', /fantasy|magic\b|wizard|dragons|sorcer|fairy tale|romantasy/],
  ['Science Fiction', /science fiction|sci-?fi|space opera|time travel|cyberpunk|robots|extraterrestrial|aliens\b/],
  ['Dystopian', /dystopi|post-?apocalyp/],
  ['Horror', /horror|vampire|ghost|haunted|zombie|werewol/],
  ['Paranormal', /paranormal|supernatural|occult/],
  ['Romance', /romance|love stories|romantasy|romantic/],
  ['Mystery', /myster|detective|whodunit|crime fiction|fiction, crime/],
  ['Thriller', /thriller|suspense/],
  ['Historical Fiction', /historical fiction|fiction, historical|^historical$/],
  ['Literary Fiction', /literary fiction|fiction, literary|psychological fiction|fiction, psychological/],
  ['Young Adult', /young adult|juvenile fiction|teen fiction/],
  ["Children's", /juvenile literature|children's (stories|books|fiction)|picture books/],
  ['Graphic Novels', /graphic novel|comic|manga/],
  ['Short Stories', /short stories/],
  ['Poetry', /poetry|poems/],
  ['Classics', /^classics?$|classic literature/],
  ['Humor', /humou?r|comedy|satire/],
  ['Mythology', /mytholog|^myths|retelling/],
  ['Coming of Age', /coming of age|bildungsroman/],
  ['Academia', /dark academia|boarding school|universities and colleges|^schools$/],
  ['LGBTQ+', /lgbt|lesbian|\bgay\b|queer|same-sex|transgender|bisexual/],
  ['Indigenous', /indigenous|native american|indians of north america|first nations/],
  ['Feminism', /feminis/],
  ['Memoir', /memoir|autobiograph/],
  ['Biography', /biograph/],
  ['History', /^history|world history|, history$|military history/],
  ['Science', /^science$|popular science|physics|biology|astronomy|neuroscience/],
  ['Philosophy', /philosoph/],
  ['Psychology', /^psychology|self-help|personal development/],
  ['Essays', /^essays|essays$/],
  ['True Crime', /true crime/],
  ['Politics', /^politic|political science/],
  ['Nature', /^nature|natural history|ecology|environment/],
  ['Food', /cooking|food|cookbook/],
  ['Travel', /^travel|voyages and travels/],
  ['Religion', /religio|spiritual|theology/],
  ['Art', /^art$|^art,|art history|design/],
  ['Music', /^music/],
  ['Business', /business|economics|entrepreneur|management/],
];

/** Subjects that describe the edition, the library, or a list rather than the book. */
const NOISE = /^(nyt:|form:)|accessible book|protected daisy|in library|large type|lending library|open library|new york times|bestseller|staff picks|^fiction$|^fiction, general|^adult$|literature$/;

/**
 * Returns up to four genres, the ones with the most supporting subjects first. A genre needs
 * at least half the support of the strongest one, which drops stray tags like the one
 * "Graphic novels" subject on a novel that once had a graphic edition.
 */
export function genresFromSubjects(subjects: string[]): string[] {
  const scores = new Map<string, number>();

  for (const raw of subjects) {
    const subject = raw.toLowerCase().replace(/^genre:/, '').trim();
    if (!subject || NOISE.test(subject)) continue;
    for (const [name, pattern] of GENRES) {
      if (pattern.test(subject)) scores.set(name, (scores.get(name) ?? 0) + 1);
    }
  }

  const order = GENRES.map(([name]) => name);
  const top = Math.max(0, ...scores.values());
  return [...scores.entries()]
    .filter(([, score]) => score >= top / 2)
    .sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0]))
    .slice(0, 4)
    .map(([name]) => name);
}
