import { readFileSync, existsSync } from "fs";
import { join } from "path";

// =============================================================================
// Constants
// =============================================================================

/**
 * Global configuration for the heartbeat monitor.
 * Modify these values to change alert thresholds.
 * expected_interval_seconds: Time between heartbeats in seconds
 * allowed_misses: Number of missed heartbeats before alerting
 * data_file: Path to JSON file with heartbeat events
 */
export const CONFIG = {
  expected_interval_seconds: 60,
  allowed_misses: 3,
  data_file: join(__dirname, "../data/heartbeats.json"),
} as const;

const MILLISECONDS_PER_SECOND = 1000;
const MIN_EVENTS_FOR_COMPARISON = 2;
const ENCODING = "utf-8" as const;
const JSON_INDENT = 2;
const NEWLINE = "\n";

// =============================================================================
// Types & Interfaces
// =============================================================================

export type Config = typeof CONFIG;

export interface HeartbeatEvent {
  service: string;
  timestamp: string;
}

export type Alert = Readonly<{
  service: string;
  alert_at: string;
}>;

export type UnvalidatedEvent = Partial<HeartbeatEvent> | null | undefined;

export type ProcessingStats = Readonly<{
  total_events: number;
  valid_events: number;
  skipped_events: number;
  services_analyzed: number;
  alerts_generated: number;
}>;

export type ProcessingResult = Readonly<{
  alerts: readonly Alert[];
  stats: ProcessingStats;
}>;

export type FileReadError = Readonly<{
  type: 'FILE_NOT_FOUND' | 'PARSE_ERROR' | 'INVALID_FORMAT';
  message: string;
}>;

export type Result<T> = { success: true; data: T } | { success: false; error: FileReadError };

interface GroupedEvents {
  readonly serviceTimestamps: Map<string, number[]>;
  readonly validCount: number;
  readonly skippedCount: number;
}

// =============================================================================
// Utility Functions
// =============================================================================

const isNonNullObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const isValidTimestamp = (value: string): boolean =>
  !isNaN(Date.parse(value));

const calculateThresholdMs = (
  intervalSeconds: number,
  allowedMisses: number
): number => intervalSeconds * MILLISECONDS_PER_SECOND * (allowedMisses + 1);

// =============================================================================
// Validation
// =============================================================================

/**
 * Type guard that validates a heartbeat event.
 *
 * An event is valid if:
 * - It's a non-null object (not an array)
 * - Has a non-empty string 'service' field
 * - Has a non-empty string 'timestamp' field
 * - The timestamp is parseable by Date constructor
 *
 * @param event -  Event to validate
 * @returns True if event is a valid HeartbeatEvent
 */
export function isValidEvent(event: UnvalidatedEvent): event is HeartbeatEvent {
  if (!isNonNullObject(event)) {
    return false;
  }

  return (
    isNonEmptyString(event.service) &&
    isNonEmptyString(event.timestamp) &&
    isValidTimestamp(event.timestamp)
  );
}

// =============================================================================
// Core Business Logic
// =============================================================================

const groupEventsByService = (events: readonly UnvalidatedEvent[]): GroupedEvents => {
  const serviceTimestamps = new Map<string, number[]>();
  let validCount = 0;
  let skippedCount = 0;

  for (const event of events) {
    if (!isValidEvent(event)) {
      skippedCount++;
      continue;
    }

    validCount++;
    const service = event.service.trim();
    const timestamp = Date.parse(event.timestamp);

    const timestamps = serviceTimestamps.get(service) ?? [];
    timestamps.push(timestamp);
    serviceTimestamps.set(service, timestamps);
  }

  return Object.freeze({ serviceTimestamps, validCount, skippedCount });
};

const findFirstAlert = (
  service: string,
  sortedTimestamps: readonly number[],
  thresholdMs: number,
  intervalMs: number
): Alert | null => {
  for (let i = MIN_EVENTS_FOR_COMPARISON - 1; i < sortedTimestamps.length; i++) {
    const gap = sortedTimestamps[i] - sortedTimestamps[i - 1];

    if (gap >= thresholdMs) {
      const alertTime = new Date(sortedTimestamps[i - 1] + intervalMs).toISOString();
      return { service, alert_at: alertTime };
    }
  }
  return null;
};

