import unittest

from rag.engine import _lexical_scores, chunk_text, retrieve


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

    def test_lexical_score_prefers_matching_clause(self):
        scores = _lexical_scores(
            "limitation liability aggregate cap",
            [
                "The supplier shall maintain insurance coverage.",
                "The aggregate liability cap limits total liability under this agreement.",
            ],
        )
        self.assertGreater(scores[1], scores[0])

    def test_empty_query_is_safe_without_vector_dependencies(self):
        result = retrieve("   ")
        self.assertEqual(result["results"], [])
        self.assertFalse(result["fallback"])
        self.assertEqual(result["reason"], "empty_query")


if __name__ == "__main__":
    unittest.main()
