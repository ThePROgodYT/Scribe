# SCRIBE demo: narration script

Total 2:30 (150 s at 1x), 253 words, about 101 words per minute (limit 150). The same text is in the timeline data
as `narration` (`frontend/lib/demo/timeline.ts`, table `stepRows`), and the presentation shows it as captions. A test
(`tests/demo-timeline.test.ts`) fails if a step goes above 150 words per minute or the steps stop adding up to 150 s.

Every sentence below describes something the demo really does. Nothing is claimed that is not implemented: the compiler
is rule-based (no AI), voice input is a labelled simulation, the Tamil text is a predefined sample that needs review by a
Tamil physics teacher, and the knowledge records are seeded.

| # | Start | Duration | Step | Words | Words per minute | Narration |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 0:00 | 10 s | Introduction | 16 | 96 | Students understand ideas, but expressing them academically takes many different tools. SCRIBE starts from one explanation. |
| 2 | 0:10 | 14 s | Natural-language input | 25 | 107 | SCRIBE is a voice-first academic knowledge compiler. Here, a student explains Newton's second law in plain words. The voice input shown is a labelled simulation. |
| 3 | 0:24 | 16 s | Knowledge Compiler | 31 | 116 | The Knowledge Compiler finds the concepts, relationships and units, and parses the equation: force equals mass times acceleration. Background knowledge is marked as background, never passed off as the student's words. |
| 4 | 0:40 | 14 s | Representations | 25 | 107 | The same explanation becomes a written answer, an equation, a graph and a diagram. Select any of them to see the sentence it came from. |
| 5 | 0:54 | 14 s | Cross-representation consistency | 27 | 116 | The consistency engine checks them against each other. We planted a graph with changing mass. SCRIBE flags the contradiction, and the student decides how to fix it. |
| 6 | 1:08 | 12 s | Semantic Lock | 20 | 100 | Semantic Lock preserves the student's meaning. Formatting can be accepted. A rewording that changes the claim is held for approval. |
| 7 | 1:20 | 12 s | Ambiguity interruption | 20 | 100 | When words have two meanings, SCRIBE asks instead of guessing. The two readings give different answers, so the student picks. |
| 8 | 1:32 | 14 s | Speak-to-Edit | 23 | 99 | Speak-to-Edit changes one object at a time. This typed command rewrites only the equation, and the other objects stay exactly as they were. |
| 9 | 1:46 | 8 s | Multilingual output | 14 | 105 | Students can explain in Tamil. This sample is predefined, and awaits a teacher's review. |
| 10 | 1:54 | 14 s | Eyes-free workspace | 21 | 90 | Blind students get the same content: keyboard navigation, the equation in words, a described graph, and editing with the screen hidden. |
| 11 | 2:08 | 8 s | Knowledge graph | 15 | 112 | A knowledge graph links concepts, and separates what was met from what sample records demonstrate. |
| 12 | 2:16 | 14 s | Final workspace | 16 | 69 | The result is one connected answer, ready to export. SCRIBE. Think it. Explain it. SCRIBE it. |

## What is on screen while each line is spoken

