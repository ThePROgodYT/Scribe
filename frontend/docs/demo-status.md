# SCRIBE demo: what is real, what is simulated, what is predefined

Routes: `/demo` (choice, then the 12-step interactive demo) and `/demo/presentation` (the 2:30 presentation).
No account, no network at run time, no backend. State lives in memory and in sessionStorage under `scribe-demo-v1:*`
only. It never calls the API and never touches localStorage, cookies, the session or the app's documents.

Words used below:

- **Implemented**: real code, run on the visitor's text or state, in this page.
- **Rule-based**: implemented, but by a small fixed set of rules for this one subject. No AI.
- **Simulated**: stands in for something the demo does not do. Labelled where it appears.
- **Predefined**: fixed content, not computed. Labelled where it appears.

| Capability | Status | How it works, and the honest limit |
| --- | --- | --- |
| Maths core (parser, ambiguity, LaTeX, speech, equivalence, units, part edits) | Implemented | `web/src/core` bundled for the browser by `scripts/build-scribe-core.mjs` (rolldown) into `lib/scribe-core/core.generated.js` with a header and source hash. `tests/scribe-core.test.ts` fails when it is stale. The core was not changed or forked. |
| Reading the student's paragraph | Rule-based | `lib/demo/extractor.ts`. The input is the visitor's text. Sentences no rule matches are kept and marked "not read"; nothing is substituted. If F = ma is not stated, there is no equation anywhere. Covers Newton's second law only. |
| Equation F = ma | Implemented | The matched words ("f is equal to m multiplied by a") go through the real parser. The symbols are shown as F, m, a (the core's lexicon is case-insensitive; the demo renames f to F after parsing). |
| Units, N = kg·m/s² | Implemented | The core's dimension checker, with units taken from the visitor's sentence 3. Not checked, and says so, when the text states no units. |
| Concepts, relationships | Rule-based | Found by rules with source spans. "Acceleration is proportional to force at constant mass" is derived from the equation plus the constant-mass sentence and is labelled derived. |
| "Acceleration is the rate of change of velocity" | Predefined | Demo glossary, labelled background. It is not in the student's words and is not extracted. |
| Six compiler stages | Implemented, paced | Understanding the explanation; Identifying physics concepts; Extracting relationships; Structuring equations; Preparing academic output; Checking representations. Each stage result comes from a real function, all computed at once. Showing them one by one is paced for viewing (550 ms each; immediate with reduced motion). |
| Explanation, equation (KaTeX and MathML), graph, diagram, concepts, validation | Implemented | The graph is acceleration against force from the current equation, using the core's evaluator. Diagram is drawn SVG with a written description. |
| Selecting shows the source words | Implemented | Spans in the visitor's text are marked (bold and underlined, not colour alone). Derived and glossary items say they are not in the text. |
| Validation statuses | Implemented | "Checked, passed", "Checked, problem found", "Not checked", "Demonstration data", "Note": icon and words. Only checks that ran may say passed. |
| Consistency check | Implemented, planted input | Deterministic comparison of the constant-mass sentence with the masses the graph really uses. The changing-mass graph is **planted on purpose** and labelled so. Clicking the message moves focus to the graph; choosing constant mass re-runs the check. |
| Semantic Lock | Implemented, rule-based claims | Real list of transformations with classes T0 to T4 in plain words. Wording changes are compared by the claims the rules read (assumption, relationship, unit). "Increases" to "is proportional to" is held as T3 when the lock is on. Toggle, compare, inspect, accept formatting (T0 to T2 only), restore, approve, reject all work. The comparison only understands the claims the demo rules know; any other rewording of a sentence with no known claims is held, not guessed. |
| Ambiguity interruption | Implemented | The real parser finds both readings of "open bracket x plus two close bracket squared divided by x minus one" and the real materiality test says they differ. The numeric example (x = 3: 12.5 and 7.3333) is computed. Visitor can edit the words. |
| Speak-to-Edit | Implemented, fixed patterns | "Change the equation to show acceleration as force divided by mass." is checked by the core's equivalence checker on the isolated form (and units). Part edits use the core's `applyPartEdit` ("Change the denominator to m plus one" is applied and then flagged by the unit checker). Unknown commands are refused in words. Undo and redo. Commands are typed. Speaking a command is not built (no speech recognition of commands), and the UI says "Type a command" and "Your command". |
| Proof that only one object changed | Implemented | Version and 64-bit content fingerprint (cyrb53, not cryptographic) per object, before and after. The validation report is regenerated and is not an authored object. A part edit that changes the meaning also changes the derived graph, and the table says so. |
| Voice input, step 2 | Simulated | "Voice input simulation" types the fixed sample text and says so. |
| Microphone | Implemented where available | Browser speech recognition, only after a click and an explicit notice that audio may leave the device. Not available in every browser. Not used by the presentation. Not tested here with real audio. |
| Tamil explanation | Predefined | "Predefined sample translation, not machine translated live; needs review by a Tamil physics teacher." No reviewer has seen it. Marked `lang="ta"`. English output beside it is made live. |
| Tamil spoken equation | Implemented | "f சமம் m பெருக்கல் a" is read by the core's Tamil lexicon as F = ma, live. |
| Eyes-free workspace | Implemented | Keyboard object navigation (listbox), live-region announcements and a visible transcript, "where am I", review, graph description, three speech levels from the AST, select and edit the equation by command. |
| Speech aloud | Implemented where available | `speechSynthesis` with a rate control and stop, only on request. The same text is always shown. Without speech synthesis the page says the speech is shown as text. No autoplay sound anywhere. |
| Screen curtain | Implemented | Unmounts the visuals; transcript and commands stay. In the presentation the equation is edited by a typed command while the curtain is on. |
| Knowledge graph | Implemented view, Predefined evidence | The four physics concepts are "encountered" when they are in the text. "Demonstrated" exists only for Differentiation and Rate of change from **seeded demonstration records**, labelled. Encountered and demonstrated differ by shape and by words. A list view is the alternative. |
| Exports | Implemented | Markdown, HTML (with MathML) and LaTeX are generated offline from the live state and downloaded. Word and PDF are shown disabled: "needs the export service, which is not used in this demo". |
| Presentation timeline | Implemented | `lib/demo/timeline.ts`: data (duration, caption, narration and scripted actions per step), sum exactly 150 s. Scripted actions are built by the same action creators as the visitor's controls and go through the same reducer. |
| Frame-exact capture | Implemented | `?capture=1` gives `window.__scribeDemo = { ready, seek(ms), duration, steps }`. The state at time t is a pure fold of the timeline; no wall time in capture mode. |
| End card | Implemented | A real state (`endCard`) of step 12, reachable by "Show the end card" in the interactive demo; the last 4 s of the presentation. |
| Presentation text size | Implemented | Per-step content zoom (`STEP_ZOOM`), measured so each step fills the stage without overflow; small text raised to 14 px or more on the stage. Dense steps (3, 6, 9, 10) stay at zoom 1: text there is about 17 px at 1920x1080, not 18. |
| Refresh survival, reset | Implemented | Versioned state in sessionStorage (`scribe-demo-v1:interactive` and `:presentation`); "Restart demo" resets in-memory and stored state. |
| Dark mode | Implemented | Follows the system (or `?theme=` in the presentation); nothing is stored. |
| MP4 | Rendered 30 Nov 2026 | `docs/demo-video/SCRIBE-demo.mp4`: 1920x1080, 30 fps, 2:30, captured from this page in headless Chrome (1500 seeks, 178 distinct screens) with short cross-fades added between screens, and a synthetic Microsoft voice (Zira, US English) reading the narration. The app itself makes no sound. |

## Tests

`tests/scribe-core.test.ts` (stale bundle), `tests/demo-logic.test.ts` (extractor, units, equivalence, consistency, real
ambiguity, lock, edit isolation and undo, speech levels, exports, persistence shape), `tests/demo-timeline.test.ts`
(150 s, narration pace, every action applies, seek equals playing, backwards, idempotent, reset),
`tests/demo-ui.test.tsx` (12 steps in any order, focus, labels on every control, keyboard, no fetch, only the demo
sessionStorage key, no localStorage, refresh restore, reset, capture API, presentation keyboard).

## Known weaknesses

- Only Newton's second law, in English, is read. Other text is kept and marked unread.
- The graph's x range is fixed (0 to 20 N) and its equation must be solvable for acceleration by the simple isolation
  the demo implements (products and quotients). Other equation shapes give "no graph", in words.
- The presentation is laid out on a 1600 x 900 stage; some descriptive text is hidden there (and shown in the
  interactive demo) so every step fits without scrolling.
- Layout shift: the stage never moves, but content inside it changes at each scripted action, so the browser's
  layout-shift score is not zero.
- Not tested with a real screen reader, a real microphone, or real Tamil review.
