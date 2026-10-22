# ADR-0003: Test Strategy - Refactor First, Then Add Unit Tests

## Status
✅ **Accepted** - 2026-10-10

## Context

For the Orchestrator deepening (Candidate 1), we need to decide on the test strategy:
- **TDD (Test-Driven Development)**: Write tests first, then implement
- **Refactor First**: Refactor the code, then add tests for the new structure

Current test coverage:
- `tests/orchestrator.test.ts` - Unit tests for `parsePlan`, scheduling logic
- Acceptance tests in `tests/*.electron.spec.ts` - Drive real orchestration via the bridge

## Decision

**Refactor first, then add unit tests for the new modules.**

### Approach

1. **Preserve existing tests**: All current tests must continue to pass
2. **Refactor in small, testable increments**: Each new module should be extractable and testable in isolation
3. **Add new unit tests after extraction**: Once a module is extracted, write comprehensive unit tests
4. **Use acceptance tests as regression protection**: The existing Playwright tests catch any IPC interface changes

### Step-by-Step Testing Plan

#### Phase 1: Task Graph Module
```bash
# Current state: parsePlan in orchestrator.ts
# Extract to: orchestrator/task-graph/

# After extraction:
1. Existing parsePlan tests in tests/orchestrator.test.ts should still pass
2. Add new tests in tests/orchestrator/task-graph.test.ts:
   - parsePlan with valid JSON
   - parsePlan with invalid JSON
   - parsePlan with circular dependencies
   - parsePlan with missing dependencies
   - parsePlan with invalid role assignments
   - parsePlan with resource conflicts
```

#### Phase 2: Coordination Module
```bash
# Extract worker pool, scheduler from orchestrator.ts
# After extraction:
1. Existing orchestrator tests should still pass (via facade)
2. Add new tests in tests/orchestrator/coordination.test.ts:
   - Worker pool spawning
   - Worker pool limits (max 8)
   - Scheduler with task dependencies
   - Retry logic
   - Error handling
   - Cleanup on cancel
```

#### Phase 3: Persistence Module
```bash
# Extract storage logic from orchestrator.ts
# After extraction:
1. Existing tests should still pass
2. Add new tests in tests/orchestrator/persistence.test.ts:
   - Save run to disk
   - Load run from disk
   - Load with migration
   - Load with schema validation
   - Handle corrupted files
   - Handle missing files
```

### Test File Structure

```
 tests/
├── orchestrator/              # New: module-specific tests
│   ├── task-graph.test.ts    # Task graph parsing, validation
│   ├── coordination.test.ts   # Worker pool, scheduler
│   ├── persistence.test.ts    # Storage, migration
│   └── index.test.ts         # Facade integration
├── orchestrator.test.ts      # Existing: keep for backward compat, rename to facade?
└── ...electron.spec.ts       # Existing: acceptance tests
```

## Rationale

1. **Existing tests provide safety net**: The current acceptance tests drive the entire orchestration flow. If the refactoring breaks the IPC interface, these tests will catch it immediately.

2. **Hard to write tests first**: The current orchestrator.ts is a monolith. Writing tests for a well-structured module is easier than writing tests for a structure that doesn't exist yet.

3. **Incremental approach**: Extract one module at a time, verify existing tests pass, then add new unit tests. This reduces risk.

4. **Pure functions are easy to test**: Once we extract the pure function parts (Task Graph parsing, validation), writing unit tests is straightforward.

5. **TDD would slow us down**: For this specific refactoring, the value of TDD is lower because we're reorganizing existing, working code rather than writing new functionality.

## Consequences

### Positive
- Faster initial refactoring
- Existing tests provide immediate feedback
- Can add comprehensive unit tests after structure is clear
- Lower risk of breaking existing functionality

### Negative
- New modules might not have optimal testability at first
- Need to be disciplined about adding tests after extraction
- Some edge cases might be missed without tests-first

## Test Quality Standards

All new tests should:
1. Use `vitest` (existing test framework)
2. Test both happy paths and error cases
3. Use mocks for external dependencies (fs, child_process)
4. Be fast (< 100ms per test)
5. Have clear names describing the behavior under test

## Related
- [GLOSSARY.md](../../GLOSSARY.md) - Domain terms
- [Candidate 1: Deepen Orchestrator Module](../architecture-review-2026-10-10.html) - Parent refactoring
- [Vitest documentation](https://vitest.dev/) - Test framework
