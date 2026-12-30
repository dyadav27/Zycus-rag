"""JSON stdin/stdout bridge for ChromaDB retrieval from Node."""
from __future__ import annotations
import json, sys
from rag.engine import delete_document, index_sections, retrieve

def main():
    request = json.load(sys.stdin)
    doc_id = request["document_id"]
    indexed = index_sections(request.get("sections", []), document_id=doc_id, source_name=request.get("source_name", "uploaded contract"))
    output = {"indexed_chunks": indexed, "topics": {}, "fallback": False}
    try:
        for topic, query in request.get("queries", {}).items():
            result = retrieve(query, document_id=doc_id, top_k=6)
            output["topics"][topic] = result
            output["fallback"] = output["fallback"] or result["fallback"]
    finally:
        # Contract text is not retained in the local vector store after retrieval.
        delete_document(doc_id)
    print(json.dumps(output, ensure_ascii=False))

if __name__ == "__main__":
    try: main()
    except Exception as exc:
        print(json.dumps({"indexed_chunks": 0, "topics": {}, "fallback": True, "reason": f"rag_bridge_error:{type(exc).__name__}"}))
