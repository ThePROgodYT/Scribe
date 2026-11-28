## Model routing
- Plan and coordinate in the main session. Delegate implementation to subagents:
  core-architect (Opus) for M1–M5 and any core change; demo-builder (Sonnet) for M6–M9 and UI;
  test-runner (Haiku) after every task; escalation (Fable) only after two failed attempts at the
  same problem.
- Before starting each milestone, tell me in one line which agent you're using and why.
- At these points, STOP and tell me to switch the main session with /model, and to run /clear
  first if the context is long:
  - before planning a new milestone → "Run /model opus"
  - when moving from M5 to M6 → "Run /model sonnet"
  - if a problem fails twice in the main session → "Run /model fable for this fix, then switch back"
- Commit after each milestone so a fresh session can pick up from the repo, CLAUDE.md and
  docs/blueprint.md without the old conversation.
