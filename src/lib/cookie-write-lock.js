const locks = /* @__PURE__ */ new Map();
async function withCookieLock(sessionId, fn) {
  const prev = locks.get(sessionId) ?? Promise.resolve();
  let release;
  const curr = new Promise((r) => {
    release = r;
  });
  locks.set(sessionId, curr);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(sessionId) === curr) locks.delete(sessionId);
  }
}
export {
  withCookieLock
};
