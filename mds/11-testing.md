# Testing

## Type Check (offline, reliable)

```powershell
npx tsc --noEmit
```

This is the most reliable offline check. It should pass clean (exit 0).

## Test a Built Bundle

```powershell
node tester.cjs
```

## Notes

- Tests are live-network (mocha + tsx, 30s timeout) and may fail on network or Cloudflare independently of code changes.
- `npx tsc --noEmit` is the reliable offline check.
