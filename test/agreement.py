"""Build full agreement uploads for upload-smoke.js."""
from pathlib import Path
import sys
from textwrap import wrap

from docx import Document
from reportlab.pdfgen.canvas import Canvas

folder = Path(sys.argv[1])
text = Path("data/sample.txt").read_text(encoding="utf8")
(folder / "contract.txt").write_text(text, encoding="utf8")
word = Document()
pdf = Canvas(str(folder / "contract.pdf"))
y = 790
for paragraph in text.splitlines():
    word.add_paragraph(paragraph)
    if paragraph.startswith("5. "):
        pdf.showPage()
        y = 790
    pdf.setFont("Helvetica", 10)
    for line in wrap(paragraph, 88, break_on_hyphens=False):
        pdf.drawString(36, y, line)
        y -= 14
    y -= 10
pdf.save()
word.save(folder / "contract.docx")
