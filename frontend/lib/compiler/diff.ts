/** A readable difference between two texts, by words. Pieces are { text, kind } where kind says whether the words are kept, removed or added. */
export type Piece = { text: string; kind: "same" | "removed" | "added" }
const MAX = 400

export function diffWords(before: string, after: string): Piece[] | null {
  const a = before.split(/(\s+)/).filter((t) => t !== "")
  const b = after.split(/(\s+)/).filter((t) => t !== "")
  if (a.length > MAX || b.length > MAX) return null // too long to compare here: both texts are shown whole
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out: Piece[] = []
  const push = (text: string, kind: Piece["kind"]) => {
    const last = out.at(-1)
    if (last && last.kind === kind) last.text += text
    else out.push({ text, kind })
  }
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { push(a[i], "same"); i++; j++ }
    else if (dp[i + 1][j] >= dp[i][j + 1]) push(a[i++], "removed")
    else push(b[j++], "added")
  }
  while (i < a.length) push(a[i++], "removed")
  while (j < b.length) push(b[j++], "added")
  return out
}
