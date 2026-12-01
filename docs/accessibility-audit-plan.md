# Accessibility audit plan (WCAG 2.2 AA), for a human audit

Written 2026-12-01. **Nothing in this plan has been done.** SCRIBE has never been used with a screen reader, a switch device, a phone, or by a blind,
low-vision or motor-impaired person (`docs/status.md`, section 2). The blueprint (section 9) names WCAG 2.2 AA as the target, and says the release gate
is "task completion by blind, low-vision and motor-impaired student testers"; it also names India's IS 17802 and the RPwD Act's ICT provisions, and says
"counsel should confirm the exact clauses". This plan does not interpret those laws.

This is a plan for people to follow. It is not a claim that the site passes. Where it says "not verified", nobody checked.

---

## 1. What this audit is for

1. Find barriers before real students meet them.
2. Produce the evidence the blueprint's release gate asks for: blind, low-vision and motor-impaired testers finishing real tasks.
3. Make the claims of the site true. The pages use words such as "keyboard path", "live region" and "where am I". The audit checks those words against a
   screen reader's actual speech.

Who does it:

| Role | Needed |
| --- | --- |
| Lead auditor | Someone who uses a screen reader daily, preferably blind. The blueprint prefers a screen-reader user as accessibility lead |
| Testers | At least: 2 blind screen-reader users (one on Windows with NVDA, one on a phone), 1 low-vision user (zoom or magnifier), 1 keyboard-only or switch user. Pay them for their time (blueprint). Recruited through NGO partners (blueprint names several; not verified that any agreed) |
| Developer on hand | To watch, not to help. The developer does not talk during a task |
| Note-taker | Fills the recording sheet (section 7) |

Order: first an expert pass by the lead auditor on every page (sections 4 and 5, about the checklist), fix blockers, then the user sessions
(section 6). Do not use real students' data. Use a test account and the seeded example words.

---

## 2. The set-up

