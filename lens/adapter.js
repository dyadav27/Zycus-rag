// All positions use the original JavaScript string, including CRLF and blank lines.
function citation(review, clause, finding, id, links, locate) {
  const { text: context, offset, ref } = clause;
  const verified =
    Number.isInteger(offset) &&
    offset >= 0 &&
    Boolean(context) &&
    review.text.slice(offset, offset + context.length) === context;
  const term=finding?.inconsistent?.find(t=>t.ref===ref);
  const focus = term ? {...term,start:offset+term.start,end:offset+term.start+term.text.length} : finding?.focus;
  let range;
  if (
    verified &&
    !finding?.ocrHold &&
    !(clause.pages || []).some((p) => p.uncertain)
  ) {
    if (
      focus &&
      focus.ref === ref &&
      focus.text &&
      Number.isInteger(focus.start) &&
      Number.isInteger(focus.end) &&
      focus.start >= offset &&
      focus.end <= offset + context.length &&
      review.text.slice(focus.start, focus.end) === focus.text
    ) {
      range = { start: focus.start - offset, end: focus.end - offset };
    } else if (finding && !focus) {
      // A repeated quote cannot establish a unique location.
      const candidates = [finding.evidence, finding.quote, finding.sourceQuote]
        .filter((q) => q && q.trim() !== context.trim())
        .sort((a, b) => a.length - b.length);
      for (const quote of candidates) {
        const hits = locate(context, [quote]);
        if (hits.length === 1 && hits[0].end - hits[0].start < context.length) {
          range = hits[0];
          break;
        }
      }
    }
  }
  const start = range?.start ?? 0,
    end = range?.end ?? context.length;
  const pages = (review.pages || []).filter(
    (p) => p.start < offset + end && p.end > offset + start,
  );
  const pdf = pages.length && !/DOCX|TXT/.test(pages[0].method);
  return {
    id,
    verified,
    exact: !!range,
    offset,
    context,
    document: review.text,
    sourceText: context.slice(start, end),
    sectionLabel: ref,
    links,
    name:
      finding?.sourceMatches?.find((m) => m.ref === ref)?.sourceName ||
      review.name,
    pageLabel: pdf
      ? "p. " + pages.map((p) => p.page).join(", ")
      : "Extracted text",
    startOffset: offset + start,
    endOffset: offset + end,
  };
}

function buildWorkspace(review, locate) {
  const evidenceMap = {};
  const findings = review.findings.map((f, index) => ({
    id: f.id,
    index,
    title: f.title,
    confidence: f.confidence,
    priority: f.priority,
    status: f.status,
    severity:
      f.priority === "Critical"
        ? "high"
        : f.priority === "Important"
          ? "medium"
          : "low",
    type:
      f.status === "Missing"
        ? "missing_information"
        : f.status === "Ambiguous"
          ? "ambiguity"
          : "assessment",
    description: f.why,
    uncertainty: f.draftIssue || f.context,
    evidenceIds: [],
  }));
  const clauses = review.clauses.map((clause, i) => {
    const linked = findings.filter((f) =>
      review.findings[f.index].sourceMatches?.some(
        (m) =>
          m.ref === clause.ref &&
          m.offset === clause.offset &&
          m.text === clause.text,
      ),
    );
    const links = linked.map(({ title, index }) => ({ title, index }));
    const id = "c" + i;
    const section = citation(review, clause, null, id, links, locate);
    evidenceMap[id] = section;
    for (const f of linked) {
      const key = id + "-" + f.id;
      evidenceMap[key] = citation(
        review,
        clause,
        review.findings[f.index],
        key,
        links,
        locate,
      );
      evidenceMap[key].topic = f.title;
      evidenceMap[key].assessment = f.description;
      f.evidenceIds.push(key);
    }
    const category = !linked.length
      ? "Unmapped"
      : linked.some((f) => f.status === "Deviation")
        ? "Deviation"
        : linked.every((f) => f.status === "Compliant")
          ? "Compliant"
          : "Review";
    return {
      id,
      category,
      sectionNumber: clause.ref,
      pageLabel: section.pageLabel,
      title:
        clause.text
          .split(/[\n.]/)
          .find((t) => /[a-z]/i.test(t))
          ?.trim()
          .slice(0, 90) || clause.ref,
      summary: clause.text,
      interpretation: linked.map((f) => f.title + " · " + f.status).join(" / "),
      evidenceIds: linked.length ? linked.map((f) => id + "-" + f.id) : [id],
    };
  });
  return { clauses, findings, evidenceMap };
}
module.exports = { buildWorkspace };
