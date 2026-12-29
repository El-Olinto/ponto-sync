/**
 * @fileoverview Zero-dependency ES Module test suite for PontoSync
 * covering `timeMath.js` and `storage.js`.
 */

import {
  calculateAggregateStats,
  calculateDayStats,
  formatDuration,
  getMonthDates,
  getNextPunchLabel,
  getWeekdayNamePT,
  minutesToTime,
  parsePunchesFromText,
  parseTimeToMinutes,
  sortPunches
} from "../src/js/timeMath.js";

import {
  addPunch,
  DEFAULT_SETTINGS,
  exportToCSV,
  exportToJSON,
  importFromJSON,
  loadState,
  removePunch,
  updatePunch,
  upsertDay
} from "../src/js/storage.js";

function assert(condition, message) {
  if (!condition) {
    throw new Error(message || "Assertion failed");
  }
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(
      `${message ? message + ": " : ""}expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
    );
  }
}

function assertDeepEqual(actual, expected, message) {
  const actualJson = JSON.stringify(actual);
  const expectedJson = JSON.stringify(expected);
  if (actualJson !== expectedJson) {
    throw new Error(
      `${message ? message + ": " : ""}expected ${expectedJson}, got ${actualJson}`
    );
  }
}

function assertThrows(fn, expectedSubstring, message) {
  let threw = false;
  try {
    fn();
  } catch (err) {
    threw = true;
    if (expectedSubstring && !String(err.message || err).includes(expectedSubstring)) {
      throw new Error(
        `${message ? message + ": " : ""}expected error containing "${expectedSubstring}", got "${err.message}"`
      );
    }
  }
  if (!threw) {
    throw new Error(`${message ? message + ": " : ""}expected function to throw`);
  }
}

function createFreshState() {
  return {
    version: 1,
    settings: {
      ...DEFAULT_SETTINGS,
      weekdayTargets: { ...DEFAULT_SETTINGS.weekdayTargets }
    },
    days: {}
  };
}

const TESTS = [
  {
    name: "parseTimeToMinutes: valid and boundary inputs (00:00, 23:59, 8:05)",
    fn: () => {
      assertEqual(parseTimeToMinutes("00:00"), 0, "00:00");
      assertEqual(parseTimeToMinutes("23:59"), 1439, "23:59");
      assertEqual(parseTimeToMinutes("8:05"), 485, "single-digit hour");
      assertEqual(parseTimeToMinutes(" 09:30 "), 570, "trimmed input");
    }
  },
  {
    name: "parseTimeToMinutes: invalid strings return null",
    fn: () => {
      assertEqual(parseTimeToMinutes("25:00"), null, "25:00");
      assertEqual(parseTimeToMinutes("24:00"), null, "24:00");
      assertEqual(parseTimeToMinutes("12:60"), null, "12:60");
      assertEqual(parseTimeToMinutes("abc"), null, "abc");
      assertEqual(parseTimeToMinutes(""), null, "empty string");
      assertEqual(parseTimeToMinutes(null), null, "null");
      assertEqual(parseTimeToMinutes(480), null, "number");
    }
  },
  {
    name: "minutesToTime: formats and wraps safely",
    fn: () => {
      assertEqual(minutesToTime(0), "00:00", "midnight");
      assertEqual(minutesToTime(1439), "23:59", "end of day");
      assertEqual(minutesToTime(1440), "00:00", "wrap 1440");
      assertEqual(minutesToTime(-60), "23:00", "wrap negative");
      assertEqual(minutesToTime(485), "08:05", "08:05");
      assertEqual(minutesToTime(NaN), "00:00", "NaN fallback");
    }
  },
  {
    name: "formatDuration: positive, negative, zero, signed, compact",
    fn: () => {
      assertEqual(formatDuration(480), "08:00", "positive standard");
      assertEqual(formatDuration(485, { signed: true }), "+08:05", "positive signed");
      assertEqual(formatDuration(-75), "-01:15", "negative standard");
      assertEqual(
        formatDuration(-75, { signed: true, compact: true }),
        "-01h 15m",
        "negative compact signed"
      );
      assertEqual(formatDuration(0), "00:00", "zero");
      assertEqual(formatDuration(0, { signed: true }), "00:00", "zero signed has no +");
      assertEqual(formatDuration(90, { compact: true }), "01h 30m", "positive compact");
      assertEqual(formatDuration(90, { signed: true, compact: true }), "+01h 30m", "positive compact signed");
    }
  },
  {
    name: "parsePunchesFromText: spaces, commas, newlines, single-digit, duplicates, sorting",
    fn: () => {
      const raw = "17:30, 8:05\n12:00 13:05\t08:05, 99:99, 12:00";
      assertDeepEqual(
        parsePunchesFromText(raw),
        ["08:05", "12:00", "13:05", "17:30"],
        "parsed, normalized, deduplicated, sorted"
      );
      assertDeepEqual(parsePunchesFromText(""), [], "empty text");
      assertDeepEqual(parsePunchesFromText("sem horários"), [], "no times");
    }
  },
  {
    name: "sortPunches: filters invalid entries and sorts ascending",
    fn: () => {
      assertDeepEqual(
        sortPunches(["18:00", "8:00", "invalid", "12:30"]),
        ["08:00", "12:30", "18:00"],
        "sorted punches"
      );
    }
  },
  {
    name: "getNextPunchLabel: 0, 1, 2, 3, 4+",
    fn: () => {
      assertEqual(getNextPunchLabel(0), "Entrada", "0 punches");
      assertEqual(getNextPunchLabel(1), "Saída Almoço", "1 punch");
      assertEqual(getNextPunchLabel(2), "Volta Almoço", "2 punches");
      assertEqual(getNextPunchLabel(3), "Saída", "3 punches");
      assertEqual(getNextPunchLabel(4), "Entrada Extra", "4 punches");
      assertEqual(getNextPunchLabel(5), "Saída Extra", "5 punches");
    }
  },
  {
    name: "calculateDayStats: full 4-punch day (exact 08:00, overtime, deficit)",
    fn: () => {
      const exact = calculateDayStats({
        date: "2026-04-06",
        punches: ["08:00", "12:00", "13:00", "17:00"],
        status: "normal"
      });
      assertEqual(exact.workedMinutes, 480, "exact worked");
      assertEqual(exact.lunchMinutes, 60, "lunch");
      assertEqual(exact.targetMinutes, 480, "target");
      assertEqual(exact.balanceMinutes, 0, "exact balance");
      assertEqual(exact.isOpen, false, "closed shift");

      const overtime = calculateDayStats({
        date: "2026-04-06",
        punches: ["08:00", "12:00", "13:00", "17:20"],
        status: "normal"
      });
      assertEqual(overtime.workedMinutes, 500, "overtime worked");
      assertEqual(overtime.balanceMinutes, 20, "overtime balance");

      const deficit = calculateDayStats({
        date: "2026-04-06",
        punches: ["08:00", "12:00", "13:00", "16:40"],
        status: "normal"
      });
      assertEqual(deficit.workedMinutes, 460, "deficit worked");
      assertEqual(deficit.balanceMinutes, -20, "deficit balance");
    }
  },
  {
    name: "calculateDayStats: CLT 10-minute tolerance",
    fn: () => {
      const plus8 = calculateDayStats({
        date: "2026-04-06",
        punches: ["08:00", "12:00", "13:00", "17:08"]
      });
      assertEqual(plus8.rawBalanceMinutes, 8, "+8 raw");
      assertEqual(plus8.balanceMinutes, 0, "+8 tolerated to 0");

      const plus11 = calculateDayStats({
        date: "2026-04-06",
        punches: ["08:00", "12:00", "13:00", "17:11"]
      });
      assertEqual(plus11.rawBalanceMinutes, 11, "+11 raw");
      assertEqual(plus11.balanceMinutes, 11, "+11 exceeds tolerance");

      const minus10 = calculateDayStats({
        date: "2026-04-06",
        punches: ["08:00", "12:00", "13:00", "16:50"]
      });
      assertEqual(minus10.rawBalanceMinutes, -10, "-10 raw");
      assertEqual(minus10.balanceMinutes, 0, "-10 tolerated to 0");

      const minus15 = calculateDayStats({
        date: "2026-04-06",
        punches: ["08:00", "12:00", "13:00", "16:45"]
      });
      assertEqual(minus15.rawBalanceMinutes, -15, "-15 raw");
      assertEqual(minus15.balanceMinutes, -15, "-15 exceeds tolerance");
    }
  },
  {
    name: "calculateDayStats: open shift with 1 punch and 3 punches",
    fn: () => {
      // 1 punch at 08:00 (480), now = 10:00 (600) -> 120 live, exit 16:00 (960), with lunch 17:00 (1020)
      const onePunch = calculateDayStats(
        { date: "2026-04-06", punches: ["08:00"] },
        { dailyTargetMinutes: 480, lunchTargetMinutes: 60 },
        600
      );
      assertEqual(onePunch.isOpen, true, "1 punch isOpen");
      assertEqual(onePunch.completedMinutes, 0, "1 punch completed");
      assertEqual(onePunch.liveMinutes, 120, "1 punch live");
      assertEqual(onePunch.workedMinutes, 120, "1 punch worked");
      assertEqual(onePunch.projectedExitMinutes, 960, "1 punch projected exit");
      assertEqual(onePunch.projectedExitWithLunchMinutes, 1020, "1 punch projected exit with lunch");

      // 3 punches at 08:00-12:00 (240m) + 13:00, now = 15:00 (900) -> 120 live, 360 worked, exit 17:00 (1020)
      const threePunches = calculateDayStats(
        { date: "2026-04-06", punches: ["08:00", "12:00", "13:00"] },
        { dailyTargetMinutes: 480, lunchTargetMinutes: 60 },
        900
      );
      assertEqual(threePunches.isOpen, true, "3 punches isOpen");
      assertEqual(threePunches.completedMinutes, 240, "3 punches completed");
      assertEqual(threePunches.liveMinutes, 120, "3 punches live");
      assertEqual(threePunches.workedMinutes, 360, "3 punches worked");
      assertEqual(threePunches.lunchMinutes, 60, "3 punches lunch");
      assertEqual(threePunches.projectedExitMinutes, 1020, "3 punches projected exit");
      assertEqual(threePunches.projectedExitWithLunchMinutes, null, "3 punches no lunch projection");
    }
  },
  {
    name: "calculateDayStats: folga, feriado, atestado have target 0 and positive balance if worked",
    fn: () => {
      for (const status of ["folga", "feriado", "atestado"]) {
        const emptyDay = calculateDayStats({ date: "2026-04-06", punches: [], status });
        assertEqual(emptyDay.targetMinutes, 0, `${status} target 0`);
        assertEqual(emptyDay.balanceMinutes, 0, `${status} empty balance 0`);

        const workedDay = calculateDayStats({
          date: "2026-04-06",
          punches: ["09:00", "12:00"],
          status
        });
        assertEqual(workedDay.targetMinutes, 0, `${status} worked target 0`);
        assertEqual(workedDay.workedMinutes, 180, `${status} worked minutes`);
        assertEqual(workedDay.balanceMinutes, 180, `${status} all worked is positive balance`);
      }
    }
  },
  {
    name: "calculateDayStats: weekend defaults to target 0",
    fn: () => {
      const saturday = calculateDayStats({
        date: "2026-04-04",
        punches: ["09:00", "13:00"]
      });
      assertEqual(saturday.targetMinutes, 0, "Saturday target 0");
      assertEqual(saturday.balanceMinutes, 240, "Saturday overtime");

      const sunday = calculateDayStats({
        date: "2026-04-05",
        punches: []
      });
      assertEqual(sunday.targetMinutes, 0, "Sunday target 0");
      assertEqual(sunday.balanceMinutes, 0, "Sunday balance 0");
    }
  },
  {
    name: "calculateAggregateStats: monthly totals, weekly totals, initialBalanceMinutes",
    fn: () => {
      const daysMap = {
        "2026-03-31": {
          date: "2026-03-31",
          punches: ["08:00", "12:00", "13:00", "17:30"], // +30m
          status: "normal"
        },
        "2026-04-06": {
          date: "2026-04-06",
          punches: ["08:00", "12:00", "13:00", "17:15"], // +15m, 495m worked
          status: "normal"
        },
        "2026-04-07": {
          date: "2026-04-07",
          punches: ["08:00", "12:00", "13:00", "17:00"], // 0m, 480m worked
          status: "normal"
        }
      };

      const agg = calculateAggregateStats(
        daysMap,
        { dailyTargetMinutes: 480, cltToleranceMinutes: 10, initialBalanceMinutes: 60 },
        { year: 2026, month: 4, todayStr: "2026-04-08" }
      );

      assertEqual(agg.totalBalanceMinutes, 105, "totalBalanceMinutes (60 + 30 + 15)");
      assertEqual(agg.monthWorkedMinutes, 975, "monthWorkedMinutes");
      assertEqual(agg.monthTargetMinutes, 960, "monthTargetMinutes");
      assertEqual(agg.monthBalanceMinutes, 15, "monthBalanceMinutes");
      assertEqual(agg.monthWorkedDays, 2, "monthWorkedDays");
      assertEqual(agg.weekWorkedMinutes, 975, "weekWorkedMinutes");
      assertEqual(agg.weekBalanceMinutes, 15, "weekBalanceMinutes");
      assertEqual(agg.averageDailyMinutes, 488, "averageDailyMinutes");
    }
  },
  {
    name: "getMonthDates & getWeekdayNamePT helpers",
    fn: () => {
      const feb2024 = getMonthDates(2024, 2);
      assertEqual(feb2024.length, 29, "leap year Feb has 29 days");
      assertEqual(feb2024[0], "2024-02-01", "first day");
      assertEqual(feb2024[28], "2024-02-29", "last day");
      assertEqual(getWeekdayNamePT("2026-04-06"), "Seg", "Monday in PT");
      assertEqual(getWeekdayNamePT("invalid"), "", "invalid date weekday");
    }
  },
  {
    name: "storage.js: upsertDay, addPunch, removePunch, updatePunch",
    fn: () => {
      const hasLS = typeof localStorage !== "undefined";
      const backup = hasLS ? localStorage.getItem("pontosync_v1") : null;
      try {
        let state = createFreshState();
        state = upsertDay(state, "2026-04-06", {
          punches: ["12:00", "8:00"],
          status: "normal",
          note: "Teste"
        });
        assertDeepEqual(
          state.days["2026-04-06"].punches,
          ["08:00", "12:00"],
          "upsertDay normalizes and sorts punches"
        );
        assertEqual(state.days["2026-04-06"].note, "Teste", "upsertDay preserves note");

        state = addPunch(state, "2026-04-06", "13:05");
        assertDeepEqual(
          state.days["2026-04-06"].punches,
          ["08:00", "12:00", "13:05"],
          "addPunch appends and sorts"
        );

        state = updatePunch(state, "2026-04-06", 1, "11:55");
        assertDeepEqual(
          state.days["2026-04-06"].punches,
          ["08:00", "11:55", "13:05"],
          "updatePunch updates index and sorts"
        );

        state = removePunch(state, "2026-04-06", 0);
        assertDeepEqual(
          state.days["2026-04-06"].punches,
          ["11:55", "13:05"],
          "removePunch removes index"
        );

        if (hasLS) {
          const loaded = loadState();
          assertDeepEqual(loaded.days["2026-04-06"].punches, ["11:55", "13:05"], "persisted in localStorage");
        }
      } finally {
        if (hasLS) {
          if (backup === null) localStorage.removeItem("pontosync_v1");
          else localStorage.setItem("pontosync_v1", backup);
        }
      }
    }
  },
  {
    name: "storage.js: exportToCSV includes UTF-8 BOM and semicolon separator",
    fn: () => {
      let state = createFreshState();
      state = {
        ...state,
        days: {
          "2026-04-06": {
            date: "2026-04-06",
            punches: ["08:00", "12:00", "13:00", "17:15"],
            status: "normal",
            note: "Deploy; revisão"
          }
        }
      };

      const csv = exportToCSV(state);
      assert(csv.startsWith("\uFEFF"), "CSV starts with UTF-8 BOM");
      const lines = csv.slice(1).split("\r\n");
      assertEqual(
        lines[0],
        "Data;Dia;Status;Batidas;Trabalhado;Meta;Saldo;Observacao",
        "CSV header"
      );
      assertEqual(
        lines[1],
        '2026-04-06;Seg;normal;08:00 | 12:00 | 13:00 | 17:15;08:15;08:00;+00:15;"Deploy; revisão"',
        "CSV row with escaped semicolon"
      );
    }
  },
  {
    name: "storage.js: exportToJSON & importFromJSON round-trip and invalid JSON rejection",
    fn: () => {
      const hasLS = typeof localStorage !== "undefined";
      const backup = hasLS ? localStorage.getItem("pontosync_v1") : null;
      try {
        const state = createFreshState();
        state.settings.initialBalanceMinutes = 90;
        state.days["2026-04-06"] = {
          date: "2026-04-06",
          punches: ["08:00", "12:00", "13:00", "17:00"],
          status: "normal",
          note: "Backup test"
        };

        const json = exportToJSON(state);
        const restored = importFromJSON(json);

        assertEqual(restored.settings.initialBalanceMinutes, 90, "restored initialBalanceMinutes");
        assertDeepEqual(
          restored.days["2026-04-06"],
          state.days["2026-04-06"],
          "restored day record"
        );

        assertThrows(() => importFromJSON(""), "vazio", "empty JSON rejected");
        assertThrows(() => importFromJSON("{invalid"), "JSON inválido", "malformed JSON rejected");
        assertThrows(() => importFromJSON('{"settings":{}}'), "days", "missing days rejected");
      } finally {
        if (hasLS) {
          if (backup === null) localStorage.removeItem("pontosync_v1");
          else localStorage.setItem("pontosync_v1", backup);
        }
      }
    }
  }
];

/**
 * Runs all unit tests and returns a structured summary.
 * @returns {{ passed: number, failed: number, results: Array<{ name: string, ok: boolean, error: string|null }> }}
 */
export function runAllTests() {
  const results = [];
  let passed = 0;
  let failed = 0;

  for (const test of TESTS) {
    try {
      test.fn();
      passed += 1;
      results.push({ name: test.name, ok: true, error: null });
    } catch (err) {
      failed += 1;
      results.push({
        name: test.name,
        ok: false,
        error: err && err.message ? err.message : String(err)
      });
    }
  }

  console.info(
    `[PontoSync Tests] ${passed}/${TESTS.length} passed, ${failed} failed.`
  );
  if (failed > 0) {
    for (const r of results.filter((x) => !x.ok)) {
      console.error(`FAIL: ${r.name} -> ${r.error}`);
    }
  }

  return { passed, failed, results };
}
