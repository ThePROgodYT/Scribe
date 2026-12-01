/**
 * What the service said when the account was closed, held in this tab's memory only (a module variable: not storage, not a URL) for the one page that
 * follows. If the page is opened some other way, it says the same things from the contract (backend/README.md, "Closing an account").
 */
import type { Closed } from "@/lib/api/practice"

let last: Closed | null = null
export const rememberClosure = (c: Closed) => { last = c }
export const takeClosure = (): Closed | null => last
export const forgetClosure = () => { last = null }

/** The same, from the contract, for when the service's own words are not at hand. */
export const KEPT_WORDS = ["The id of your account and the times it was made and closed, so that the account cannot be opened again by a token that is still valid."]
export const SIGN_IN_WORDS = "Your sign-in itself belongs to the sign-in service and was not deleted by this. Signing in again opens nothing here."
