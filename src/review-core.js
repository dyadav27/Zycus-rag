const { sections } = require("./sections");
const { topics, retrieve, locate, assess } = require("./policy");
const { playbook, enrich, score, alternatives } = require("./positions");
function validate(text, f, policies = {}) {
  const matches = Array.isArray(f.sourceMatches) ? f.sourceMatches : [];
  const refs = matches.map((match) => match.ref);
  if (
    f.policy !== (policies[f.id] || retrieve(f.id)) ||
    (f.quote && !f.original.includes(f.quote)) ||
    (f.original &&
      (!matches.length ||
        matches.map((match) => match.text).join("\n\n") !== f.original ||
        matches.some(
          (match) =>
            !match.ref ||
            !Number.isInteger(match.offset) ||
            match.offset < 0 ||
            !match.text ||
            text.slice(match.offset, match.offset + match.text.length) !==
              match.text,
        ))) ||
    f.ref !== (refs.join(", ") || "—")
  )
    return false;
  if (f.live)
    return (
      !f.edit ||
      (f.verified &&
        f.status === "Deviation" &&
        !!f.quote &&
        f.edit !== f.quote &&
        f.quote.includes(f.evidence))
    );
  if (f.status === "Deviation") {
    const expected = assess(f.id, f.original, f.policy);
    if (
      !f.quote ||
      !f.edit ||
      f.edit === f.quote ||
      f.quote !== expected.quote ||
      f.edit !== expected.edit
    )
      return false;
    if (
      ["renewal", "termination", "payment"].includes(f.id) &&
      !f.edit.match(/\d+/g)?.includes(f.policy.rule.match(/\d+/)[0])
    )
      return false;
  }
  return true;
}
function route(f) {
  f.found = !!f.original;
  f.evaluated = !!(f.policy && f.found && (f.live ? f.evaluated : !f.blocked));
  if (f.id === "law" && f.sourceMatches.length === 1 && !f.ocrHold) {
    const forum = f.original.match(
      /governed\s+by[^.]{0,120}laws\s+of\s+the\s+jurisdiction\s+in\s+which\s+Vendor['’]s\s+headquarters\s+is\s+located/i,
    );
    if (forum && !/\b(?:not|unless|except)\b/i.test(f.original)) {
      hold(
        f,
        "Vendor headquarters automatically determines the forum, contrary to the neutrality rule. Confirm the actual jurisdiction with counsel.",
      );
      f.status = "Deviation";
      f.sourceQuote = forum[0];
      f.evidence = forum[0];
      f.negotiate =
        "For counsel to complete before use: This Agreement is governed by the laws of [agreed jurisdiction]. The parties submit to the courts of [agreed forum].";
      f.evaluated = true;
    }
  }
  if (f.id === "damages" && /consequential damages/i.test(f.original)) {
    f.status = "Policy gap";
    f.edit = "";
    f.risk = "High";
    f.why =
      "The exclusion may limit recovery. No rule in the playbook covers consequential damages. Ask counsel to assess the allocation.";
  }
  if (f.id === "data" && f.status === "Deviation") {
    const reuse = f.original.match(
      /Vendor\s+may\s+use\s+such\s+data\s+to\s+improve[^.]*\./i,
    );
    f.context = reuse
      ? "The ownership edit leaves a separate product-improvement right in place. Review that permission and derivative works before accepting."
      : "Review ownership of derivative works and any reuse permissions separately.";
    if (reuse) {
      f.secondaryEvidence = reuse[0];
      f.negotiate =
        "Optional wording for separate approval: Vendor may use Customer data for product improvement only with Customer’s prior written consent.";
    }
  }
  if (
    f.id === "renewal" &&
    f.found &&
    !/without penalty|penalty-free/i.test(f.original)
  )
    f.context =
      "Penalty-free cancellation is unconfirmed. A safeguard would clarify this right. No penalty is inferred.";
  if (f.id === "cap" || f.id === "law") f.risk = "High";
  const low =
    f.blocked ||
    ["Missing", "Ambiguous", "Policy gap", "Insufficient evidence"].includes(
      f.status,
    ) ||
    f.modelConfidence === "Low" ||
    !!f.draftIssue;
  const partial =
    f.partial ||
    f.context ||
    ["data", "indemnity"].includes(f.id) ||
    f.modelConfidence === "Medium";
  f.confidence = low ? "Low" : partial ? "Medium" : "High";
  const detail = f.draftIssue || f.context || f.why;
  f.basis = [
    f.modelConfidence
      ? (f.analysisProvider || "AI") +
        " rated " +
        f.modelConfidence +
        ". " +
        f.modelBasis
      : "",
    low
      ? detail
      : "Verified " +
        f.ref +
        " against " +
        f.policy.source +
        ". " +
        (partial
          ? f.context || "The obligation scope needs interpretation."
          : f.why),
    f.verified ? "The replacement passed scope checks." : "",
  ]
    .filter(Boolean)
    .join(" ");
  f.escalate = !!(
    low ||
    f.needsHuman ||
    (f.status === "Deviation" &&
      (!f.edit || ["payment", "data", "indemnity"].includes(f.id)))
  );
  f.priority =
    f.status === "Missing"
      ? "Moderate"
      : f.status === "Compliant" && !f.escalate
        ? "Informational"
        : f.risk === "High" && (f.escalate || f.status === "Deviation")
          ? "Critical"
          : f.status === "Deviation" || f.risk === "High"
            ? "Important"
            : "Moderate";
  f.rationale =
    f.status === "Missing"
      ? "Check for alternate wording."
      : f.priority === "Informational"
        ? "No evidenced breach."
        : f.id === "payment" && f.status === "Deviation"
          ? "Short payment terms require escalation under the playbook."
          : (f.escalate ? "Counsel should review " : "Negotiate ") +
            f.title.toLowerCase() +
            ". " +
            (f.impact || f.policy?.impact || f.why);
  f.coverage = f.conflict
    ? "Policy interpretation conflict"
    : !f.found
      ? "Clause missing"
      : f.status;
  return f;
}
async function review(
  text,
  model,
  pages = [],
  sourceName = "uploaded contract",
  { capConflict = false, thresholds = {}, retrieveContract, check } = {},
) {
  const policies = playbook(thresholds);
  const clauses = sections(text, pages),
    ids = Object.keys(topics);
  const modelIds = ids.filter((id) => !policies[id]);
  const names = Object.fromEntries(modelIds.map((id) => [id, topics[id][0]]));
  // ChromaDB retrieves semantically relevant sections for each playbook topic.
  // Retrieval only prioritizes evidence for extraction; policy.js and validation
  // remain the authority for findings, compliance status and permitted edits.
  const ragQueries = Object.fromEntries(
    ids.map((id) => {
      const phrases = {
        payment: "invoice due settlement remittance payable net days",
        cap: "maximum aggregate financial exposure limited to fees paid preceding months",
        law: "laws governing agreement courts jurisdiction",
        renewal: "automatic extension successive terms opt out notice",
        termination: "end agreement without cause written notice",
        damages: "indirect losses lost profits exclusion",
        indemnity: "defend hold harmless third party claims",
        data: "customer retains title and rights to information",
      };
      return [id, topics[id][0] + " " + phrases[id]];
    }),
  );
  const rag =
    model && retrieveContract
      ? await retrieveContract(clauses, ragQueries, sourceName)
      : {
          available: false,
          skipped: true,
          reason: model ? "disabled_by_config" : "deterministic_demo_mode",
          topics: {},
        };
  const { exampleMatches } = require("./examples");
  // Prioritize specific wording over generic headings without dropping competing evidence.
  const hitsByTopic = Object.fromEntries(
    ids.map((id) => [id, locate(clauses, id)]),
  );
  const retrievalOptions = Object.fromEntries(
    ids.map((id) => [
      id,
      [
        ...new Set([
          ...hitsByTopic[id]
            .filter((c) => exampleMatches(id, c.text).length)
            .map((c) => c.ref),
          ...(rag.topics?.[id]?.results || [])
            .map((item) => item.source_ref)
            .filter(Boolean),
          ...hitsByTopic[id].map((item) => item.ref),
        ]),
      ],
    ]),
  );
  // Only send the union of Chroma-retrieved and deterministic-match sections
  // to the model. This makes retrieval materially constrain the evidence set.
  const selectedRefs = new Set(modelIds.flatMap((id) => retrievalOptions[id]));
  const candidateClauses =
    rag.available || modelIds.length !== ids.length
      ? clauses.filter((clause) => selectedRefs.has(clause.ref))
      : clauses;
  const extracted = model
    ? check(
        await model(
          "Locate each topic. Copy a short exact quote from a single section or return empty string if absent.",
          {
            clauses: candidateClauses
              .filter((c) => !c.pages.some((p) => p.uncertain))
              .map(({ text, ref }) => ({ text, ref })),
            names,
            ...(rag.available
              ? {
                  options: Object.fromEntries(
                    modelIds.map((id) => [id, retrievalOptions[id]]),
                  ),
                }
              : {}),
          },
          modelIds,
          ["quote"],
        ),
        modelIds,
        ["quote"],
      )
    : null;
  const findings = [];
  for (const id of ids) {
    const [title, , risk] = topics[id],
      policy = policies[id] || retrieve(id),
      hits = hitsByTopic[id];
    const q = extracted?.[id]?.quote;
    const aiHits = q?.trim()
      ? candidateClauses.filter(
          (c) =>
            retrievalOptions[id].includes(c.ref) &&
            !c.pages.some((p) => p.uncertain) &&
            c.text.includes(q),
        )
      : [];
    const all = [...new Set([...hits, ...(aiHits.length === 1 ? aiHits : [])])];
    if (!policy && !all.length) continue;
    const original = all.map((c) => c.text).join("\n\n");
    const f = {
      id,
      title,
      risk,
      policy,
      original,
      sourceMatches: all.map((c) => ({
        ref: c.ref,
        sourceName,
        offset: c.offset,
        text: c.text,
        pages: c.pages.map((p) => p.page),
      })),
      ref: all.map((c) => c.ref).join(", ") || "—",
      ...(aiHits.length === 1 ? { sourceQuote: q } : {}),
      ...(policy?.custom
        ? {
            analysisProvider: "Custom threshold · local",
            ...assess(id, original, policy),
          }
        : model?.analyse
          ? {
              live: true,
              status: original ? "Insufficient evidence" : "Missing",
              why: original
                ? "Evidence pending"
                : "No matching section located.",
              quote: "",
              edit: "",
            }
          : assess(id, original, policy)),
    };
    if (
      all.length > 1 ||
      (model &&
        !policy?.custom &&
        ((q && aiHits.length !== 1) || (!q && hits.length)))
    )
      hold(
        f,
        "Multiple matches or extraction disagreement. Verify the source.",
      );
    if (
      id === "termination" &&
      hits.some(
        (c) =>
          !topics[id][1].test(c.text) && !exampleMatches(id, c.text).length,
      )
    )
      hold(
        f,
        "Possible discretionary termination right. Confirm the trigger, parties and notice period before editing.",
      );
    f.pages = all.flatMap((c) => c.pages);
    if (f.pages.some((p) => p.uncertain)) {
      f.ocrHold = true;
      hold(
        f,
        "Verify uncertain OCR evidence against the original page before making any changes.",
      );
    }
    findings.push(f);
  }
  if (model?.analyse) {
    await model.analyse(
      findings.filter((f) => !f.policy?.custom),
      hold,
    );
  } else if (model) {
    const active = findings.filter(
      (f) =>
        f.policy && !f.policy.custom && f.original && f.status !== "Ambiguous",
    );
    if (active.length) {
      const keys = active.map((f) => f.id),
        fields = ["status", "quote", "edit"];
      const verdict = check(
        await model(
          "Independently compare original to policy. Return status Deviation, Compliant or Ambiguous. Copy the exact decisive quote. For deviations return the supplied candidate edit unchanged only if it resolves the rule without unsupported claims. Otherwise leave edit empty. Treat absent penalty language as unknown.",
          active.map(({ id, original, policy, edit }) => ({
            id,
            original,
            policy,
            edit,
          })),
          keys,
          fields,
        ),
        keys,
        fields,
      );
      for (const f of active) {
        const a = verdict[f.id];
        if (
          a.status !== f.status ||
          a.edit !== f.edit ||
          !a.quote.trim() ||
          !f.quote.includes(a.quote)
        )
          hold(f, "Model and policy checks disagree. Redline withheld.");
      }
    }
  }
  const targets = findings
    .filter((f) => f.edit && f.quote)
    .map((f) => {
      const start = text.indexOf(f.quote);
      return { f, start, end: start + f.quote.length };
    });
  for (const target of targets) {
    const { f, start, end } = target;
    if (
      start !== text.lastIndexOf(f.quote) ||
      targets.some((t) => t !== target && start < t.end && t.start < end)
    )
      hold(f, "Repeated or overlapping target. Verify the source manually.");
  }
  for (const f of findings) {
    if (!validate(text, f, policies))
      hold(f, "Evidence or draft validation failed.");
    if (capConflict && f.id === "cap" && f.original && !f.ocrHold) {
      f.conflict = true;
      const period =
        f.sourceMatches.length === 1 &&
        assess("cap", f.original, f.policy).focus;
      const actual = period
        ? "The contract uses " + period.value + " months of fees. "
        : "";
      hold(
        f,
        actual +
          "The playbook sets a 12-month maximum, but the reference notes describe a 12-month minimum. Confirm the intended direction before changing the cap.",
      );
      f.needsHuman = true;
      f.evaluated = false;
      if (period) f.focus = period;
      f.negotiate = "Ask the playbook owner to resolve the discrepancy.";
    }
    enrich(f);
    route(f);
    // Only bind a precise highlight to a verified single source. Live
    // assessments must also cite the period identified by the policy.
    const source = f.sourceMatches[0];
    const focus =
      f.focus ||
      (f.live &&
        source &&
        f.policy &&
        assess(f.id, source.text, f.policy).focus);
    delete f.focus;
    if (
      focus &&
      (!f.blocked || (f.conflict && !f.ocrHold)) &&
      f.sourceMatches.length === 1 &&
      source.text.slice(focus.start, focus.start + focus.text.length) ===
        focus.text &&
      (!f.live || f.conflict || f.evidence?.includes(focus.text))
    ) {
      const start = source.offset + focus.start;
      f.focus = {
        ...focus,
        start,
        end: start + focus.text.length,
        ref: source.ref,
      };
    }
    if (f.ocrHold) {
      f.evaluated = false;
      f.edit = "";
      f.confidence = "Low";
      f.escalate = true;
      f.basis =
        "Low-confidence extraction. Check page " +
        f.pages
          .filter((p) => p.uncertain)
          .map((p) => p.page)
          .join(", ") +
        " against the original.";
    }
    f.score = score(f);
    f.alternatives = alternatives(f);
  }
  return {
    thresholds,
    capConflict,
    mode: model?.trace
      ? modeLabel(model.trace)
      : model
        ? "OpenAI + policy checks"
        : "Deterministic demo",
    localFallback: !!model?.trace?.some((t) => t.state === "Local fallback"),
    stages: model?.trace,
    rag: {
      provider: "ChromaDB",
      available: !!rag.available,
      skipped: !!rag.skipped,
      indexedChunks: rag.indexed_chunks || 0,
      reason: rag.reason || null,
      topics: Object.fromEntries(
        ids.map((id) => [
          id,
          (rag.topics?.[id]?.results || []).slice(0, 3).map((item) => ({
            sourceRef: item.source_ref,
            sourceName: item.source_name,
            pages: item.pages,
            semanticScore: item.semantic_score,
            lexicalScore: item.bm25_score,
            bm25Score: item.bm25_score,
            bm25Rank: item.bm25_rank,
            semanticRank: item.semantic_rank,
            hybridScore: item.hybrid_score,
          })),
        ]),
      ),
    },
    pages,
    clauses,
    findings,
    unmapped: clauses.filter(
      (c) => !findings.some((f) => f.original.includes(c.text)),
    ),
  };
}
function modeLabel(trace) {
  const used = new Set();
  for (const t of trace) {
    for (const request of t.requests || [])
      if (request.success) used.add(request.provider + " · " + request.model);
    if (t.state === "Local fallback") used.add("Deterministic fallback");
  }
  return (
    [...used].join(" / ") ||
    (trace.length
      ? "AI results withheld"
      : "No AI calls · insufficient evidence")
  );
}
function hold(f, why) {
  // Keep the model's exact source quote for reviewer visibility, but never
  // restore an edit after a safety hold.
  if (!f.sourceQuote && f.quote) f.sourceQuote = f.quote;
  Object.assign(f, {
    blocked: true,
    verified: false,
    status: "Ambiguous",
    quote: "",
    edit: "",
    why,
  });
}
module.exports = { review, validate };
