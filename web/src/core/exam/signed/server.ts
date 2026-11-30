// The wire: one SCRIBE server, its identity, and one call. Pure TypeScript with injected fetch and timers.
//
// Nothing is sent to a service until `probe` has passed: the health answer has SCRIBE's shape, the trust layer
// answers, and its Ed25519 key is the one pinned by the examiner (or, later, the one it had at first).
// A credential travels only in a header of one call. It is never stored here, logged, or put in a URL or a message.

import { sha256Bytes } from '../../air/sha256';
import { isScribeHealth } from '../../scribeHealth';

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export const systemTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface ServerKey {
  kid: string;
  publicKey: string; // base64url of the 32 raw bytes
}

export type Json = Record<string, unknown>;

export type Reply =
  | { k: 'ok'; status: number; body: Json }
  /** SCRIBE said no, for good */
  | { k: 'refused'; status: number; code: string; reason?: string; detail: string; body: Json }
  /** busy, or an internal error: the same call may be sent again */
  | { k: 'busy'; detail: string }
  /** no answer: it is not known whether the call arrived */
  | { k: 'network' }
  /** an answer that is not SCRIBE's */
  | { k: 'odd' };

export type Probe =
  | { ok: true; key: ServerKey }
  | { ok: false; kind: 'offline' | 'wrong_service' | 'no_trust' | 'other_key'; message: string };

export interface CallOptions {
  token?: string;
  secret?: string;
  idempotencyKey?: string;
  body?: Json;
}

const PROBLEM = 'https://scribe.local/problems/';
const TIMEOUT_MS = 8000;

export const isJson = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);

export function unb64url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('not base64url');
  const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The key id of a public key, or undefined when this is not a 32-byte key. */
export function keyId(publicKey: string): string | undefined {
  try {
    const raw = unb64url(publicKey.trim());
    return raw.length === 32 ? sha256Bytes(raw).slice(0, 16) : undefined;
  } catch {
    return undefined;
  }
}

