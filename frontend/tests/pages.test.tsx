import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404")
  },
  useRouter: () => ({ push() {}, replace() {} }),
  usePathname: () => "/app/knowledge",
}))
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
vi.mock("@/components/scribe/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }))
vi.mock("@/components/scribe/create-workspace", () => ({ CreateWorkspace: ({ initialDocumentId }: { initialDocumentId: string }) => <p>workspace for {initialDocumentId}</p> }))
vi.mock("@xyflow/react", () => ({
  ReactFlow: ({ nodes, onNodeClick }: { nodes: { id: string; data: { label: string } }[]; onNodeClick: (e: unknown, n: unknown) => void }) => (
    <ul>{nodes.map((n) => <li key={n.id}><button onClick={() => onNodeClick({}, n)}>{`node ${n.data.label}`}</button></li>)}</ul>
  ),
  Background: () => null, Controls: () => null, MiniMap: () => null,
}))

import { KnowledgeGraph, conceptIdForLabel } from "@/components/scribe/knowledge-graph"
import DocumentPage from "@/app/app/document/[id]/page"
import { documents } from "@/lib/mock-data"

describe("knowledge graph", () => {
  it("opens Rate of change from the related-concept button without crashing", () => {
    render(<KnowledgeGraph />)
    fireEvent.click(screen.getByRole("button", { name: "Rate of change" }))
    expect(screen.getByRole("heading", { name: "Rate of change", level: 3 })).toBeTruthy()
    expect(screen.getByText(/comparison of change in one quantity/i)).toBeTruthy()
  })
  it("can follow every related concept of every concept", () => {
    render(<KnowledgeGraph />)
    const seen = new Set<string>()
    const queue = ["velocity"]
    while (queue.length) {
      const id = queue.pop()!
      if (seen.has(id)) continue
      seen.add(id)
      fireEvent.click(screen.getByRole("button", { name: new RegExp(`^node ${(id === "rate" ? "Rate of change" : id)}`, "i") }))
      const heading = screen.getByRole("heading", { level: 3 })
      expect(heading.textContent).toBeTruthy()
      for (const b of document.querySelectorAll("aside button")) {
        const target = conceptIdForLabel(b.textContent ?? "")
        if (target) queue.push(target)
      }
    }
    expect(seen.size).toBe(6)
  })
  it("maps labels to ids and knows an unknown label", () => {
    expect(conceptIdForLabel("Rate of change")).toBe("rate")
    expect(conceptIdForLabel("Projectile motion")).toBe("projectile")
    expect(conceptIdForLabel("Quantum tunnelling")).toBeNull()
  })
})

describe("document/[id]", () => {
  const open = (id: string) => DocumentPage({ params: Promise.resolve({ id }) })

  it("shows not found for an unknown id, never the first sample", async () => {
    await expect(open("no-such-document")).rejects.toThrow(/404/)
    await expect(open("")).rejects.toThrow(/404/)
    await expect(open("__proto__")).rejects.toThrow(/404/)
  })
  it("opens a known sample, labelled as a sample", async () => {
    const known = documents[1] ?? documents[0]
    render(await open(known.id))
    expect(screen.getByText(/local sample/i)).toBeTruthy()
    expect(screen.getByRole("heading", { name: known.title })).toBeTruthy()
  })
})

describe("analytics and build settings", () => {
  const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), "utf8")
  it("does not load analytics", () => {
    expect(read("app/layout.tsx")).not.toMatch(/import.*analytics/i)
    expect(JSON.parse(read("package.json")).dependencies).not.toHaveProperty("@vercel/analytics")
  })
  it("no longer ignores type errors at build", () => {
    expect(read("next.config.mjs")).not.toMatch(/ignoreBuildErrors/)
  })
  it("pins the Supabase client exactly", () => {
    expect(JSON.parse(read("package.json")).dependencies["@supabase/auth-js"]).toMatch(/^\d+\.\d+\.\d+$/)
  })
})
