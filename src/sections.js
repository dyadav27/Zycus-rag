// Join headings and unfinished sentences while retaining exact source whitespace.
function paragraphs(s) {
  const parts = [];
  let line = 0;
  for (const match of s.matchAll(/[^\r\n]+/g)) {
    const text = match[0].trim();
    if (!text) continue;
    line++;
    const prev = parts.at(-1);
    const heading =
      /^(?:payment terms|fees and payment|limitation of liability|liability cap|governing law|data ownership|indemnification|auto.?renewal|termination for convenience|consequential damages)[:.]?$/i;
    if (
      prev &&
      (heading.test(prev.text) ||
        /(?:\b(?:within|upon|by|of|the|shall|to|exceed|for|and|is|be|with)|,|:)$/i.test(
          prev.text,
        ) ||
        (!/[.!?]$/.test(prev.text) && /^[a-z]/.test(text)))
    ) {
      prev.text = s.slice(prev.offset, match.index + match[0].trimEnd().length);
    } else {
      parts.push({
        ref: "Line " + line,
        text,
        offset: match.index + match[0].indexOf(text),
      });
    }
  }
  return parts;
}
function sections(s, pages = []) {
  const numbered =
    /^(?:section\s+)?(\d+(?:\.\d+)*)[.)]?\s+(?!(?:days?|months?|years?|hours?)\b)(?=[A-Za-z])/gim;
  const starts = [...s.matchAll(numbered)];
  const parts = starts.length
    ? starts.map((m, i) => ({
        ref: "§" + m[1],
        text: s.slice(m.index, starts[i + 1]?.index).trim(),
      }))
    : paragraphs(s);
  if (parts.length > 250)
    throw Error("Split this document into fewer than 251 sections.");
  let cursor = 0;
  const used = new Set();
  for (const c of parts) {
    const start = s.indexOf(c.text, cursor);
    cursor = start + c.text.length;
    c.offset = start;
    c.sourceRef = c.ref;
    if (used.has(c.ref)) c.ref += " @" + start;
    used.add(c.ref);
    c.pages = pages
      .filter((p) => p.end > start && p.start < cursor)
      .map(({ page, method, confidence, uncertain, warnings }) => ({
        page,
        method,
        confidence,
        uncertain,
        warnings,
      }));
  }
  return parts;
}
module.exports = { sections };
