/**
 * Test Suite: Heartbeat Monitoring System
 *
 * Required test cases per assignment:
 * 1. Working alert case - triggers when 3+ heartbeats missed
 * 2. Near-miss case - no alert when only 2 missed
 * 3. Unordered input - handles out-of-order events
 * 4. Malformed events - gracefully skips invalid data
 */

import { processHeartbeats, isValidEvent, type Alert,type UnvalidatedEvent } from "./main";

// =============================================================================
// Test Helpers
// =============================================================================

/** Creates a heartbeat event at minute offset from base time */
function event(service: string, minuteOffset: number): { service: string; timestamp: string } {
  const base = new Date("2025-08-04T10:00:00Z");
  return {
    service,
    timestamp: new Date(base.getTime() + minuteOffset * 60000).toISOString(),
  };
}

/** Extracts just the alerts array for simpler assertions */
function getAlerts(events: readonly UnvalidatedEvent[]): readonly Alert[] {
  return processHeartbeats(events).alerts;
}

// =============================================================================
// Test: Input Validation
// =============================================================================

describe("isValidEvent", () => {
  it("accepts valid event", () => {
    expect(isValidEvent({ service: "email", timestamp: "2025-08-04T10:00:00Z" })).toBe(true);
  });

  it("rejects null", () => {
    expect(isValidEvent(null)).toBe(false);
  });

  it("rejects missing service", () => {
    expect(isValidEvent({ timestamp: "2025-08-04T10:00:00Z" })).toBe(false);
  });

  it("rejects missing timestamp", () => {
    expect(isValidEvent({ service: "email" })).toBe(false);
  });

  it("rejects empty service", () => {
    expect(isValidEvent({ service: "", timestamp: "2025-08-04T10:00:00Z" })).toBe(false);
  });

  it("rejects invalid timestamp", () => {
    expect(isValidEvent({ service: "email", timestamp: "not-a-date" })).toBe(false);
  });

  it("rejects arrays", () => {
    expect(isValidEvent([] as UnvalidatedEvent)).toBe(false);
  });

  it("rejects primitives", () => {
    expect(isValidEvent("string" as UnvalidatedEvent)).toBe(false);
    expect(isValidEvent(123 as UnvalidatedEvent)).toBe(false);
  });
});

// =============================================================================
// Test: Working Alert Case
// =============================================================================

describe("Working Alert Case", () => {
  it("triggers alert when exactly 3 heartbeats missed (gap = 4 intervals)", () => {
    // 10:00, 10:01, 10:02, 10:06 → gap of 4 min from 10:02 to 10:06
    // Missed: 10:03, 10:04, 10:05 (3 missed)
    const alerts = getAlerts([
      event("email", 0),
      event("email", 1),
      event("email", 2),
      event("email", 6),
    ]);

    expect(alerts).toHaveLength(1);
    expect(alerts[0].service).toBe("email");
    expect(alerts[0].alert_at).toBe("2025-08-04T10:03:00.000Z");
  });

  it("triggers alert when more than 3 heartbeats missed", () => {
    // 10:00 → 10:10 = 10 min gap (way more than threshold)
    const alerts = getAlerts([event("email", 0), event("email", 10)]);

    expect(alerts).toHaveLength(1);
    expect(alerts[0].alert_at).toBe("2025-08-04T10:01:00.000Z");
  });

  it("returns only ONE alert per service even with multiple gaps", () => {
    const alerts = getAlerts([
      event("email", 0),
      event("email", 5),  // First gap (5 min)
      event("email", 6),
      event("email", 12), // Second gap (6 min)
    ]);

    expect(alerts).toHaveLength(1);
    expect(alerts[0].alert_at).toBe("2025-08-04T10:01:00.000Z"); // First occurrence
  });
});

// =============================================================================
// Test: Near-Miss Case (No Alert)
// =============================================================================

describe("Near-Miss Case", () => {
  it("does NOT alert when only 2 heartbeats missed (gap = 3 intervals)", () => {
    // 10:00 → 10:03 = 3 min gap = 180s < 240s threshold
    const alerts = getAlerts([event("email", 0), event("email", 3)]);
    expect(alerts).toHaveLength(0);
  });

  it("does NOT alert at 239 seconds (just under threshold)", () => {
    const alerts = getAlerts([
      { service: "email", timestamp: "2025-08-04T10:00:00Z" },
      { service: "email", timestamp: "2025-08-04T10:03:59Z" },
    ]);
    expect(alerts).toHaveLength(0);
  });

  it("DOES alert at exactly 240 seconds (threshold boundary)", () => {
    const alerts = getAlerts([
      { service: "email", timestamp: "2025-08-04T10:00:00Z" },
      { service: "email", timestamp: "2025-08-04T10:04:00Z" },
    ]);
    expect(alerts).toHaveLength(1);
  });

  it("does NOT alert when heartbeats are regular", () => {
    const alerts = getAlerts([
      event("email", 0),
      event("email", 1),
      event("email", 2),
      event("email", 3),
    ]);
    expect(alerts).toHaveLength(0);
  });
});

// =============================================================================
// Test: Unordered Input
// =============================================================================

