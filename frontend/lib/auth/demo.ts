/**
 * A shared demo account, for judges and visitors: its address and password are PUBLIC on purpose (they reach every browser).
 * Set both, or neither. The backend refuses to close it (SCRIBE_PROTECTED_ACCOUNTS). Never set them to a real person's account.
 */
export type DemoAccount = { email: string; password: string }

export function parseDemo(email: string | undefined, password: string | undefined): DemoAccount | null {
  const e = (email ?? "").trim()
  const p = password ?? ""
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && p.length >= 8 && p.length <= 200 ? { email: e, password: p } : null
}

// Named literally so that Next.js can put them into the browser bundle.
export const demoAccount: DemoAccount | null = parseDemo(process.env.NEXT_PUBLIC_SCRIBE_DEMO_EMAIL, process.env.NEXT_PUBLIC_SCRIBE_DEMO_PASSWORD)
