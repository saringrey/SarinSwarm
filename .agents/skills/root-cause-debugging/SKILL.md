---
name: root-cause-debugging
description: Reproduce and diagnose software defects using evidence, trace the real execution path, implement focused fixes, and verify with regression tests. Use for bugs, crashes, incorrect behavior, race conditions, and unexplained failures.
---

# Root-Cause Debugging

1. Read repository instructions and inspect the relevant implementation before editing.
2. Reproduce the failure when possible. Capture the exact steps, expected behavior, actual behavior, and environment.
3. Trace the real call path across UI, state, services, native APIs, and event dispatch. Identify the responsible files and functions.
4. Separate observations, hypotheses, and confirmed causes. Test competing hypotheses instead of guessing.
5. Implement the smallest reliable fix. Do not mask defects with arbitrary offsets, delays, retries, or swallowed errors.
6. Add a targeted regression test. Include boundary cases and failure handling.
7. Run the narrowest relevant tests, then broader checks when practical.
8. Report root cause, changed files, tests actually run, results, and remaining uncertainty.

Rules:
- Never claim reproduction or verification that did not occur.
- If the environment prevents runtime verification, say exactly what could and could not be established.
- Do not delete or weaken tests merely to obtain a passing suite.
