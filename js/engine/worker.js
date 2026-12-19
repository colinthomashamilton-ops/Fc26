// Web Worker entry: runs heavy binary analysis off the UI thread.
import { analyseContainer } from './container.js';
import { payloadSummary } from './structure.js';

self.onmessage = e => {
  const { id, op, bytes, payloadId } = e.data;
  try {
    if (op === 'analyse') {
      const logs = [];
      const a = analyseContainer(new Uint8Array(bytes), { log: m => { logs.push(m); self.postMessage({ id, progress: m }); } });
      self.postMessage({ id, result: { ...a, logs } });
    } else if (op === 'summary') {
      self.postMessage({ id, result: payloadSummary(new Uint8Array(bytes)), payloadId });
    }
  } catch (err) {
    self.postMessage({ id, error: err.message || String(err) });
  }
};
