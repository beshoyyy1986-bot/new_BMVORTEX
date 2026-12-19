// Safe date helpers.
//
// Date inputs can hand us "", partial, or malformed values (and older rows in
// the database can contain values the browser cannot parse). Calling
// `toISOString()` or `Intl` formatting on an invalid Date throws
// `RangeError: Invalid time value` and crashes the React tree, so every
// parse/format in the UI goes through these guards instead.

export function parseDate(value) {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toIsoOrNull(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (!s) return null;
  const d = parseDate(s);
  if (!d) throw new Error("Invalid date value — تاريخ غير صالح");
  return d.toISOString();
}

export function addDaysIso(value, days) {
  const n = Number(days);
  if (!Number.isFinite(n)) throw new Error("Enter a valid number of days");
  const base = parseDate(value) ?? new Date();
  const d = new Date(base.getTime());
  d.setDate(d.getDate() + Math.trunc(n));
  if (Number.isNaN(d.getTime())) throw new Error("Invalid date value — تاريخ غير صالح");
  return d.toISOString();
}

export function fmtDate(value, fallback = "—") {
  const d = parseDate(value);
  return d ? d.toLocaleDateString() : fallback;
}

export function fmtDateTime(value, fallback = "—") {
  const d = parseDate(value);
  return d ? d.toLocaleString() : fallback;
}

export function fmtTime(value, fallback = "—") {
  const d = parseDate(value);
  return d ? d.toLocaleTimeString() : fallback;
}

export function timeLeftMs(expiresAt) {
  const d = parseDate(expiresAt);
  if (!d) return 0;
  return Math.max(0, d.getTime() - Date.now());
}

// Value for <input type="date"> (YYYY-MM-DD) or "" when the stored value is
// missing / unparseable.
export function dateInputValue(value) {
  if (!value) return "";
  const s = String(value).trim();
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (m) return m[1];
  const d = parseDate(s);
  return d ? d.toISOString().slice(0, 10) : "";
}
