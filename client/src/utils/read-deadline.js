// Abort only reads; a timed-out write may already have been committed by the server.
export function createReadDeadline(externalSignal, ms=30000) {
  const controller = new AbortController();
  let expired = false;
  const forwardAbort = () => controller.abort(externalSignal.reason);
  if (externalSignal?.aborted) forwardAbort();
  else externalSignal?.addEventListener('abort', forwardAbort, {once:true});
  const timer = setTimeout(() => { expired = true; controller.abort(); }, ms);
  return {
    signal: controller.signal,
    get expired() { return expired; },
    dispose() {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', forwardAbort);
    }
  };
}

// Share concurrent reads, never cache the response after the request completes.
export function singleFlight(read) {
  const pending = new Map();
  return (key, ...args) => {
    if (pending.has(key)) return pending.get(key);
    let result;
    try { result=read(...args); } catch(error) { result=Promise.reject(error); }
    const task = Promise.resolve(result).finally(() => {
      if (pending.get(key) === task) pending.delete(key);
    });
    pending.set(key, task);
    return task;
  };
}
