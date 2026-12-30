/*! Adapted from arsinghin/contract-lens · MIT © 2025-2026 AR Singh · see /lens-license.txt */
import { useState } from "react";
import { Search, Filter, Bookmark, ChevronRight } from "lucide-react";

export function ClauseExplorer({ clauses, evidenceMap, onSelectEvidence }) {
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  const categories = [
    "all",
    ...Array.from(new Set(clauses.map((c) => c.category))),
  ];

  const filteredClauses = clauses.filter((c) => {
    const matchesCat =
      selectedCategory === "all" || c.category === selectedCategory;
    const matchesSearch =
      searchQuery === "" ||
      c.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.summary.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.sectionNumber && c.sectionNumber.includes(searchQuery));
    return matchesCat && matchesSearch;
  });

  return (
    <div className="space-y-4">
      {/* Search & Category Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between pb-2">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search clauses"
            placeholder="Search text, title or section"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-xs bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-stone-400"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full text-xs">
          <Filter className="w-3.5 h-3.5 text-stone-400 shrink-0 mr-1" />
          {categories.map((cat) => (
            <button
              key={cat}
              aria-pressed={selectedCategory === cat}
              onClick={() => setSelectedCategory(cat)}
              className={`capitalize px-2.5 py-1 rounded-md text-xs font-medium shrink-0 transition-colors ${
                selectedCategory === cat
                  ? "bg-stone-900 text-stone-50"
                  : "bg-stone-100 text-stone-600 hover:bg-stone-200"
              }`}
            >
              {cat.replace("_", " ")}
            </button>
          ))}
        </div>
      </div>

      {/* Clause Cards Grid */}
      {filteredClauses.length === 0 ? (
        <div className="p-8 text-center bg-stone-50 rounded-xl border border-stone-200 text-stone-500 text-xs">
          No clauses match your filter criteria.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredClauses.map((clause) => {
            return (
              <div
                key={clause.id}
                className="bg-white border border-stone-200 rounded-xl p-5 shadow-xs hover:border-stone-300 transition-shadow flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-semibold text-stone-500">
                        {clause.sectionNumber
                          ? `${clause.sectionNumber}`
                          : "Clause"}
                      </span>
                      <span className="capitalize text-[11px] font-medium px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 border border-stone-200/60">
                        {clause.category.replace("_", " ")}
                      </span>
                    </div>
                    <span className="text-[11px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded font-mono">
                      {clause.pageLabel}
                    </span>
                  </div>

                  <h4 className="text-sm font-semibold text-stone-900 mb-2 leading-snug">
                    {clause.title}
                  </h4>

                  <p className="text-sm text-stone-600 leading-relaxed mb-3 line-clamp-4">
                    {clause.summary}
                  </p>

                  {clause.interpretation && (
                    <div className="p-2.5 rounded bg-amber-50/50 border border-amber-200/50 text-[11px] text-amber-900 leading-relaxed mb-3">
                      <span className="font-semibold text-amber-950">
                        Findings:{" "}
                      </span>
                      {clause.interpretation}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-stone-100 flex items-center flex-wrap gap-2 mt-2">
                  {clause.evidenceIds.map((id) => {
                    const ev = evidenceMap[id];
                    return (
                      <button
                        key={id}
                        onClick={() =>
                          onSelectEvidence(
                            ev,
                            ev.assessment,
                            ev.topic || clause.title,
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-teal-800 py-1 px-2 rounded hover:bg-teal-50"
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                        <span>
                          {clause.evidenceIds.length > 1
                            ? ev.topic
                            : ev.topic
                              ? "View Evidence"
                              : "View section"}
                        </span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
