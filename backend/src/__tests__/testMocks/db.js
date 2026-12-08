let queryHandler = async () => ({ rows: [] });

function setQueryHandler(fn) {
  queryHandler = fn;
}

function resetQueryHandler() {
  queryHandler = async () => ({ rows: [] });
}

module.exports = {
  query: (...args) => queryHandler(...args),
  setQueryHandler,
  resetQueryHandler,
};
