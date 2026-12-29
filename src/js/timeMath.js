/**
 * @fileoverview Pure time calculation and formatting utilities for PontoSync.
 * Zero external dependencies. All functions are pure and deterministic.
 */

const MINUTES_PER_DAY = 1440;
const PT_WEEKDAYS_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

/**
 * Parses a `"HH:MM"` or `"H:MM"` string (00:00 to 23:59) into integer minutes (0..1439).
 * Returns `null` if the input is invalid.
 *
 * @param {string} timeStr - Time string to parse.
 * @returns {number|null} Minutes since midnight (0..1439), or `null` if invalid.
 */
export function parseTimeToMinutes(timeStr) {
  if (typeof timeStr !== "string") return null;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);

  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null;
  }

  return hours * 60 + minutes;
}

/**
 * Formats integer minutes into `"HH:MM"` (24-hour clock, wrapping safely into 0..1439).
 *
 * @param {number} minutes - Minutes since midnight.
 * @returns {string} Formatted `"HH:MM"` string.
 */
export function minutesToTime(minutes) {
  if (!Number.isFinite(minutes)) return "00:00";
  const rounded = Math.round(minutes);
  const normalized = ((rounded % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

/**
 * Formats a duration in minutes into `"HH:MM"` or `"HHh MMm"` (compact),
 * optionally with a leading `+` or `-` sign.
 *
 * @param {number} minutes - Duration in minutes (can be negative, zero, or positive).
 * @param {Object} [options] - Formatting options.
 * @param {boolean} [options.signed=false] - Whether to include `+` for positive durations.
 * @param {boolean} [options.compact=false] - Whether to format as `"08h 05m"` instead of `"08:05"`.
 * @returns {string} Formatted duration string.
 */
export function formatDuration(minutes, { signed = false, compact = false } = {}) {
  const safeMinutes = Number.isFinite(minutes) ? Math.round(minutes) : 0;
  let sign = "";
  if (safeMinutes < 0) {
    sign = "-";
  } else if (signed && safeMinutes > 0) {
    sign = "+";
  }

  const abs = Math.abs(safeMinutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  const hh = String(hours).padStart(2, "0");
  const mm = String(mins).padStart(2, "0");

  if (compact) {
    return `${sign}${hh}h ${mm}m`;
  }
  return `${sign}${hh}:${mm}`;
}

/**
 * Extracts all valid `HH:MM` or `H:MM` times from arbitrary pasted text,
 * normalizes them to `"HH:MM"`, deduplicates exact duplicates, and sorts ascending.
 *
 * @param {string} text - Raw pasted text containing timestamps.
 * @returns {string[]} Sorted, deduplicated array of `"HH:MM"` strings.
 */
export function parsePunchesFromText(text) {
  if (typeof text !== "string" || text.trim() === "") return [];

  const regex = /\b(\d{1,2}):(\d{2})\b/g;
  const minuteSet = new Set();
  let match;

  while ((match = regex.exec(text)) !== null) {
    const mins = parseTimeToMinutes(`${match[1]}:${match[2]}`);
    if (mins !== null) {
      minuteSet.add(mins);
    }
  }

  return Array.from(minuteSet)
    .sort((a, b) => a - b)
    .map(minutesToTime);
}

/**
 * Returns a new array of valid `"HH:MM"` strings sorted in ascending chronological order.
 * Invalid entries are filtered out.
 *
 * @param {string[]} punches - Array of time strings.
 * @returns {string[]} Sorted copy of normalized `"HH:MM"` strings.
 */
export function sortPunches(punches) {
  if (!Array.isArray(punches)) return [];

  return punches
    .map((p) => parseTimeToMinutes(p))
    .filter((m) => m !== null)
    .sort((a, b) => a - b)
    .map(minutesToTime);
}

/**
 * Returns the PT-BR label for the next punch based on the current punch count.
 *
 * @param {number} punchCount - Number of punches already recorded for the day.
 * @returns {string} PT-BR label for the next punch.
 */
export function getNextPunchLabel(punchCount) {
  const count = Number.isFinite(punchCount) && punchCount >= 0 ? Math.floor(punchCount) : 0;
  switch (count) {
    case 0:
      return "Entrada";
    case 1:
      return "Saída Almoço";
    case 2:
      return "Volta Almoço";
    case 3:
      return "Saída";
    default:
      return count % 2 === 0 ? "Entrada Extra" : "Saída Extra";
  }
}

/**
 * Parses a `"YYYY-MM-DD"` string into a local `Date` object at midnight.
 * Returns `null` if invalid.
 *
 * @param {string} dateStr - Date string in `"YYYY-MM-DD"` format.
 * @returns {Date|null} Local Date object or `null`.
 */
function parseLocalDate(dateStr) {
  if (typeof dateStr !== "string") return null;
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

/**
 * Formats a local `Date` object into `"YYYY-MM-DD"`.
 *
 * @param {Date} date - Local Date object.
 * @returns {string} Formatted `"YYYY-MM-DD"` string.
 */
function formatLocalDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Calculates comprehensive daily work statistics for a single day record.
 *
 * @param {Object} dayRecord - Day record object.
 * @param {string} dayRecord.date - Date in `"YYYY-MM-DD"` format.
 * @param {string[]} [dayRecord.punches] - Array of `"HH:MM"` punch strings.
 * @param {"normal"|"folga"|"feriado"|"atestado"} [dayRecord.status="normal"] - Day status.
 * @param {string} [dayRecord.note] - Optional note.
 * @param {Object} [settings] - User settings.
 * @param {number} [settings.dailyTargetMinutes=480] - Default daily target in minutes.
 * @param {Record<number, number>} [settings.weekdayTargets] - Optional per-weekday targets (0=Sun..6=Sat).
 * @param {number} [settings.cltToleranceMinutes=10] - Daily CLT Art. 58 §1º tolerance in minutes.
 * @param {number} [settings.lunchTargetMinutes=60] - Expected lunch duration in minutes.
 * @param {number|null} [nowMinutes=null] - Current time in minutes (0..1439) for live open-shift tracking.
 * @returns {{
 *   workedMinutes: number,
 *   completedMinutes: number,
 *   liveMinutes: number,
 *   targetMinutes: number,
 *   balanceMinutes: number,
 *   rawBalanceMinutes: number,
 *   lunchMinutes: number,
 *   isOpen: boolean,
 *   projectedExitMinutes: number|null,
 *   projectedExitWithLunchMinutes: number|null,
 *   status: string
 * }} Calculated day statistics.
 */
export function calculateDayStats(dayRecord, settings = {}, nowMinutes = null) {
  const safeRecord = dayRecord || {};
  const status = safeRecord.status || "normal";
  const localDate = parseLocalDate(safeRecord.date);
  const dayOfWeek = localDate ? localDate.getDay() : 1;

  const defaultDaily = Number.isFinite(settings?.dailyTargetMinutes)
    ? settings.dailyTargetMinutes
    : 480;

  let targetMinutes = defaultDaily;
  if (status === "folga" || status === "feriado" || status === "atestado") {
    targetMinutes = 0;
  } else if (
    settings?.weekdayTargets &&
    Number.isFinite(settings.weekdayTargets[dayOfWeek])
  ) {
    targetMinutes = settings.weekdayTargets[dayOfWeek];
  } else if (dayOfWeek === 0 || dayOfWeek === 6) {
    targetMinutes = 0;
  }

  const punchMinutes = (Array.isArray(safeRecord.punches) ? safeRecord.punches : [])
    .map(parseTimeToMinutes)
    .filter((m) => m !== null)
    .sort((a, b) => a - b);

  let completedMinutes = 0;
  for (let i = 0; i + 1 < punchMinutes.length; i += 2) {
    completedMinutes += punchMinutes[i + 1] - punchMinutes[i];
  }

  const isOpen = punchMinutes.length % 2 === 1;
  let liveMinutes = 0;
  if (isOpen && nowMinutes !== null && Number.isFinite(nowMinutes)) {
    const lastPunch = punchMinutes[punchMinutes.length - 1];
    if (nowMinutes > lastPunch) {
      liveMinutes = Math.round(nowMinutes - lastPunch);
    }
  }

  const workedMinutes = completedMinutes + liveMinutes;
  const lunchMinutes =
    punchMinutes.length >= 3 ? punchMinutes[2] - punchMinutes[1] : 0;

  const rawBalanceMinutes = workedMinutes - targetMinutes;
  const cltTolerance = Number.isFinite(settings?.cltToleranceMinutes)
    ? settings.cltToleranceMinutes
    : 10;

  let balanceMinutes = rawBalanceMinutes;
  if (
    cltTolerance > 0 &&
    !isOpen &&
    targetMinutes > 0 &&
    workedMinutes > 0 &&
    Math.abs(rawBalanceMinutes) <= cltTolerance
  ) {
    balanceMinutes = 0;
  }

  let projectedExitMinutes = null;
  let projectedExitWithLunchMinutes = null;

  if (isOpen && targetMinutes > 0 && workedMinutes < targetMinutes) {
    const lastPunch = punchMinutes[punchMinutes.length - 1];
    const referenceNow =
      nowMinutes !== null && Number.isFinite(nowMinutes)
        ? Math.max(nowMinutes, lastPunch)
        : lastPunch;
    projectedExitMinutes = referenceNow + (targetMinutes - workedMinutes);

    if (punchMinutes.length === 1) {
      const lunchTarget = Number.isFinite(settings?.lunchTargetMinutes)
        ? settings.lunchTargetMinutes
        : 60;
      projectedExitWithLunchMinutes = punchMinutes[0] + targetMinutes + lunchTarget;
    }
  }

  return {
    workedMinutes,
    completedMinutes,
    liveMinutes,
    targetMinutes,
    balanceMinutes,
    rawBalanceMinutes,
    lunchMinutes,
    isOpen,
    projectedExitMinutes,
    projectedExitWithLunchMinutes,
    status
  };
}

/**
 * Calculates aggregate statistics across all recorded days, the specified month,
 * and the week (Monday to Sunday) containing `todayStr`.
 *
 * @param {Record<string, Object>} daysMap - Map of `"YYYY-MM-DD"` to day records.
 * @param {Object} [settings] - User settings including `initialBalanceMinutes`.
 * @param {Object} [options] - Aggregation context.
 * @param {number} [options.year] - Target year (defaults to `todayStr`'s year).
 * @param {number} [options.month] - Target month 1-12 (defaults to `todayStr`'s month).
 * @param {string} [options.todayStr] - Today's date `"YYYY-MM-DD"` (defaults to local today).
 * @param {number|null} [options.nowMinutes=null] - Current minutes for live today calculation.
 * @returns {{
 *   totalBalanceMinutes: number,
 *   monthWorkedMinutes: number,
 *   monthTargetMinutes: number,
 *   monthBalanceMinutes: number,
 *   monthWorkedDays: number,
 *   weekWorkedMinutes: number,
 *   weekBalanceMinutes: number,
 *   averageDailyMinutes: number
 * }} Aggregate statistics.
 */
export function calculateAggregateStats(daysMap, settings = {}, options = {}) {
  const safeDays = daysMap && typeof daysMap === "object" ? daysMap : {};
  const todayStr = options.todayStr || getTodayDateStr();
  const todayDate = parseLocalDate(todayStr) || new Date();
  const year = Number.isInteger(options.year) ? options.year : todayDate.getFullYear();
  const month = Number.isInteger(options.month) ? options.month : todayDate.getMonth() + 1;
  const nowMinutes = options.nowMinutes ?? null;

  const monthPrefix = `${year}-${String(month).padStart(2, "0")}-`;

  // Compute Monday..Sunday bounds for the week containing todayStr
  const dayOfWeek = todayDate.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const mondayDate = new Date(
    todayDate.getFullYear(),
    todayDate.getMonth(),
    todayDate.getDate() + diffToMonday
  );
  const sundayDate = new Date(
    mondayDate.getFullYear(),
    mondayDate.getMonth(),
    mondayDate.getDate() + 6
  );
  const weekStartStr = formatLocalDate(mondayDate);
  const weekEndStr = formatLocalDate(sundayDate);

  let totalBalanceMinutes = Number.isFinite(settings?.initialBalanceMinutes)
    ? settings.initialBalanceMinutes
    : 0;
  let monthWorkedMinutes = 0;
  let monthTargetMinutes = 0;
  let monthBalanceMinutes = 0;
  let monthWorkedDays = 0;
  let weekWorkedMinutes = 0;
  let weekBalanceMinutes = 0;

  for (const [dateStr, record] of Object.entries(safeDays)) {
    if (!record || typeof record !== "object") continue;

    const hasPunches = Array.isArray(record.punches) && record.punches.length > 0;
    const hasSpecialStatus = record.status && record.status !== "normal";
    if (dateStr > todayStr && !hasPunches && !hasSpecialStatus) {
      continue;
    }

    const dayNow = dateStr === todayStr ? nowMinutes : null;
    const stats = calculateDayStats({ ...record, date: record.date || dateStr }, settings, dayNow);

    totalBalanceMinutes += stats.balanceMinutes;

    if (dateStr.startsWith(monthPrefix)) {
      monthWorkedMinutes += stats.workedMinutes;
      monthTargetMinutes += stats.targetMinutes;
      monthBalanceMinutes += stats.balanceMinutes;
      if (stats.workedMinutes > 0) {
        monthWorkedDays += 1;
      }
    }

    if (dateStr >= weekStartStr && dateStr <= weekEndStr) {
      weekWorkedMinutes += stats.workedMinutes;
      weekBalanceMinutes += stats.balanceMinutes;
    }
  }

  const averageDailyMinutes =
    monthWorkedDays > 0 ? Math.round(monthWorkedMinutes / monthWorkedDays) : 0;

  return {
    totalBalanceMinutes,
    monthWorkedMinutes,
    monthTargetMinutes,
    monthBalanceMinutes,
    monthWorkedDays,
    weekWorkedMinutes,
    weekBalanceMinutes,
    averageDailyMinutes
  };
}

/**
 * Returns an array of `"YYYY-MM-DD"` strings for every day in the given month.
 *
 * @param {number} year - Full year (e.g., 2026).
 * @param {number} month - Month number from 1 (January) to 12 (December).
 * @returns {string[]} Array of `"YYYY-MM-DD"` date strings for the month.
 */
export function getMonthDates(year, month) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return [];
  }
  const daysInMonth = new Date(year, month, 0).getDate();
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  const dates = [];
  for (let day = 1; day <= daysInMonth; day += 1) {
    dates.push(`${prefix}-${String(day).padStart(2, "0")}`);
  }
  return dates;
}

/**
 * Returns today's local date as `"YYYY-MM-DD"`.
 *
 * @returns {string} Local date string in `"YYYY-MM-DD"` format.
 */
export function getTodayDateStr() {
  return formatLocalDate(new Date());
}

/**
 * Returns the short PT-BR weekday name (e.g., `"Seg"`, `"Ter"`) for a `"YYYY-MM-DD"` date.
 *
 * @param {string} dateStr - Date string in `"YYYY-MM-DD"` format.
 * @returns {string} Short PT-BR weekday name, or `""` if invalid.
 */
export function getWeekdayNamePT(dateStr) {
  const date = parseLocalDate(dateStr);
  if (!date) return "";
  return PT_WEEKDAYS_SHORT[date.getDay()];
}
