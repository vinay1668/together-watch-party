let passed = 0, skipped = 0, failed = 0;
export function assert(condition, message = 'Assertion failed') { if (!condition) throw new Error(message); }
export function equal(actual, expected) { assert(JSON.stringify(actual) === JSON.stringify(expected), `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`); }
export async function test(name, fn) {
  try { await fn(); passed++; console.log(`PASS ${name}`); }
  catch (e) { failed++; console.error(`FAIL ${name}: ${e.stack || e}`); }
}
export function skip(name) { skipped++; console.log(`SKIP ${name}`); }
export function done() {
  console.log(`${passed} passed · ${skipped} skipped · ${failed} failed`);
  if (failed) throw new Error(`${failed} test(s) failed`);
}
// GJS is the installed local JS engine. Node/browser use their native events.
export function events() {
  if (typeof globalThis.EventTarget === 'undefined') {
    globalThis.EventTarget = class {
      constructor() {this.listeners=new Map();}
      addEventListener(type,fn){if(!this.listeners.has(type))this.listeners.set(type,[]);this.listeners.get(type).push(fn);}
      dispatchEvent(e){for(const fn of this.listeners.get(e.type)||[])fn(e);return true;}
    };
  }
  if (typeof globalThis.CustomEvent === 'undefined') globalThis.CustomEvent=class {constructor(type,options){this.type=type;this.detail=options.detail;}};
}
