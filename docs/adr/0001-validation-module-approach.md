# ADR-0001: Validation Module Approach - Merge into Task Graph

## Status
✅ **Accepted** - 2026-10-10

## Context

The codebase currently has validation logic scattered across multiple files:
- `src/main/validation.ts` - General validation (SpawnRequest, sessionId, dimensions)
- `src/main/orchestrator.ts` - Domain-specific validation (RunRequest, RunTask, parsePlan)
- `src/main/native-control.ts` - Input validation (validateNativeInput)
- `src/main/native-apps.ts` - App bundle validation (validAppBundle)

This violates the **locality** principle: related validation logic is not co-located.

During the architecture review, we identified this as Candidate 3 ("Consolidate Validation Seam").

## Decision

**Merge validation into the Task Graph module** as part of the Orchestrator deepening (Candidate 1).

Specifically:
- Move `validation.ts` functions that are relevant to task/graph validation into `orchestrator/task-graph/validator.ts`
- Keep input validation in their respective domain modules (native-control, native-apps)
- Create a shared `orchestrator/validation/` directory for reusable validation utilities

### Structure

```
 orchestrator/
├── task-graph/
│   ├── validator.ts      # Task/Run validation (from validation.ts + orchestrator.ts)
│   ├── parser.ts         # parsePlan logic
│   └── dependency.ts     # Dependency resolution
├── validation/
│   ├── schemas.ts        # Reusable validation builders (string, number, array, record)
│   └── errors.ts         # Structured validation errors
└── coordination/
    └── validator.ts      # Worker/coordination-specific validation
```

### Rationale

1. **Domain Alignment**: Task validation is inherently part of defining the Task Graph domain. The validation rules for `RunTask`, `RunRequest`, and task dependencies are domain-specific and belong with the Task Graph module.

2. **Leverage**: The Task Graph module will be the highest-leverage module after deepening. Having validation co-located means changes to task structure automatically include validation changes.

3. **Seam Creation**: By merging validation into the Task Graph module, we create a **real seam**: the Task Graph module becomes **one adapter** (the validation logic), and callers become **two adapters**. This satisfies the "one adapter = hypothetical, two = real" rule.

4. **Avoids Over-Abstraction**: A separate Validation module (Candidate 3's original proposal) would create an indirection that might not pay off. Validation logic is domain-specific enough that splitting it would reduce locality.

## Consequences

### Positive
- Single location for task/graph validation logic
- Validation changes alongside domain changes
- Clear ownership of validation rules

### Negative
- native-control.ts and native-apps.ts keep their own validation (but this is appropriate - they're separate domains)
- Some functions in validation.ts (like `record()`, `text()`) may need duplication or a shared utilities module

## Alternatives Considered

### Alternative 1: Separate Validation Module (Candidate 3)
Create a standalone `src/main/validation/` module that all other modules import from.

**Rejected because:** 
- Creates indirection without clear benefit
- Validation logic is domain-specific, not generic
- Would violate locality (validation rules separated from domain logic)

### Alternative 2: Keep Scattered Validation
Leave validation where it currently is.

**Rejected because:**
- Current state violates locality
- Makes future changes harder
- Creates maintenance burden of keeping validation in sync

## Related
- [GLOSSARY.md](../../GLOSSARY.md) - Domain terms
- [Candidate 1: Deepen Orchestrator Module](../architecture-review-2026-10-10.html) - Parent refactoring
- [Candidate 3: Consolidate Validation Seam](../architecture-review-2026-10-10.html) - Original proposal
