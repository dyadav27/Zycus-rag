const $ = (s) => document.querySelector(s),
  main = $("main");
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
let r = JSON.parse(localStorage.getItem("review") || "null"),
  page = r ? 1 : 0,
  index = 0,
  file,
  ai,
  config;
let unmountLens, originalFile, thresholds={}, lastQuestion="", questionHistory=[];
const tabs = ["Overview", "Clause review", "Coverage & history", "Contract Lens","Reassess","Ask"];
const tag = (s) =>
  '<small class="' + s.split(" ")[0] + '">' + esc(s) + "</small>";
const button = (label, action, cls = "") =>
  '<button class="' +
  cls +
  '" data-action="' +
  action +
  '">' +
  esc(label) +
  "</button>";
const status = (f) =>
  r.decisions[f.id]?.state ||
  (f.escalate
    ? "Legal review"
    : f.status === "Compliant"
      ? "Checked"
      : "Pending");
function intake() {
  file = null;
  thresholds={};
  main.innerHTML = `<section class="intake"><label>CONTRACT INTAKE</label><h1>Review a vendor agreement</h1><p>Upload an agreement to extract clauses, retrieve relevant evidence with ChromaDB and assess it against the selected playbook.</p>
<article><label class="drop"><strong>↑ &nbsp; Choose a contract or drop it here</strong><p>Searchable PDF, DOCX or UTF-8 TXT · 3 MB maximum</p><input type=file accept=".docx,.pdf,.txt"></label>
<div class="fields"><label>Contract name<input id="name"></label><label>Vendor name<input id="vendor"></label></div>
<details class="book"><summary id="book-name">Zycus standard · 7 rules</summary><p>Set custom minimum days (1–365) or maximum liability months (1–99). Changed rules run locally. Other rules keep their standard checks.</p><a href="/playbook.json" download>Download JSON template</a> ${button("Upload playbook","book")} ${button("Reset","resetbook")}</details>
<label class="cache-box"><input type="checkbox" id="fresh"> Force fresh analysis for a previously reviewed file</label>
<label>Analysis provider<select id="provider"><option value="groq" ${ai ? "" : "disabled"}>${config.groqAvailable ? "GroqCloud · " + esc(config.model) : config.gemini ? "Gemini · Groq unavailable" : "Live AI unavailable"}</option>${config.openai ? '<option value="openai">OpenAI</option>' : ""}<option value="demo">Local rules only</option></select></label>
<p id="privacy"></p><p id="error" role="alert"></p>
${button("Start contract review", "analyse", "primary")} ${r ? button("Resume review", "1") : ""}
</article></section>`;
  const update = () => {
    const provider = $("#provider");
    $("#mode").textContent = provider.selectedOptions[0].textContent;
    if (provider.value === "demo") {
      $("#privacy").textContent = "Local rules only. No AI or vector retrieval. Review all suggested changes before use.";
      return;
    }
    $("#privacy").textContent =
      (provider.value === "openai"
        ? "Selected contract passages are sent to OpenAI for analysis."
        : "Selected contract passages are sent to the configured live AI provider.") +
      " ChromaDB performs local semantic retrieval; policy rules and source validation remain authoritative. Review all suggested changes before use.";
  };
  $("#provider").onchange = update;
  update();
  $(".drop input").onchange = (e) => choose(e.target.files[0]);
  $(".drop").ondragover = (e) => e.preventDefault();
  $(".drop").ondrop = (e) => {
    e.preventDefault();
    choose(e.dataTransfer.files[0]);
  };
}
function choose(f) {
  file = f;
  $("#error").textContent = "";
  $(".drop strong").textContent = f?.name || "Choose a contract";
  $("#name").value = f?.name.replace(/\.[^.]+$/, "") || "";
  $("#vendor").value = "";
  if (!f?.size || f.size > 3000000 || !/\.(pdf|docx|txt)$/i.test(f.name)) {
    file = null;
    $("#error").textContent = "Choose a nonempty PDF, DOCX or TXT file up to 3 MB.";
  }
}
function save(next) {
  localStorage.setItem("review", JSON.stringify(next));
  r = next;
}
async function analyse() {
  const name = $("#name").value.trim(),
    vendor = $("#vendor").value.trim();
  if (!file || !name || !vendor)
    throw Error("Choose a valid agreement and fill both names.");
  const mode=$("#provider").value;
  const fingerprint = crypto.subtle ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await file.arrayBuffer()))).join("-") : null;
  const cacheKey = fingerprint && JSON.stringify([fingerprint,file.name,mode,thresholds,config.model,"review-v3"]);
  if(cacheKey && r?.cacheKey===cacheKey && !$("#fresh").checked && !r.localFallback) {
    save({...r,name,vendor,reused:true});
    originalFile=file;
    page=1;
    return render();
  }
  $("article").inert = true;
  $("#error").textContent =
    "Extracting pages and checking the playbook. Please keep this tab open…";
  const res = await fetch("/review", {
    method: "POST",
    headers: {
      "X-Document": encodeURIComponent(file.name),
      "X-Mode": mode,
      "X-Playbook": JSON.stringify(thresholds),
    },
    body: file,
  });
  const data = await res.json().catch(() => {
    throw Error("The review service did not respond. Wait a moment and try again.");
  });
  if (!res.ok)
    throw Error(
      [
        data.error,
        data.retryAfter
          ? "Retry after " +
            data.retryAfter +
            " seconds (" +
            new Date(Date.now() + 1000 * data.retryAfter).toLocaleTimeString() +
            ")."
          : "",
        ...(data.stages || []).map(
          (s) =>
            s.stage +
            " · " +
            s.state +
            " · " +
            s.model +
            (s.requests || [])
              .map(
                (q) =>
                  " · HTTP " +
                  (q.status || "unavailable") +
                  " · " +
                  (q.totalTokens ?? "unknown") +
                  " tokens",
              )
              .join(""),
        ),
      ].join("  "),
    );
  save({ ...data, name, vendor, cacheKey, reviewTime:Date.now(), decisions: {}, history: [] });
  originalFile=file;
  lastQuestion="";questionHistory=[];
  index = 0;
  page = 1;
  render();
}
function processing() {
  const pages = r.pages || [],
    scans = pages.filter((p) => ["Tesseract", "PaddleOCR"].includes(p.method));
  const warnings = pages.flatMap((p) =>
    p.warnings.map((w) => "Page " + p.page + " · " + w),
  );
  const summary = pages.length
    ? pages[0].method === "Mammoth DOCX" || pages[0].method === "UTF-8 TXT"
      ? pages[0].method
      : pages.filter((p) => p.method === "Digital PDF" && !p.uncertain).length +
        " digital · " +
        scans.length +
        " OCR · " +
        pages.filter((p) => p.uncertain).length +
        " to verify"
    : "";
  const details = (r.stages || [])
    .map(
      (s) =>
        "<h3>" +
        esc(
          s.stage +
            (s.retry ? " retry" : "") +
            " · " +
            s.state +
            " · " +
            s.model +
            (s.fallback ? " · " + s.fallback : ""),
        ) +
        "</h3>" +
        (s.requests || [])
          .map(
            (t) =>
              "<p>" +
              esc(
                [
                  t.provider,
                  t.model,
                  t.durationMs != null ? t.durationMs + " ms" : "",
                  t.success === false ? "Failed" : t.success ? "Completed" : "",
                  t.validation,
                  t.fallbackReason,
                  "HTTP " + (t.status || "connection failure"),
                  "≈" + t.estimatedInput + " input reserved",
                  t.totalTokens != null
                    ? t.promptTokens +
                      " prompt + " +
                      t.completionTokens +
                      " completion = " +
                      t.totalTokens +
                      " total"
                    : "usage unavailable",
                  t.remainingTokens != null
                    ? t.remainingTokens + " tokens left"
                    : "",
                  t.resetTokens ? "token reset " + t.resetTokens : "",
                  t.remainingRequests != null
                    ? t.remainingRequests + " requests left"
                    : "",
                  t.resetRequests ? "request reset " + t.resetRequests : "",
                  t.retryAfter ? "retry after " + t.retryAfter : "",
                  t.budgetWait ? "budget wait " + t.budgetWait + "s" : "",
                  t.retry ? "retry" : "",
                  t.fallback ? "fallback" : "",
                  t.requestId,
                ]
                  .filter(Boolean)
                  .join(" · "),
              ) +
              "</p>",
          )
          .join("") +
        esc(
          s.error ||
            (s.format || "") + " · " + s.passed + "/" + s.total + " verified",
        ),
    )
    .join("");
  const ragDetails = r.rag
    ? "<p>" +
      esc(
        "Retrieval · " +
          r.rag.provider +
          " · " +
          (r.rag.available
            ? r.rag.indexedChunks + " chunks indexed; hybrid retrieval completed"
            : r.rag.skipped
              ? "not run (" + (r.rag.reason === "deterministic_demo_mode" ? "deterministic demo" : "disabled by configuration") + ")"
              : "fallback used" + (r.rag.reason ? " · " + r.rag.reason : "")),
      ) +
      "</p>"
    : "";
  return (
    (r.localFallback
      ? '<p class="reviewNote" role="status">AI was unavailable for part or all of this review. Deterministic rules were used for affected items. Check the source before accepting edits.</p>'
      : "") +
    (warnings.length
      ? '<p class="reviewNote">' + esc(warnings.join(" ")) + "</p>"
      : "") +
    "<details><summary>Processing details · " +
    esc(summary) +
    "</summary>" +
    pages
      .map(
        (p) =>
          "<p>" +
          esc(
            "Page " +
              p.page +
              " · " +
              p.method +
              (p.confidence != null
                ? " · OCR mean " + p.confidence + "/100"
                : "") +
              (p.rotation ? " · rotated " + p.rotation + "°" : ""),
          ) +
          "</p>",
      )
      .join("") +
    ragDetails +
    details +
    "</details>"
  );
}
function render() {
  unmountLens?.();
  unmountLens = null;
  if (!page) return intake();
  $("#mode").textContent = r.mode;
  const a = r.findings,
    rules = a.filter((f) => f.policy),
    n = (fn) => a.filter(fn).length;
  const completed = n((f) =>
    ["Accepted", "Rejected", "Checked"].includes(status(f)),
  );
  const outstanding = a.length - completed;
  const rows = a
    .map(
      (f, i) =>
        `<button class="row" data-action="f${i}"><span>${esc(f.ref)} &nbsp; <b>${f.title}</b></span>${tag(f.status)}${tag(f.priority)}${tag(f.confidence)}<span class="decision">${status(f)}</span></button>`,
    )
    .join("");
  main.innerHTML = `<div class="flex"><div><label>CONTRACT REVIEW</label><h1>${esc(r.name)}</h1>${esc(r.vendor)} &nbsp; · &nbsp; ${esc(playbookLabel())} &nbsp; · &nbsp; ${esc(r.mode)}</div><div>${button("New review", "0")} ${button("Word redlines", "word")} ${button("Executive summary","executive")} ${button("Export draft", "draft")} ${button("Export report", "export", "primary")}</div></div>
${processing()}
${r.reused?'<p class="reviewNote">Reused the saved analysis and decisions for the same file, provider and playbook.</p>':""}
${r.stages?.some(s=>s.retryAfter)?'<p class="reviewNote">Groq requested a pause. Next retry after '+esc(new Date(r.reviewTime+Math.max(...r.stages.map(s=>s.retryAfter||0))*1000).toLocaleString())+'. Check provider details above.</p>':""}
${a.some(f=>f.conflict) ? '<p class="reviewNote" role="alert"><b>Liability policy conflict.</b> The playbook says maximum and the sample notes say minimum. The cap edit is on hold. ' + button("Review conflict", "f"+a.findIndex(f=>f.conflict)) + '</p>' : ""}
<nav>${tabs.map((t, i) => button(t, i + 1, i + 1 === page ? "active" : "")).join("")}${button("Clear data", "clear")}</nav>
${
  page === 1
    ? `<div class="progress"><strong>${completed} of ${a.length} resolved</strong><progress aria-label="Review progress" value="${completed}" max="${a.length}"></progress><span>${outstanding} open · ${n((f) => status(f) === "Escalated")} escalated</span></div>
<div class="metrics">${Object.entries({
        Clauses: r.clauses.length,
        "Rules evaluated":
          rules.filter((f) => f.evaluated).length + "/" + rules.length,
        Deviations: n((f) => f.status === "Deviation"),
        "Open high risks": n(
          (f) =>
            f.risk === "High" &&
            !["Accepted", "Rejected", "Checked"].includes(status(f)),
        ),
        "Legal review": n((f) =>
          ["Legal review", "Escalated"].includes(status(f)),
        ),
      })
        .map(
          ([k, v]) => "<article>" + k + "<strong>" + v + "</strong></article>",
        )
        .join("")}</div>
<article class="queue"><div class="flex"><h2>Negotiation queue</h2><div>${button("Explore in Contract Lens", "4", "primary")} ${button("Review clauses →", "2")}</div></div><div class="row"><label>PROVISION</label><label>RESULT</label><label>PRIORITY</label><label>CONFIDENCE</label><label>DECISION</label></div>${rows}</article>`
    : page === 2
      ? workspace(a)
      : page === 4 ? '<div id="lens"></div>' : page === 5 ? '<article id="comparison">Checking accepted edits…</article>' : page===6 ? questions() : coverage(rules)
}
<footer>Word redlines include proposed and accepted changes. Original formatting is attempted for supported DOCX files in this session. The TXT draft applies accepted edits only. Contract approval and signature remain with authorised people.</footer>`;
  if (page===2 && r.history.length) {
    const summary=document.createElement("p");
    summary.className="reviewNote";
    $(".review-pane").append(summary);
    ReviewTools.compare(r).then(result=>{
      if(summary.isConnected)summary.textContent="Accepted changes · deviations "+result.before.Deviations+" → "+result.after.Deviations+". Open Reassess for the full comparison.";
    }).catch(error=>summary.textContent=error.message);
  }
  if(page===5) {
    const target=$("#comparison");
    ReviewTools.compare(r).then(data=>{if(target.isConnected)target.innerHTML=comparison(data)}).catch(e=>target.textContent=e.message);
  }
  if(page===6) {
    $("#question").onsubmit=e=>{e.preventDefault();lastQuestion=$("#question input").value;respond(lastQuestion)};
    if(lastQuestion){$("#question input").value=lastQuestion;respond(lastQuestion)}
  }
  if(page===2) {
    const pane=$(".source-scroll"), current=$("#current-clause");
    if(current) {
      const anchor=current.querySelector("mark")||current;
      pane.scrollTop=anchor.getBoundingClientRect().top-pane.getBoundingClientRect().top-pane.clientHeight/3;
    }
  }
  const lens = $("#lens");
  if (lens && window.mountLens) {
    unmountLens = window.mountLens(lens, r, sourceSpans, (i) => {
      // Use the same unsaved-edit guard as the review sidebar.
      if (page === 2) return main.querySelector('[data-action="f' + i + '"]').click();
      index = i;
      page = 2;
      render();
      $("nav").scrollIntoView();
    }, page === 2 ? index : undefined);
  } else if (lens) lens.textContent = "Contract Lens is unavailable. Reload the page or open Clause review.";
  if (page === 2 && $("#draft"))
    $("#draft").oninput = () => {
      $("#diff").innerHTML = diff(a[index].quote, $("#draft").value);
    };
}
// Find every source occurrence of each model-provided evidence quote.
// Matching is formatting-tolerant, but deliberately never fuzzy: unverified text
// must not be highlighted as if it were a verbatim source citation.
function sourceSpans(source, quotes) {
  if (!source || !quotes?.length) return [];
  const normalize = (value) => {
    let text = "";
    const offsets = [];
    const ends = [];
    let pendingSpace = false;
    for (let i = 0; i < value.length;) {
      const point = value.codePointAt(i);
      const char = String.fromCodePoint(point);
      const width = char.length;
      const folded = char.normalize("NFKC").toLocaleLowerCase("en");
      const canonical = folded.replace(/[’‘]/g, "'").replace(/[‐‑‒–—]/g, "-");
      for (const part of canonical) {
        if (/\s/u.test(part)) {
          pendingSpace = text.length > 0;
          continue;
        }
        if (pendingSpace) {
          text += " ";
          offsets.push(i);
          ends.push(i + width);
          pendingSpace = false;
        }
        for (let j = 0; j < part.length; j++) {
          text += part[j];
          offsets.push(i);
          ends.push(i + width);
        }
      }
      i += width;
    }
    return { text, offsets, ends };
  };
  const haystack = normalize(source);
  const spans = [];
  for (const quote of [...new Set(quotes.filter((value) => typeof value === "string").map((value) => value.trim()).filter(Boolean))]) {
    const needle = normalize(quote).text;
    if (needle.length < 3) continue;
    let cursor = 0;
    while (cursor <= haystack.text.length - needle.length) {
      const at = haystack.text.indexOf(needle, cursor);
      if (at < 0) break;
      const last = at + needle.length - 1;
      spans.push({ start: haystack.offsets[at], end: haystack.ends[last] });
      cursor = at + Math.max(1, needle.length);
    }
  }
  spans.sort((a, b) => a.start - b.start || a.end - b.end);
  return spans.reduce((merged, span) => {
    const previous = merged.at(-1);
    if (previous && span.start <= previous.end) previous.end = Math.max(previous.end, span.end);
    else merged.push({ ...span });
    return merged;
  }, []);
}
function highlightSource(source, quotes, focus, match) {
  const start = focus?.start - match.offset;
  const end = focus?.end - match.offset;
  const precise = focus && focus.ref === match.ref && start >= 0 &&
    end <= source.length && source.slice(start, end) === focus.text;
  // Extraction can return a whole section alongside the decisive quotation.
  // Keep it as context so it cannot mask a narrower match.
  const candidates = quotes.filter(q => q && q.trim() !== source.trim() &&
    (!precise || q !== focus.text));
  let spans = sourceSpans(source, candidates);
  if (precise) {
    spans = spans.filter(span => span.end <= start || span.start >= end);
    spans.push({ start, end });
    spans.sort((a, b) => a.start - b.start);
  }
  if (!spans.length) return esc(source);
  let cursor = 0;
  let html = "";
  for (const span of spans) {
    html += esc(source.slice(cursor, span.start)) +
      '<mark class="source-match" title="Verified source evidence">' +
      esc(source.slice(span.start, span.end)) + "</mark>";
    cursor = span.end;
  }
  return html + esc(source.slice(cursor));
}
function diff(a, b) {
  let x = a.split(/\s+/),
    y = b.split(/\s+/),
    i = 0,
    j = 0;
  while (i < Math.min(x.length, y.length) && x[i] === y[i]) i++;
  while (j < Math.min(x.length, y.length) - i && x.at(-1 - j) === y.at(-1 - j))
    j++;
  return (
    esc(x.slice(0, i).join(" ")) +
    " <del>" +
    esc(x.slice(i, x.length - j).join(" ")) +
    "</del> <ins>" +
    esc(y.slice(i, y.length - j).join(" ")) +
    "</ins> " +
    esc(x.slice(x.length - j).join(" "))
  );
}
function downloadFile(name,blob) {
  const link=document.createElement("a");
  link.href=URL.createObjectURL(blob);
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),2000);
}
function comparison(data) {
  const count=Object.values(r.decisions).filter(d=>d.state==="Accepted").length;
  return '<h2>Before and after</h2><p>'+count+' accepted edits applied. Both versions use the same local rules. Review the revised text before approval.</p>'+
    '<div class="metrics">'+Object.keys(data.before).map(k=>'<article>'+esc(k)+'<strong>'+data.before[k]+' → '+data.after[k]+'</strong></article>').join("")+'</div>'+
    '<div class="table-wrap"><table><thead><tr><th>Topic</th><th>Original</th><th>Revised</th><th>Reassessment</th></tr></thead><tbody>'+
    data.rows.map(row=>'<tr><th>'+esc(row.title)+'</th><td>'+esc(row.before)+'</td><td>'+esc(row.after)+(row.review?' · review':'')+'</td><td>'+esc(row.reason)+'</td></tr>').join('')+'</tbody></table></div>';
}
async function executive(){
  const data=await ReviewTools.compare(r);
  const rows=[...r.findings].sort((a,b)=>(b.score?.value||0)-(a.score?.value||0));
  const body=rows.map(f=>{
    const decision=r.decisions[f.id];
    const edit=decision?.edit || f.edit;
    return '<section><h3>'+esc(f.title)+' · '+esc(f.ref)+'</h3><b>'+esc(f.status)+' / '+esc(f.priority)+' / '+esc(status(f))+'</b><p>'+esc(f.why)+'</p><p>'+esc(f.rationale)+' '+esc(f.negotiate)+'</p>'+
    (edit?'<p>Proposal · '+esc(status(f))+'</p>'+diff(f.quote,edit):'')+
    (decision?.comment?'<p>Reviewer note · '+esc(decision.comment)+'</p>':'')+'</section>';
  }).join('');
  const html='<!doctype html><html lang="en"><meta charset="utf-8"><title>Contract review summary</title><style>body{max-width:950px;margin:48px auto;padding:0 24px;font:15px/1.5 system-ui;color:#14354b}h1,h2{color:#08665c}table{border-collapse:collapse;width:100%}td,th{border:1px solid #d9e5ea;text-align:left;padding:8px}section,tr{break-inside:avoid}section{border-top:1px solid #ccd;margin-top:18px;padding-top:8px}.metrics{display:flex;flex-wrap:wrap;gap:18px;margin-bottom:16px}strong{display:block;font-size:20px}del{background:#ffded8}ins{background:#c8f5df}body{overflow-wrap:anywhere}</style><body><b>EXECUTIVE REVIEW · DRAFT ONLY</b><h1>'+esc(r.name)+'</h1><p>'+esc(r.vendor)+' · '+esc(r.mode)+' · '+esc(playbookLabel())+'</p><p>'+r.clauses.length+' sections · '+rows.filter(f=>f.escalate).length+' issues flagged for human review. Decisions are local records and do not signify approval.</p>'+comparison(data)+'<h2>Negotiation priorities</h2>'+body+'</body></html>';
  downloadFile("executive-review.html",new Blob([html],{type:"text/html;charset=utf-8"}));
}
function playbookLabel(){
  return Object.keys(r.thresholds||{}).length ? "Custom thresholds · "+Object.entries(r.thresholds).map(([k,n])=>k+" "+n).join(" / ") : "Zycus standard";
}
function questions(){
  return '<article class="ask"><h2>Ask the contract</h2><p>Search the original agreement and its findings. Answers use local excerpts and playbook assessments.</p>'+
    '<form id="question"><input aria-label="Question" maxlength="400" placeholder="What are the payment terms?" required><button class="primary">Ask</button></form>'+
    ["What are the financial risks?","Which issues need legal review?","Why change the payment terms?","How can we terminate early?"].map((q,i)=>button(q,"question"+i)).join("")+
    '<div id="answers" aria-live="polite"></div><div id="recent"></div></article>';
}
function respond(q){
  const hits=ReviewTools.answer(r,q);
  questionHistory=[q,...questionHistory.filter(old=>old!==q)].slice(0,6);
  $("#recent").innerHTML=questionHistory.length>1?"Recent questions "+questionHistory.slice(1).map((old,i)=>button(old,"questionPast"+i)).join(""):"";
  $("#answers").innerHTML=hits.map(h=>{
    const i=r.findings.findIndex(f=>f.id===h.id);
    const clause=r.clauses.find(c=>c.ref===h.ref);
    const citation=h.ref+" · "+(clause?.pages||[]).map(p=>"p. "+p.page).join(", ");
    return '<section><h3>'+esc(h.title)+'</h3>'+esc(h.answer)+'<blockquote>'+esc(h.quote)+'</blockquote>'+
      (i>=0?button("Review "+citation,"f"+i):'<details><summary>'+esc(citation)+'</summary><p>'+esc(clause?.text)+'</p></details>')+'</section>';
  }).join("") || "<p>No supported answer found. Try a specific provision or search Contract Lens.</p>";
}
function splitSource(f){
  const matches=new Map(f.sourceMatches.map(m=>[m.ref,m]));
  const focus=r.clauses.findIndex(c=>matches.has(c.ref));
  const renderSection=(c,i)=>{
    const match=matches.get(c.ref);
    const term=f.inconsistent?.find(t=>t.ref===c.ref);
    const position=term?{...term,start:c.offset+term.start,end:c.offset+term.start+term.text.length}:f.focus;
    const shown=match?highlightSource(c.text,[f.evidence,f.quote,f.sourceQuote,f.secondaryEvidence],position,match):esc(c.text);
    const label=esc(c.ref)+" · "+c.pages.map(p=>"p. "+esc(p.page)+" "+esc(p.method)).join(", ");
    const tag=match?"blockquote":"div";
    return '<'+tag+' class="source-match-card '+(match?'current':'surrounding')+'" '+(i===focus?'id="current-clause"':'')+'><div class="source-match-meta">'+label+'</div><div>'+shown+'</div></'+tag+'>';
  };
  return '<div class="source-pane"><label>ORIGINAL AGREEMENT · '+esc(f.ref)+'</label>'+
    (focus<0?'<p>No verified source clause. Check the original before proposing a new provision.</p>':'')+
    '<div class="source-scroll" tabindex="0">'+r.clauses.map(renderSection).join("")+'</div><div id="lens"></div></div>';
}

