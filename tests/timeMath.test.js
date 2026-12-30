/**
 * @fileoverview Zero-dependency ES Module test suite for PontoSync
 * covering `timeMath.js` and `storage.js`.
 */

import {
  calculateAggregateStats,
  calculateDayStats,
  formatDuration,
  getISOWeekDates,
  getISOWeekKey,
  getMonthDates,
  getNextPunchLabel,
  getWeekdayNamePT,
  getWeekPresetDefaults,
  isDateInVacationPeriod,
  minutesToTime,
  parsePunchesFromText,
  parseTimeToMinutes,
  sortPunches,
  validateApprenticeDayCLT
} from "../src/js/timeMath.js";

import {
  addPunch,
  DEFAULT_SETTINGS,
  exportToCSV,
  exportToJSON,
  getWeekConfig,
  importFromJSON,
  loadState,
  removePunch,
  setWeekConfig,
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
        "Data;Dia;Status;Tipo de Dia;Batidas;Intervalo;Trabalhado;Meta;Saldo;Meta Semanal;Status CLT;Observacao",
        "CSV header"
      );
      assert(
        lines[1].startsWith("2026-04-06;Seg;normal;pratica;08:00 | 12:00 | 13:00 | 17:15;01:00;08:15;"),
        "CSV row starts with expected columns"
      );
      assert(
        lines[1].endsWith(';"Deploy; revisão"'),
        "CSV row ends with escaped semicolon note"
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
          restored.days["2026-04-06"].punches,
          state.days["2026-04-06"].punches,
          "restored punches"
        );
        assertEqual(restored.days["2026-04-06"].status, "normal", "restored status");
        assertEqual(restored.days["2026-04-06"].note, "Backup test", "restored note");
        assertEqual(restored.days["2026-04-06"].dayType, "pratica", "restored dayType");
        assertEqual(restored.days["2026-04-06"].includesTheory, false, "restored includesTheory");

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
  },
  {
    name: "getISOWeekKey & getISOWeekDates: 2026-12-29 -> 2026-W53 and 7 Mon-Sun dates",
    fn: () => {
      assertEqual(getISOWeekKey("2026-12-29"), "2026-W53", "ISO week key for 2026-12-29");
      assertEqual(getISOWeekKey("invalid"), "", "invalid date returns empty string");

      const weekDates = getISOWeekDates("2026-12-29");
      assertEqual(weekDates.length, 7, "7 days in ISO week");
      assertDeepEqual(
        weekDates,
        [
          "2026-12-28",
          "2026-12-29",
          "2026-12-30",
          "2026-12-31",
          "2027-01-01",
          "2027-01-02",
          "2027-01-03"
        ],
        "Mon-Sun dates for 2026-W53"
      );
      assertDeepEqual(getISOWeekDates("bad-date"), [], "invalid date returns empty array");
    }
  },
  {
    name: "getWeekPresetDefaults: letivo (4x4h = 960 min) and ferias (2x8h Tue/Wed = 960 min)",
    fn: () => {
      const letivo = getWeekPresetDefaults("letivo", 960);
      assertEqual(letivo.preset, "letivo", "letivo preset");
      assertEqual(letivo.weeklyTargetMinutes, 960, "letivo weekly target");
      assertDeepEqual(
        letivo.weekdayTargets,
        { 0: 0, 1: 240, 2: 240, 3: 240, 4: 240, 5: 0, 6: 0 },
        "letivo 4x4h Mon-Thu"
      );

      const ferias = getWeekPresetDefaults("ferias", 960);
      assertEqual(ferias.preset, "ferias", "ferias preset");
      assertEqual(ferias.weeklyTargetMinutes, 960, "ferias weekly target");
      assertDeepEqual(
        ferias.weekdayTargets,
        { 0: 0, 1: 0, 2: 480, 3: 480, 4: 0, 5: 0, 6: 0 },
        "ferias 2x8h Tue/Wed"
      );
    }
  },
  {
    name: "isDateInVacationPeriod: inside and outside 2026-12-26..2027-01-31",
    fn: () => {
      const period = { start: "2026-12-26", end: "2027-01-31" };
      assertEqual(isDateInVacationPeriod("2026-12-26", period), true, "start boundary");
      assertEqual(isDateInVacationPeriod("2026-12-29", period), true, "inside range");
      assertEqual(isDateInVacationPeriod("2027-01-31", period), true, "end boundary");
      assertEqual(isDateInVacationPeriod("2026-12-25", period), false, "before range");
      assertEqual(isDateInVacationPeriod("2027-02-01", period), false, "after range");
      assertEqual(isDateInVacationPeriod("2026-12-29", null), false, "null period");
    }
  },
  {
    name: "validateApprenticeDayCLT: 4h ok, 5h break Art. 71, 8h theory Art. 432, >6h/8h30 danger, interjornada",
    fn: () => {
      const settingsComplete = { ...DEFAULT_SETTINGS, fundamentalComplete: true };
      const settingsIncomplete = { ...DEFAULT_SETTINGS, fundamentalComplete: false };

      // 4h00 (08:00-12:00) -> ok (0 min break required)
      const day4h = { date: "2026-12-28", punches: ["08:00", "12:00"], dayType: "pratica" };
      const stats4h = calculateDayStats(day4h, settingsComplete);
      const clt4h = validateApprenticeDayCLT(day4h, stats4h, settingsComplete);
      assertEqual(clt4h.level, "ok", "4h00 level");
      assertEqual(clt4h.breakRequiredMinutes, 0, "4h00 breakRequiredMinutes");

      // 5h00 (08:00-13:00) without break -> warning (Art. 71 requires 15 min)
      const day5hNoBreak = { date: "2026-12-28", punches: ["08:00", "13:00"], dayType: "pratica" };
      const stats5hNoBreak = calculateDayStats(day5hNoBreak, settingsComplete);
      const clt5hNoBreak = validateApprenticeDayCLT(day5hNoBreak, stats5hNoBreak, settingsComplete);
      assertEqual(clt5hNoBreak.level, "warning", "5h00 no break level");
      assertEqual(clt5hNoBreak.breakRequiredMinutes, 15, "5h00 breakRequiredMinutes");

      // 5h00 with 20 min break -> ok
      const day5hWithBreak = {
        date: "2026-12-28",
        punches: ["08:00", "12:00", "12:20", "13:20"],
        dayType: "pratica"
      };
      const stats5hWithBreak = calculateDayStats(day5hWithBreak, settingsComplete);
      const clt5hWithBreak = validateApprenticeDayCLT(day5hWithBreak, stats5hWithBreak, settingsComplete);
      assertEqual(clt5hWithBreak.level, "ok", "5h00 with 20 min break level");

      // 8h00 (08:00-12:00, 13:00-17:00) with fundamentalComplete: true and includesTheory: true -> ok
      const day8hOk = {
        date: "2026-12-29",
        punches: ["08:00", "12:00", "13:00", "17:00"],
        dayType: "pratica",
        includesTheory: true
      };
      const stats8hOk = calculateDayStats(day8hOk, settingsComplete);
      const clt8hOk = validateApprenticeDayCLT(day8hOk, stats8hOk, settingsComplete);
      assertEqual(clt8hOk.level, "ok", "8h00 with theory level");

      // 8h00 with includesTheory: false -> warning (Art. 432, §1º)
      const day8hNoTheory = {
        date: "2026-12-29",
        punches: ["08:00", "12:00", "13:00", "17:00"],
        dayType: "pratica",
        includesTheory: false
      };
      const stats8hNoTheory = calculateDayStats(day8hNoTheory, settingsComplete);
      const clt8hNoTheory = validateApprenticeDayCLT(day8hNoTheory, stats8hNoTheory, settingsComplete);
      assertEqual(clt8hNoTheory.level, "warning", "8h00 without theory level");
      assert(
        clt8hNoTheory.reasons.some((r) => r.includes("Art. 432, §1º")),
        "8h00 without theory mentions Art. 432, §1º"
      );

      // 8h00 with fundamentalComplete: false -> danger (Acima do Limite Legal)
      const clt8hIncomplete = validateApprenticeDayCLT(day8hOk, stats8hOk, settingsIncomplete);
      assertEqual(clt8hIncomplete.level, "danger", "8h00 fundamentalComplete false level");
      assertEqual(clt8hIncomplete.label, "Acima do Limite Legal", "8h00 fundamentalComplete false label");

      // 8h30 -> danger (Acima do Limite Legal)
      const day8h30 = {
        date: "2026-12-29",
        punches: ["08:00", "12:00", "13:00", "17:30"],
        dayType: "pratica",
        includesTheory: true
      };
      const stats8h30 = calculateDayStats(day8h30, settingsComplete);
      const clt8h30 = validateApprenticeDayCLT(day8h30, stats8h30, settingsComplete);
      assertEqual(clt8h30.level, "danger", "8h30 level");
      assertEqual(clt8h30.label, "Acima do Limite Legal", "8h30 label");

      // Interjornada < 11h (prevDay ended 22:00, currDay started 08:00) -> warning
      const prevDay = { date: "2026-12-28", punches: ["18:00", "22:00"] };
      const currDay = { date: "2026-12-29", punches: ["08:00", "12:00"], dayType: "pratica" };
      const currStats = calculateDayStats(currDay, settingsComplete);
      const cltInter = validateApprenticeDayCLT(currDay, currStats, settingsComplete, prevDay);
      assertEqual(cltInter.level, "warning", "interjornada < 11h level");
      assertEqual(cltInter.interjornadaOk, false, "interjornadaOk false");
    }
  },
  {
    name: "setWeekConfig / getWeekConfig and updated exportToCSV columns",
    fn: () => {
      let state = createFreshState();
      state.settings.regime = "apprentice";
      // Default for vacation week 2026-W53 (2026-12-29 is in 2026-12-26..2027-01-31)
      const defaultVacationCfg = getWeekConfig(state, "2026-W53", "2026-12-29");
      assertEqual(defaultVacationCfg.preset, "ferias", "auto-detects ferias in vacation period");

      // Custom setWeekConfig
      state = setWeekConfig(state, "2026-W53", {
        preset: "personalizado",
        weekdayTargets: { 0: 0, 1: 300, 2: 300, 3: 300, 4: 60, 5: 0, 6: 0 },
        weeklyTargetMinutes: 960
      });
      const savedCfg = getWeekConfig(state, "2026-W53", "2026-12-29");
      assertEqual(savedCfg.preset, "personalizado", "persisted preset");
      assertEqual(savedCfg.weekdayTargets[1], 300, "persisted Monday target");

      state = upsertDay(state, "2026-12-29", {
        punches: ["08:00", "12:00", "13:00", "17:00"],
        dayType: "pratica",
        includesTheory: true,
        note: "Férias"
      });
      const csv = exportToCSV(state);
      const lines = csv.replace(/^\uFEFF/, "").split("\r\n");
      assertEqual(
        lines[0],
        "Data;Dia;Status;Tipo de Dia;Batidas;Intervalo;Trabalhado;Meta;Saldo;Meta Semanal;Status CLT;Observacao",
        "updated CSV header"
      );
      assert(lines[1].includes("pratica"), "CSV row includes Tipo de Dia");
      assert(lines[1].includes("16:00"), "CSV row includes Meta Semanal (16:00)");
      assert(lines[1].includes("OK (CLT)"), "CSV row includes Status CLT");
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
