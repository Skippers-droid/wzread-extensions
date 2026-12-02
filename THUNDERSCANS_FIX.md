# ThunderScans Duplication Fix

## Problem

The ThunderScans extension had a bug where `getPopular()` and `getLatest()` returned duplicate data because:

1. Both functions fetched from the same homepage (`https://en-thunderscans.com/`)
2. The `getLatest()` function used an incorrect CSS class selector: `'bs styletere '` (with trailing space)
3. The actual HTML class for latest comics is `'bs styletere N'` where N is a number (e.g., `'bs styletere 5'`)
4. No deduplication logic was in place

## Solution

### 1. Fixed CSS Selector (Line 303 in bundled extension)

**Before:**
```typescript
const data = parseResultCards(html, 'bs styletere ');
```

**After:**
```typescript
const data = parseResultCards(html, 'bs styletere');
```

The regex in `parseResultCards` escapes the class name and matches it exactly, so the trailing space prevented matching the actual class `'bs styletere 5'`.

### 2. Added Deduplication Logic

Added a new `deduplicateResults()` helper function that removes duplicate entries by ID:

```typescript
function deduplicateResults(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return results.filter((item) => {
    if (seen.has(item.id)) {
      return false;
    }
    seen.add(item.id);
    return true;
  });
}
```

This is called at the end of `parseResultCards()` to ensure no duplicates within a single result set.

### 3. Updated Comments

Added clear documentation about the class pattern:
```typescript
// Latest Comics (<div class="bs styletere 5">).
// We use a regex to match "bs styletere" followed by optional space and number
```

## Files Changed

- `extensions/thunderscans/index.ts` - Main fix
- `bundled-extensions/thunderscans/thunderscans.cjs` - Compiled output (auto-generated)

## Testing

The fix ensures:
1. `getPopular()` returns "Popular Today" section comics
2. `getLatest()` returns "Latest Comics" section comics (different section on same page)
3. No duplicate manga entries within each result set
4. Pagination works correctly for `getLatest(page=N)`

## Verification

Run the test suite:
```bash
npx mocha test/thunderscans/thunderscan.test.ts --timeout 30000
```

The test `should not return duplicate comics` verifies the deduplication works.