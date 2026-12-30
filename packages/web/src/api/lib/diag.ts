/**
 * Diagnostic-only helpers for investigating the intermittent HTTP 502 on the admin AI vision
 * endpoints (/ai/generate-name, /ai/analyze-photos) on Render's free plan (512 MB RAM / 0.1 CPU).
 *
 * Logging only — nothing here changes control flow, timeouts, retries, the AI model/prompts, or
 * the existing image-decode/resize behavior. Never logs image bytes, signed URLs, or credentials
 * — only S3 object keys (not secrets), byte counts, pixel dimensions, timings, and process memory
 * counters (process.memoryUsage()).
 *
 * Grep production logs for "[diag:" to pull every line this adds.
 */

export function memMB(): { rssMB: number; heapUsedMB: number; externalMB: number } {
  const m = process.memoryUsage();
  const toMB = (n: number) => Math.round((n / (1024 * 1024)) * 10) / 10;
  return { rssMB: toMB(m.rss), heapUsedMB: toMB(m.heapUsed), externalMB: toMB(m.external) };
}

export function logDiag(tag: string, data: Record<string, unknown>): void {
  try {
    console.log(`[diag:${tag}] ${JSON.stringify(data)}`);
  } catch {
    // Never let a logging failure (e.g. a non-serializable value slipping in) affect the request.
    console.log(`[diag:${tag}] <unserializable diag payload>`);
  }
}
