export type TableShapeKind = "rect" | "round" | "square";

export type HallTable = {
  id: string;
  scheme_id: string;
  table_number: number | null;
  seats: number;
  /** Canvas X coordinate (numeric in DB, coerced to number in app) */
  x: number;
  /** Canvas Y coordinate (numeric in DB, coerced to number in app) */
  y: number;
  status: "free" | "reserved";
  /** Visual shape of the table body (migration 007). Defaults to "rect". */
  shape?: TableShapeKind;
  /** Clockwise rotation in degrees [0, 360) (migration 007). Defaults to 0. */
  rotation?: number;
  /** Explicit body width in px; null/undefined → editor default TABLE_W. */
  width?: number | null;
  /** Explicit body height in px; null/undefined → editor default TABLE_H. */
  height?: number | null;
  created_at: string;
  updated_at: string;
};

export type Scheme = {
  id: string;
  name: string;
  width: number;
  height: number;
};

export type Hall = {
  id: string;
  name: string;
  establishment_id: string;
};

export type ZoneKind =
  | "generic"
  | "entrance"
  | "stage"
  | "dancefloor"
  | "bar"
  | "kitchen"
  | "blocked";

/** A functional area drawn under the tables (migration 008). */
export type Zone = {
  id: string;
  scheme_id: string;
  name: string;
  kind: ZoneKind;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string | null;
  created_at: string;
  updated_at: string;
};

export type ActivityLog = {
  id: string;
  establishment_id: string;
  user_id: string | null;
  entity_type: string;
  entity_id: string;
  action: string;
  payload: Record<string, unknown>;
  created_at: string;
};

/**
 * A single table entry stored inside a snapshot's jsonb.
 * ids are intentionally omitted — new UUIDs are generated on restore.
 */
export type SnapshotTableEntry = {
  table_number: number | null;
  seats: number;
  x: number;
  y: number;
  status: "free" | "reserved";
};

/**
 * A saved point-in-time snapshot of a scheme and all its tables.
 * `snapshot` is present on full rows (create / restore).
 * List queries also include it since individual snapshots are small.
 */
export type SchemeSnapshot = {
  id: string;
  scheme_id: string;
  establishment_id: string;
  created_by: string | null;
  name: string;
  snapshot: {
    scheme: { id: string; name: string; width: number; height: number };
    tables: SnapshotTableEntry[];
  };
  created_at: string;
};
