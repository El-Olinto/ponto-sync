/**
 * @fileoverview LocalStorage persistence, state mutations, CSV/JSON export-import,
 * and demo data generation for PontoSync. Zero external dependencies.
 */

import {
  calculateDayStats,
  formatDuration,
  getISOWeekKey,
  getTodayDateStr,
  getWeekPresetDefaults,
  getWeekdayNamePT,
  isDateInVacationPeriod,
  minutesToTime,
  parseTimeToMinutes,
  sortPunches,
  validateApprenticeDayCLT
} from "./timeMath.js";

const STORAGE_KEY = "pontosync_v1";
const VALID_STATUSES = new Set(["normal", "folga", "feriado", "atestado"]);
const VALID_DAY_TYPES = new Set(["pratica", "teoria", "teoria_pratica"]);
const VALID_PRESETS = new Set(["letivo", "ferias", "personalizado"]);

/**
 * Default application settings.
 * @type {{
 *   dailyTargetMinutes: number,
 *   weekdayTargets: Record<number, number>,
 *   cltToleranceMinutes: number,
 *   lunchTargetMinutes: number,
 *   initialBalanceMinutes: number,
 *   theme: "dark"|"light",
 *   regime: "standard"|"apprentice",
 *   fundamentalComplete: boolean,
 *   weeklyTargetMinutes: number,
 *   vacationPeriod: { start: string, end: string },
 *   showApprenticeTotalBalance: boolean
 * }}
 */
export const DEFAULT_SETTINGS = {
  dailyTargetMinutes: 480,
  weekdayTargets: { 0: 0, 1: 480, 2: 480, 3: 480, 4: 480, 5: 480, 6: 0 },
  cltToleranceMinutes: 10,
  lunchTargetMinutes: 60,
  initialBalanceMinutes: 0,
  theme: "dark",
  regime: "standard",
  fundamentalComplete: true,
  weeklyTargetMinutes: 960,
  vacationPeriod: { start: "2026-12-26", end: "2027-01-31" },
  showApprenticeTotalBalance: false
};

/**
 * Creates a fresh default state object.
 *
 * @returns {{
 *   version: 1,
 *   settings: typeof DEFAULT_SETTINGS,
 *   days: Record<string, Object>,
 *   weeklyConfigs: Record<string, Object>
 * }}
 */
function createDefaultState() {
  return {
    version: 1,
    settings: {
      ...DEFAULT_SETTINGS,
      weekdayTargets: { ...DEFAULT_SETTINGS.weekdayTargets },
      vacationPeriod: { ...DEFAULT_SETTINGS.vacationPeriod }
    },
    days: {},
    weeklyConfigs: {}
  };
}

/**
 * Normalizes a settings object against `DEFAULT_SETTINGS`.
 *
 * @param {Object} rawSettings - Raw settings object.
 * @returns {typeof DEFAULT_SETTINGS} Normalized settings.
 */
