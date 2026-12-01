import { waitWords } from "@/lib/api/errors"
import type { AccountActions } from "./account"
/** One interface for signing in, with two implementations: development sign-in and Supabase email sign-in. */
export type AuthSession = {
  userId: string
  email: string | null
  /** Milliseconds since the epoch. */
  expiresAt: number
}

export type Credentials = { email: string; password?: string }

export type SignInFailure = "invalid" | "email" | "network" | "unavailable" | "rejected" | "rate_limited"

/** Never carries a token, a password or a server message. */
export class SignInError extends Error {
  readonly kind: SignInFailure
  constructor(kind: SignInFailure, retryAfter?: number) {
    super(
      {
        invalid: "That email and password were not accepted.",
        email: "Enter a valid email address.",
        network: "The sign-in service could not be reached. Check your connection and try again.",
        unavailable: "Sign-in is not available right now. Try again shortly.",
        rejected: "Sign-in was refused.",
        rate_limited: `Too many sign-in attempts in a short time. Wait ${waitWords(retryAfter)}, then try again. What you typed is kept.`,
      }[kind],
    )
    this.name = "SignInError"
    this.kind = kind
  }
}

export interface AuthProvider {
  readonly id: "development" | "supabase"
  readonly label: string
  readonly needsPassword: boolean
  signIn(credentials: Credentials, signal?: AbortSignal): Promise<AuthSession>
  /** The session kept from earlier in this tab (development) or this browser (Supabase), if still valid. */
  restore(): Promise<AuthSession | null>
  /** The current access token, or null if there is no valid session. Called before every API request. */
  getAccessToken(): Promise<string | null>
  signOut(): Promise<void>
  /** Sign-up and password recovery. Only the Supabase provider has it. */
  readonly account?: AccountActions
}
