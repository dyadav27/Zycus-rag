const JSZip = require("jszip");
const { proposedChanges } = require("./redlines");
const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const xml = "http://www.w3.org/XML/1998/namespace";
const children = (root, name) =>
  Array.from(root.getElementsByTagNameNS(w, name));
const normalize = (s) => s.replace(/\s+/g, " ").trim();

// Keep run boundaries so accepting or rejecting revisions in Word never
// changes formatting outside the edited phrases.
function mapParagraph(p) {
  const runs = children(p, "r");
  const positions = [];
  let text = "",
    space;
  for (const run of runs) {
    for (const node of run.children) {
      if (
        node.namespaceURI !== w ||
        !["t", "br", "tab", "cr"].includes(node.localName)
      )
        continue;
      const raw = node.localName === "t" ? node.textContent : " ";
      for (let i = 0; i < raw.length; i++) {
        const position = { run, node, i };
        if (/\s/.test(raw[i])) {
          if (text && !space) space = position;
          continue;
        }
        if (space) {
          text += " ";
          positions.push(space);
          space = null;
        }
        text += raw[i];
        positions.push(position);
      }
    }
  }
  return { text, positions, p, runs };
}

async function originalWord(buffer, review) {
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file("word/document.xml");
  if (!file || zip.file(/vbaProject|_xmlsignatures/i).length)
    throw Error("Unsupported package");
  const doc = new DOMParser().parseFromString(
    await file.async("string"),
    "application/xml",
  );
  if (
    doc.querySelector("parsererror") ||
    ["del", "ins", "moveFrom", "moveTo"].some(
      (tag) => children(doc, tag).length,
    )
  )
    throw Error("Existing revisions or invalid XML");
  const paragraphs = children(doc, "p").map(mapParagraph);
  const patches = proposedChanges(review);
  const locations = patches.map((patch, n) => {
    if (n && patches[n - 1].end > patch.start) throw Error("Overlapping edits");
    const source = normalize(patch.quote);
    const target = normalize(patch.value);
    // Preserve surrounding words, even when the heading is a separate paragraph.
    const before = source.split(" "),
      after = target.split(" ");
    let left = 0,
      right = 0;
    while (left < before.length && before[left] === after[left]) left++;
    while (
      right < Math.min(before.length, after.length) - left &&
      before.at(-right - 1) === after.at(-right - 1)
    )
      right++;
    if (left + right === Math.min(before.length, after.length))
      left = right = 0;
    const quote = before.slice(left, before.length - right).join(" ");
    const value = after.slice(left, after.length - right).join(" ");
    const prefix = left ? before.slice(0, left).join(" ").length + 1 : 0;
    const body = paragraphs.filter((row) => row.text);
    const plain = body.map((row) => row.text).join(" ");
    const at = plain.indexOf(source);
    if (
      !source ||
      !quote ||
      !value ||
      at < 0 ||
      plain.lastIndexOf(source) !== at
    )
      throw Error("Cannot locate unique source");
    let start = at + prefix;
    for (const row of body) {
      if (start < row.text.length) {
        if (row.text.slice(start, start + quote.length) !== quote)
          throw Error("Edit spans multiple paragraphs");
        return {
          row,
          start,
          end: start + quote.length,
          patch: { quote, value },
        };
      }
      start -= row.text.length + 1;
    }
    throw Error("No source paragraph");
  });
  let id = 1;
  const date = new Date().toISOString();
  const el = (tag) => doc.createElementNS(w, "w:" + tag);
  function revision(tag) {
    const node = el(tag);
    node.setAttributeNS(w, "w:id", String(id++));
    node.setAttributeNS(w, "w:author", "Contract review");
    node.setAttributeNS(w, "w:date", date);
    return node;
  }
  function styled(run, text, deleted = false) {
    const copy = run.cloneNode(false);
    const props = children(run, "rPr")[0];
    if (props) copy.append(props.cloneNode(true));
    text.split(/\r\n?|\n/).forEach((part, i) => {
      if (i) copy.append(el("br"));
      const t = el(deleted ? "delText" : "t");
      t.setAttributeNS(xml, "xml:space", "preserve");
      t.textContent = part;
      copy.append(t);
    });
    return copy;
  }
  for (const loc of locations.reverse()) {
    // Remap after later edits in the same paragraph.
    const { positions, p, runs } = mapParagraph(loc.row.p);
    const a = positions[loc.start],
      b = positions[loc.end - 1];
    const selected = runs.slice(runs.indexOf(a.run), runs.indexOf(b.run) + 1);
    if (
      selected.some(
        (run) =>
          run.parentNode !== p ||
          children(run, "t").length !== 1 ||
          Array.from(run.children).some(
            (node) => !["rPr", "t"].includes(node.localName),
          ),
      ) ||
      selected.some(
        (run, i) => i > 0 && selected[i - 1].nextElementSibling !== run,
      )
    )
      throw Error("Complex run or field");
    const deletion = revision("del"),
      insertion = revision("ins");
    const before = a.node.textContent.slice(0, a.i),
      after = b.node.textContent.slice(b.i + 1);
    for (const run of selected) {
      const raw = children(run, "t")[0].textContent;
      const part = raw.slice(
        run === a.run ? a.i : 0,
        run === b.run ? b.i + 1 : undefined,
      );
      deletion.append(styled(run, part, true));
    }
    if (normalize(deletion.textContent) !== normalize(loc.patch.quote))
      throw Error("Source mismatch");
    insertion.append(styled(a.run, loc.patch.value));
    if (before) a.run.before(styled(a.run, before));
    a.run.before(deletion, insertion);
    if (after) b.run.after(styled(b.run, after));
    selected.forEach((run) => run.remove());
  }
  zip.file("word/document.xml", new XMLSerializer().serializeToString(doc));
  return zip.generateAsync({
    type: "blob",
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    compression: "DEFLATE",
  });
}
module.exports = { originalWord };
