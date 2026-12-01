/**
 * The words a candidate has given and the server has not yet acknowledged. In memory only: never in browser storage, never in a URL.
 *
 * Rules (they are what makes a retry safe):
 *  - one `client_seq` per entry, counted up per question, and the body of an entry is frozen when it is made: a retry sends the same body with the same number
 *    (the server then says "replayed" instead of keeping the words twice);
 *  - strict first in, first out across the whole sitting: the head is the only entry ever on the wire, and nothing behind it is sent before it is settled;
 *  - an entry leaves only when the server acknowledged it (or said, truthfully, that the words were kept outside the answer), never because of a timer;
 *  - an entry that cannot be sent (not accepted, closed without keeping) is `held`: it stays on the page, in order, until the person decides.
 */
import type { InputLayer, WordsBody } from "@/lib/api/exams"

export type EntryStatus = "queued" | "sending" | "retry" | "held"
export type OutEntry = {
  /** A number of this page's own, in the order the words were given, across all questions. */
  order: number
  question: string
  clientSeq: number
  readonly body: Readonly<WordsBody>
  status: EntryStatus
  attempts: number
  /** In words: why it is waiting or held. */
  note: string
}

export class Outbox {
  private list: OutEntry[] = []
  private seqs = new Map<string, number>()
  private order = 0

  /** The next `client_seq` for a question is at least this: after a reload, one more than the words the server already holds. */
  startAt(question: string, firstFree: number): void {
    this.seqs.set(question, Math.max(this.seqs.get(question) ?? 1, firstFree))
  }
  private take(question: string): number {
    const n = this.seqs.get(question) ?? 1
    this.seqs.set(question, n + 1)
    return n
  }
  add(question: string, text: string, o: { asCommand?: boolean; layer?: InputLayer; source?: string } = {}): OutEntry {
    const body: WordsBody = { text, client_seq: 0, ...(o.asCommand ? { as_command: true } : {}), input_layer: o.layer ?? "L1", input_source: o.source ?? "keyboard text" }
    const clientSeq = this.take(question)
    const entry: OutEntry = { order: ++this.order, question, clientSeq, body: Object.freeze({ ...body, client_seq: clientSeq }), status: "queued", attempts: 0, note: "" }
    this.list.push(entry)
    return entry
  }
  /** The entry that may be sent now, or null (empty, or the head is held and everything waits behind it). */
  head(): OutEntry | null {
    const h = this.list[0]
    return h && h.status !== "held" ? h : null
  }
  first(): OutEntry | null { return this.list[0] ?? null }
  all(): readonly OutEntry[] { return this.list }
  forQuestion(question: string): OutEntry[] { return this.list.filter((e) => e.question === question) }
  get size(): number { return this.list.length }
  /** Acknowledged (or kept outside the answer, as the server said): gone from the page. */
  settle(entry: OutEntry): void { this.list = this.list.filter((e) => e !== entry) }
  /** The server says this number was used for other words: the same words get a new number (never an old one reused). */
  renumber(entry: OutEntry): void {
    const clientSeq = this.take(entry.question)
    entry.clientSeq = clientSeq
    ;(entry as { body: Readonly<WordsBody> }).body = Object.freeze({ ...entry.body, client_seq: clientSeq })
  }
  /** After "Send again": held entries go back to queued, in their place. */
  release(entry: OutEntry): void {
    entry.status = "queued"
    entry.note = ""
  }
  /** Only on the person's say: the words they chose to drop (the page shows them first and says that they are then gone). */
  discard(entry: OutEntry): void { this.settle(entry) }
  clear(): void { this.list = []; this.seqs.clear() }
}
