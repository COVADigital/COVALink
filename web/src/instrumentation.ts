/**
 * Runs once when a server starts, before it handles requests (Next.js
 * `register`). The Node.js production server validates its configuration and
 * prepares for graceful shutdown first; see `instrumentation-node.ts`. Then,
 * in development too, the timer for release emails starts (features/presave-notify/sender.ts).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startProductionServer } = await import("./instrumentation-node");
    startProductionServer();
    const { startNoticeSender } = await import("./features/presave-notify/sender");
    startNoticeSender();
  }
}
