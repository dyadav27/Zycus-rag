# RAG architecture

```text
Uploaded contract
      |
Existing extraction pipeline (PDF / DOCX / TXT + OCR)
      |
Normalized text + page/section metadata
      |
Chunker (paragraph-aware, bounded overlap)
      |
Sentence Transformers encoder
      |
Persistent ChromaDB collection
      |
Query -> semantic top-N + lexical ranking
      |
Reciprocal Rank Fusion + deduplication
      |
Evidence pack (quoted text + source/page/chunk IDs)
      |
Existing review model -> validation -> deterministic policy engine
      |
Findings / suggested redlines / source citations
```

## Design decisions

- **ChromaDB** stores dense vectors and metadata persistently.
- **all-MiniLM-L6-v2** is a compact general-purpose embedding model suitable for a first deployable baseline.
- **Hybrid retrieval** combines semantic similarity with lexical coverage, then uses reciprocal-rank fusion so neither raw score scale dominates.
- **Document scoping** uses a document ID filter to prevent cross-contract evidence mixing.
- **Evidence-first** output preserves exact source text and identifiers for review traceability.
- **Graceful degradation** is explicit: callers receive `fallback=true` when the vector index is empty or unavailable.

## Production follow-ups

1. Generate a unique document ID per upload and index only after extraction succeeds.
2. Persist page/section metadata from the parser instead of indexing a single flat string.
3. Add per-document cleanup / TTL when a review expires.
4. Add retrieval evaluation cases (recall@k, MRR, source correctness) using representative clauses.
5. Wire evidence into the review prompt with a strict instruction to cite supplied source IDs.
6. Keep policy decisions in `src/policy.js` and source-quote validation in `src/validation.py`; do not let embeddings determine compliance.