function normalizeSettings(rawSettings) {
  const src = rawSettings && typeof rawSettings === "object" ? rawSettings : {};
  const rawTargets =
    src.weekdayTargets && typeof src.weekdayTargets === "object"
      ? src.weekdayTargets
      : {};

  const weekdayTargets = { ...DEFAULT_SETTINGS.weekdayTargets };
  for (let day = 0; day <= 6; day += 1) {
    if (Number.isFinite(rawTargets[day]) && rawTargets[day] >= 0) {
      weekdayTargets[day] = Math.round(rawTargets[day]);
    }
  }

  const rawVacation =
    src.vacationPeriod && typeof src.vacationPeriod === "object"
      ? src.vacationPeriod
      : {};
  const vacationStart =
    typeof rawVacation.start === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawVacation.start)
      ? rawVacation.start
      : DEFAULT_SETTINGS.vacationPeriod.start;
  const vacationEnd =
    typeof rawVacation.end === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawVacation.end)
      ? rawVacation.end
      : DEFAULT_SETTINGS.vacationPeriod.end;

  return {
    dailyTargetMinutes:
      Number.isFinite(src.dailyTargetMinutes) && src.dailyTargetMinutes >= 0
        ? Math.round(src.dailyTargetMinutes)
        : DEFAULT_SETTINGS.dailyTargetMinutes,
    weekdayTargets,
    cltToleranceMinutes:
      Number.isFinite(src.cltToleranceMinutes) && src.cltToleranceMinutes >= 0
        ? Math.round(src.cltToleranceMinutes)
        : DEFAULT_SETTINGS.cltToleranceMinutes,
    lunchTargetMinutes:
      Number.isFinite(src.lunchTargetMinutes) && src.lunchTargetMinutes >= 0
        ? Math.round(src.lunchTargetMinutes)
        : DEFAULT_SETTINGS.lunchTargetMinutes,
    initialBalanceMinutes: Number.isFinite(src.initialBalanceMinutes)
      ? Math.round(src.initialBalanceMinutes)
      : DEFAULT_SETTINGS.initialBalanceMinutes,
    theme: src.theme === "light" ? "light" : "dark",
    regime: src.regime === "apprentice" ? "apprentice" : "standard",
    fundamentalComplete:
      typeof src.fundamentalComplete === "boolean"
        ? src.fundamentalComplete
        : DEFAULT_SETTINGS.fundamentalComplete,
    weeklyTargetMinutes:
      Number.isFinite(src.weeklyTargetMinutes) && src.weeklyTargetMinutes >= 0
        ? Math.round(src.weeklyTargetMinutes)
        : DEFAULT_SETTINGS.weeklyTargetMinutes,
    vacationPeriod: { start: vacationStart, end: vacationEnd },
    showApprenticeTotalBalance:
      typeof src.showApprenticeTotalBalance === "boolean"
        ? src.showApprenticeTotalBalance
        : DEFAULT_SETTINGS.showApprenticeTotalBalance
  };
}

/**
 * Normalizes a single day record.
 *
 * @param {string} dateStr - Date key `"YYYY-MM-DD"`.
 * @param {Object} rawDay - Raw day record.
 * @returns {{
 *   date: string,
 *   punches: string[],
 *   status: string,
 *   note: string,
 *   dayType: "pratica"|"teoria"|"teoria_pratica",
 *   includesTheory: boolean
 * }}
 */
function normalizeDayRecord(dateStr, rawDay) {
  const src = rawDay && typeof rawDay === "object" ? rawDay : {};
  const status = VALID_STATUSES.has(src.status) ? src.status : "normal";
  const punches = sortPunches(src.punches);
  const note = typeof src.note === "string" ? src.note : "";
  const dayType = VALID_DAY_TYPES.has(src.dayType) ? src.dayType : "pratica";
  const includesTheory =
    dayType !== "pratica" ? true : Boolean(src.includesTheory);

  return {
    date: dateStr,
    punches,
    status,
    note,
    dayType,
    includesTheory
  };
}

/**
 * Normalizes a weekly config object.
 *
 * @param {Object} rawConfig - Raw week config.
 * @param {number} [fallbackWeeklyTarget=960] - Fallback weekly target in minutes.
 * @returns {{ preset: string, weekdayTargets: Record<number, number>, weeklyTargetMinutes: number }}
 */
function normalizeWeekConfig(rawConfig, fallbackWeeklyTarget = 960) {
  const src = rawConfig && typeof rawConfig === "object" ? rawConfig : {};
  const preset = VALID_PRESETS.has(src.preset) ? src.preset : "letivo";
  const weeklyTargetMinutes =
    Number.isFinite(src.weeklyTargetMinutes) && src.weeklyTargetMinutes >= 0
      ? Math.round(src.weeklyTargetMinutes)
      : fallbackWeeklyTarget;

  const defaults = getWeekPresetDefaults(preset, weeklyTargetMinutes);
  const rawTargets =
    src.weekdayTargets && typeof src.weekdayTargets === "object"
      ? src.weekdayTargets
      : {};
  const weekdayTargets = { ...defaults.weekdayTargets };

  for (let day = 0; day <= 6; day += 1) {
    if (Number.isFinite(rawTargets[day]) && rawTargets[day] >= 0) {
      weekdayTargets[day] = Math.round(rawTargets[day]);
    }
  }

  return {
    preset,
    weekdayTargets,
    weeklyTargetMinutes
  };
}

