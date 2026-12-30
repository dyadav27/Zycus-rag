"""JSON stdin/stdout bridge for ChromaDB retrieval from Node."""
from __future__ import annotations
import json, sys
from rag.engine import delete_document, index_sections, retrieve

def main():
    request = json.load(sys.stdin)
    doc_id = request["document_id"]
    output = {"indexed_chunks": 0, "topics": {}, "fallback": False}
    try:
        output["indexed_chunks"] = index_sections(
            request.get("sections", []),
            document_id=doc_id,
            source_name=request.get("source_name", "uploaded contract"),
        )
        if output["indexed_chunks"] == 0:
            output.update(fallback=True, reason="empty_document_index")
        for topic, query in request.get("queries", {}).items():
            result = retrieve(query, document_id=doc_id, top_k=6)
            output["topics"][topic] = result
            output["fallback"] = output["fallback"] or result["fallback"]
    except Exception as exc:
        output.update(fallback=True, reason=f"rag_bridge_error:{type(exc).__name__}")
    finally:
        # Best-effort cleanup also runs if indexing or a query fails part-way.
        try:
            delete_document(doc_id)
        except Exception:
            pass
    print(json.dumps(output, ensure_ascii=False))

if __name__ == "__main__":
    main()
