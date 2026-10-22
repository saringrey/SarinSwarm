---
name: test-and-verify
description: Build a practical verification plan, add regression coverage, run relevant test suites, investigate failures, and report evidence accurately. Use before completing code changes or refactors.
---

# Test and Verify

1. Translate requirements into observable acceptance criteria before implementation.
2. Inspect existing tests and reuse project test conventions.
3. Add focused regression tests for the original defect and important edge cases.
4. Choose the right layers: unit, integration, end-to-end, and manual runtime checks.
5. Run targeted tests after each meaningful change, then broader relevant checks.
6. Investigate failures; distinguish pre-existing failures from introduced regressions using evidence.
7. Do not remove assertions, skip tests, or weaken coverage merely to make the suite pass.
8. Never report a command as successful unless it was actually run and its result inspected.
9. Separate build success from runtime correctness, and mocks from real integration tests.
10. Finish with a compact report of commands run, pass/fail outcomes, untested behavior, and blockers.

If a required runtime or permission is unavailable, provide the strongest feasible alternative verification and clearly label it as partial.
