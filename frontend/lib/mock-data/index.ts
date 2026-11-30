import type { AcademicObject, Concept, ScribeDocument, Subject, Transformation, ValidationFinding, Version } from "@/lib/types"

export const subjects: Subject[] = [
  { id: "mathematics", name: "Mathematics", shortName: "Maths", accent: "#6D70D9", icon: "∑" },
  { id: "physics", name: "Physics", shortName: "Physics", accent: "#4D83CB", icon: "◌" },
  { id: "chemistry", name: "Chemistry", shortName: "Chemistry", accent: "#4B9D88", icon: "⌬" },
  { id: "biology", name: "Biology", shortName: "Biology", accent: "#76A66B", icon: "⌘" },
  { id: "computer-science", name: "Computer Science", shortName: "Computer science", accent: "#6578A8", icon: "</>" },
  { id: "engineering", name: "Engineering", shortName: "Engineering", accent: "#C08856", icon: "⌁" },
  { id: "music", name: "Music", shortName: "Music", accent: "#A16C9A", icon: "♪" },
  { id: "humanities", name: "Languages & Humanities", shortName: "Humanities", accent: "#BD7A64", icon: "Aa" },
  { id: "geography", name: "Geography", shortName: "Geography", accent: "#53958D", icon: "⌖" },
]

export const documents: ScribeDocument[] = [
  { id: "projectile-motion", title: "Projectile Motion", subject: "physics", updatedAt: "Today, 4:18 PM", status: "Ready", favorite: true, excerpt: "How a launched object travels under gravity, with horizontal velocity held constant." },
  { id: "integration-substitution", title: "Integration by Substitution", subject: "mathematics", updatedAt: "Today, 2:42 PM", status: "Ready", favorite: false, excerpt: "A change of variable makes composite functions easier to integrate." },
  { id: "newtons-second-law", title: "Newton’s Second Law", subject: "physics", updatedAt: "Yesterday", status: "Needs review", favorite: false, excerpt: "Connecting net force, mass, and acceleration through a proportional relationship." },
  { id: "binary-search", title: "Binary Search Algorithm", subject: "computer-science", updatedAt: "Nov 26", status: "Ready", favorite: true, excerpt: "A sorted list can be searched by repeatedly halving the remaining interval." },
  { id: "carnatic-tala", title: "Carnatic Tala Structure", subject: "music", updatedAt: "Nov 24", status: "Draft", favorite: false, excerpt: "The structure of Ādi tāḷa as a repeating cycle of eight beats." },
  { id: "cell-membrane", title: "Cell Membrane Transport", subject: "biology", updatedAt: "Nov 22", status: "Ready", favorite: false, excerpt: "How selective permeability maintains the internal conditions of a cell." },
]

export const projectileConcepts: Concept[] = [
  { id: "projectile", name: "Projectile motion", definition: "Motion in two dimensions where gravity is the only acceleration after launch.", relationships: ["Horizontal motion", "Vertical motion"], status: "Demonstrated" },
  { id: "horizontal", name: "Horizontal motion", definition: "With negligible air resistance, horizontal velocity remains constant.", relationships: ["Projectile motion", "Velocity components"], status: "Explained" },
  { id: "vertical", name: "Vertical motion", definition: "Vertical velocity changes uniformly because gravitational acceleration acts downward.", relationships: ["Projectile motion", "Acceleration due to gravity"], status: "Explained" },
  { id: "range", name: "Range", definition: "The horizontal distance travelled before the projectile returns to its launch height.", relationships: ["Horizontal motion", "Time of flight"], status: "Needs review" },
]

export const academicObjects: AcademicObject[] = [
  { id: "explanation", kind: "paragraph", title: "Core explanation", content: "A projectile follows a curved path because its horizontal and vertical motions happen at the same time. Ignoring air resistance, gravity changes only the vertical component of velocity, so horizontal velocity stays constant.", description: "An editable explanation of independent horizontal and vertical motion." },
  { id: "range-equation", kind: "equation", title: "Horizontal range", content: "R = v₀² sin(2θ) / g", description: "The range for launch and landing at the same height." },
  { id: "trajectory", kind: "graph", title: "Trajectory", content: "Parabolic path of a projectile", description: "A plotted path showing horizontal distance against vertical displacement." },
  { id: "assumptions", kind: "paragraph", title: "Model assumptions", content: "Air resistance is negligible. The gravitational field is uniform. Launch and landing occur at the same vertical level.", description: "Conditions that define the sample model." },
]

export const validationFindings: ValidationFinding[] = [
  { id: "v1", status: "consistent", title: "Range equation matches the stated assumptions", detail: "The same-height launch and landing condition is present in the explanation and equation.", objectId: "range-equation" },
  { id: "v2", status: "needs-review", title: "Confirm air resistance is negligible", detail: "The trajectory is parabolic in this demonstration. Make sure this idealisation is appropriate for your example.", objectId: "assumptions" },
  { id: "v3", status: "not-validated", title: "Graph values are illustrative", detail: "This graph is sample data for the interface and has not been scientifically verified.", objectId: "trajectory" },
]

export const transformations: Transformation[] = [
  { id: "t1", type: "Grammar formatting", before: "gravity make the vertical speed change", after: "gravity changes the vertical component of velocity", accepted: true },
  { id: "t2", type: "Structural formatting", before: "horizontal and vertical movement together", after: "Independent horizontal and vertical components", accepted: true },
  { id: "t3", type: "Equation conversion", before: "range is initial speed squared sin twice angle over gravity", after: "R = v₀² sin(2θ) / g", accepted: true },
  { id: "t4", type: "AI suggestion", before: "No note about the landing height", after: "Add a note that the launch and landing heights are equal.", accepted: false },
]

export const versions: Version[] = [
  { id: "ver-4", number: 4, timestamp: "Today, 4:18 PM", description: "Added range equation and model assumptions", changes: ["Added a range equation", "Clarified idealised conditions"] },
  { id: "ver-3", number: 3, timestamp: "Today, 4:02 PM", description: "Accepted structural formatting", changes: ["Grouped motion into horizontal and vertical components"] },
  { id: "ver-2", number: 2, timestamp: "Today, 3:56 PM", description: "Resolved an ambiguous phrase", changes: ["Confirmed the object lands at its launch height"] },
  { id: "ver-1", number: 1, timestamp: "Today, 3:52 PM", description: "Original explanation captured", changes: ["Saved the initial explanation"] },
]

export const oralQuestions = [
  "Why does acceleration increase when force increases, assuming mass remains constant?",
  "How would doubling the launch speed affect the horizontal range in this model?",
  "Which assumption would you revisit for a feather launched outdoors, and why?",
]

export const examQuestions = [
  { id: "q1", prompt: "A ball is launched horizontally from a 20 m platform at 8 m s⁻¹. Describe how you would determine the time taken to reach the ground.", marks: 3 },
  { id: "q2", prompt: "Explain why the horizontal component of velocity remains constant in the ideal projectile model.", marks: 4 },
  { id: "q3", prompt: "Sketch a velocity–time graph for the vertical motion, taking upward as positive.", marks: 3 },
]
