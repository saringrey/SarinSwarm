# ADR-0002: Persistence Format - JSON with Versioning

## Status
✅ **Accepted** - 2026-10-10

## Context

The Orchestrator currently persists `SwarmRun` objects as JSON files in `userData/runs/`. Each run is saved as:
```
userData/runs/
├── {runId}-run.json
├── {runId}-tasks.json (optional, for large runs)
└── ...
```

The persistence format is simple but has limitations:
- No versioning - breaking changes to `SwarmRun` structure would break loading of old runs
- No schema validation - malformed files could cause runtime errors
- No migration path - cannot evolve the structure safely

As part of the Orchestrator deepening (Candidate 1), we need to decide whether to:
1. Keep the current JSON format
2. Migrate to a more robust format (e.g., structured storage with versioning)

## Decision

**Keep JSON format but add versioning and schema migration support.**

### Changes

1. **Add version field** to persisted runs:
```typescript
interface PersistedRun {
  version: number;  // e.g., 1 for current format
  data: SwarmRun;
}
```

2. **Create migration infrastructure** in `orchestrator/persistence/migrations/`:
```
 migrations/
├── index.ts           # Migration registry and runner
├── migration-1-to-2.ts # Example: migrate from v1 to v2
└── types.ts          # Migration type definitions
```

3. **Add schema validation** using ajv or similar:
- Validate loaded runs against expected schema
- Provide clear error messages for malformed data

4. **Keep file naming convention**: `{runId}-run.json` for backward compatibility

### Rationale

1. **Backward Compatibility**: Existing users have saved runs. Changing the format would break their history.

2. **Evolution Support**: Versioning allows us to:
   - Add new fields without breaking old runs
   - Change structure with migration paths
   - Deprecate old formats gracefully

3. **Simplicity**: JSON is human-readable and widely supported. Adding versioning is a small change with big benefits.

4. **Validation**: Schema validation catches corruption and provides better error messages.

5. **Migration Path**: If we later need a different format (e.g., SQLite for performance), versioning provides a migration path.

## Consequences

### Positive
- Safe evolution of persistence format
- Better error handling for corrupted data
- Clear upgrade path for future changes
- Maintains backward compatibility

### Negative
- Adds ~200 lines of migration infrastructure
- Slight performance overhead for loading (version check + potential migration)
- Need to maintain migrations for old versions

## Migration Strategy

1. **Current runs**: Version 1 (implicit - no version field means v1)
2. **First change**: Version 2 with explicit version field
3. **Loading logic**:
   ```typescript
   async function loadRun(path: string): Promise<SwarmRun> {
     const content = await readFile(path, 'utf8');
     const data = JSON.parse(content);
     
     // If no version, it's v1
     const version = data.version ?? 1;
     
     // Migrate if needed
     const migrated = await migrate(data, version);
     
     // Validate schema
     validateRunSchema(migrated);
     
     return migrated.data;
   }
   ```

## Future Considerations

If the run history grows large (1000+ runs), consider:
- SQLite or other embedded database for faster queries
- Indexing by date/name for faster searching
- Compression for large run outputs

But for now, JSON with versioning is sufficient.

## Related
- [GLOSSARY.md](../../GLOSSARY.md) - Domain terms (Run, SwarmRun)
- [Candidate 1: Deepen Orchestrator Module](../architecture-review-2026-10-10.html) - Parent refactoring
