"""Real ChromaDB smoke test; exercises the built-in local ONNX embeddings."""
import tempfile
import unittest
from pathlib import Path

from rag import engine


class ChromaIntegrationTests(unittest.TestCase):
    def test_local_vector_index_retrieves_and_cleans_contract_sections(self):
        with tempfile.TemporaryDirectory() as directory:
            engine.DB_PATH = Path(directory) / "chroma"
            engine._collection.cache_clear()
            try:
                sections = [
                    {
                        "ref": "§1",
                        "text": (
                            "The supplier's aggregate liability shall not exceed "
                            "the fees paid during the preceding three months."
                        ),
                        "pages": [{"page": 2}],
                    },
                    {
                        "ref": "§2",
                        "text": "Invoices are payable within thirty calendar days.",
                        "pages": [{"page": 4}],
                    },
                ]
                indexed = engine.index_sections(
                    sections, document_id="integration-contract", source_name="sample.docx"
                )
                self.assertGreaterEqual(indexed, 2)
                result = engine.retrieve(
                    "aggregate liability cap and fees lookback", 
                    document_id="integration-contract",
                    top_k=3,
                )
                self.assertFalse(result["fallback"], result["reason"])
                self.assertTrue(result["results"])
                self.assertEqual(result["results"][0]["source_ref"], "§1")
                self.assertEqual(result["results"][0]["pages"], "2")
                paraphrase = engine.retrieve(
                    "What is the supplier's maximum financial exposure based on recent fees?",
                    document_id="integration-contract",
                    top_k=3,
                )
                self.assertFalse(paraphrase["fallback"], paraphrase["reason"])
                self.assertTrue(paraphrase["results"])
                self.assertEqual(paraphrase["results"][0]["source_ref"], "§1")
                engine.delete_document("integration-contract")
                self.assertEqual(engine._collection().count(), 0)
            finally:
                engine._collection.cache_clear()


if __name__ == "__main__":
    unittest.main()