/**
 * Normalizes a `weeklyConfigs` map.
 *
 * @param {Object} rawWeeklyConfigs - Raw `weeklyConfigs` map.
 * @param {number} [fallbackWeeklyTarget=960] - Fallback weekly target in minutes.
 * @returns {Record<string, Object>} Normalized `weeklyConfigs` map.
 */
function normalizeWeeklyConfigs(rawWeeklyConfigs, fallbackWeeklyTarget = 960) {
  const result = {};
  if (!rawWeeklyConfigs || typeof rawWeeklyConfigs !== "object") return result;

  for (const [weekKey, cfg] of Object.entries(rawWeeklyConfigs)) {
    if (/^\d{4}-W\d{2}$/.test(weekKey)) {
      result[weekKey] = normalizeWeekConfig(cfg, fallbackWeeklyTarget);
    }
  }
  return result;
}

/**
 * Loads application state from `localStorage` under `"pontosync_v1"`.
 * Safely falls back to defaults if storage is empty, unavailable, or corrupted.
 *
 * @returns {{ version: 1, settings: typeof DEFAULT_SETTINGS, days: Record<string, Object> }}
 */
export function loadState() {
  try {
    if (typeof localStorage === "undefined") {
      return createDefaultState();
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createDefaultState();
    }

    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return createDefaultState();
    }

    const settings = normalizeSettings(parsed.settings);
    const days = {};
    if (parsed.days && typeof parsed.days === "object") {
      for (const [dateStr, dayRecord] of Object.entries(parsed.days)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
          days[dateStr] = normalizeDayRecord(dateStr, dayRecord);
        }
      }
    }
    const weeklyConfigs = normalizeWeeklyConfigs(
      parsed.weeklyConfigs,
      settings.weeklyTargetMinutes
    );

    return {
      version: 1,
      settings,
      days,
      weeklyConfigs
    };
  } catch {
    return createDefaultState();
  }
}

/**
 * Persists application state to `localStorage` under `"pontosync_v1"`.
 *
 * @param {Object} state - Application state object.
 * @returns {boolean} `true` if saved successfully, `false` otherwise.
 */
