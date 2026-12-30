"""CLI for indexing extracted contract text."""
from __future__ import annotations

import argparse
from pathlib import Path

from .engine import index_text


def main() -> None:
    parser = argparse.ArgumentParser(description="Index extracted contract text into ChromaDB")
    parser.add_argument("--file", required=True, type=Path)
    parser.add_argument("--document-id", required=True)
    parser.add_argument("--source-name")
    args = parser.parse_args()
    text = args.file.read_text(encoding="utf-8", errors="replace")
    count = index_text(text, document_id=args.document_id,
                       source_name=args.source_name or args.file.name)
    print(f"Indexed {count} chunks for {args.document_id}")


if __name__ == "__main__":
    main()