describe("Unordered Input", () => {
  it("correctly detects gap even when events arrive out of order", () => {
    // Same events as working case, shuffled
    const alerts = getAlerts([
      event("email", 6),
      event("email", 2),
      event("email", 0),
      event("email", 1),
    ]);

    expect(alerts).toHaveLength(1);
    expect(alerts[0].alert_at).toBe("2025-08-04T10:03:00.000Z");
  });

  it("handles multiple services with unordered events", () => {
    const alerts = getAlerts([
      event("payments", 5),
      event("email", 0),
      event("payments", 0),
      event("email", 6),
      event("email", 2),
      event("payments", 1),
      event("email", 1),
    ]);

    expect(alerts).toHaveLength(2);
    expect(alerts.find((a) => a.service === "email")?.alert_at).toBe("2025-08-04T10:03:00.000Z");
    expect(alerts.find((a) => a.service === "payments")?.alert_at).toBe("2025-08-04T10:02:00.000Z");
  });

  it("handles completely reversed order", () => {
    const alerts = getAlerts([
      event("email", 6),
      event("email", 2),
      event("email", 1),
      event("email", 0),
    ]);

    expect(alerts).toHaveLength(1);
    expect(alerts[0].alert_at).toBe("2025-08-04T10:03:00.000Z");
  });
});

// =============================================================================
// Test: Malformed Events
// =============================================================================

describe("Malformed Events", () => {
  it("skips event missing service field", () => {
    const alerts = getAlerts([
      event("email", 0),
      { timestamp: "2025-08-04T10:01:00Z" }, // missing service
      event("email", 2),
      event("email", 6),
    ]);

    expect(alerts).toHaveLength(1);
  });

  it("skips event missing timestamp field", () => {
    const alerts = getAlerts([
      event("email", 0),
      { service: "email" }, // missing timestamp
      event("email", 6),
    ]);

    expect(alerts).toHaveLength(1);
  });

  it("skips event with invalid timestamp format", () => {
    const alerts = getAlerts([
      event("email", 0),
      { service: "email", timestamp: "invalid-date" },
      event("email", 6),
    ]);

    expect(alerts).toHaveLength(1);
  });

  it("skips null and undefined events", () => {
    const alerts = getAlerts([event("email", 0), null, undefined, event("email", 6)] as any);
    expect(alerts).toHaveLength(1);
  });

  it("skips primitive values", () => {
    const alerts = getAlerts([event("email", 0), "string", 123, [], event("email", 6)] as any);
    expect(alerts).toHaveLength(1);
  });

  it("malformed events do NOT count as heartbeats", () => {
    // Only valid events at 10:00 and 10:04 → 4 min gap → alert
    const alerts = getAlerts([
      event("email", 0),
      { service: "email" },                          // invalid
      { timestamp: "2025-08-04T10:01:00Z" },         // invalid
      { service: "email", timestamp: "bad" },        // invalid
      event("email", 4),
    ] as any);

    expect(alerts).toHaveLength(1);
    expect(alerts[0].alert_at).toBe("2025-08-04T10:01:00.000Z");
  });
});

// =============================================================================
// Test: Edge Cases
// =============================================================================

describe("Edge Cases", () => {
  it("returns empty array for empty input", () => {
    expect(getAlerts([])).toHaveLength(0);
  });

  it("returns empty array for single event", () => {
    expect(getAlerts([event("email", 0)])).toHaveLength(0);
  });

  it("handles multiple services independently", () => {
    const alerts = getAlerts([
      event("email", 0),
      event("payments", 0),
      event("email", 5),    // alert
      event("payments", 2), // no alert
    ]);

    expect(alerts).toHaveLength(1);
    expect(alerts[0].service).toBe("email");
  });

  it("handles duplicate timestamps", () => {
    const alerts = getAlerts([
      event("email", 0),
      event("email", 0), // duplicate
      event("email", 5),
    ]);

    expect(alerts).toHaveLength(1);
  });
});

// =============================================================================
// Test: Processing Statistics
// =============================================================================

describe("Processing Statistics", () => {
  it("tracks valid and skipped events correctly", () => {
    const { stats } = processHeartbeats([
      event("email", 0),
      event("email", 1),
      { service: "email" },          // invalid
      { timestamp: "2025-08-04" },   // invalid
      null,                          // invalid
    ] as any);

    expect(stats.total_events).toBe(5);
    expect(stats.valid_events).toBe(2);
    expect(stats.skipped_events).toBe(3);
    expect(stats.services_analyzed).toBe(1);
  });
});

// =============================================================================
// Test: Assignment Example (Exact Match)
// =============================================================================

describe("Assignment Example", () => {
  it("matches the exact example from the assignment specification", () => {
    /**
     * Given:
     * - expected_interval_seconds = 60
     * - allowed_misses = 3
     * - Heartbeats: 10:00, 10:01, 10:02, 10:06
     *
     * Expected: Alert at 10:03 (first missed heartbeat)
     */
    const alerts = getAlerts([
      { service: "email", timestamp: "2025-08-04T10:00:00Z" },
      { service: "email", timestamp: "2025-08-04T10:01:00Z" },
      { service: "email", timestamp: "2025-08-04T10:02:00Z" },
      { service: "email", timestamp: "2025-08-04T10:06:00Z" },
    ]);

    expect(alerts).toEqual([{ service: "email", alert_at: "2025-08-04T10:03:00.000Z" }]);
  });
});
