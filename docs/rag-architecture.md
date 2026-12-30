# ChromaDB RAG architecture

```mermaid
flowchart TD
  A[DOCX, PDF or TXT] --> B[Parse sections and retain source offsets]
  B --> C[Playbook and example search]
  B --> D[Per-upload Chroma index in AI mode]
  D --> E[Semantic and BM25 ranking]
  E --> F[Candidate references]
  C --> F
  F --> G[AI extraction and assessment]
  G --> H[Validate source and proposed change]
  G -->|Quota exhausted| I[Local assessment]
  C -->|Demo mode| I
  I --> H
  H --> J[Review with citations]
  J --> K[Proposed Word revisions]
  J -->|Accepted edits| L[Working draft and reassessment]
```

```mermaid
flowchart LR
  A[Source clause] --> B{Unique and reliable evidence?}
  B -->|No| C[Hold for review]
  B -->|Yes| D{Supported playbook edit?}
  D -->|No| C
  D -->|Yes| E[Show original and replacement]
  E --> F{Reviewer decision}
  F -->|Accept| G[Recheck local rules]
  F -->|Reject or escalate| H[Keep original]
```


```text
Uploaded contract
      |
Existing extraction pipeline (PDF / DOCX / TXT + OCR)
      |
Normalized text + parser section/page references
      |
Bounded, overlapping section chunker
      |
ChromaDB PersistentClient (.rag/chroma)
      |
Chroma built-in ONNX MiniLM embedding function
      |
Playbook topic query -> document-scoped vector top-k
      |
Lexical coverage + semantic rank -> Reciprocal Rank Fusion
      |
Source-ref ranked candidate sections
      |
Existing extraction model (exact quote from original section)
      |
Existing deterministic policy engine + Python quote/redline validation
      |
Findings / suggested redlines / source citations
      |
Delete indexed contract chunks
```

## Runtime behavior

- **Vector database:** ChromaDB, using a persistent local collection named `contract_chunks` by default.
- **Embeddings:** Chroma's built-in ONNX MiniLM embedding function. Embeddings are generated locally; no hosted embedding API or PyTorch/Sentence Transformers stack is needed.
- **Chunking:** extracted parser sections are chunked to a maximum of 1,100 characters with 160-character overlap. Each chunk retains its source section reference and page metadata.
- **Hybrid retrieval:** each playbook topic is queried separately. Chroma semantic results are reranked with lexical query coverage using reciprocal-rank fusion.
- **Candidate selection:** top Chroma source references are passed as extraction options. Deterministic pattern matches are unioned into the candidate set so existing exact-match coverage is preserved.
- **Evidence safety:** Chroma only retrieves and prioritizes passages. The model must still quote the original section; `src/policy.js` determines rule-based assessments, and `src/validation.py` validates proposed edits. Vector similarity never decides compliance.
- **Isolation:** every query is filtered by a SHA-256-derived document ID. Contract chunks are deleted from the Chroma collection after retrieval. The app does not use one contract's vectors as evidence for another.
- **Fallback:** missing Python/Chroma dependencies, embedding failures or unavailable vector results are reported in the API's `rag` diagnostic object. The existing review path remains available and does not silently treat retrieval failure as compliance.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `RAG_DB_PATH` | `.rag/chroma` | Local Chroma persistence directory |
| `RAG_COLLECTION` | `contract_chunks` | Chroma collection |
| `RAG_TIMEOUT_MS` | `300000` | Maximum time for indexing and topic retrieval, including first model initialization |
| `RAG_ENABLED` | `true` | Set to `false` to skip vector retrieval while keeping the existing review path active |
| `PYTHON_BIN` | platform venv path | Optional explicit Python executable |

Install `requirements-rag.txt` alongside the existing Python requirements. The Render blueprint does this during build.

## Current boundaries

This is a per-review local vector index, not a shared enterprise contract knowledge base. It indexes the uploaded agreement's extracted sections, uses ChromaDB for semantic retrieval, and removes that document's records when retrieval finishes. The first request on a fresh environment may download Chroma's ONNX embedding model. The current Render free service has no persistent disk configured, but per-review indexing means the vector collection is rebuilt from the current upload rather than relying on prior stored contracts.

## Evaluation still required

1. Measure recall@k and MRR on a labelled set of contract clauses and paraphrases.
2. Test DOCX, searchable PDF, TXT and OCR-derived section references end-to-end.
3. Confirm Chroma's first-run model download and memory footprint on the target Render instance.
4. Run the full Node, Python and browser regression suites after installing all dependencies.
5. Verify that a RAG outage cleanly falls back without changing policy outcomes.