const generateAlertsForServices = (
  serviceTimestamps: Map<string, number[]>,
  thresholdMs: number,
  intervalMs: number
): Alert[] => {
  const alerts: Alert[] = [];

  for (const [service, timestamps] of serviceTimestamps) {
    if (timestamps.length < MIN_EVENTS_FOR_COMPARISON) continue;

    timestamps.sort((a, b) => a - b);
    const alert = findFirstAlert(service, timestamps, thresholdMs, intervalMs);
    
    if (alert) {
      alerts.push(alert);
    }
  }

  return alerts.sort((a, b) => a.alert_at.localeCompare(b.alert_at));
};

/**
 * Processes heartbeat events and detects services with missed heartbeats.
 *
 * Algorithm:
 * 1. Filter out malformed events using validation
 * 2. Group valid events by service name
 * 3. Sort each service's timestamps chronologically
 * 4. Scan consecutive pairs for gaps >= threshold
 * 5. Return first alert per service at the first missed heartbeat time
 *
 * Time Complexity: O(n log n) - dominated by sorting
 * Space Complexity: O(n) - storing grouped timestamps
 *
 * @param events - Array of raw events (may contain malformed data)
 * @returns Object with alerts array and processing statistics
 */
export function processHeartbeats(events: readonly UnvalidatedEvent[]): ProcessingResult {
  const intervalMs = CONFIG.expected_interval_seconds * MILLISECONDS_PER_SECOND;
  const thresholdMs = calculateThresholdMs(CONFIG.expected_interval_seconds, CONFIG.allowed_misses);

  const { serviceTimestamps, validCount, skippedCount } = groupEventsByService(events);
  const alerts = generateAlertsForServices(serviceTimestamps, thresholdMs, intervalMs);

  const stats: ProcessingStats = {
    total_events: events.length,
    valid_events: validCount,
    skipped_events: skippedCount,
    services_analyzed: serviceTimestamps.size,
    alerts_generated: alerts.length,
  };

  return { alerts, stats };
}

// =============================================================================
// File I/O
// =============================================================================

const loadEventsFromFile = (filePath: string): Result<readonly UnvalidatedEvent[]> => {
  if (!existsSync(filePath)) {
    return {
      success: false,
      error: {
        type: 'FILE_NOT_FOUND',
        message: `Data file not found at ${filePath}`,
      },
    };
  }

  try {
    const content = readFileSync(filePath, ENCODING);
    const parsed: unknown = JSON.parse(content);

    if (!Array.isArray(parsed)) {
      return {
        success: false,
        error: {
          type: 'INVALID_FORMAT',
          message: "JSON file must contain an array of events",
        },
      };
    }

    return { success: true, data: parsed };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: {
        type: 'PARSE_ERROR',
        message: `Error reading file: ${errorMessage}`,
      },
    };
  }
};

// =============================================================================
// Output Formatting
// =============================================================================

const formatOutput = (result: ProcessingResult): string => {
  const thresholdSeconds = CONFIG.expected_interval_seconds * (CONFIG.allowed_misses + 1);
  const { alerts, stats } = result;

  return [
    "=== Heartbeat Monitor ===",
    `Config: interval=${CONFIG.expected_interval_seconds}s, allowed_misses=${CONFIG.allowed_misses}`,
    `Threshold: ${thresholdSeconds}s gap triggers alert${NEWLINE}`,
    "Processing Stats:",
    `  Total events:      ${stats.total_events}`,
    `  Valid events:      ${stats.valid_events}`,
    `  Skipped (invalid): ${stats.skipped_events}`,
    `  Services analyzed: ${stats.services_analyzed}`,
    `  Alerts generated:  ${stats.alerts_generated}${NEWLINE}`,
    "Alerts:",
    JSON.stringify(alerts, null, JSON_INDENT),
  ].join(NEWLINE);
};

// =============================================================================
// Main Entry Point
// =============================================================================

/**
 * Main function - loads events from JSON file and processes heartbeats.
 * Returns result object instead of using process.exit for better testability and production use.
 */
export function main(): Result<ProcessingResult> {
  const eventsResult = loadEventsFromFile(CONFIG.data_file);

  if (!eventsResult.success) {
    console.error(`Error: ${eventsResult.error.message}`);
    return eventsResult;
  }

  const result = processHeartbeats(eventsResult.data);
  console.log(formatOutput(result));

  return { success: true, data: result };
}

main();
