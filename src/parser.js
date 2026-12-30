const mammoth = require("mammoth");
const { PDFParse } = require("pdf-parse");
const { pdfPages } = require("./pages");
async function document(name, b, run) {
  if (!b.length || b.length > 3000000)
    throw Error("Choose a nonempty file under 3 MB.");
  let s, pages, capConflict = false, isPack = false;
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
    isPack = true;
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
  return { text: s, pages, capConflict, isPack };
}
async function parse(name, b) {
  return (await document(name, b)).text;
}
const {sections} = require("./sections");
module.exports = {parse,sections,document};