export function saveState(state) {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/**
 * Creates or updates a day record cleanly, sorts its punches, and persists state.
 *
 * @param {Object} state - Current application state.
 * @param {string} dateStr - Target date `"YYYY-MM-DD"`.
 * @param {Object} patch - Partial day fields (`punches`, `status`, `note`).
 * @returns {Object} Updated application state.
 */
export function upsertDay(state, dateStr, patch = {}) {
  const existing = state.days?.[dateStr] || {
    date: dateStr,
    punches: [],
    status: "normal",
    note: ""
  };

  const merged = normalizeDayRecord(dateStr, {
    ...existing,
    ...patch,
    date: dateStr
  });

  const nextState = {
    ...state,
    days: {
      ...state.days,
      [dateStr]: merged
    }
  };

  saveState(nextState);
  return nextState;
}

/**
 * Adds a normalized `"HH:MM"` punch to the given date, sorts punches, and saves.
 * If `timeStr` is invalid, returns `state` unchanged.
 *
 * @param {Object} state - Current application state.
 * @param {string} dateStr - Target date `"YYYY-MM-DD"`.
 * @param {string} timeStr - Punch time string (`"HH:MM"` or `"H:MM"`).
 * @returns {Object} Updated application state.
 */
export function addPunch(state, dateStr, timeStr) {
  const mins = parseTimeToMinutes(timeStr);
  if (mins === null) return state;

  const normalizedTime = minutesToTime(mins);
  const existing = state.days?.[dateStr] || {
    date: dateStr,
    punches: [],
    status: "normal",
    note: ""
  };

  const nextPunches = sortPunches([...existing.punches, normalizedTime]);
  return upsertDay(state, dateStr, { punches: nextPunches });
}

/**
 * Removes a punch at `index` from the given date and saves.
 *
 * @param {Object} state - Current application state.
 * @param {string} dateStr - Target date `"YYYY-MM-DD"`.
 * @param {number} index - Zero-based index of the punch to remove.
 * @returns {Object} Updated application state.
 */
export function removePunch(state, dateStr, index) {
  const existing = state.days?.[dateStr];
  if (!existing || !Array.isArray(existing.punches)) return state;
  if (index < 0 || index >= existing.punches.length) return state;

  const nextPunches = existing.punches.filter((_, i) => i !== index);
  return upsertDay(state, dateStr, { punches: nextPunches });
}

/**
 * Replaces a punch at `index` with `newTimeStr`, sorts punches, and saves.
 * If `newTimeStr` or `index` is invalid, returns `state` unchanged.
 *
 * @param {Object} state - Current application state.
 * @param {string} dateStr - Target date `"YYYY-MM-DD"`.
 * @param {number} index - Zero-based index of the punch to update.
 * @param {string} newTimeStr - New time string (`"HH:MM"` or `"H:MM"`).
 * @returns {Object} Updated application state.
 */
export function updatePunch(state, dateStr, index, newTimeStr) {
  const mins = parseTimeToMinutes(newTimeStr);
  if (mins === null) return state;

  const existing = state.days?.[dateStr];
  if (!existing || !Array.isArray(existing.punches)) return state;
  if (index < 0 || index >= existing.punches.length) return state;

  const normalizedTime = minutesToTime(mins);
  const nextPunches = existing.punches.map((p, i) =>
    i === index ? normalizedTime : p
  );

  return upsertDay(state, dateStr, { punches: sortPunches(nextPunches) });
}

/**
 * Returns the week configuration for `weekKey`, falling back to preset defaults
 * (automatically selecting `"ferias"` if `dateStrForDefault` is in `settings.vacationPeriod`).
 *
 * @param {Object} state - Application state.
 * @param {string} weekKey - ISO week key `"YYYY-Www"`.
 * @param {string} [dateStrForDefault] - Optional `"YYYY-MM-DD"` date to detect vacation period.
 * @returns {{ preset: string, weekdayTargets: Record<number, number>, weeklyTargetMinutes: number }}
 */
export function getWeekConfig(state, weekKey, dateStrForDefault) {
  const existing = state?.weeklyConfigs?.[weekKey];
  if (existing) {
    return existing;
  }
  const settings = state?.settings || DEFAULT_SETTINGS;
  const inVacation =
    dateStrForDefault && isDateInVacationPeriod(dateStrForDefault, settings.vacationPeriod);
  const preset = inVacation ? "ferias" : "letivo";
  return getWeekPresetDefaults(preset, settings.weeklyTargetMinutes ?? 960);
}

/**
 * Sets and persists the week configuration for a given ISO week key.
 *
 * @param {Object} state - Current application state.
 * @param {string} weekKey - ISO week key `"YYYY-Www"`.
 * @param {Object} config - Week configuration (`preset`, `weekdayTargets`, `weeklyTargetMinutes`).
 * @returns {Object} Updated application state.
 */
export function setWeekConfig(state, weekKey, config) {
  if (!/^\d{4}-W\d{2}$/.test(weekKey)) return state;
  const fallbackTarget = state?.settings?.weeklyTargetMinutes ?? 960;
  const normalized = normalizeWeekConfig(config, fallbackTarget);
  const nextState = {
    ...state,
    weeklyConfigs: {
      ...(state.weeklyConfigs || {}),
      [weekKey]: normalized
    }
  };
  saveState(nextState);
  return nextState;
}

/**
 * Escapes a CSV field for semicolon-delimited Excel export.
 *
 * @param {string} value - Field value.
 * @returns {string} Escaped CSV cell.
 */
function escapeCsvCell(value) {
  const str = String(value ?? "");
  if (/[;"\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates a UTF-8 BOM + semicolon-separated CSV string formatted for Brazilian Excel.
 * Header: `Data;Dia;Status;Tipo de Dia;Batidas;Intervalo;Trabalhado;Meta;Saldo;Meta Semanal;Status CLT;Observacao`
 *
 * @param {Object} state - Application state.
 * @returns {string} CSV content with leading UTF-8 BOM (`\uFEFF`).
 */
export function exportToCSV(state) {
  const header =
    "Data;Dia;Status;Tipo de Dia;Batidas;Intervalo;Trabalhado;Meta;Saldo;Meta Semanal;Status CLT;Observacao";
  const days = state?.days || {};
  const settings = state?.settings || DEFAULT_SETTINGS;

  const sortedDates = Object.keys(days).sort();
  const rows = [header];

  for (let i = 0; i < sortedDates.length; i += 1) {
    const dateStr = sortedDates[i];
    const day = days[dateStr];
    if (!day) continue;

    const prevDateStr = i > 0 ? sortedDates[i - 1] : null;
    const prevDay = prevDateStr ? days[prevDateStr] : null;
    const weekKey = getISOWeekKey(dateStr);
    const weekConfig = weekKey ? getWeekConfig(state, weekKey, dateStr) : null;

    const stats = calculateDayStats({ ...day, date: dateStr }, settings, null, weekConfig);
    const weekday = getWeekdayNamePT(dateStr);
    const dayType = day.dayType || "pratica";
    const punchesStr = Array.isArray(day.punches) ? day.punches.join(" | ") : "";
    const lunchStr = formatDuration(stats.lunchMinutes);
    const workedStr = formatDuration(stats.workedMinutes);
    const targetStr = formatDuration(stats.targetMinutes);
    const balanceStr = formatDuration(stats.balanceMinutes, { signed: true });
    const weekTargetStr = formatDuration(
      weekConfig?.weeklyTargetMinutes ?? settings.weeklyTargetMinutes ?? 960
    );
    const cltStatus =
      settings.regime === "apprentice"
        ? validateApprenticeDayCLT(day, stats, settings, prevDay).label
        : "-";
    const noteStr = escapeCsvCell(day.note || "");

    rows.push(
      [
        dateStr,
        weekday,
        stats.status,
        dayType,
        escapeCsvCell(punchesStr),
        lunchStr,
        workedStr,
        targetStr,
        balanceStr,
        weekTargetStr,
        escapeCsvCell(cltStatus),
        noteStr
      ].join(";")
    );
  }

  return `\uFEFF${rows.join("\r\n")}`;
}

/**
 * Serializes the full application state as a formatted JSON string for backup.
 *
 * @param {Object} state - Application state.
 * @returns {string} Pretty-printed JSON backup string.
 */
export function exportToJSON(state) {
  const settings = normalizeSettings(state?.settings);
  return JSON.stringify(
    {
      version: 1,
      settings,
      days: state?.days || {},
      weeklyConfigs: normalizeWeeklyConfigs(state?.weeklyConfigs, settings.weeklyTargetMinutes)
    },
    null,
    2
  );
}

/**
 * Validates and imports a JSON backup string, persists it, and returns the restored state.
 * Throws an `Error` if the JSON is malformed or does not match the expected schema.
 *
 * @param {string} jsonStr - JSON backup string.
 * @returns {{
 *   version: 1,
 *   settings: typeof DEFAULT_SETTINGS,
 *   days: Record<string, Object>,
 *   weeklyConfigs: Record<string, Object>
 * }}
 */
export function importFromJSON(jsonStr) {
  if (typeof jsonStr !== "string" || jsonStr.trim() === "") {
    throw new Error("Arquivo JSON vazio.");
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    throw new Error("JSON inválido. Verifique o arquivo selecionado.");
  }

  if (!parsed || typeof parsed !== "object" || typeof parsed.days !== "object" || Array.isArray(parsed.days)) {
    throw new Error("Formato de backup inválido: campo 'days' ausente.");
  }

  const settings = normalizeSettings(parsed.settings);
  const days = {};

  for (const [dateStr, rawDay] of Object.entries(parsed.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
    days[dateStr] = normalizeDayRecord(dateStr, rawDay);
  }

  const weeklyConfigs = normalizeWeeklyConfigs(
    parsed.weeklyConfigs,
    settings.weeklyTargetMinutes
  );

  const nextState = {
    version: 1,
    settings,
    days,
    weeklyConfigs
  };

  saveState(nextState);
  return nextState;
}

/**
 * Generates realistic 10-day sample data ending on `todayStr` without persisting it.
 * Useful for letting users preview PontoSync before entering their own punches.
 *
 * @param {string} [todayStr] - Reference end date `"YYYY-MM-DD"` (defaults to today).
 * @returns {{ version: 1, settings: typeof DEFAULT_SETTINGS, days: Record<string, Object> }}
 */
export function generateDemoData(todayStr = getTodayDateStr()) {
  const match = String(todayStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const baseDate = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();

  const weekdayTemplates = [
    { punches: ["08:02", "12:04", "13:05", "17:58"], status: "normal", note: "" },
    { punches: ["07:55", "12:00", "13:00", "18:15"], status: "normal", note: "Entrega de sprint" },
    { punches: ["08:08", "12:02", "13:04", "18:01"], status: "normal", note: "" },
    { punches: ["08:00", "12:00", "13:02", "17:52"], status: "normal", note: "" },
    { punches: ["08:04", "12:10", "13:12", "18:22"], status: "normal", note: "Reunião de alinhamento" },
    { punches: ["07:58", "12:01", "13:00", "17:59"], status: "normal", note: "" },
    { punches: ["08:05", "12:00", "13:03", "18:10"], status: "normal", note: "" }
  ];

  const days = {};
  let templateIdx = 0;

  for (let offset = 9; offset >= 0; offset -= 1) {
    const d = new Date(
      baseDate.getFullYear(),
      baseDate.getMonth(),
      baseDate.getDate() - offset
    );
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const dayNum = String(d.getDate()).padStart(2, "0");
    const dateStr = `${y}-${m}-${dayNum}`;
    const dow = d.getDay();

    if (offset === 0) {
      // Today: open shift after lunch to showcase live timer & projected exit
      days[dateStr] = {
        date: dateStr,
        punches: dow === 0 || dow === 6 ? [] : ["08:03", "12:01", "13:04"],
        status: dow === 0 || dow === 6 ? "folga" : "normal",
        note: dow === 0 || dow === 6 ? "Fim de semana" : "Expediente em andamento"
      };
    } else if (dow === 0 || dow === 6) {
      days[dateStr] = {
        date: dateStr,
        punches: [],
        status: "folga",
        note: "Descanso semanal"
      };
    } else {
      const tpl = weekdayTemplates[templateIdx % weekdayTemplates.length];
      templateIdx += 1;
      days[dateStr] = {
        date: dateStr,
        punches: [...tpl.punches],
        status: tpl.status,
        note: tpl.note
      };
    }
  }

  return {
    version: 1,
    settings: {
      ...DEFAULT_SETTINGS,
      weekdayTargets: { ...DEFAULT_SETTINGS.weekdayTargets },
      vacationPeriod: { ...DEFAULT_SETTINGS.vacationPeriod }
    },
    days,
    weeklyConfigs: {}
  };
}
