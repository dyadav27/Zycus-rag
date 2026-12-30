"""ChromaDB-backed hybrid retrieval for contract evidence."""
from __future__ import annotations
import hashlib, os, re
from collections import Counter
from functools import lru_cache
from pathlib import Path
from typing import Any

DB_PATH = Path(os.getenv("RAG_DB_PATH", ".rag/chroma"))
COLLECTION = os.getenv("RAG_COLLECTION", "contract_chunks")

def _tokens(text: str) -> list[str]:
    stop = {"the", "of", "in", "a", "an", "to", "and", "is", "by", "for", "on",
            "this", "agreement", "shall", "what", "are", "under", "with", "s"}
    aliases = {"invoices": "invoice", "payments": "payment", "payable": "payment",
               "paid": "payment", "pay": "payment", "exposure": "liability",
               "maximum": "cap", "ceiling": "cap", "limited": "cap",
               "renewing": "renewal", "renew": "renewal", "terminate": "termination",
               "indemnify": "indemnification", "owned": "ownership", "laws": "law"}
    return [aliases.get(t, t) for t in re.findall(r"[a-z0-9]+", text.lower()) if t not in stop]

@lru_cache(maxsize=1)
def _collection():
    import chromadb
    DB_PATH.mkdir(parents=True, exist_ok=True)
    client = chromadb.PersistentClient(path=str(DB_PATH))
    # Chroma's built-in ONNX MiniLM embedding function keeps embeddings local
    # and avoids downloading/loading the much heavier PyTorch stack.
    return client.get_or_create_collection(name=COLLECTION, metadata={"hnsw:space": "cosine"})

def chunk_text(text: str, *, max_chars: int = 1100, overlap: int = 160) -> list[str]:
    """Bounded overlapping chunks, preferring paragraph/sentence boundaries."""
    clean = re.sub(r"\r\n?", "\n", text).strip()
    if not clean: return []
    max_chars = max(100, int(max_chars))
    overlap = max(0, min(int(overlap), max_chars // 3))
    chunks, start = [], 0
    while start < len(clean):
        end = min(len(clean), start + max_chars)
        if end < len(clean):
            boundary = max(clean.rfind("\n\n", start, end), clean.rfind(". ", start, end))
            if boundary > start + max_chars // 2:
                end = boundary + (2 if clean[boundary:boundary + 2] == ". " else 0)
        piece = clean[start:end].strip()
        if piece: chunks.append(piece)
        if end >= len(clean): break
        start = max(start + 1, end - overlap)
    return chunks

def index_sections(sections: list[dict[str, Any]], *, document_id: str, source_name: str = "uploaded contract") -> int:
    """Replace the document's Chroma records with source-addressable section chunks."""
    if not document_id: raise ValueError("document_id is required")
    collection = _collection()
    collection.delete(where={"document_id": document_id})
    records = []
    for section in sections:
        source_ref, text = str(section.get("ref", "")).strip(), str(section.get("text", "")).strip()
        if not source_ref or not text: continue
        for chunk_index, chunk in enumerate(chunk_text(text)):
            digest = hashlib.sha256(f"{document_id}:{source_ref}:{chunk_index}:{chunk}".encode()).hexdigest()[:20]
            metadata = {"document_id": document_id, "source_name": source_name, "source_ref": source_ref, "chunk_index": chunk_index}
            pages = section.get("pages") or []
            if pages: metadata["pages"] = ",".join(str(p.get("page", "")) if isinstance(p, dict) else str(p) for p in pages)
            records.append((f"{document_id}:{digest}", chunk, metadata))
    if not records: return 0
    ids, docs, metas = [r[0] for r in records], [r[1] for r in records], [r[2] for r in records]
    collection.upsert(ids=ids, documents=docs, metadatas=metas)
    return len(records)

def _lexical_scores(query: str, docs: list[str]) -> list[float]:
    q = set(_tokens(query))
    if not q: return [0.0] * len(docs)
    scores = []
    for doc in docs:
        counts = Counter(_tokens(doc))
        coverage = sum(1 for term in q if counts[term]) / len(q)
        frequency = sum(min(counts[t], 3) for t in q) / (3 * len(q))
        scores.append(0.75 * coverage + 0.25 * frequency)
    return scores

def retrieve(query: str, *, document_id: str | None = None, top_k: int = 5) -> dict[str, Any]:
    """Return hybrid-ranked evidence; this layer never decides policy compliance."""
    query = (query or "").strip()
    if not query: return {"results": [], "fallback": False, "reason": "empty_query"}
    top_k = max(1, min(int(top_k), 12))
    try:
        collection = _collection()
        where = {"document_id": document_id} if document_id else None
        count = collection.count()
        if count == 0: return {"results": [], "fallback": True, "reason": "empty_index"}
        # Uploads are bounded at 60k characters / 250 sections. Score the full
        # upload so keyword hits cannot be lost to a vector-only prefilter.
        limit = 512 if document_id else max(top_k * 4, 12)
        response = collection.query(query_texts=[query], n_results=min(limit, count),
                                    where=where, include=["documents", "metadatas", "distances"])
        docs = (response.get("documents") or [[]])[0]
        metas = (response.get("metadatas") or [[]])[0]
        distances = (response.get("distances") or [[]])[0]
        if not docs: return {"results": [], "fallback": False, "reason": "no_matches"}
        lexical = _lexical_scores(query, docs)
        results = []
        for i, doc in enumerate(docs):
            meta = metas[i]
            similarity = 1 - float(distances[i])
            if similarity < 0.42 and (similarity < 0.22 or lexical[i] < 0.15):
                continue
            # Use score magnitude: rank alone rewarded zero-overlap ties.
            score = 0.68 * similarity + 0.32 * lexical[i]
            ref = meta.get("source_ref")
            results.append({
                "text": doc, "source_ref": ref,
                "source_id": f'{meta.get("document_id", "document")}:{ref or i}',
                "document_id": meta.get("document_id"), "source_name": meta.get("source_name"),
                "chunk_index": meta.get("chunk_index", i), "pages": meta.get("pages"),
                "semantic_score": round(similarity, 4), "lexical_score": round(lexical[i], 4),
                "hybrid_score": round(score, 6),
            })
        results.sort(key=lambda item: item["hybrid_score"], reverse=True)
        # A long section may create several chunks; return one best chunk per
        # source section so top-k represents distinct evidence locations.
        unique, seen = [], set()
        for item in results:
            # Drop weak tails when one source clearly dominates. Preserve
            # strong semantic alternatives even without keyword overlap.
            if item["hybrid_score"] < results[0]["hybrid_score"] * 0.65 and item["semantic_score"] < 0.5:
                continue
            key = item["source_id"]
            if key in seen:
                continue
            seen.add(key)
            unique.append(item)
            if len(unique) == top_k:
                break
        return {"results": unique, "fallback": False, "reason": None}
    except Exception as exc:
        return {"results": [], "fallback": True, "reason": f"retrieval_unavailable:{type(exc).__name__}"}


def delete_document(document_id: str) -> None:
    """Remove a document's chunks after its review retrieval has completed."""
    if not document_id:
        return
    collection = _collection()
    collection.delete(where={"document_id": document_id})
