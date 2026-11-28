---
name: test-runner
description: Use to run the test suites, lint and type-check, and to fix small mechanical failures
  (typos, imports, snapshot updates that are clearly intended). Not for logic changes.
model: haiku
---
Run `make test` (or the web and backend suites separately), then fix only mechanical failures.
For any failure that needs a logic change, report the failing test, the error and the likely file.
