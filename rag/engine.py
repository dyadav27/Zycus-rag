"""ChromaDB-backed hybrid retrieval for contract evidence."""
from __future__ import annotations
import hashlib, math, os, re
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

def _bm25_scores(query: str, docs: list[str], *, k1: float = 1.5, b: float = 0.75) -> list[float]:
    """Compute BM25 relevance over the complete document-scoped chunk corpus."""
    query_terms = set(_tokens(query))
    tokenized = [_tokens(doc) for doc in docs]
    if not query_terms or not tokenized:
        return [0.0] * len(docs)
    lengths = [len(tokens) for tokens in tokenized]
    average_length = sum(lengths) / len(lengths) if lengths else 0.0
    if average_length <= 0:
        return [0.0] * len(docs)
    document_frequency = Counter(
        term for tokens in tokenized for term in set(tokens) if term in query_terms
    )
    scores = []
    total = len(tokenized)
    for tokens, length in zip(tokenized, lengths):
        counts = Counter(tokens)
        score = 0.0
        for term in query_terms:
            frequency = counts[term]
            if not frequency:
                continue
            df = document_frequency[term]
            inverse_frequency = math.log(
                1.0 + (total - df + 0.5) / (df + 0.5)
            )
            denominator = frequency + k1 * (
                1.0 - b + b * length / average_length
            )
            score += inverse_frequency * (
                frequency * (k1 + 1.0) / denominator
            )
        scores.append(score)
    return scores


def retrieve(query: str, *, document_id: str | None = None, top_k: int = 5) -> dict[str, Any]:
    """Retrieve evidence with BM25 + dense search fused by reciprocal rank fusion."""
    query = (query or "").strip()
    if not query: return {"results": [], "fallback": False, "reason": "empty_query"}
    top_k = max(1, min(int(top_k), 12))
    try:
        collection = _collection()
        where = {"document_id": document_id} if document_id else None
        count = collection.count()
        if count == 0: return {"results": [], "fallback": True, "reason": "empty_index"}

        # Fetch the complete scoped corpus for BM25; do not pre-filter lexical
        # candidates through vector similarity, which can hide exact term hits.
        corpus = collection.get(where=where, include=["documents", "metadatas"])
        corpus_ids = corpus.get("ids") or []
        corpus_docs = corpus.get("documents") or []
        corpus_metas = corpus.get("metadatas") or []
        if not corpus_docs:
            return {"results": [], "fallback": False, "reason": "no_matches"}

        bm25 = _bm25_scores(query, corpus_docs)
        bm25_order = sorted(range(len(corpus_docs)), key=lambda i: bm25[i], reverse=True)
        bm25_ranks = {
            corpus_ids[i]: rank for rank, i in enumerate(bm25_order, start=1)
            if bm25[i] > 0
        }

        # Dense search is independently ranked across the same scoped corpus.
        dense = collection.query(
            query_texts=[query], n_results=min(len(corpus_docs), count),
            where=where, include=["documents", "metadatas", "distances"],
        )
        dense_ids = (dense.get("ids") or [[]])[0]
        distances = (dense.get("distances") or [[]])[0]
        dense_ranks = {identifier: rank for rank, identifier in enumerate(dense_ids, start=1)}

        corpus_by_id = {
            identifier: (corpus_docs[i], corpus_metas[i])
            for i, identifier in enumerate(corpus_ids)
        }
        corpus_index = {identifier: i for i, identifier in enumerate(corpus_ids)}
        dense_index = {identifier: i for i, identifier in enumerate(dense_ids)}
        # Reciprocal Rank Fusion avoids comparing incompatible BM25 and cosine
        # score scales. A small constant dampens rank differences near the top.
        # RRF ranks are close even for weak neighbours. Check relevance
        # within each channel before fusion, keeping the original ranks.
        best_similarity = max((1 - float(d) for d in distances), default=0)
        semantic_floor = min(0.50, max(0.42, 0.75 * best_similarity))
        best_bm25 = max(bm25)
        query_terms = set(_tokens(query))
        rrf_constant = 60
        results = []
        for identifier, (doc, meta) in corpus_by_id.items():
            bm25_score = bm25[corpus_index[identifier]]
            dense_rank = dense_ranks.get(identifier)
            bm25_rank = bm25_ranks.get(identifier)
            similarity = 0.0
            if dense_rank is not None:
                distance_index = dense_index[identifier]
                similarity = 1.0 - float(distances[distance_index])
            if similarity < semantic_floor:
                if bm25_score <= 0:
                    continue
                matched = len(query_terms.intersection(_tokens(doc)))
                # Preserve exact keyword searches even if dense search misses
                # them. For partial matches require corroborating evidence.
                exact = matched == len(query_terms)
                strong_keywords = matched >= 2 and bm25_score >= 0.8 * best_bm25
                supported = similarity >= 0.30 and similarity >= 0.75 * best_similarity
                if not (exact or strong_keywords or supported):
                    continue
            rrf_score = (
                (1.0 / (rrf_constant + dense_rank) if dense_rank else 0.0)
                + (1.0 / (rrf_constant + bm25_rank) if bm25_rank else 0.0)
            )
            ref = meta.get("source_ref")
            results.append({
                "text": doc, "source_ref": ref,
                "source_id": f'{meta.get("document_id", "document")}:{ref or identifier}',
                "document_id": meta.get("document_id"), "source_name": meta.get("source_name"),
                "chunk_index": meta.get("chunk_index", 0), "pages": meta.get("pages"),
                "semantic_score": round(similarity, 4),
                "bm25_score": round(bm25_score, 6),
                "semantic_rank": dense_rank, "bm25_rank": bm25_rank,
                "hybrid_score": round(rrf_score, 8),
            })
        results.sort(
            key=lambda item: (
                item["hybrid_score"], item["bm25_score"], item["semantic_score"]
            ),
            reverse=True,
        )
        # Return one best chunk per source section so top-k represents
        # distinct evidence locations rather than repeated adjacent chunks.
        unique, seen = [], set()
        for item in results:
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
