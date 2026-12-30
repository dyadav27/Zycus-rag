import unittest

from rag.engine import _lexical_scores, chunk_text, retrieve


class RetrievalUnitTests(unittest.TestCase):
    def test_empty_text_has_no_chunks(self):
        self.assertEqual(chunk_text("  \n "), [])

    def test_paragraphs_are_combined_and_bounded(self):
        chunks = chunk_text(("A" * 700) + "\n\n" + ("B" * 700), max_chars=800, overlap=100)
        self.assertGreaterEqual(len(chunks), 2)
        self.assertTrue(all(len(chunk) <= 900 for chunk in chunks))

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
