# Contract Intelligence & Redlining Workbench

[Launch Zycus-RAG](https://zycus-rag.onrender.com/) · [Original Zycuss demo](https://zycuss.onrender.com/) · [Original source](https://github.com/dyadav27/Zycuss) · [Download the presentation](docs/Track-B.pptx)

Zycus-RAG is the post-submission extension of Zycuss, a contract review tool for procurement teams. Reviewers can compare a vendor clause with the Track B playbook, inspect the exact wording behind a finding and decide which changes enter a negotiation draft.

> **Document handling:** Use synthetic or explicitly authorised documents only. This application is not legal advice and does not approve contracts.

## Try the workbench without an API key

1. Download [Harbor.txt](https://raw.githubusercontent.com/dyadav27/Zycus-rag/main/Test-contracts/Harbor.txt) and upload it to the [workbench](https://zycus-rag.onrender.com/).
2. Select **Local rules only**, enter a vendor name and choose **Start contract review**. This mode skips external AI calls and vector search.
3. Open **Clause review**. Section 3 should highlight **fifteen (15) days** and propose **thirty (30) days**. The two-day support deadline in section 2 should stay unchanged.
4. Check section 1. It allows cancellation without specifying a notice period, so the app holds the finding for review. Section 4 covers default separately.
5. Accept the payment edit and open **Reassess** to see how the local assessment changes.

[View the split-screen review](docs/split-review.png) · [Architecture diagrams](docs/rag-architecture.md) · [Verification record](docs/verification.md) · [Local setup](#run-locally)

## Comparison with the original submission

### Local rule accuracy

We compared [Zycuss at f164fab](https://github.com/dyadav27/Zycuss/tree/f164fab8d468cf994bbc4ec3e231c9f4d011c09a) and [Zycus-RAG at ac107a2](https://github.com/dyadav27/Zycus-rag/tree/ac107a22b7e9fb67c27677276e53e795abf3b1be) on the same 365 [CUAD v1](https://huggingface.co/datasets/theatticusproject/cuad) contracts. Each app used its own parser and local rules. Neither used a model or vector search in this test.

| Metric across four topics | Original Zycuss | Zycus-RAG |
|---|---:|---:|
| Precision | 76.1% | 85.0% |
| Recall | 76.2% | 82.5% |
| Micro F1 | 76.1% | 83.7% |
| False positives | 163 | 99 |
| Missed positives | 162 | 119 |

Across 1,460 document-topic pairs, the newer rules found 68 of 111 termination provisions, up from 5. For liability caps, false positives fell from 103 to 40, but missed caps increased from 6 to 31. Both CUAD splits informed development. These exploratory results measure topic detection, not the legal accuracy of suggested edits. See the [per-topic benchmark](#exploratory-benchmark).

### What hybrid retrieval adds

We held the parsed sections constant for the first 40 eligible CUAD contracts from record 358 onward with at least five sections. A hit means a returned section contained a complete annotated span. The comparison used 86 positive and 74 negative document-topic pairs.

| Candidate ranking | Hit in first two | Hit in first six | Absent topics with candidates |
|---|---:|---:|---:|
| Original keyword search | 62/86 | 69/86 | 27/74 |
| Updated keyword search | 68/86 | 68/86 | 11/74 |
| ChromaDB semantic search and BM25 | 71/86 | 77/86 | 67/74 |
| Combined ranking with playbook matches | 72/86 | 79/86 | 68/74 |

The original app normally keeps two candidates. The six-result comparison shows how the rankings differ at equal depth. Hybrid search surfaced more evidence and more irrelevant candidates. A candidate alone does not authorize a finding or edit.

On the same machine, indexing, eight hybrid searches and cleanup took a median of 4.8 seconds after the first run. In the combined pipeline, 32 of 40 documents had at least one planned extraction batch above the local 3,000-token request budget, including the output reserve. The size estimate came from the local provider adapter. We did not measure billed tokens or live model performance.

### Highlighting and redlines

In Chrome, we tested Orchard in DOCX, PDF and TXT plus Rosewood and Harbor in TXT. Zycuss proposed 9 of 14 expected edits and often highlighted a full sentence or section. Zycus-RAG proposed all 14 and highlighted only the target duration in each case. These five uploads cover three synthetic contracts and eight distinct edits. The fixtures were developed for this project.

## Key capabilities

- Upload **DOCX**, searchable **PDF** and UTF-8 **TXT** agreements.
- Extract document text, identify sections and rank candidate passages for playbook topics.
- Assess clauses against playbook rules and show source evidence, risk, confidence and negotiation context.
- Use AI for evidence selection, assessment and proposed wording, with independent Python checks for source references, rule identity, status, timing, scope and obligations.
- Let reviewers edit, accept, reject or escalate findings.
- Export an accepted-edits **TXT working draft** and a **JSON review report**.

Only accepted edits are applied to the TXT draft. A draft is not contract approval. Reviewer edits are not re-validated by AI, and escalation is a local decision record rather than a notification to counsel.

## Track B review and Word redlines

Upload the sample pack directly. The parser isolates the vendor agreement before
retrieval and model calls. If the pack gives conflicting minimum and maximum
instructions for the cap, the report records the conflict and withholds that
edit. A standalone agreement uses the written playbook ceiling. A vendor-defined
forum requires human review. The app does not insert a jurisdiction on its own.

**Word redlines** includes pending proposals and accepted edits as native Word
insertions and deletions. Rejected, escalated and blocked proposals are excluded.
For a standalone DOCX, keep the original upload open in the same session.
The exporter maps edits to unique text in the original Word document and
preserves surrounding formatting. Check the result in Word. If mapping fails,
the app offers a reconstructed export. PDFs, TXT, sample packs and restored
reviews without the original file use reconstructed agreement text, which
can lose tables, headers and page breaks. Re-upload the original to restore
access to its formatting.

## Reviewing a contract

![Clause and source side by side](docs/split-review.png)

- Clause review scrolls to the evidence. Different measured deadlines across
  sections trigger a hold so a reviewer can check scope and precedence.
- The score is a sorting aid. Impact contributes up to 4 points, deviation 3,
  uncertainty 2 and escalation 1. It is not a probability.
- Upload a [JSON playbook](public/playbook.json) to override minimum payment,
  termination or renewal days (1–365) or maximum liability months (1–99).
  Omit a key to keep its default. Custom topics use local checks.
- For eligible time limits, compare the policy edit with an illustrative
  alternative (15 more days or half the liability ceiling). Each suggestion
  must pass the local rule. Confirm commercial suitability before accepting.
- Reassess runs local checks on the original and on accepted edits only.
  Ask returns source excerpts and links to findings using local search.
  Check citations for scope, especially when a question contains multiple topics.
- Export the executive HTML summary for printing. The last saved review can
  be reused when file content, name, provider, model, playbook and cache
  version match. Force fresh analysis to bypass reuse. Clear data removes the saved review.
- On a provider cooldown, remaining stages can use local rules. Oversized
  batches fall back locally when enabled. This does not raise provider limits.

For a second example, upload one of the fictional [Orchard Cloud test contracts](Test-contracts/)
and compare the results with the [answer key](Test-contracts/Answer-key.txt).

## Contract Lens workspace

After reviewing a document, select **Contract Lens**. Search clauses by wording,
title or section. Use a clause's topic buttons to inspect separate findings in
the same passage. In **Findings**, open **Inspect Source** to check an excerpt
and **View in full document** to locate it in extracted text. Follow a review
link to edit, accept, reject or escalate using the existing decision workflow.

[Workspace preview](docs/contract-lens-workspace.png) · [Liability evidence preview](docs/contract-lens-evidence.png)

The workspace adapts ClauseExplorer, FindingsView and EvidenceViewerModal from
[AR Singh's Contract Lens](https://github.com/arsinghin/contract-lens/tree/cd20981f080a43f4545eb8e9c05224a30ed67ddb/components)
under its [MIT license](lens/LICENSE). It reuses the current review response
and does not send additional AI requests. Offsets are zero-based UTF-16 positions
in the original extracted string, with an exclusive end. A section without a
unique verified phrase is shown as context. PDF page labels refer to extracted
pages. DOCX and TXT do not claim physical page numbers.

## Clause example library

The library includes [48 termination search phrases](data/review-cues.json)
based on wording encountered during CUAD evaluation. A match from these phrases
alone triggers manual review and cannot authorize a replacement. These search
phrases complement the duration examples below. No CUAD agreement enters the
uploaded contract's index.

[54 parameterized examples](data/clause-patterns.json) cover payment (16),
termination (16), renewal (12) and fee caps (10). The examples prioritize
matching source sections in the extraction shortlist and lexical fallback.
Local checks match durations in the uploaded text, including paired written
and numeric forms, then use the active playbook for the replacement.
Examples are never added to the uploaded contract's Chroma collection or
sent as extra prompt text. Live model edits still require independent validation.

Try [Rosewood](Test-contracts/Rosewood.txt) in demo mode. Expect four changes
under the default playbook. Sections 1–3 should each move to thirty (30) days.
Section 4 should move to twelve (12) months. The support deadline and breach
notice in sections 5 and 6 should stay unchanged.

Run `node --test test/examples.test.js`. On two generated variations per
template, the previous local policy (8760b6f) produced 23 exact edits out
of 108. The expanded library produced 108. This measures template coverage.
Real contracts may contain qualifiers and phrasing outside these examples.

## Review workflow

```mermaid
flowchart TD
    A[Upload DOCX, PDF or TXT] --> B[Extract text and sections]
    B --> C[Rank candidate passages]
    C -->|Local rules only| L[Check playbook rules locally]
    L --> H
    C -->|Live provider| D[AI selects evidence and assesses clauses]
    D --> E[Python validates references and policy]
    E --> F[AI drafts eligible changes]
    F --> G[Python validates scope and terms]
    G --> H[Reviewer inspects findings]
    H --> I[Edit, accept, reject or escalate]
    I --> J[Export draft and review report]
    B -. Weak PDF pages .-> O[Optional page-level OCR]
    O --> C
```

The reviewer decides what enters the draft. Application code resolves model-selected references to source text and independently validates outputs. Missing evidence, extraction disagreements, policy conflicts and failed validations remain held for human review.

## Technology

| Layer | Technology |
|---|---|
| Web app | Node.js, React, HTML, CSS and browser JavaScript |
| Document parsing | Mammoth (DOCX), pdf-parse (PDF), UTF-8 text |
| AI | Groq primary; optional Google Gemini fallback |
| Vector retrieval | ChromaDB persistent local collection, ONNX MiniLM embeddings, BM25 keyword retrieval and dense semantic retrieval fused with Reciprocal Rank Fusion (RRF) |
| Validation | Python worker and independent rule/scope checks |
| OCR | Optional Tesseract; optional PaddleOCR path |
| Review state | Browser localStorage |
| Hosting | Render |

## ChromaDB retrieval architecture

In live provider mode, the following steps run when RAG is enabled.

1. The uploaded contract is parsed into source-addressable sections (the same section references used by the review UI).
2. Each section is chunked with bounded overlap and indexed in a local persistent ChromaDB collection.
3. Chroma's built-in ONNX MiniLM embedding function creates and queries dense vectors locally; no hosted embedding API or PyTorch model is required.
4. For each playbook topic, the app runs dense ChromaDB similarity search and an independent BM25 keyword search over the complete document-scoped chunk corpus. BM25 uses term frequency, inverse document frequency and document-length normalisation.
5. The two ranked lists are combined with Reciprocal Rank Fusion (RRF), which avoids treating BM25 and cosine similarity scores as if they shared the same scale. Results retain both component scores/ranks and are deduplicated to the best chunk per source section. RRF is a retrieval heuristic, not a legal decision.
6. Retrieved source references prioritize evidence supplied to the extraction model. Existing deterministic topic matching, policy assessment, quote verification and Python redline validation remain authoritative. Retrieval scores never mark a clause compliant or non-compliant.
7. The bridge attempts to delete the document's Chroma records after retrieval. If ChromaDB or its embedding model is unavailable, the existing review flow continues and reports the RAG fallback reason.

The database path defaults to `.rag/chroma` and can be changed with `RAG_DB_PATH`. The collection name can be changed with `RAG_COLLECTION`. Set `RAG_ENABLED=false` to disable retrieval without disabling contract review. The first RAG request may download Chroma's default ONNX embedding model, so allow additional startup time and outbound network access on first use.

Install the RAG dependency with `pip install -r requirements-rag.txt`. The Render build command installs it automatically. The current implementation uses local per-review indexing rather than a long-lived shared contract corpus; cleanup is best effort and an interrupted process may leave records behind.

## Run locally

### Requirements

- Node.js 24.x and npm
- Python 3.12

### Install

**Windows PowerShell**

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -r requirements-rag.txt
npm ci
```

**macOS / Linux**

```bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt -r requirements-rag.txt
npm ci
```

### Configure providers (optional)

Copy `.env.example` to `.env` and add your own keys locally. Never commit `.env` or put provider keys in frontend code.

```dotenv
GROQ_API_KEY=your_groq_key
GROQ_MODEL=openai/gpt-oss-120b

# Optional fallback provider
GEMINI_API_KEY=your_gemini_key
GEMINI_MODEL=gemini-3.1-flash-lite
```

Only live analysis requires provider credentials. Leave the keys unset to use **Local rules only**.

### Start the app

```bash
npm start
```

Open [http://127.0.0.1:4317](http://127.0.0.1:4317) and follow the [Harbor walkthrough](#try-the-workbench-without-an-api-key). Export your report or draft before replacing a saved review.

`npm ci` builds the browser assets automatically. After changing the Contract Lens components or shared review logic, run `npm run build:lens`.

## AI providers and safeguards

- **Groq** is the primary live provider; the documented default model is `openai/gpt-oss-120b`.
- **Gemini** is an optional fallback for an affected batch after bounded retries. Live Gemini verification was not completed in the documented environment; mocked tests cover the integration.
- The app limits request sizes and retries. If a provider is on cooldown or a batch is too large, affected stages can fall back to local checks. Inspect processing details to see which stages used AI.
- The same independent Python validation applies to AI-generated results. Invalid or ungrounded edits are withheld.
- Live mode can send contract excerpts and relevant playbook rules to configured AI providers. Do not upload confidential or personal contract information unless your organisation has explicitly authorised that processing.

The application processes one review at a time per server process. Its local SQLite budget ledger is not shared across multiple server instances and cannot account for usage by other applications on the provider account.

### Selected environment variables

| Variable | Default | Purpose |
|---|---:|---|
| `PORT` | `4317` | Local server port |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Primary Groq model |
| `GEMINI_MODEL` | `gemini-3.1-flash-lite` | Optional Gemini model |
| `GROQ_SAFE_TPM_BUDGET` | `5500` | Local rolling token target |
| `GROQ_SAFE_RPM_BUDGET` | `7` | Local rolling request target |
| `GROQ_MAX_REQUEST_TOKENS` | `3000` | Estimated request-size cap |
| `APP_REVIEWS_PER_MINUTE` | `6` | Attempts per network peer |
| `OCR_ENGINE` | `auto` | OCR selection: auto, tesseract, paddle or none |
| `OCR_MAX_PAGES` | `6` | Maximum pages sent through OCR |
| `OCR_TIMEOUT_SECONDS` | `90` | OCR worker timeout |

See `.env.example` for provider and parsing settings, including OCR paths and PDF limits.

## Verification record

The [release checks](docs/verification.md#release-checks) for application commit [735e751](https://github.com/dyadav27/Zycus-rag/commit/735e75106b0a1c58d06f660a655e8e282fc53152) recorded **128 passing automated tests** across 71 Node tests with OCR and 57 Python tests in two suites. Local browser checks covered DOCX, PDF and TXT uploads. All 24 vector shortlist and page checks passed.

The public Render check used Harbor in local mode. The separate Groq smoke test reached a provider cooldown and verified the local fallback. **Live generation remains unverified for this release.** The [older test log](docs/tests.txt) covers a previous version.

## Testing

Run Node tests:

```bash
npm test
```

Run Python validation/provider tests:

**Windows**
```powershell
.\.venv\Scripts\python.exe -m unittest discover -s test -v
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

**macOS / Linux**
```bash
.venv/bin/python -m unittest discover -s test -v
.venv/bin/python -m unittest discover -s tests -v
```

### Browser smoke test

Start the app with `npm start`, then run in a second terminal:

```bash
node smoke.js
```

This uses Playwright with an installed Chrome browser and exercises the local review workflow.

### Optional OCR fixture tests

For Windows, install Tesseract and fixture dependencies, then run:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-fixtures.txt
$env:TEST_OCR='1'
npm.cmd test
node smoke.js
```

The documented synthetic fixtures cover digital, scanned, mixed, rotated, low-contrast and table-style PDF pages. They do not establish accuracy on arbitrary real-world contracts. See [OCR setup and limits](docs/extraction.md).

### Full agreement regression test

Install the Node dependencies with `npm ci` and the Python dependencies with
`python -m pip install -r requirements.txt -r requirements-fixtures.txt -r requirements-rag.txt`.
Use Chrome and an activated Python environment, or set `PYTHON_BIN` to the interpreter.
Run `node upload-smoke.js` with RAG enabled.

The test builds temporary DOCX, two-page PDF and TXT versions of the complete
sample agreement. It uploads each in Chrome using Local rules only, verifies
eight source references and exact text offsets, and checks the payment highlight
and redline. A separate pass runs the actual Chroma bridge with a stubbed
extraction response and checks all eight topic shortlists. No provider key is
needed. The first run may download MiniLM. DOCX and TXT use one logical page.
Only PDF supplies physical page numbers.

Run `node features-smoke.js` for formatted DOCX export, custom playbooks, reassessment, Q&A, summary, cache reuse and mobile layout.

### Live provider tests

These tests use credentials and consume provider quota. Run only when intentionally performing a live check:

```bash
node live-smoke.js
node --env-file=.env gemini-smoke.js
```

The first tests the live Groq path with a synthetic sample; the second checks Gemini separately. Results can vary with provider quota, network availability and model output.

The strict Groq test fails on fallback. To allow a verified local fallback during a provider cooldown, run `node live-smoke.js --allow-fallback`.

## Exploratory benchmark

Download [CUAD v1](https://huggingface.co/datasets/theatticusproject/cuad)
and run `node evaluate-cuad.js path/to/CUAD_v1.json`. Add `development` or
`validation` to select the first 357 or remaining 153 records. The full run
processed 365 agreements and skipped 145 over the 60,000-character limit.
Both splits informed development. These are exploratory local rule results,
not blind estimates of live AI quality or legal correctness.

| CUAD topic | Precision | Recall | Detected positives containing a complete annotated span |
| --- | ---: | ---: | ---: |
| Governing law | 97.9% | 93.9% | 274 / 277 |
| Cap on liability | 75.3% | 79.7% | 106 / 122 |
| Termination for convenience | 91.9% | 61.3% | 66 / 68 |
| Renewal term | 66.7% | 77.7% | 86 / 94 |

Presence means a topic was found somewhere in a document with that annotation.
Span containment ignores case and whitespace and can count a long section.
It does not measure highlight boundaries. Of the eligible documents, 136
had a section longer than 5,000 characters. Termination recall rose from
54/111 in the earlier RAG version (2a1fbc9) to 68/111 after adding the review cues, with six false positives in both runs. Review missing
termination findings and renewal matches manually.

## Deploy on Render

The repository includes a `render.yaml` blueprint for a Node web service.

1. Connect the GitHub repository to Render and create the Blueprint/service.
2. Use the settings in `render.yaml`: Node 24, `node server.js` start command and `/mode` health check.
3. Add `GROQ_API_KEY` in Render environment settings. Add `GEMINI_API_KEY` only if using the optional fallback.
4. Deploy the latest commit and wait for the service status to become **Live**.
5. Open the service URL and test the mode endpoint and a controlled contract review.

Never commit secrets or place them in frontend JavaScript. The current public service accepts uploads without sign-in; anyone with the URL may consume configured provider quota. Authentication, tenant isolation, durable audit storage, edge rate limiting and operational monitoring are still required before handling confidential production contracts.

## Security, privacy and limitations

- Use synthetic or organisation-authorised documents only.
- Live review sends relevant contract excerpts and playbook rules to configured AI providers.
- Full extracted text, review decisions and notes are stored in browser localStorage. Downloaded exports also contain contract information; protect them and clear browser data after review.
- Upload and extraction limits exist, but this prototype is not a hardened document-processing service.
- OCR can misread scans, tables, multi-column layouts and page transitions. Verify source evidence against the original document.
- English playbook checks are conservative patterns. They cannot establish legal adequacy or verify every model claim.
- Gemini live fallback and PaddleOCR model inference were not verified in the recorded test environment.
- There are no user accounts, shared audit database, durable job queue, messaging, e-signature or contract approval workflow.
- Legal escalation is a local decision record only. Final interpretation, negotiation and approval remain human responsibilities.

## Project documentation

- [Extraction and OCR setup](docs/extraction.md)
- [Verification results and limitations](docs/verification.md)
- [Architecture and review flow](docs/rag-architecture.md)
- [Presentation outline](docs/demo.md) and [PowerPoint slides](docs/Track-B.pptx)
- [HTML presentation](docs/demo.html) — open locally with the docs folder intact and use the arrow keys to advance.
- [Overview screenshot](docs/overview.png) and [clause review screenshot](docs/split-review.png)
