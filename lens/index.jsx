import { createRoot } from "react-dom/client";
import { useState } from "react";
import { ClauseExplorer } from "./ClauseExplorer";
import { FindingsView } from "./FindingsView";
import { EvidenceViewerModal } from "./EvidenceViewerModal";
import { buildWorkspace } from "./adapter";
import { BookOpen, ListChecks } from "lucide-react";

function Workspace({ data, onReview, current }) {
  const [modal, show] = useState(null);
  const [tab, select] = useState("clauses");
  const inspect = (evidence, interpretation, title) =>
    show({ evidence, interpretation, title });
  const props = { ...data, onReview, onSelectEvidence: inspect };
  const active = data.findings[current];
  return (
    <>
      {active ? (
        <div className="flex flex-wrap gap-2 my-3">
          {active.evidenceIds.map((id) => (
            <button
              key={id}
              className="lens-button"
              onClick={() =>
                inspect(data.evidenceMap[id], active.description, active.title)
              }
            >
              <BookOpen size={16} /> Inspect {data.evidenceMap[id].sectionLabel}{" "}
              in Contract Lens
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="flex gap-2 mb-5 flex-wrap items-center">
            <h2 className="mr-auto text-xl font-semibold text-slate-800">
              Contract Lens
            </h2>
            <button
              className="lens-button"
              aria-pressed={tab === "clauses"}
              onClick={() => select("clauses")}
            >
              <BookOpen size={16} /> Clauses ({data.clauses.length})
            </button>
            <button
              className="lens-button"
              aria-pressed={tab === "findings"}
              onClick={() => select("findings")}
            >
              <ListChecks size={16} /> Findings ({data.findings.length})
            </button>
          </div>
          {tab === "clauses" ? (
            <ClauseExplorer {...props} />
          ) : (
            <FindingsView {...props} />
          )}
        </>
      )}
      {modal && (
        <EvidenceViewerModal
          {...modal}
          onClose={() => show(null)}
          onReview={onReview}
        />
      )}
    </>
  );
}

window.mountLens = (host, review, locate, onReview, current) => {
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = "/lens.css";
  const container = document.createElement("div");
  shadow.append(style, container);
  const root = createRoot(container);
  root.render(
    <Workspace
      data={buildWorkspace(review, locate)}
      onReview={onReview}
      current={current}
    />,
  );
  return () => root.unmount();
};
window.wordRedlines = require("./redlines").wordRedlines;
window.ReviewTools = require("./tools");