| Item | Choice |
| --- | --- |
| A test site | A deployment with the real API against a **test** Supabase project and a real HTTPS address, so that sign-in, speech and microphone permissions behave as they will in life (some browser features, such as the microphone and speech recognition, need HTTPS or localhost). Not verified which features need what |
| Accounts | Two test accounts made by you in the Supabase dashboard (the site has no sign-up page), one of them granted as examiner if the exam pages exist by then (they do not at the time of writing) |
| Seeded words | The five example texts in `backend/compiler/golden.json` (the site's own "Example" buttons use them) and a Tamil physics sentence |
| Screen readers and browsers | See the table below. Use the readers' default settings first; then the tester's own settings |
| Devices | A Windows laptop; a Mac; an iPhone; an Android phone. A real keyboard. If possible a switch interface (not verified that one is available) |
| Settings to test | Light and dark theme; system "reduce motion" on; browser zoom 200% and 400%; text-only zoom; high-contrast mode (Windows) |
| Recording | Screen and audio of the screen reader, with the tester's consent, kept only for this audit and deleted after. Never record a real student |

Screen reader and browser pairs (check the readers' own pages for current versions; "screen readers are all supported" in the blueprint is a goal, not a fact):

| Reader | Platform | Browser | Notes |
| --- | --- | --- | --- |
| NVDA | Windows | Firefox and Chrome | The blueprint says MathCAT is built into NVDA since 2026.1 (not verified). Math: test reading of the KaTeX MathML |
| JAWS | Windows | Chrome | Optional; paid software |
| VoiceOver | macOS | Safari | |
| VoiceOver | iOS | Safari | Touch gestures |
| TalkBack | Android | Chrome | Touch gestures |

---

## 3. Which criteria the automated checks cover, and which they cannot

**Honest position today.** The repository has **no automated accessibility scanner**: no axe-core, no Lighthouse step, no pa11y (searched the
`package.json` files and the tests). The blueprint says "every release runs automated axe-core checks": that is a plan, not a fact.

What the existing tests do cover (they use a fake browser, jsdom, so they see the page's structure, not how it looks or sounds):

| What is checked by the repo's tests | Where |
| --- | --- |
| Every control in the guided demo has a name | `frontend/tests/demo-ui.test.tsx` ("labels on every control") |
| Keyboard operation of the demo and the presentation | `demo-ui.test.tsx` |
| The command palette's roles (combobox, listbox, option) and the selected option reference | `frontend/tests/palette.test.tsx`; `frontend/docs/documents-frontend.md` |
| Live-region announcements on compile, export wait, rate-limit end | page tests (`compiler-page.test.tsx`, `export.test.tsx`, `rate-limit.test.tsx`) |
| Verdicts as word plus icon (never colour alone) in markup | `compiler-page.test.tsx` (not a look at colour) |
| Focus moves to an object from a "where" link | `compiler-page.test.tsx` |
| Reduced motion (the demo's pacing) | `demo-timeline.test.ts` |
| Unsaved-words guard, dialogs named | `documents-page.test.tsx`, `settings.test.tsx` |

What an automated scanner (once added) could cover, and what none can:

| Criterion | By a scanner (axe or similar; not installed) | By the repo's jsdom tests | Needs a human |
| --- | --- | --- | --- |
| 1.1.1 Non-text content (text alternatives) | Partly: images with no `alt`, icons with no name | Partly | Whether a description is *useful* (diagrams, graphs, the free-body diagram's structural text) |
| 1.2.x Time-based media (the demo video, if embedded) | No | No | Captions, audio description. The video has `SCRIBE-demo.srt`. Not verified that the site embeds it |
| 1.3.1 Info and relationships | Partly (landmarks, labels, tables, lists) | Partly | Reading order; whether headings make sense |
| 1.3.2 Meaningful sequence | No | No | Yes |
| 1.3.3 Sensory characteristics | No | No | Yes |
| 1.3.4 Orientation | No | No | Yes (phone turned) |
| 1.3.5 Identify input purpose | Partly (`autocomplete` on sign-in) | No | Yes |
| 1.4.1 Use of colour | No | Markup only | Yes (verdict states, graph states, selected, errors) |
| 1.4.2 Audio control | No | Partly | Yes (nothing autoplays: the demo says so) |
| 1.4.3 Contrast (text) | **Yes, mostly** (on rendered colours) | No | Spot-check in dark theme, on gradients, on focus rings |
| 1.4.4 Resize text 200% | No | No | Yes |
| 1.4.5 Images of text | Partly | No | Yes |
| 1.4.10 Reflow (400%) | No | No | Yes (and the graph map, equations, code blocks, tables) |
| 1.4.11 Non-text contrast | Partly | No | Yes (focus rings, icons, graph nodes, the verdict marks) |
| 1.4.12 Text spacing | No | No | Yes (apply a spacing bookmarklet; look for clipping) |
| 1.4.13 Content on hover or focus | No | No | Yes (tooltips, popovers) |
| 2.1.1 Keyboard | Partly (focusable) | Partly | **Yes**: every action, every page |
| 2.1.2 No keyboard trap | No | Partly (dialogs) | Yes |
| 2.1.4 Character key shortcuts | No | No | Yes (the site has Alt+Up/Down, Ctrl/Cmd+K, Alt+Enter in the older app) |
| 2.2.1 Timing adjustable | No | No | Yes (session expiry; exam clock is an essential limit; rate-limit waits) |
| 2.2.2 Pause, stop, hide | No | No | Yes (the presentation, progress spinners, animations) |
| 2.3.1 Three flashes | No | No | Yes (the demo, any animation) |
| 2.4.1 Bypass blocks | Partly (skip link present?) | No | Yes. Whether a "skip to main content" exists on each page: not verified |
| 2.4.2 Page titled | Yes | Partly | Yes (are titles unique and useful in a single-page app: after a route change?) |
| 2.4.3 Focus order | No | No | **Yes** |
| 2.4.4 Link purpose | Partly | No | Yes |
| 2.4.5 Multiple ways | No | No | Yes (palette, nav, library search) |
| 2.4.6 Headings and labels | No | No | Yes |
| 2.4.7 Focus visible | Partly | No | **Yes**, in both themes and at 400% |
| **2.4.11 Focus not obscured (minimum)** (new in 2.2) | No | No | Yes (sticky header, dialogs, the app shell at 400%) |
| 2.5.1 Pointer gestures | No | No | Yes (map pan and zoom) |
| 2.5.2 Pointer cancellation | No | No | Yes |
| 2.5.3 Label in name | Partly | Partly | Yes (voice control: say the visible name) |
| 2.5.4 Motion actuation | No | No | Yes (nothing should need shaking or tilting; not verified) |
| **2.5.7 Dragging movements** (new) | No | No | Yes (the knowledge map moves nodes by dragging; the list is the stated equal alternative) |
| **2.5.8 Target size (minimum 24 px)** (new) | Partly | No | Yes (the blueprint's design goal is 44 px, which is stricter than AA) |
| 3.1.1 Language of page | Yes | No | Yes |
| 3.1.2 Language of parts | Partly | Partly | **Yes** (`lang="ta"` on Tamil text; Tamil read by a screen reader with a Tamil voice, or garbled) |
| 3.2.1 / 3.2.2 On focus, on input | No | No | Yes |
| 3.2.3 Consistent navigation, 3.2.4 Consistent identification | No | No | Yes |
| **3.2.6 Consistent help** (new, level A) | No | No | Yes (where a person finds help: not verified that a help route exists) |
| 3.3.1 Error identification | Partly | Yes (messages) | Yes (is the error announced and findable) |
| 3.3.2 Labels or instructions | Partly | Partly | Yes |
| 3.3.3 Error suggestion | No | Partly | Yes |
| 3.3.4 Error prevention (legal, data) | No | Yes (dialogs) | Yes: close account, delete for good, submit an exam |
| **3.3.7 Redundant entry** (new, level A) | No | No | Yes (is anything typed twice: the closing of an account asks for typed words; the exam asks for a code) |
| **3.3.8 Accessible authentication (minimum)** (new) | No | No | Yes: sign-in must allow paste and password managers, with no puzzle. Not verified |
| 4.1.2 Name, role, value | Partly | Partly | **Yes**: what the screen reader really says |
| 4.1.3 Status messages | No | Partly | **Yes**: are the polite and assertive announcements actually spoken, once, not too often |

Not applicable now: 4.1.1 Parsing (removed in WCAG 2.2). Level AAA items (for example 2.4.12 focus not obscured enhanced, 2.5.5 target size 44 px)
are not part of the goal; the blueprint's own 44 px target is a design rule to be checked separately.

---

## 4. Checklist for every page (the general part)

Do these on **each** page of section 5. Mark pass, fail or not applicable, with the reader and browser used.

1. **Page title** says where I am; changes on a route change (and the reader says so, or focus moves to the page heading).
2. **One main heading (h1)**, headings in order, landmarks (header, nav, main) present once each.
3. **Keyboard**: every action can be done with the keyboard alone, in an order that matches the screen; no trap; Escape closes dialogs and returns focus to where it was.
4. **Focus** is always visible, never hidden behind a header or banner, at 100% and at 400% zoom, in light and dark theme.
5. **Names**: every control has a name that says what it does, matches its visible words, and says its state (pressed, expanded, selected, busy).
6. **Colour**: nothing is told by colour alone (verdicts, states, errors, selection). Contrast 4.5:1 for text, 3:1 for large text, icons and borders; check dark theme.
7. **Zoom**: at 200% text only and 400% page zoom (a 320 px wide window) nothing is cut off, overlapped or needs sideways scrolling, except genuinely
   two-dimensional content (a map, a wide table, a graph), which must have an alternative.
8. **Text spacing**: with letter, word, line and paragraph spacing raised (WCAG 1.4.12 values), nothing is lost.
9. **Motion**: with "reduce motion" on, no animation that moves; nothing flashes; anything that moves for more than 5 seconds can be paused.
10. **Announcements**: when something changes without a page change (saving, compiling, an error, a result), the screen reader speaks it once, in plain
    words, politely; questions that need an answer are announced assertively. Nothing is announced twice or in a flood.
11. **Errors**: the error is in text, says what went wrong and what to do, names the field, is announced, and the person's typed words are still there.
12. **Language**: English text and Tamil text each have the right `lang`; a Tamil sentence is read in Tamil by a reader that has a Tamil voice, and the
    tester says whether it is understandable (not verified that any reader has a Tamil voice by default).
13. **Targets**: pointer targets at least 24 by 24 CSS px (AA) with the 44 px design goal noted; spacing so a switch or tremor does not hit a neighbour.
14. **No time trap**: anything with a time limit (session, rate-limit wait, the exam clock) is announced and, except where essential, can be extended.
15. **Touch**: on a phone, the screen reader's swipe order is the reading order; custom gestures are not needed; portrait and landscape both work.
16. **Mobile reader specifics**: TalkBack and VoiceOver reach every control by swiping; the on-screen keyboard does not hide the field being typed in.

---

## 5. Page by page: tasks, extra checks and pass criteria

A task passes when the tester finishes it, **alone**, in the time limit, and can tell afterward what happened. Limits are suggestions, set by the lead
auditor; the repository gives none except Gate 1 in the blueprint ("a blind tester finishes Demo 1 unaided").

### P1. Landing page `/`

| Task | Pass criteria |
| --- | --- |
| T1.1 Say in your own words what SCRIBE is and what it does not do | The tester can say it from what the screen reader reads, and does not believe it checks facts or is an exam tool |
| T1.2 Find and open the sign-in page; find the demo | Both reached in under 1 minute by keyboard or swipe |
Extra checks: the labels "Experimental", "Not built", "Example" are read next to the thing they describe (the site's truthful pages rely on these words);
decorative images are silent; any hero animation can be paused.

### P2. Sign-in `/sign-in` (and `/account-closed`)

| Task | Pass criteria |
| --- | --- |
| T2.1 Sign in with the test account (the tester's password manager or paste allowed) | Done unaided; a wrong password gives a spoken, specific, calm message; no timeout surprise; SC 3.3.8 holds (paste allowed, no puzzle) |
| T2.2 Reach the app after signing in; sign out | The reader says where the person is after each |
| T2.3 Open `/account-closed` | The page explains in plain words what happened and what to do |
Extra checks: the form's fields have names and `autocomplete`; the development sign-in (if its public variable were set, it must not be) is not shown in the real site.

### P3. Dashboard `/app`

| Task | Pass criteria |
| --- | --- |
| T3.1 Find the most recent document and open it | Reached in under 1 minute |
| T3.2 Find the compiler status and say whether it is available | The state is spoken as words, not colour |
Extra checks: the app shell: navigation landmark, skip link to main content (not verified to exist), the "Sample data" strip is announced where it appears,
the Share and unavailable buttons say they are unavailable and are not just greyed.

### P4. Library `/app/documents`

| Task | Pass criteria |
| --- | --- |
| T4.1 Search for a document by part of its title | Result count is announced; results are a list; keyboard reaches each |
| T4.2 Mark one as a favourite; undo it | The state change is spoken; the optimistic change and rollback (if the call fails) are announced |
| T4.3 Put a document in the bin; restore it; permanently delete one (from the bin) | The dialog names the document, traps and returns focus; the delete cannot be done by accident (SC 3.3.4) |
| T4.4 Load more pages | Newly loaded items are announced; focus is not lost |
Extra checks: filters and sort are labelled; the empty state says what to do.

### P5. Create a document `/app/create` (also `?subject=`, `?example=1`, `?template=`)

| Task | Pass criteria |
| --- | --- |
| T5.1 Create a maths document by typing the example words | Done unaided; the "example, not computed" label is read; typed words are never replaced without asking |
| T5.2 Create a document by voice (microphone) where the browser supports it | The notice about audio leaving the device is read **before** the mic starts; the person can say no; the text lands in the box and is not sent by itself. Where the browser has no speech recognition it says so |
| T5.3 Leave the page with unsaved words | The guard dialog speaks; the words are not lost |
| T5.4 Cause an error (turn off the network) and try again | The words stay in the box; the error is spoken; "Try again" works |
Extra checks: the language and subject selects say which subjects read which language ("each option says whether the chosen subject reads it").

### P6. A document `/app/document/[id]`: the main working page

This page has the most parts and the most risk. Test each part as its own task.

| Task | Pass criteria |
| --- | --- |
| T6.1 Compile the words | While working, "working" is announced once (polite) and the button is disabled and says why; on completion the result is announced with counts; there is no fake progress; the wait of up to 10 s does not leave the person wondering |
| T6.2 Hear each object read: brief, detailed, structural | Speech starts only on a button; the same text is also on screen; Stop works; the rate setting is honoured; with the reader's own speech running, there is no double speech (the reader and the page's `speechSynthesis` speaking at once is a likely problem; not verified) |
| T6.3 Move between objects and questions (Alt+Up and Alt+Down, and the buttons) | Focus follows; "Where am I" says the object, the position and the open questions |
| T6.4 Read a verdict | Word and icon both exist; the screen reader says "Verified" or "Consistent" etc. and the checker's name; a checker that did not run says "not checked" |
| T6.5 Answer an ambiguity question (choose reading 1 or 2) | The question is announced assertively; each reading's LaTeX is available as text and as MathML; the answer is spoken back |
| T6.6 Edit one object by command ("change the denominator to x plus one") | The change is spoken; a refusal reads its reason aloud and the typed text stays in the box; "needs confirmation" is clear; undo works |
| T6.7 Hear a maths equation | KaTeX's MathML is exposed (not hidden); NVDA with MathCAT or the reader's maths mode reads it sensibly; the page's own speech text is an alternative. Record what each reader says for 5 equations |
| T6.8 Understand a diagram and a graph (physics: free-body diagram, graph) | The structural text description is complete and navigable; a data-table view of the graph exists (blueprint 9; not verified that it is built) |
| T6.9 Use the Semantic Lock: see held changes, accept one, reject one, restore the original | Each held change says what it would change in words (before and after); the "simulated polish" label is read |
| T6.10 View the provenance of one object | Spans and source words are readable without a mouse |
| T6.11 Undo, redo, open history, restore a version | Each is announced; the version list is a list with names |
| T6.12 Export as Word and as PDF; cancel one | The panel says what the file contains and leaves out **before** making it (no drawings); progress is spoken every 10 seconds at most; the file downloads with a sensible name; cancel works; refusals (unreadable equation, too slow) are plain |
| T6.13 Hit the rate limit (do many compiles quickly) | The wait is counted down visually and **announced once at the end**; the button comes back; nothing was lost |
| T6.14 Resolve a conflict ("someone else changed it": open the same document in two tabs) | The list of what changed is readable; the person's change is kept; "apply again" is a button, not automatic |
Extra checks: the page's heading structure with many objects (does it become a wall?); focus after every action; a long page at 400% zoom; dark theme.

### P7. Subject pages `/app/subjects/<subject>` and Templates `/app/templates`

| Task | Pass criteria |
| --- | --- |
| T7.1 Find out what SCRIBE can and cannot read for physics | The limits ("blocks on inclines only") are spoken as part of the page, not in a tooltip |
| T7.2 For chemistry: find out that there is no reader | The "no reader for this subject yet" words come early and plainly |
| T7.3 Start from a template; read its questions | The questions are beside the form, readable, and not put in the words automatically |

### P8. Oral defence `/app/oral-defence` and its session

| Task | Pass criteria |
| --- | --- |
| T8.1 Start a session from a compiled document | The "Experimental" label is read with the title; the notice that there is no score is read |
| T8.2 Answer a question by typing, then (where supported) by dictation | The microphone only fills the box; sending is a separate button |
| T8.3 Read the feedback | "Found" and "not found" differ by words and an icon, not colour; the quotation of the student's own words is readable; nothing sounds like a mark or a pass or fail |
| T8.4 Keep an answer as evidence (a choice), then delete the session | Explicit, per answer; the delete says what goes with it |

### P9. Knowledge graph `/app/knowledge`

| Task | Pass criteria |
| --- | --- |
| T9.1 Read the consent notice and say no | The notice is read exactly with its version; "no" has equal weight with "yes"; saying no takes effect at once and is announced |
| T9.2 (Only after the legal review) say yes; add a concept; link two concepts; remove one | Every action is possible from the **list** by keyboard (the map is not required); states are words plus a mark plus a shape |
| T9.3 Use the map with the keyboard and then without dragging | SC 2.5.7: the list is an equal alternative; the map's own keyboard behaviour, if any, is not a trap (React Flow; not verified) |
| T9.4 Delete everything | The dialog says what goes |
Extra checks: pan and zoom controls have non-pointer alternatives; at 400% the map does not hide the list.

### P10. Examination page `/app/exam` (today: examples only)

Today this page shows sample data and a local timer. Audit it **again** when the real exam pages exist. For now check only that the "Sample data"
notice is read and that nothing implies a real exam. When built, add: the timer (SC 2.2.1: an essential limit, but announce time remaining at
sensible intervals and offer a way to read it on demand), the submit confirm (two steps, nothing submits by itself), the loss of connection, the
take-over of a second device, and the one-time code entry (SC 3.3.7, 3.3.8).

### P11. Settings `/app/settings`, "Your data" and closing an account

| Task | Pass criteria |
| --- | --- |
| T11.1 Change theme, languages, speech rate, the Semantic Lock default | Each change is announced; the rate takes effect on the next speech |
| T11.2 Download your data (in parts) | Progress and "next part" are spoken; files get plain names |
| T11.3 Close the account (use a throwaway account) | The tick and the typed words are required; the consequences (final, not undone, sign-in record stays at the sign-in service, exam rows kept) are read **before** the final button; after closing, the person is signed out and told |
Extra checks: no field is cleared when an error appears; the "Saved" state is spoken.

### P12. Command palette (Ctrl or Cmd + K, or the Search button) on every page

| Task | Pass criteria |
| --- | --- |
| T12.1 Open it, find a page and a document by title, and open one | The reader says it is a search box with a list; each arrow press speaks the option; results change are announced; Escape closes and focus returns |
Extra checks: `aria-activedescendant` is set on the first result from the start (the code adds it; confirm in speech); a stale answer is never read.

### P13. The guided demo `/demo` and `/demo/presentation`

| Task | Pass criteria |
| --- | --- |
| T13.1 Go through the 12 steps of `/demo` by keyboard, then by screen reader | Each step has a clear title and the reader says the step number; the "Voice input simulation" is clearly a simulation |
| T13.2 Use the screen curtain and the typed command | The visuals disappear and transcript and commands remain; an equation is edited by a typed command |
| T13.3 Watch the presentation (`/demo/presentation`) | It can be paused; it does not autoplay sound; with reduced motion the pacing changes; text sizes are readable (the README says some steps are about 17 px at 1920x1080) |
Extra checks: SC 2.2.2 (auto-advancing steps), 2.3.1 (nothing flashes), `?capture=1` mode is for the video and not for people.

### P14. The older app (`web/`), only if it is to be used by students

It is a separate app, with its own pages (demos in five subjects, an exam console, offline use). Audit separately; it was not looked at in preparing this plan.

---

## 6. Sessions with blind and low-vision testers

1. **Before:** explain the aim ("we test the software, not you"), what is recorded, that they can stop any time, how they are paid. Get consent
   in a form they can read with their own tools. Use no real student data.
2. **Warm-up:** 5 minutes on the landing page with their own settings, to see their set-up (speech rate, braille display, magnification).
3. **Tasks:** give each task as one sentence, spoken or in text, never naming the control. The developer stays silent. Do not help. If a tester is
   stuck for longer than the limit, mark "assist" and say the smallest hint, then record what the hint was.
4. **Think aloud** is encouraged. Note what the reader says exactly; copy or record the speech.
5. **After each task:** two questions: "What do you think happened?" (checks that the page told them) and "How confident are you, 1 to 5?".
6. **After the session:** open questions: what was hardest, what was missing, what would stop you using this for a real answer.
7. **Order:** counterbalance so that not every tester starts with P6.
8. **Low vision:** the same tasks at 200% and 400% zoom, with and without the browser's high-contrast mode, in dark and light themes.
9. **Keyboard-only and switch:** the same tasks without a pointer; count the key presses for the most common actions (open a document, compile, export) and note any
   that need more than a few.
10. **Do not** ask a tester to "confirm" that the site is accessible. Record what happened.

**Release gate (from the blueprint):** blind, low-vision and motor-impaired testers complete the core tasks (P2, P4, P5, P6 T6.1 to T6.7 and T6.12, P11)
unaided. Suggested rule, for the owner to confirm: every core task is completed unaided by at least two testers of each group, with no blocker open.

---

## 7. Recording sheet

Copy one block per tester per task.

    Audit run date:           Tester id (no name):          Group: blind / low vision / motor / keyboard-only / other
    Device and OS:            Browser and version:          Screen reader and version (or "none"):
    Page / task id:           Start time:                   End time:
    Completed alone?  yes / yes with assist / no            Assist given (exact words):
    Time taken:               Limit:                        Confidence 1-5:
    What the tester said happened:
    What actually happened:                                 Did they match?  yes / no
    What the screen reader said (copy the key lines):
    WCAG criteria involved (tick or write):  1.1.1  1.3.1  1.4.3  1.4.10  2.1.1  2.4.3  2.4.7  2.4.11  2.5.7  2.5.8  3.1.2  3.3.x  4.1.2  4.1.3  other:
    Severity:  Blocker (task impossible) / Major (done with great difficulty or an assist) / Minor (slower or confusing) / Note
    Screenshot or recording file name:
    Suggested fix (optional):                               Found by: tester / auditor
    Ticket id:                                              Retested on:     Result: pass / fail

Summary sheet per page: one row per criterion of section 3, with columns **Pass / Fail / N/A**, reader and browser, and a note.

Severity rules for the gate: any Blocker on a core task stops release. Majors on core tasks need a decision by the owner, written down. Minors and
notes go into the backlog.

---

## 8. What the audit does not cover

- Content correctness (whether a Verified result is right) is a different review.
- The legal clauses of IS 17802 and the RPwD Act: counsel's job.
- Braille output, tactile graphics and graph sonification: the blueprint marks them Proposed or Experimental; nothing of them is in the repository.
- PDFs and Word files that SCRIBE makes: PDF/UA is **not claimed** (`backend/README.md`), a Word file's accessibility was not checked. Open them with a
  reader and note what happens; treat that as a separate report.
- The exam examiner console: nothing to audit until it exists in the new site.

Keep this plan next to `docs/deployment.md`, section 22: "screen reader testing with blind users" is one of the things to do before going live.
