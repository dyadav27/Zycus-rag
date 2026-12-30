const JSZip = require("jszip");
const mime =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const xml = (s) =>
  s.replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]);

function runs(text, deleted = false) {
  const tag = deleted ? "delText" : "t";
  return text
    .split(/\r\n?|\n/)
    .map((s) =>
      s
        ? "<w:r><w:" +
          tag +
          ' xml:space="preserve">' +
          xml(s) +
          "</w:" +
          tag +
          "></w:r>"
        : "",
    )
    .join("<w:r><w:br/></w:r>");
}

// Preserve matching words and whitespace outside the changed range.
function change(before, after, revision) {
  const tokens = (s) => s.match(/\s+|[^\s]+/gu) || [];
  const a = tokens(before),
    b = tokens(after);
  let left = 0,
    right = 0;
  while (left < a.length && a[left] === b[left]) left++;
  while (
    right < Math.min(a.length, b.length) - left &&
    a.at(-1 - right) === b.at(-1 - right)
  )
    right++;
  return (
    runs(a.slice(0, left).join("")) +
    revision("del", a.slice(left, a.length - right).join("")) +
    revision("ins", b.slice(left, b.length - right).join("")) +
    runs(a.slice(a.length - right).join(""))
  );
}

function proposedChanges(review) {
  const changes = [];
  for (const f of review.findings) {
    const decision = review.decisions?.[f.id];
    if (
      !f.edit ||
      f.blocked ||
      f.ocrHold ||
      f.conflict ||
      f.status !== "Deviation" ||
      (decision && !["Accepted", "Pending"].includes(decision.state))
    )
      continue;
    const value = decision?.edit ?? f.edit;
    if (!value.trim() || value === f.quote) continue;
    const start = review.text.indexOf(f.quote);
    const source = f.sourceMatches?.[0];
    if (
      !f.quote ||
      !source ||
      f.sourceMatches.length !== 1 ||
      source.ref !== f.ref ||
      !Number.isInteger(source.offset) ||
      source.offset < 0 ||
      review.text.slice(source.offset, source.offset + source.text.length) !==
        source.text ||
      !source.text.includes(f.quote) ||
      start < 0 ||
      start !== review.text.lastIndexOf(f.quote)
    )
      throw Error(
        "Cannot verify the edit at " +
          f.ref +
          ". Check the source before exporting.",
      );
    changes.push({ start, end: start + f.quote.length, quote: f.quote, value });
  }
  if (!changes.length)
    throw Error(
      "No eligible redlines. Review the findings or export the report.",
    );
  return changes.sort((a, b) => a.start - b.start);
}

async function wordRedlines(review) {
  let id = 0,
    cursor = 0;
  const date = new Date().toISOString();
  const revision = (kind, text) =>
    text
      ? "<w:" +
        kind +
        ' w:id="' +
        id++ +
        '" w:author="Contract review" w:date="' +
        date +
        '">' +
        runs(text, kind === "del") +
        "</w:" +
        kind +
        ">"
      : "";
  const paragraph =
    '<w:p><w:pPr><w:spacing w:after="140" w:line="300"/></w:pPr>';
  const plain = (text) =>
    text
      .split(/\r?\n(?:\r?\n)+|\r?\n(?=\d+[.)]\s)/)
      .map((s) => runs(s))
      .join("</w:p>" + paragraph);
  let body = paragraph;
  for (const patch of proposedChanges(review)) {
    if (patch.start < cursor)
      throw Error("Overlapping changes. Resolve them before exporting.");
    body +=
      plain(review.text.slice(cursor, patch.start)) +
      change(patch.quote, patch.value, revision);
    cursor = patch.end;
  }
  body += plain(review.text.slice(cursor)) + "</w:p>";
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="' +
      mime +
      '.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>',
  );
  const rel = (type, target) =>
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/' +
    type +
    '" Target="' +
    target +
    '"/></Relationships>';
  zip.file("_rels/.rels", rel("officeDocument", "word/document.xml"));
  zip.file("word/_rels/document.xml.rels", rel("header", "header1.xml"));
  zip.file(
    "word/header1.xml",
    '<w:hdr xmlns:w="' +
      ns +
      '"><w:p><w:r><w:rPr><w:b/><w:color w:val="006861"/><w:sz w:val="18"/></w:rPr><w:t>PROPOSED REDLINES   /   FOR REVIEW ONLY</w:t></w:r></w:p></w:hdr>',
  );
  zip.file(
    "word/document.xml",
    '<w:document xmlns:w="' +
      ns +
      '" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>' +
      body +
      '<w:sectPr><w:headerReference w:type="default" r:id="rId1"/></w:sectPr></w:body></w:document>',
  );
  return zip.generateAsync({
    type: "blob",
    mimeType: mime,
    compression: "DEFLATE",
  });
}
module.exports = { wordRedlines, proposedChanges };
