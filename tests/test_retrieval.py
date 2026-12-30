import unittest
from unittest.mock import patch

from rag.engine import (
    _bm25_scores,
    chunk_text,
    delete_document,
    index_sections,
    retrieve,
)


class FakeCollection:
    def __init__(self):
        self.rows = {}

    def delete(self, where):
        self.rows = {
            key: row for key, row in self.rows.items()
            if row[2].get("document_id") != where["document_id"]
        }

    def upsert(self, ids, documents, metadatas):
        for key, doc, meta in zip(ids, documents, metadatas):
            self.rows[key] = (doc, meta, meta)

    def count(self):
        return len(self.rows)

    def get(self, where=None, include=None):
        rows = [
            (key, doc, meta) for key, (doc, meta, _) in self.rows.items()
            if not where or meta.get("document_id") == where["document_id"]
        ]
        return {
            "ids": [row[0] for row in rows],
            "documents": [row[1] for row in rows],
            "metadatas": [row[2] for row in rows],
        }

    def query(self, query_texts, n_results, where, include):
        rows = [
            (key, doc, meta) for key, (doc, meta, _) in self.rows.items()
            if not where or meta.get("document_id") == where["document_id"]
        ][:n_results]
        return {
            "ids": [[row[0] for row in rows]],
            "documents": [[row[1] for row in rows]],
            "metadatas": [[row[2] for row in rows]],
            "distances": [[0.1 + i * 0.01 for i in range(len(rows))]],
        }


class RetrievalUnitTests(unittest.TestCase):
    def test_empty_text_has_no_chunks(self):
        self.assertEqual(chunk_text("  \n "), [])

    def test_chunks_stay_within_configured_bound(self):
        text = ("A" * 1700) + "\n\n" + ("B" * 1700)
        chunks = chunk_text(text, max_chars=800, overlap=100)
        self.assertGreaterEqual(len(chunks), 4)
        self.assertTrue(all(len(chunk) <= 800 for chunk in chunks))

    def test_long_single_paragraph_is_chunked_with_overlap(self):
        text = "0123456789" * 300
        chunks = chunk_text(text, max_chars=500, overlap=80)
        self.assertGreater(len(chunks), 1)
        self.assertTrue(all(len(chunk) <= 500 for chunk in chunks))
        self.assertIn(chunks[0][-80:], chunks[1])

    def test_bm25_score_prefers_matching_clause(self):
        scores = _bm25_scores(
            "limitation liability aggregate cap",
            [
                "The supplier shall maintain insurance coverage.",
                "The aggregate liability cap limits total liability under this agreement.",
            ],
        )
        self.assertGreater(scores[1], scores[0])

    def test_bm25_prefers_exact_contract_terms(self):
        scores = _bm25_scores(
            "aggregate liability cap",
            [
                "The supplier shall maintain insurance coverage.",
                "Aggregate liability shall not exceed the fees paid.",
                "The supplier must provide regular reports.",
            ],
        )
        self.assertGreater(scores[1], scores[0])
        self.assertGreater(scores[1], scores[2])

    def test_rrf_combines_independent_semantic_and_bm25_rankings(self):
        collection = FakeCollection()
        with patch("rag.engine._collection", return_value=collection):
            index_sections([
                {"ref": "semantic", "text": "The maximum financial exposure is limited to recent service charges."},
                {"ref": "keyword", "text": "Aggregate liability cap: total liability shall not exceed fees paid."},
                {"ref": "noise", "text": "The supplier shall maintain office records."},
            ], document_id="contract")
            query = collection.query

            def ranked(**kwargs):
                result = query(**kwargs)
                # Dense search ranks the paraphrase first; BM25 should recover
                # the exact legal terminology and RRF should combine both.
                result["distances"] = [[0.05, 0.18, 0.85]]
                return result

            with patch.object(collection, "query", ranked):
                hits = retrieve("aggregate liability cap fees", document_id="contract")
                self.assertFalse(hits["fallback"])
                self.assertEqual(hits["results"][0]["source_ref"], "keyword")
                self.assertGreater(hits["results"][0]["bm25_score"], 0)
                self.assertIsNotNone(hits["results"][0]["bm25_rank"])
                self.assertIsNotNone(hits["results"][0]["semantic_rank"])
                self.assertEqual(hits["results"][0]["hybrid_score"], round(
                    1 / 61 + 1 / 62, 8
                ))

    def test_hybrid_reranks_and_rejects_weak_neighbours(self):
        collection = FakeCollection()
        with patch("rag.engine._collection", return_value=collection):
            index_sections([
                {"ref": "insurance", "text": "Carry public liability insurance."},
                {"ref": "limit", "text": "Maximum exposure limited to fees."},
                {"ref": "other", "text": "Maintain records."},
            ], document_id="contract")
            query = collection.query

            def ranked(**kwargs):
                result = query(**kwargs)
                result["distances"] = [[0.49, 0.51, 0.95]]
                return result

            with patch.object(collection, "query", ranked):
                hits = retrieve("liability cap fees", document_id="contract")["results"]
                self.assertEqual(hits[0]["source_ref"], "limit")
                self.assertNotIn("other", [hit["source_ref"] for hit in hits])

    def test_filter_keeps_distinct_paraphrase_and_exact_hit(self):
        collection = FakeCollection()
        with patch("rag.engine._collection", return_value=collection):
            index_sections([
                {"ref": "paraphrase", "text": "Total responsibility cannot exceed service charges."},
                {"ref": "insurance", "text": "Carry public liability insurance."},
                {"ref": "exact", "text": "Aggregate liability cap applies to each claim."},
            ], document_id="contract")
            original = collection.query

            def ranked(**kwargs):
                result = original(**kwargs)
                result["distances"] = [[0.35, 0.68, 0.9]]
                return result

            with patch.object(collection, "query", ranked):
                result = retrieve("aggregate liability cap", document_id="contract")
                self.assertEqual({h["source_ref"] for h in result["results"]},
                                 {"paraphrase", "exact"})

    def test_empty_query_is_safe_without_vector_dependencies(self):
        result = retrieve("   ")
        self.assertEqual(result["results"], [])
        self.assertFalse(result["fallback"])
        self.assertEqual(result["reason"], "empty_query")

    def test_index_retrieve_and_delete_are_document_scoped(self):
        collection = FakeCollection()
        sections = [
            {"ref": "§1", "text": "The aggregate liability cap is limited to twelve months.", "pages": [{"page": 2}]},
            {"ref": "§2", "text": "Invoices are payable within thirty days.", "pages": [{"page": 3}]},
        ]
        with patch("rag.engine._collection", return_value=collection):
            count = index_sections(sections, document_id="doc-a", source_name="sample.docx")
            self.assertEqual(count, 2)
            result = retrieve("liability cap", document_id="doc-a", top_k=2)
            self.assertFalse(result["fallback"])
            self.assertEqual(result["results"][0]["source_ref"], "§1")
            self.assertEqual(result["results"][0]["pages"], "2")
            self.assertEqual(retrieve("invoice", document_id="doc-b")["results"], [])
            delete_document("doc-a")
            self.assertEqual(collection.count(), 0)


if __name__ == "__main__":
    unittest.main()
