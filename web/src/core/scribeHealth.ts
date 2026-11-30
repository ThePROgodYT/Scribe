// How a page tells SCRIBE's own service from any other program on the same port.

/** SCRIBE's /v1/health shape: {status:"ok", pandoc:{version,...}, typst:{...}}. */
export function isScribeHealth(x: unknown): x is { status: 'ok'; pandoc: { version?: unknown }; typst: unknown } {
  const o = x as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || o.status !== 'ok') return false;
  const p = o.pandoc as Record<string, unknown> | null;
  if (!p || typeof p !== 'object' || typeof p.version !== 'string' || typeof p.api_version === 'undefined') return false;
  return typeof o.typst === 'object' && o.typst !== null;
}