function workspace(a) {
  const f = a[index],
    d = r.decisions[f.id],
    edit = d?.edit ?? f.edit;
  return `<div class="layout split-layout"><aside>${a.map((v, i) => button(v.ref + "   " + v.title + " · " + status(v), "f" + i, i === index ? "selected" : "")).join("")}</aside>
<article><div class="flex"><h2>${esc(f.ref)} &nbsp; ${f.title}</h2>${tag(f.status)}</div>
<div class="two-pane">${splitSource(f)}<section class="review-pane">
${f.score?'<details class="score"><summary>Risk score · '+f.score.value+' / 10</summary><p>Review heuristic. Impact '+f.score.factors.impact+'/4 · deviation '+f.score.factors.deviation+'/3 · uncertainty '+f.score.factors.uncertainty+'/2 · human review '+f.score.factors.review+'/1.</p></details>':""}
<label>PLAYBOOK · ${esc(f.policy?.source || "Outside playbook")}</label><p>${esc(f.policy?.rule || "No matching rule")}</p>
<label>ASSESSMENT · ${esc(f.analysisProvider || r.mode)}</label><b>${esc(f.why)}</b><p>${esc(f.impact || f.policy?.impact || "An exclusion may limit recovery.")}</p>
<div class="info"><span class="risk">Risk ${tag(f.risk)}</span> Priority ${tag(f.priority)} Confidence ${tag(f.confidence)}<p><b>Confidence</b> · ${esc(f.basis)}</p><p><b>Negotiation</b> · ${esc(f.rationale)} ${esc(f.negotiate)}</p></div>
${f.escalate ? '<p class="reviewNote"><b>Human review required</b> · ' + esc(f.draftIssue || f.context || f.why) + "</p>" : esc(f.context)}
${f.resolution && edit ? "<p>" + esc(f.resolution) + "</p>" : ""}
${edit ? `<h3>Proposed change</h3>${f.alternatives?.length?'<div class="alternatives">'+f.alternatives.map((o,i)=>button(o.label,"option"+i)).join("")+'</div>':""}<label>${esc(f.editProvider || r.mode)} · deletions struck through, additions underlined</label><div id="diff">${diff(f.quote, edit)}</div><label>Replacement text<textarea id="draft" rows="4">${esc(edit)}</textarea></label>` : ""}
<label>Reviewer comment · ${status(f)}<textarea id="comment" rows="2">${esc(d?.comment)}</textarea></label>
${edit ? button("Accept edit", "Accepted", "primary") + button("Reject", "Rejected") : ""}${button("Escalate to legal", "Escalated")}${button("Save notes & draft", "save")}
</section></div></article></div>`;
}
function coverage(rules) {
  return `<article><h2>Playbook coverage</h2><p>${rules.filter((f) => f.evaluated).length} of ${rules.length} rules evaluated. Select a rule to inspect the evidence.</p>${rules.map((f) => `<button class="rule" data-action="f${r.findings.indexOf(f)}"><span class="flex"><b>${esc(f.title)} · ${esc(f.ref)}</b>${tag(f.coverage || f.status)}</span><span>${esc(f.policy.rule)}</span><span class="rulemeta">${esc(f.policy.source)} · ${f.evaluated ? "Evaluated" : "Unresolved"} · ${status(f)}</span></button>`).join("")}
<h3>Outside the playbook</h3>${r.findings
    .filter((f) => !f.policy)
    .map((f) => esc(f.title + " · " + f.why))
    .join("")}${r.unmapped.map((c) => "<p>" + esc(c.text) + "</p>").join("")}
<h2>Decision history</h2>${r.history.map((h) => "<p>" + esc(h.time + " · " + h.title + " · " + h.state + " — " + h.comment) + "</p>").join("") || "No decisions recorded."}
<details><summary>Full extracted agreement</summary><blockquote>${esc(r.text)}</blockquote></details></article>`;
}
main.onclick = async (e) => {
  const k = e.target.closest("button")?.dataset.action;
  if (!k) return;
  if (
    page === 2 &&
    $("#comment") &&
    (/^[0-9f]/.test(k) || ["draft", "word", "export","executive"].includes(k))
  ) {
    const f = r.findings[index],
      prev = r.decisions[f.id];
    if (
      ($("#draft")?.value ?? "") !== (prev?.edit ?? f.edit) ||
      $("#comment").value !== (prev?.comment ?? "")
    ) {
      if (
        !confirm(
          "Continue without saving your changes? Choose Cancel to save first.",
        )
      )
        return;
    }
  }
  try {
    if(k==="book" || k==="resetbook"){
      if(k==="resetbook"){thresholds={};$("#book-name").textContent="Zycus standard · 7 rules";$("#error").textContent="";return}
      const input=document.createElement("input");
      input.type="file";input.accept=".json";
      input.onchange=async()=>{
        try{
          const book=input.files[0];
          if(!book||book.size>4096)throw Error("Choose a JSON playbook under 4 KB.");
          const values=JSON.parse(await book.text());
          ReviewTools.playbook(values);
          if(!Object.keys(values).length)throw Error("Supply at least one threshold.");
          thresholds=values;
          $("#book-name").textContent="Custom · "+Object.entries(values).map(([k,n])=>k+" "+n).join(" / ");
          $("#error").textContent="";
        }catch(err){$("#error").textContent=err.message}
      };
      input.click();return;
    }
    if(k.startsWith("question")){
      $("#question input").value=e.target.closest("button").textContent;
      $("#question").requestSubmit();return;
    }
    if(k.startsWith("option")){
      $("#draft").value=r.findings[index].alternatives[+k.slice(6)].edit;
      $("#draft").oninput();return;
    }
    if(k==="executive"){await executive();return}
    if (k === "analyse") {
      const began = Date.now();
      const timer = setInterval(() => {
        $("#notice").textContent =
          "Analysis in progress · " +
          Math.floor((Date.now() - began) / 1000) +
          "s · " +
          "Live analysis may take a few minutes.";
      }, 1000);
      try {
        return await analyse();
      } finally {
        clearInterval(timer);
        $("#notice").textContent = "";
      }
    }
    if (k === "clear") {
      if (confirm("Delete this browser’s saved review?")) {
        localStorage.removeItem("review");
        r = null;originalFile=null;lastQuestion="";questionHistory=[];
        page = 0;
      } else return;
    } else if (k === "word") {
      if(originalFile && /[.]docx$/i.test(originalFile.name) && !r.isPack){
        try{
          const blob=await ReviewTools.originalWord(await originalFile.arrayBuffer(),r);
          downloadFile("original-redlines.docx",blob);return;
        }catch(err){
          if(!confirm("Word layout could not be safely retained. Export reconstructed text with tracked edits instead?")) return;
        }
      }
      downloadFile("proposed-redlines.docx",await window.wordRedlines(r));return;
    } else if (k === "draft") {
      const text=ReviewTools.acceptedText(r);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob(["WORKING DRAFT · NOT APPROVED\n\n", text], {
          type: "text/plain",
        }),
      );
      link.download = "draft.txt";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      return;
    } else if (k === "export") {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify(
              {
                ...r,
                notice: "Draft only. No contract approval.",
                findings: r.findings.map((f) => ({
                  ...f,
                  decision: status(f),
                })),
              },
              null,
              2,
            ),
          ],
          { type: "application/json" },
        ),
      );
      link.download = "review.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      return;
    } else if (/^\d$/.test(k)) page = +k;
    else if (k.startsWith("f")) {
      index = +k.slice(1);
      page = 2;
    } else {
      const f = r.findings[index],
        edit = $("#draft")?.value.trim() || "",
        comment = $("#comment").value;
      if (f.edit && !edit) throw Error("Enter replacement text.");
      const entry = {
        time: new Date().toLocaleString(),
        title: f.title,
        state:
          k === "save"
            ? edit !== (r.decisions[f.id]?.edit ?? f.edit)
              ? "Pending"
              : status(f)
            : k,
        edit,
        comment,
      };
      save({
        ...r,
        decisions: { ...r.decisions, [f.id]: entry },
        history: [entry, ...r.history],
      });
    }
    render();
  } catch (err) {
    if ($("#error")) {
      $("article").inert = false;
      $("#error").textContent = err.message;
    } else alert(err.message);
  }
};
fetch("/mode")
  .then((res) => res.json())
  .then((x) => {
    config = x;
    ai = x.ai;
    render();
  })
  .catch(() => (main.textContent = "Cannot reach server. Reload to retry."));