| Time | On screen (every item is a real control operated through the reducer) |
| --- | --- |
| 0:00 | Introduction, centred and enlarged: the first line appears at 0:00.6, the second line at 0:03.6, then the six view chips at 0:06.6 (timeline events, not animation). |
| 0:10 | The sample text is typed into the box, "Voice input simulation" is pressed (0:15), Compile is pressed (0:21.5). |
| 0:24 | The six stages (Understanding the explanation; Identifying physics concepts; Extracting relationships; Structuring equations; Preparing academic output; Checking representations) appear at 0:24.8, 0:26.6, 0:28.4, 0:30.2, 0:32, 0:33.8, "paced for viewing", each with its own real result. The law is selected (0:35.2) and its source words are marked; then the glossary line "acceleration is the rate of change of velocity" (0:37.4) is shown as background, not as read from the text. |
| 0:40 | Tabs: Explanation, Equation (source marked), Graph (mass slider moved to 3 kg at 0:46), Diagram, Concepts, Validation. |
| 0:54 | The planted inconsistency message is highlighted, clicked (0:58) and the graph takes focus. "Constant mass" is chosen (1:02.5) and the check re-runs and passes. |
| 1:08 | Original, Structured, Compare views; one change inspected; "Accept formatting" (1:13.6); the reworded sentence "Acceleration is proportional to force." is checked (1:16.8) and held as T3. |
| 1:20 | "Read these words": the real parser shows both readings and why it asked (x = 3 gives 12.5 and 7.3333). Reading 2 is picked (1:25.5), then reading 1 (1:28.2). |
| 1:32 | The command "Change the equation to show acceleration as force divided by mass." is typed (not spoken) and run (1:37.6). The proof table shows only the equation changed. Undo (1:41.3), redo (1:43.3). |
| 1:46 | The language switch goes to Tamil (1:47.4) and back to English (1:51.4). The "needs review" label is visible throughout. |
| 1:54 | Equation selected and read at brief then detailed level (1:54.8 to 1:57.6), graph described (1:59.4), screen curtain on (2:01.1), "where am I" (2:02), then the equation is edited by the typed command "Change the equation to show force as mass times acceleration." (2:03.3), checked by the real equivalence and unit checkers and announced, all with the curtain on. The curtain stays on 2.7 s after the result, goes off at 2:06, and the changed equation is shown (2:06.3). No sound is played. |
| 2:08 | Acceleration is selected (2:09.2), then Rate of change (2:12.2): encountered and demonstrated are different shapes and words; the records are labelled "Seeded demonstration records". |
| 2:16 | Final workspace; Markdown, HTML and LaTeX are prepared (2:18.6, 2:21.6, 2:24.4) from the live state; Word and PDF are shown as needing the export service. From 2:26 (last 4 s): clean end card filling the frame, SCRIBE, "Think it. Explain it. SCRIBE it.", "Start creating". The end card is also reachable in the interactive demo ("Show the end card"). |

## Reading it as a voice-over

The full text, in order, for a recording of the voice (at 101 words per minute there is room to breathe):

### 0:00 to 0:10   Step 1: Introduction

> Students understand ideas, but expressing them academically takes many different tools. SCRIBE starts from one explanation.

### 0:10 to 0:24   Step 2: Natural-language input

> SCRIBE is a voice-first academic knowledge compiler. Here, a student explains Newton's second law in plain words. The voice input shown is a labelled simulation.

### 0:24 to 0:40   Step 3: Knowledge Compiler

> The Knowledge Compiler finds the concepts, relationships and units, and parses the equation: force equals mass times acceleration. Background knowledge is marked as background, never passed off as the student's words.

### 0:40 to 0:54   Step 4: Representations

> The same explanation becomes a written answer, an equation, a graph and a diagram. Select any of them to see the sentence it came from.

### 0:54 to 1:08   Step 5: Cross-representation consistency

> The consistency engine checks them against each other. We planted a graph with changing mass. SCRIBE flags the contradiction, and the student decides how to fix it.

### 1:08 to 1:20   Step 6: Semantic Lock

> Semantic Lock preserves the student's meaning. Formatting can be accepted. A rewording that changes the claim is held for approval.

### 1:20 to 1:32   Step 7: Ambiguity interruption

> When words have two meanings, SCRIBE asks instead of guessing. The two readings give different answers, so the student picks.

### 1:32 to 1:46   Step 8: Speak-to-Edit

> Speak-to-Edit changes one object at a time. This typed command rewrites only the equation, and the other objects stay exactly as they were.

### 1:46 to 1:54   Step 9: Multilingual output

> Students can explain in Tamil. This sample is predefined, and awaits a teacher's review.

### 1:54 to 2:08   Step 10: Eyes-free workspace

> Blind students get the same content: keyboard navigation, the equation in words, a described graph, and editing with the screen hidden.

### 2:08 to 2:16   Step 11: Knowledge graph

> A knowledge graph links concepts, and separates what was met from what sample records demonstrate.

### 2:16 to 2:30   Step 12: Final workspace

> The result is one connected answer, ready to export. SCRIBE. Think it. Explain it. SCRIBE it.

## If you change a narration line

Edit `stepRows` in `frontend/lib/demo/timeline.ts`, then run `pnpm test`. The step durations are also there. Keep
each step at or under 2.5 words per second of its duration.
