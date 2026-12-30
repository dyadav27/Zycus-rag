const { execFile } = require("node:child_process");
const path = require("node:path");
const crypto = require("node:crypto");

function pythonPath() {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
  return process.platform === "win32"
    ? path.join(process.cwd(), ".venv", "Scripts", "python.exe")
    : path.join(process.cwd(), ".venv", "bin", "python");
}

function retrieveContract(sections, topics, sourceName = "uploaded contract") {
  const text = sections.map((section) => section.text).join("\n\n");
  const documentId = crypto.createHash("sha256").update(text).digest("hex").slice(0, 24);
  const queries = Object.fromEntries(
    Object.entries(topics).map(([id, topic]) => [
      id,
      [topic[0], topic[1]?.source || "", topic[1]?.rule || "", topic[1]?.impact || ""]
        .filter(Boolean).join(" "),
    ]),
  );
  const payload = JSON.stringify({ document_id: documentId, source_name: sourceName, sections, queries });
  return new Promise((resolve) => {
    const child = execFile(
      pythonPath(), ["-m", "rag.bridge"],
      { cwd: process.cwd(), timeout: Number(process.env.RAG_TIMEOUT_MS || 180000), maxBuffer: 2 * 1024 * 1024 },
      (error, stdout) => {
        if (error) return resolve({ available: false, reason: error.code || "rag_process_failed", topics: {} });
        try {
          const result = JSON.parse(stdout);
          resolve({ available: !result.fallback, ...result });
        } catch {
          resolve({ available: false, reason: "invalid_rag_response", topics: {} });
        }
      },
    );
    child.stdin.end(payload);
  });
}

module.exports = { retrieveContract };
