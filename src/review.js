const { ask, check } = require("./model");
const { retrieveContract } = require("./rag");
const core = require("./review-core");
function review(text, model, pages, sourceName, options = {}) {
  return core.review(text, model, pages, sourceName, {
    ...options,
    check,
    retrieveContract:
      process.env.RAG_ENABLED === "false" ? null : retrieveContract,
  });
}
module.exports = { ask, review, validate: core.validate };
