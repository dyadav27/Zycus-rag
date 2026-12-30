"""Hybrid semantic + lexical retrieval over contract chunks.

The module is intentionally independent of the policy engine: it returns evidence,
not compliance decisions. ChromaDB is loaded lazily so deterministic app flows can
still run when the optional RAG dependencies are unavailable.
"""
from __future__ import annotations

import hashlib
from functools import lru_cache
import os
import re
from collections import Counter
from pathlib import Path
from typing import Any

DB_PATH = Path(os.getenv("RAG_DB_PATH", ".rag/chroma"))
COLLECTION = os.getenv("RAG_COLLECTION", "contract_chunks")
MODEL_NAME = os.getenv("RAG_MODEL", "sentence-transformers/all-MiniLM-L6-v2")


def _tokens(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", text.lower())


@lru_cache(maxsize=1)
def _collection():
    import chromadb
    from sentence_transformers import SentenceTransformer

    client = chromadb.PersistentClient(path=str(DB_PATH))
    model = SentenceTransformer(MODEL_NAME)
    # Explicit embeddings ensure indexing and query use the same model.
    class Encoder:
        def __call__(self, input):
            return model.encode(input, normalize_embeddings=True).tolist()
    collection = client.get_or_create_collection(
        name=COLLECTION,
        metadata={"hnsw:space": "cosine"},
    )
    return collection, Encoder()


def chunk_text(text: str, *, max_chars: int = 1100, overlap: int = 160) -> list[str]:
    """Split text on paragraph/sentence boundaries with bounded overlap."""
    clean = re.sub(r"\r\n?", "\n", text).strip()
    if not clean:
        return []
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", clean) if p.strip()]
    chunks: list[str] = []
    current = ""
    for paragraph in paragraphs:
        pieces = [paragraph[i:i + max_chars] for i in range(0, len(paragraph), max_chars)] if len(paragraph) > max_chars else [paragraph]
        for piece in pieces:
            candidate = f"{current}\n\n{piece}".strip() if current else piece
            if len(candidate) <= max_chars:
                current = candidate
                continue
            if current:
                chunks.append(current)
                tail = current[-overlap:] if overlap else ""
                current = (tail + "\n" + piece).strip() if tail else piece
            else:
                chunks.append(piece[:max_chars])
                current = piece[max_chars - overlap:max_chars] if overlap else ""
    if current:
        chunks.append(current)
    return chunks


def index_text(text: str, *, document_id: str, source_name: str = "uploaded contract",
               page: int | None = None, section: str | None = None) -> int:
    """Index one extracted text payload and return the number of chunks."""
    chunks = chunk_text(text)
    if not chunks:
        return 0
    collection, encoder = _collection()
    ids, metadatas = [], []
    for i, chunk in enumerate(chunks):
        digest = hashlib.sha1(f"{document_id}:{i}:{chunk}".encode()).hexdigest()[:16]
        ids.append(f"{document_id}:{digest}")
        metadata: dict[str, Any] = {
            "document_id": document_id,
            "source_name": source_name,
            "chunk_index": i,
        }
        if page is not None:
            metadata["page"] = int(page)
        if section:
            metadata["section"] = section[:200]
        metadatas.append(metadata)
    embeddings = encoder(chunks)
    collection.upsert(ids=ids, documents=chunks, metadatas=metadatas, embeddings=embeddings)
    return len(chunks)


def _lexical_scores(query: str, docs: list[str]) -> list[float]:
    q = set(_tokens(query))
    if not q:
        return [0.0] * len(docs)
    scores = []
    for doc in docs:
        terms = _tokens(doc)
        counts = Counter(terms)
        # Normalized query coverage + mild term-frequency contribution.
        coverage = sum(1 for term in q if counts[term]) / len(q)
        frequency = sum(min(counts[t], 3) for t in q) / (3 * len(q))
        scores.append(0.75 * coverage + 0.25 * frequency)
    return scores


def retrieve(query: str, *, document_id: str | None = None, top_k: int = 5) -> dict[str, Any]:
    """Return fused evidence and explicit fallback status."""
    query = (query or "").strip()
    if not query:
        return {"results": [], "fallback": False, "reason": "empty_query"}
    top_k = max(1, min(int(top_k), 12))
    try:
        collection, encoder = _collection()
        where = {"document_id": document_id} if document_id else None
        count = collection.count()
        if count == 0:
            return {"results": [], "fallback": True, "reason": "empty_index"}
        response = collection.query(
            query_embeddings=encoder([query]),
            n_results=min(max(top_k * 4, 12), count),
            where=where,
            include=["documents", "metadatas", "distances"],
        )
        docs = (response.get("documents") or [[]])[0]
        metas = (response.get("metadatas") or [[]])[0]
        distances = (response.get("distances") or [[]])[0]
        if not docs:
            return {"results": [], "fallback": True, "reason": "no_matches"}
        lexical = _lexical_scores(query, docs)
        semantic_rank = sorted(range(len(docs)), key=lambda i: distances[i])
        lexical_rank = sorted(range(len(docs)), key=lambda i: lexical[i], reverse=True)
        sem_pos = {idx: pos + 1 for pos, idx in enumerate(semantic_rank)}
        lex_pos = {idx: pos + 1 for pos, idx in enumerate(lexical_rank)}
        results = []
        for i, doc in enumerate(docs):
            # Reciprocal-rank fusion is stable across score scales.
            fused = 1 / (60 + sem_pos[i]) + 1 / (60 + lex_pos[i])
            results.append({
                "text": doc,
                "source_id": f'{metas[i].get("document_id", "document")}:{metas[i].get("chunk_index", i)}',
                "document_id": metas[i].get("document_id"),
                "source_name": metas[i].get("source_name"),
                "chunk_index": metas[i].get("chunk_index", i),
                "page": metas[i].get("page"),
                "section": metas[i].get("section"),
                "semantic_score": round(1 - float(distances[i]), 4),
                "lexical_score": round(lexical[i], 4),
                "hybrid_score": round(fused, 6),
            })
        results.sort(key=lambda item: item["hybrid_score"], reverse=True)
        return {"results": results[:top_k], "fallback": False, "reason": None}
    except Exception as exc:
        return {"results": [], "fallback": True, "reason": f"retrieval_unavailable:{type(exc).__name__}"}


if __name__ == "__main__":
    import argparse\n    import json
    parser = argparse.ArgumentParser()
    parser.add_argument("--query", required=True)
    parser.add_argument("--document-id")
    parser.add_argument("--top-k", type=int, default=5)
    args = parser.parse_args()
    print(json.dumps(retrieve(args.query, document_id=args.document_id, top_k=args.top_k), indent=2))
