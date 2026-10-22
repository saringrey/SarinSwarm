---
name: observability-and-recovery
description: Add actionable structured diagnostics, event timelines, real execution-state reporting, failure detection, and safe recovery for asynchronous applications and agent workflows.
---

# Observability and Recovery

1. Identify the operational questions developers and users need to answer: what happened, where, to which task/resource, and why.
2. Use structured events with timestamps, correlation IDs, task/agent IDs, target resource IDs, severity, and outcome when available.
3. Record state transitions, routing decisions, durations, retries, cancellations, and errors without logging secrets or unnecessary application content.
4. Distinguish measured values from estimates and unavailable values. Never fabricate telemetry or display unavailable data as zero.
5. Make errors actionable: explain the failed operation, likely cause when supported, and safe next steps.
6. Handle timeouts, cancellation, stale resources, crashes, and partial failure explicitly.
7. Use bounded retries and backoff only when appropriate. Prevent duplicate non-idempotent actions.
8. Preserve enough context to diagnose failures and resume safely where persistence supports it.
9. Keep logging bounded and avoid blocking the UI or hot paths.
10. Add tests for important state transitions and recovery paths.

Do not claim recovery succeeded until the underlying operation or state has actually been checked.
