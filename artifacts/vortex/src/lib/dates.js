// Safe date helpers.
//
// Date inputs can hand us "", partial, or malformed values (and older rows in
// the database can contain values the browser cannot parse). Calling
// `toISOString()` or `Intl` formatting on an invalid Date throws
// `RangeError: Invalid time value` and crashes the React tree, so every
// parse/format in the UI goes through these guards instead.

export function parseDate(value) {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const s = String(value).trim();
  if (!s) return null;
  // Accept DD/MM/YYYY or DD-MM-YYYY explicitly — browsers parse slash dates
  // inconsistently (US month-first vs. rest-of-world day-first), so never
  // hand those to the native Date parser.
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) {
    const day = Number(m[1]); const mon = Number(m[2]) - 1; const yr = Number(m[3]);
    const dt = new Date(yr, mon, day);
    if (Number.isNaN(dt.getTime()) || dt.getDate() !== day || dt.getMonth() !== mon) return null;
    return dt;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toIsoOrNull(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (!s) return null;
  const d = parseDate(s);
  if (!d) throw new Error("تاريخ غير صالح — اكتب بصيغة 2026-12-31 أو 31/12/2026");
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
