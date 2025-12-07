# Heartbeat Monitoring System

A TypeScript-based monitoring system that tracks service heartbeats and alerts you when services go down.

## Getting Started

```bash
npm install
npm start      # Run the monitor
npm test       # Run tests
```

## What Does This Do?

This system reads heartbeat events from a JSON file and figures out when services have stopped responding. It looks for gaps between heartbeats that are too long and generates alerts when that happens.

### The Basic Logic

An alert gets triggered when the gap between two consecutive heartbeats exceeds a certain threshold. Here's how that threshold is calculated:

**Threshold = interval × (allowed_misses + 1)**

For example, if you expect heartbeats every 60 seconds and allow 3 missed heartbeats:
- Threshold becomes 60 × 4 = 240 seconds
- If there's a 240+ second gap between heartbeats → Alert!
- A 180 second gap would be fine (under the threshold)

## Configuration

You can adjust the settings in `src/main.ts`:

```typescript
export const CONFIG = {
  expected_interval_seconds: 60,  // How often you expect heartbeats
  allowed_misses: 3,               // How many can be missed before alerting
  data_file: join(__dirname, "../data/heartbeats.json")
};
```

## Example Output

When you run the system, you'll see something like this:

```
=== Heartbeat Monitor ===
Config: interval=60s, allowed_misses=3
Threshold: 240s gap triggers alert

Processing Stats:
  Total events:      29
  Valid events:      26
  Skipped (invalid): 3
  Services analyzed: 3
  Alerts generated:  3

Alerts:
[
  {
    "service": "email",
    "alert_at": "2025-08-04T10:03:00.000Z"
  },
  {
    "service": "push",
    "alert_at": "2025-08-04T10:03:00.000Z"
  }
]
```

## Implementation Details

### How Alert Timestamps Work

The `alert_at` timestamp tells you when the first heartbeat was missed. It's calculated by taking the last valid heartbeat and adding the expected interval:

```
alert_at = last_valid_heartbeat + expected_interval
```

This gives you the exact moment when the service should have checked in but didn't.

### Handling Out-of-Order Events

The system automatically sorts events by timestamp for each service before analyzing them, so it doesn't matter what order they appear in the input file.

### Dealing with Bad Data

Not all events in the file might be valid. The system skips invalid events but keeps track of how many it skipped. An event is considered invalid if:
- It's not an object (could be null, a string, a number, etc.)
- The `service` field is missing or empty
- The `timestamp` field is missing or empty
- The timestamp can't be parsed as a valid date

**Important:** Invalid events don't count as heartbeats, so they don't affect gap calculations.

### Why I Built It This Way

I made some specific choices to make this production-ready:

- **Type-safe:** Full TypeScript with utility types like `Readonly` and `Partial`, plus discriminated unions
- **Proper error handling:** Returns `Result<T>` objects instead of throwing errors everywhere
- **Easy to test:** Pure functions with dependency injection
- **Immutable data:** Using `readonly` arrays and frozen objects to prevent bugs
- **Tree-shakeable:** Named imports instead of `import *` for better bundle sizes
- **DRY principle:** Extracted constants and reusable utilities
- **Well organized:** Standard code structure that's easy to navigate

## Project Structure

```
heartbeat-monitor/
├── src/
│   ├── main.ts        # Main code (~300 lines)
│   └── main.test.ts   # Tests (~330 lines)
├── data/
│   └── heartbeats.json
├── package.json
├── tsconfig.json
└── README.md
```

## Code Organization

The code is organized in a logical flow:

1. **Imports** - External dependencies
2. **Constants** - Configuration values
3. **Types** - TypeScript interfaces and types
4. **Utilities** - Helper functions
5. **Validation** - Input checking logic
6. **Core Logic** - The main heartbeat processing
7. **File I/O** - Reading data from files
8. **Output** - Formatting results
9. **Entry Point** - The main function

## Testing

I wrote 30 tests covering different scenarios:

- **Validation tests (8)** - Making sure input checking works
- **Alert detection (3)** - Verifying alerts trigger correctly
- **Edge cases (4)** - Testing boundary conditions
- **Unordered data (3)** - Confirming sorting works
- **Bad data (6)** - Handling invalid events
- **Other edge cases (4)** - Empty arrays, duplicates, etc.
- **Stats tracking (1)** - Checking metrics are accurate
- **End-to-end (1)** - Full system test

All tests pass. Run them with `npm test`.

## Key Functions

```typescript
// Main processing function
function processHeartbeats(
  events: readonly UnvalidatedEvent[]
): ProcessingResult

// Validates individual events
function isValidEvent(
  event: UnvalidatedEvent
): event is HeartbeatEvent

// Entry point that ties everything together
function main(): Result<ProcessingResult>
```

### Return Types

The functions return structured types to make error handling easier:

```typescript
type ProcessingResult = Readonly<{
  alerts: readonly Alert[];
  stats: ProcessingStats;
}>;

type Result<T> = 
  | { success: true; data: T }
  | { success: false; error: FileReadError };
```

## Design Choices

I focused on making this production-ready:

- **Type safety** - Full TypeScript with proper types
- **Error handling** - Returns result objects instead of throwing errors
- **Testability** - Pure functions that are easy to test
- **Immutability** - Using `readonly` to prevent accidental changes
- **Clean code** - Organized structure and reusable utilities

The code uses modern TypeScript patterns like discriminated unions for the `Result` type, which makes error handling explicit and safe.

---

## Summary

This project demonstrates a solid approach to building a monitoring system with proper error handling, comprehensive testing, and clean architecture. The code is structured to be maintainable and extensible for future requirements.