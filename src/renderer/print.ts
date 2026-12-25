declare const printJob: { content(): Promise<string>; ready(): void };
void (async () => {
  document.body.innerHTML = await printJob.content();
  await Promise.all([...document.fonts].map(f => f.load().catch(() => undefined)));
  await document.fonts.ready;
  requestAnimationFrame(() => requestAnimationFrame(() => printJob.ready()));
})();
export {};
