/**
 * Headline-style title case for names that come from data (annotation
 * categories, public-track groups), so they match the hand-written headings.
 * Short joining words (articles, conjunctions, prepositions) stay lower case
 * unless they start or end the title, follow a colon or open a bracket. Any
 * word with a capital or a digit is left as written: acronyms, gene and
 * cell-line names, versions, bigWig.
 */
const SMALL = new Set(["a", "an", "the", "and", "but", "or", "nor", "as", "at", "by", "for", "from", "in", "into", "near", "of", "on", "onto", "over", "per", "to", "via", "vs", "with", "across", "between"]);

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

export function titleCase(text: string): string {
  const tokens = text.split(/(\s+)/);
  const words = tokens.map((t, i) => (t.trim() ? i : -1)).filter((i) => i >= 0);
  words.forEach((ti, wi) => {
    const m = /^([^A-Za-z0-9]*)(.*?)([^A-Za-z0-9']*)$/.exec(tokens[ti])!;
    const [, lead, core, trail] = m;
    const prev = wi > 0 ? tokens[words[wi - 1]] : "";
    const forced = wi === 0 || wi === words.length - 1 || prev.endsWith(":") || lead.includes("(");
    const parts = core.split("-").map((p, pi) => {
      if (!/^[a-z]+('s)?$/.test(p)) return p;
      return SMALL.has(p) && !(forced && pi === 0) ? p : cap(p);
    });
    tokens[ti] = lead + parts.join("-") + trail;
  });
  return tokens.join("");
}
