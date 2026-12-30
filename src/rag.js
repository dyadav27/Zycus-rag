const { execFile } = require("node:child_process");
const path = require("node:path");
const crypto = require("node:crypto");

function pythonPath() {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
  return process.platform === "win32"
    ? path.join(process.cwd(), ".venv", "Scripts", "python.exe")
    : path.join(process.cwd(), ".venv", "bin", "python");
}

function retrieveContract(sections, queries, sourceName = "uploaded contract") {
  const text = sections.map((section) => section.text).join("\n\n");
  // Each review needs an isolated namespace. Content-derived IDs let two concurrent
  // uploads of the same contract delete or retrieve each other's vectors.
  const documentId = crypto.randomUUID();
  const payload = JSON.stringify({ document_id: documentId, source_name: sourceName, sections, queries });
  return new Promise((resolve) => {
    const child = execFile(
      pythonPath(), ["-m", "rag.bridge"],
      { cwd: process.cwd(), timeout: Number(process.env.RAG_TIMEOUT_MS || 300000), maxBuffer: 2 * 1024 * 1024 },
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
