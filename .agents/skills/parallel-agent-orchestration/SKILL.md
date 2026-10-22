---
name: parallel-agent-orchestration
description: Decompose objectives into coordinated agent tasks with dependencies, explicit ownership, safe parallelism, structured handoffs, cancellation, retries, and result aggregation.
---

# Parallel Agent Orchestration

1. Convert the objective into small tasks with observable acceptance criteria.
2. Identify dependencies, shared files, native applications, terminals, credentials, and other exclusive resources.
3. Run independent tasks concurrently; serialize dependent or conflicting operations.
4. Assign every task an owner, status, deadline/timeout policy, and required outputs.
5. Use leases, locks, or equivalent ownership controls for exclusive resources. Do not let agents silently share native input focus or edit the same files concurrently.
6. Give each agent only the context and permissions needed for its task.
7. Require structured handoffs: outcome, evidence, changed resources, tests, errors, and remaining work.
8. Propagate cancellation to underlying work where supported. Use bounded retries and avoid duplicate non-idempotent actions.
9. Detect stalled or failed work and reassign only after preserving history and checking for duplicate execution.
10. Consolidate results, resolve contradictions, and independently verify high-impact changes before declaring success.

Do not fabricate agent status, progress, metrics, or capabilities. Distinguish queued, running, blocked, failed, cancelled, and completed states. If the runtime lacks a capability, report the limitation rather than simulating it.
