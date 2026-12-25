const runtimeFetch: typeof globalThis.fetch = (input, init) => globalThis.fetch(input as RequestInfo | URL, init);
export default runtimeFetch;
export { runtimeFetch as fetch };
