const { topics } = require("./policy");
function rank(clauses, id) {
  return clauses
    .flatMap((c) => {
      const hit = topics[id][1].exec(c.text);
      if (!hit) return [];
      const score =
        5 +
        (hit.index < 80 ? 3 : 0) +
        Number(/\d+\s+days|months/i.test(c.text));
      const start = c.text.length <= 580 ? 0 : Math.max(0, hit.index - 170);
      const text = c.text.slice(start, start + 580);
      return [
        {
          ref: c.ref,
          score,
          text,
        },
      ];
    })
    .sort((a, b) => b.score - a.score);
}
function candidates(input, ids) {
  const selected = new Map(),
    options = {};
  for (const id of ids) {
    const best = rank(input.clauses, id).slice(0, 2);
    options[id] = best.map((c) => c.ref);
    for (const c of best) {
      const previous = selected.get(c.ref);
      if (previous && !previous.text.includes(c.text))
        previous.text += "\n…\n" + c.text;
      else if (!previous)
        selected.set(c.ref, {
          ref: c.ref,
          text: c.text,
        });
    }
  }
  return { clauses: [...selected.values()], names: input.names, options };
}
module.exports = { rank, candidates };