/** Why a signed sitting cannot use this address, or undefined. Credentials must not cross a network in the clear. */
export function addressFault(base: string): string | undefined {
  let u: URL;
  try {
    u = new URL(base);
  } catch {
    return 'The server address is not a URL.';
  }
  if (u.username || u.password || u.search || u.hash) return 'The server address must be plain: no name, password, query or fragment.';
  if (u.protocol === 'https:') return undefined;
  if (u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return undefined;
  return 'A signed sitting needs https, or a server on this machine: otherwise the examiner’s secret would cross the network in the clear.';
}

export class ScribeServer {
  readonly base: string;
  #fetch: typeof fetch;
  #timers: Timers;
  #key?: ServerKey;
  #pinned: boolean;

  constructor(opts: { base: string; fetch?: typeof fetch; timers?: Timers; pinnedKey?: string }) {
    this.base = opts.base.replace(/\/+$/, '');
    this.#fetch = opts.fetch ?? ((...a) => fetch(...a));
    this.#timers = opts.timers ?? systemTimers;
    const pin = opts.pinnedKey?.trim();
    this.#pinned = !!pin;
    if (pin) {
      const kid = keyId(pin);
      if (!kid) throw new Error('The pinned key is not an Ed25519 public key (43 base64url characters).');
      this.#key = { kid, publicKey: pin };
    }
    const bad = addressFault(this.base);
    if (bad) throw new Error(bad);
  }

  /** The key every signature must come from. Known after the first probe, and then it never changes. */
  get key(): ServerKey | undefined {
    return this.#key;
  }
  /** The key came from the examiner, not from the server it vouches for. */
  get pinned(): boolean {
    return this.#pinned;
  }

  async #raw(path: string, init: RequestInit): Promise<{ status: number; ok: boolean; body: unknown } | undefined> {
    const ctl = new AbortController();
    const t = this.#timers.set(() => ctl.abort(), TIMEOUT_MS);
    try {
      // no cookies, no cache, no referrer, and no following a redirect to somewhere else with a credential
      const res = await this.#fetch(`${this.base}/v1${path}`, { ...init, signal: ctl.signal, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
      const text = await res.text();
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        /* not JSON: body stays undefined */
      }
      return { status: res.status, ok: res.ok, body };
    } catch {
      return undefined; // the reason is not used: it could quote a header
    } finally {
      this.#timers.clear(t);
    }
  }

  /** Is this SCRIBE, with its trust layer, holding the key it should hold? Sends no content and no credential. */
  async probe(): Promise<Probe> {
    const at = this.base;
    const offline = { ok: false as const, kind: 'offline' as const, message: `The SCRIBE server at ${at} cannot be reached.` };
    const health = await this.#raw('/health', { method: 'GET' });
    if (!health) return offline;
    if (!health.ok || !isScribeHealth(health.body)) return { ok: false, kind: 'wrong_service', message: `Something answers at ${at}, but it is not the SCRIBE server. Nothing is sent to it.` };
    const keys = await this.#raw('/keys', { method: 'GET' });
    if (!keys) return offline;
    const b = isJson(keys.body) ? keys.body : {};
    const publicKey = typeof b.public_key === 'string' ? b.public_key : '';
    const kid = keyId(publicKey);
    if (!keys.ok || b.alg !== 'Ed25519' || !kid || b.kid !== kid) {
      return { ok: false, kind: 'no_trust', message: `The server at ${at} cannot sign exams${typeof b.detail === 'string' ? `: ${b.detail}` : '.'} Nothing is sent to it.` };
    }
    if (!this.#key) this.#key = { kid, publicKey };
    if (this.#key.publicKey !== publicKey) {
      return {
        ok: false, kind: 'other_key',
        message: `The server at ${at} holds another signing key (${kid}) than the ${this.#pinned ? 'key the examiner pinned' : 'one it had before'} (${this.#key.kid}). It is not treated as the same server, and nothing more is sent to it.`,
      };
    }
    return { ok: true, key: this.#key };
  }

  async call(method: 'GET' | 'POST' | 'PATCH', path: string, o: CallOptions = {}): Promise<Reply> {
    const headers: Record<string, string> = {};
    if (o.body) headers['Content-Type'] = 'application/json';
    if (o.token !== undefined) headers['X-Scribe-Policy'] = o.token;
    if (o.secret !== undefined) headers['X-Scribe-Examiner'] = o.secret;
    if (o.idempotencyKey !== undefined) headers['Idempotency-Key'] = o.idempotencyKey;
    const r = await this.#raw(path, { method, headers, ...(o.body ? { body: JSON.stringify(o.body) } : {}) });
    if (!r) return { k: 'network' };
    if (!isJson(r.body)) return { k: 'odd' };
    const b = r.body;
    if (r.ok) return { k: 'ok', status: r.status, body: b };
    if (typeof b.code !== 'string' || typeof b.type !== 'string' || !b.type.startsWith(PROBLEM)) return { k: 'odd' };
    const detail = typeof b.detail === 'string' ? b.detail : 'no detail given';
    if (r.status >= 500 || r.status === 429) return { k: 'busy', detail };
    return { k: 'refused', status: r.status, code: b.code, ...(typeof b.reason === 'string' ? { reason: b.reason } : {}), detail, body: b };
  }
}

// ---------------------------------------------------------------- signatures
/** true, false, or 'unsupported' when this browser cannot check Ed25519. */
export async function checkSignature(publicKey: string, purpose: 'scribe-policy@1' | 'scribe-audit@1', message: string, signature: string): Promise<boolean | 'unsupported'> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return 'unsupported';
  let sig: Uint8Array<ArrayBuffer>;
  let raw: Uint8Array<ArrayBuffer>;
  try {
    sig = unb64url(signature);
    raw = unb64url(publicKey);
  } catch {
    return false;
  }
  let key: CryptoKey;
  try {
    key = await subtle.importKey('raw', raw, { name: 'Ed25519' }, false, ['verify']);
  } catch {
    return 'unsupported';
  }
  try {
    return await subtle.verify('Ed25519', key, sig, new TextEncoder().encode(`${purpose}\n${message}`));
  } catch {
    return false;
  }
}

/** What is wrong with a policy token the server just issued, or undefined. A browser that cannot check Ed25519 is not a fault here. */
export async function tokenFault(token: unknown, key: ServerKey, want: { sid: string; role: string; mode: string; candidate: string }): Promise<string | undefined> {
  if (typeof token !== 'string' || token.length > 4096) return 'the token is not a SCRIBE token';
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return 'the token is not a SCRIBE token';
  let claims: unknown;
  let payload: string;
  try {
    payload = new TextDecoder().decode(unb64url(parts[1]));
    claims = JSON.parse(payload);
  } catch {
    return 'the token cannot be read';
  }
  if (!isJson(claims) || claims.kid !== key.kid) return 'the token was signed with another key';
  if (claims.sid !== want.sid || claims.role !== want.role || claims.mode !== want.mode || claims.cand !== want.candidate) return 'the token is for another sitting, role, mode or candidate';
  if ((await checkSignature(key.publicKey, 'scribe-policy@1', payload, parts[2])) === false) return 'the signature of the token is not valid';
  return undefined;
}
