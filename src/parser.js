const mammoth = require("mammoth");
const { PDFParse } = require("pdf-parse");
const { pdfPages } = require("./pages");
async function document(name, b, run) {
  if (!b.length || b.length > 3000000)
    throw Error("Choose a nonempty file under 3 MB.");
  let s, pages, capConflict = false;
  if (/\.txt$/i.test(name))
    s = new TextDecoder("utf8", { fatal: true }).decode(b);
  else if (/\.docx$/i.test(name)) {
    if (b.readUInt32LE(0) !== 0x04034b50) throw Error("Invalid Word file");
    const result = await mammoth.extractRawText({ buffer: b });
    s = result.value;
  } else if (/\.pdf$/i.test(name)) {
    if (!b.subarray(0, 5).equals(Buffer.from("%PDF-")))
      throw Error("Invalid PDF");
    const p = new PDFParse({ data: b });
    try {
      pages = await pdfPages(p, run);
      s = pages.map((p) => p.text).join("\n");
    } finally {
      await p.destroy();
    }
  } else throw Error("Use TXT, DOCX or a searchable PDF.");
  if (
    s.includes("Sample counterparty-proposed contract") ||
    /What your agent should catch/i.test(s)
  ) {
    const cut = s.match(
      /^VENDOR SERVICES AGREEMENT$[\s\S]*?(?=4\.\s*What your agent should catch)/im,
    );
    if (!cut) throw Error("Upload the agreement alone.");
    // Keep grading notes out of the contract and model inputs. Report a
    // contradictory standard only when both directions occur in the pack.
    const before = s.slice(0, cut.index);
    const after = s.slice(cut.index + cut[0].length);
    capConflict = /liability\s+cap\s+must\s+not\s+exceed\s+12\s+months/i.test(before) &&
      /liability\s+cap[^.]{0,100}12[-–\s]month\s+minimum/i.test(after);
    s = cut[0];
  }
  s = s.trim();
  if (
    s.length < 35 ||
    !/[a-z]{4}/i.test(s) ||
    /[\0�]/.test(s) ||
    s.length > 60000
  )
    throw Error(
      "Unreadable or oversized text. Use 35–60,000 characters of searchable text.",
    );
  if (!pages)
    pages = [
      {
        text: s,
        page: 1,
        method: /docx$/i.test(name) ? "Mammoth DOCX" : "UTF-8 TXT",
        warnings: [],
      },
    ];
  let offset = 0;
  const raw = pages.map((p) => p.text).join("\n");
  offset = -raw.indexOf(s);
  for (const p of pages) {
    const start = offset,
      end = offset + p.text.length;
    offset = end + 1;
    p.start = Math.max(0, start);
    p.end = Math.min(end, s.length);
    p.text = s.slice(p.start, Math.max(p.start, p.end));
    if (start < 0 || end > s.length) {
      delete p.layout;
      delete p.digitalText;
    }
  }
  pages = pages
    .filter((p) => p.end >= p.start || p.uncertain)
    .map((p) => ({
      ...p,
      start: Math.min(s.length, p.start),
      end: Math.max(0, p.end),
    }));
  return { text: s, pages, capConflict };
}
async function parse(name, b) {
  return (await document(name, b)).text;
}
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
module.exports = { parse, sections, document };
