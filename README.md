# Zycus Contract Intelligence — RAG

A retrieval layer for contract-clause evidence. Retrieval supplies relevant source passages; it does **not** decide legal/policy compliance. Keep deterministic policy checks and review validation as the authority for findings.

## Architecture

1. **Ingest** — normalize extracted contract text, split into overlapping clause-sized chunks, attach document and page/section metadata.
2. **Embed + index** — Sentence Transformers embeddings stored in persistent ChromaDB.
3. **Hybrid retrieve** — semantic top-k plus BM25-style lexical scoring; reciprocal-rank fusion combines both rankings.
4. **Evidence pack** — return deduplicated passages with stable source IDs, page/section metadata, and retrieval scores.
5. **Review** — pass only the evidence pack to the existing review/policy layer. Preserve graceful keyword fallback if the vector store is unavailable.

## Quick start

```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# Linux/macOS: source .venv/bin/activate
pip install -r requirements-rag.txt
python -m rag.ingest --file data/sample.txt --document-id sample-contract
python -m rag.engine --query "limitation of liability and aggregate cap"
```

The embedding model downloads on first use. Set `RAG_MODEL` to override it and `RAG_DB_PATH` to change the persistent store path.

## Integration contract

```python
from rag.engine import retrieve

evidence = retrieve(
    query="What is the liability cap?",
    document_id="contract-123",  # optional filter
    top_k=5,
)
```

Each result contains `text`, `source_id`, `document_id`, `chunk_index`, optional `page` / `section`, and `semantic_score`, `lexical_score`, `hybrid_score`.

## Safety and correctness

- No retrieved passage is treated as a legal conclusion.
- Keep source text and metadata attached to every result.
- Do not silently drop retrieval failures: the engine returns a fallback indicator.
- Scope retrieval to the current uploaded contract by `document_id` whenever possible.
- Never mix chunks across users/documents in a multi-tenant deployment.
- Run regression tests for DOCX, TXT, PDF, policy decisions, redlines and exports after wiring this layer into the application.
