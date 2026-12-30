import {
  calculateAggregateStats,
  calculateDayStats,
  formatDuration,
  getISOWeekKey,
  getMonthDates,
  getNextPunchLabel,
  getTodayDateStr,
  getWeekPresetDefaults,
  getWeekdayNamePT,
  minutesToTime,
  parsePunchesFromText,
  parseTimeToMinutes,
  sortPunches,
  validateApprenticeDayCLT
} from "./timeMath.js";
import {
  DEFAULT_SETTINGS,
  addPunch,
  exportToCSV,
  exportToJSON,
  generateDemoData,
  getWeekConfig,
  importFromJSON,
  loadState,
  removePunch,
  saveState,
  setWeekConfig,
  updatePunch,
  upsertDay
} from "./storage.js";

const PT_MONTHS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro"
];

const PT_WEEKDAYS_FULL = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado"
];

const STATUS_LABELS = {
  normal: "Normal",
  folga: "Folga",
  feriado: "Feriado",
  atestado: "Atestado"
};

const DAY_TYPE_LABELS = {
  pratica: "Prática",
  teoria: "Teoria",
  teoria_pratica: "Teoria + Prática"
};

function getPrevDateStr(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d - 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
    dt.getDate()
  ).padStart(2, "0")}`;
}

function getCltBadgeIcon(level) {
  if (level === "danger") return "🔴";
  if (level === "warning") return "🟡";
  return "🟢";
}

let appState = loadState();
let viewYear = new Date().getFullYear();
let viewMonth = new Date().getMonth() + 1;
let activeFilter = "all";
let quickTimeUserEdited = false;
let lastRenderedMinute = -1;
let editModalDraftPunches = [];

const $ = (id) => document.getElementById(id);

function getNowMinutes() {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

function getCurrentHHMM() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function formatSignedInput(minutes) {
  return formatDuration(minutes, { signed: true });
}

function parseSignedBalanceToMinutes(str) {
  if (typeof str !== "string") return null;
  const trimmed = str.trim();
  if (!trimmed) return 0;
  const match = trimmed.match(/^([+-])?(\d{1,3}):(\d{2})$/);
  if (!match) return null;
  const sign = match[1] === "-" ? -1 : 1;
  const hours = Number(match[2]);
  const mins = Number(match[3]);
  if (!Number.isInteger(hours) || !Number.isInteger(mins) || mins < 0 || mins > 59) {
    return null;
  }
  return sign * (hours * 60 + mins);
}

function formatDateBR(dateStr) {
  const [y, m, d] = dateStr.split("-");
  return `${d}/${m}/${y}`;
}

function formatFullDatePT(date) {
  const wd = PT_WEEKDAYS_FULL[date.getDay()];
  const day = date.getDate();
  const month = PT_MONTHS[date.getMonth()];
  const year = date.getFullYear();
  return `${wd}, ${day} de ${month} de ${year}`;
}

function showToast(message, type = "success") {
  const container = $("toast-container");
  const toast = document.createElement("div");
  toast.className = `toast ${type === "error" ? "toast-error" : type === "info" ? "toast-info" : ""}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(6px)";
    toast.style.transition = "all 180ms ease";
    setTimeout(() => toast.remove(), 200);
  }, 3200);
}

function applyTheme(theme) {
  const safeTheme = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", safeTheme);
}

function applyBalanceClass(el, minutes) {
  el.classList.remove("val-positive", "val-negative", "val-neutral");
  if (minutes > 0) {
    el.classList.add("val-positive");
  } else if (minutes < 0) {
    el.classList.add("val-negative");
  } else {
    el.classList.add("val-neutral");
  }
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* ==========================================================================
   Rendering: KPIs, Hero (Today), Espelho Mensal
   ========================================================================== */

function renderKPIs() {
  const todayStr = getTodayDateStr();
  const nowMinutes = getNowMinutes();
  const todayRecord = appState.days[todayStr] || {
    date: todayStr,
    punches: [],
    status: "normal",
    note: ""
  };

  const todayWeekKey = getISOWeekKey(todayStr);
  const todayWeekConfig = todayWeekKey ? getWeekConfig(appState, todayWeekKey, todayStr) : null;
  const todayStats = calculateDayStats(todayRecord, appState.settings, nowMinutes, todayWeekConfig);
  const agg = calculateAggregateStats(appState.days, appState.settings, {
    year: viewYear,
    month: viewMonth,
    todayStr,
    nowMinutes,
    weeklyConfigs: appState.weeklyConfigs
  });

  const isApprentice = appState.settings.regime === "apprentice";

  // 1. Banco de Horas Total / Saldo da Meta Semanal
  const totalEl = $("kpi-total-balance");
  const totalLabelEl = $("kpi-total-label");
  const totalBadgeEl = $("kpi-total-badge");
  const totalSubEl = $("kpi-total-sub");

  if (isApprentice) {
    const weeklyBal = agg.weekWorkedMinutes - agg.weekTargetMinutes;
    totalLabelEl.textContent = "Saldo da Meta Semanal";
    totalBadgeEl.textContent = "Meta Semanal";
    totalEl.textContent = formatDuration(weeklyBal, { signed: true });
    applyBalanceClass(totalEl, weeklyBal);

    const metaText = `Meta: ${formatDuration(agg.weekTargetMinutes, { compact: true })}`;
    if (appState.settings.showApprenticeTotalBalance) {
      totalSubEl.textContent = `${metaText} · Histórico: ${formatDuration(agg.totalBalanceMinutes, { signed: true })} (CLT veda banco formal)`;
    } else {
      totalSubEl.textContent = metaText;
    }
  } else {
    totalLabelEl.textContent = "Saldo Banco de Horas";
    totalBadgeEl.textContent = "Acumulado";
    totalEl.textContent = formatDuration(agg.totalBalanceMinutes, { signed: true });
    applyBalanceClass(totalEl, agg.totalBalanceMinutes);

    const initialBal = appState.settings.initialBalanceMinutes || 0;
    totalSubEl.textContent =
      initialBal !== 0
        ? `Inclui saldo inicial: ${formatDuration(initialBal, { signed: true })}`
        : "Total geral acumulado";
  }

  renderWeeklyProgressCard(agg, todayStr, todayWeekKey, todayWeekConfig);

  // 2. Horas Hoje
  $("kpi-today-worked").textContent = formatDuration(todayStats.workedMinutes, { compact: true });
  const pct =
    todayStats.targetMinutes > 0
      ? Math.min(100, Math.round((todayStats.workedMinutes / todayStats.targetMinutes) * 100))
      : todayStats.workedMinutes > 0
      ? 100
      : 0;
  $("kpi-today-pct").textContent = `${pct}%`;
  $("kpi-today-progress").style.width = `${pct}%`;
  $("kpi-today-target").textContent =
    todayStats.targetMinutes > 0
      ? `Meta: ${formatDuration(todayStats.targetMinutes, { compact: true })}`
      : "Dia sem meta obrigatória";

  // 3. Saldo da Semana
  const weekEl = $("kpi-week-balance");
  weekEl.textContent = formatDuration(agg.weekBalanceMinutes, { signed: true });
  applyBalanceClass(weekEl, agg.weekBalanceMinutes);
  $("kpi-week-worked").textContent = `Trabalhado: ${formatDuration(agg.weekWorkedMinutes, { compact: true })}`;

  // 4. Média Diária / Mês
  $("kpi-avg-daily").textContent = formatDuration(agg.averageDailyMinutes, { compact: true });
  $("kpi-month-days").textContent = `${agg.monthWorkedDays} ${agg.monthWorkedDays === 1 ? "dia" : "dias"}`;
  $("kpi-month-balance").textContent = `Saldo do mês: ${formatDuration(agg.monthBalanceMinutes, { signed: true })}`;
}

function renderWeeklyProgressCard(agg, todayStr, weekKey, weekConfig) {
  const card = $("apprentice-weekly-card");
  if (!card) return;
  const isApprentice = appState.settings.regime === "apprentice";
  card.classList.toggle("hidden", !isApprentice);
  if (!isApprentice) return;

  $("weekly-iso-label").textContent = weekKey || "Semana Atual";
  $("weekly-completed-badge").classList.toggle("hidden", !agg.weekCompleted);

  const workedText = formatDuration(agg.weekWorkedMinutes, { compact: true });
  const targetText = formatDuration(agg.weekTargetMinutes, { compact: true });
  const remText = agg.weekCompleted
    ? "Meta concluída!"
    : `Faltam: ${formatDuration(agg.weekRemainingMinutes, { compact: true })}`;
  $("weekly-progress-text").textContent = `${workedText} / ${targetText} cumpridas na semana · ${remText}`;

  const pct =
    agg.weekTargetMinutes > 0
      ? Math.min(100, Math.round((agg.weekWorkedMinutes / agg.weekTargetMinutes) * 100))
      : 100;
  $("weekly-progress-fill").style.width = `${pct}%`;

  const activePreset = weekConfig?.preset || "letivo";
  document.querySelectorAll(".weekly-preset-group .preset-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.weekPreset === activePreset);
  });

  const customEditor = $("weekly-custom-editor");
  const showCustom = activePreset === "personalizado";
  customEditor.classList.toggle("hidden", !showCustom);
  if (showCustom && weekConfig?.weekdayTargets) {
    document.querySelectorAll(".wk-wd-input").forEach((inp) => {
      const day = Number(inp.dataset.day);
      inp.value = formatDuration(weekConfig.weekdayTargets[day] ?? 0);
    });
  }
}

function renderHeroToday() {
  const todayStr = getTodayDateStr();
  const nowMinutes = getNowMinutes();
  const todayRecord = appState.days[todayStr] || {
    date: todayStr,
    punches: [],
    status: "normal",
    note: ""
  };
  const punches = Array.isArray(todayRecord.punches) ? todayRecord.punches : [];
  const todayWeekKey = getISOWeekKey(todayStr);
  const todayWeekConfig = todayWeekKey ? getWeekConfig(appState, todayWeekKey, todayStr) : null;
  const stats = calculateDayStats(todayRecord, appState.settings, nowMinutes, todayWeekConfig);

  // CLT Validation Badge (Apprentice mode)
  const cltBadge = $("today-clt-badge");
  const cltReasonsEl = $("today-clt-reasons");
  if (appState.settings.regime === "apprentice") {
    const prevRecord = appState.days[getPrevDateStr(todayStr)] || null;
    const clt = validateApprenticeDayCLT(todayRecord, stats, appState.settings, prevRecord);
    cltBadge.className = `clt-badge clt-${clt.level}`;
    cltBadge.textContent = `${getCltBadgeIcon(clt.level)} ${clt.label}`;
    cltReasonsEl.innerHTML = "";
    if (clt.reasons.length > 0) {
      clt.reasons.forEach((reason) => {
        const li = document.createElement("li");
        li.textContent = reason;
        cltReasonsEl.appendChild(li);
      });
      cltReasonsEl.classList.remove("hidden");
    } else {
      cltReasonsEl.classList.add("hidden");
    }
  } else {
    cltBadge.classList.add("hidden");
    cltReasonsEl.classList.add("hidden");
  }

  // Status Badge
  const statusBadge = $("today-status-badge");
  statusBadge.className = "status-pill";
  if (todayRecord.status !== "normal") {
    statusBadge.textContent = STATUS_LABELS[todayRecord.status] || todayRecord.status;
    statusBadge.classList.add("is-special");
  } else if (stats.targetMinutes > 0 && stats.workedMinutes >= stats.targetMinutes && !stats.isOpen) {
    statusBadge.textContent = "Meta atingida!";
    statusBadge.classList.add("is-done");
  } else if (stats.isOpen) {
    statusBadge.textContent = "Em expediente";
    statusBadge.classList.add("is-working");
  } else if (stats.targetMinutes > 0 && stats.workedMinutes >= stats.targetMinutes) {
    statusBadge.textContent = "Meta atingida!";
    statusBadge.classList.add("is-done");
  } else {
    statusBadge.textContent = "Fora do expediente";
  }

  // Smart Previsão de Saída
  const forecastPrimary = $("forecast-primary");
  const forecastSecondary = $("forecast-secondary");

  if (todayRecord.status !== "normal" && stats.targetMinutes === 0) {
    forecastPrimary.textContent = `${STATUS_LABELS[todayRecord.status] || "Folga"} registrada`;
    forecastSecondary.textContent = "Meta zerada para hoje";
  } else if (stats.targetMinutes > 0 && stats.workedMinutes >= stats.targetMinutes) {
    const extra = stats.workedMinutes - stats.targetMinutes;
    forecastPrimary.textContent =
      extra > 0 ? `Meta diária atingida! (+${extra}m extras)` : "Meta diária atingida!";
    forecastSecondary.textContent = stats.isOpen
      ? "Expediente ainda em aberto — lembre-se de bater a saída"
      : "Jornada de hoje concluída";
  } else if (stats.isOpen && stats.projectedExitMinutes !== null) {
    forecastPrimary.textContent = `Previsão de saída: ${minutesToTime(stats.projectedExitMinutes)}`;
    if (stats.projectedExitWithLunchMinutes !== null) {
      const lunchLabel = formatDuration(appState.settings.lunchTargetMinutes ?? 60, { compact: true });
      forecastSecondary.textContent = `Com ${lunchLabel} de almoço: ${minutesToTime(
        stats.projectedExitWithLunchMinutes
      )}`;
    } else {
      const remaining = Math.max(0, stats.targetMinutes - stats.workedMinutes);
      forecastSecondary.textContent = `Faltam ${formatDuration(remaining, { compact: true })} para bater a meta`;
    }
  } else if (punches.length > 0 && stats.targetMinutes > 0) {
    const remaining = Math.max(0, stats.targetMinutes - stats.workedMinutes);
    forecastPrimary.textContent = `Faltam ${formatDuration(remaining, { compact: true })} hoje`;
    forecastSecondary.textContent = "Registre sua volta para continuar a contagem";
  } else {
    forecastPrimary.textContent =
      stats.targetMinutes > 0
        ? `Meta de hoje: ${formatDuration(stats.targetMinutes)}`
        : "Fim de semana / Sem meta";
    forecastSecondary.textContent =
      stats.targetMinutes > 0
        ? "Registre sua Entrada para iniciar o expediente"
        : "Qualquer hora trabalhada hoje vai para o banco positivo";
  }

  // Lunch pill
  const lunchPill = $("today-lunch-pill");
  if (stats.lunchMinutes > 0) {
    lunchPill.textContent = `Almoço: ${formatDuration(stats.lunchMinutes, { compact: true })}`;
    lunchPill.classList.remove("hidden");
  } else {
    lunchPill.classList.add("hidden");
  }

  // Punch Chips
  const chipsContainer = $("today-punch-chips");
  chipsContainer.innerHTML = "";

  if (punches.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-inline";
    empty.textContent = "Nenhuma batida registrada hoje.";
    chipsContainer.appendChild(empty);
  } else {
    punches.forEach((timeStr, idx) => {
      const chip = document.createElement("div");
      chip.className = "punch-chip";

      const lbl = document.createElement("span");
      lbl.className = "punch-chip-label";
      lbl.textContent = getNextPunchLabel(idx);

      const timeBtn = document.createElement("button");
      timeBtn.type = "button";
      timeBtn.className = "punch-chip-time";
      timeBtn.textContent = timeStr;
      timeBtn.title = "Clique para editar este horário";
      timeBtn.addEventListener("click", () => {
        const inlineInput = document.createElement("input");
        inlineInput.type = "time";
        inlineInput.className = "input-time mono";
        inlineInput.style.minWidth = "92px";
        inlineInput.style.padding = "2px 6px";
        inlineInput.value = timeStr;

        const commit = () => {
          const val = inlineInput.value;
          if (val && parseTimeToMinutes(val) !== null && val !== timeStr) {
            appState = updatePunch(appState, todayStr, idx, val);
            renderAll();
            showToast(`Batida atualizada para ${val}`);
          } else {
            renderHeroToday();
          }
        };

        inlineInput.addEventListener("blur", commit);
        inlineInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            inlineInput.blur();
          } else if (e.key === "Escape") {
            renderHeroToday();
          }
        });

        timeBtn.replaceWith(inlineInput);
        inlineInput.focus();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "punch-chip-del";
      delBtn.setAttribute("aria-label", `Remover batida ${timeStr}`);
      delBtn.textContent = "×";
      delBtn.addEventListener("click", () => {
        appState = removePunch(appState, todayStr, idx);
        renderAll();
        showToast(`Batida ${timeStr} removida`, "info");
      });

      chip.append(lbl, timeBtn, delBtn);
      chipsContainer.appendChild(chip);
    });
  }

  // Next punch button label
  $("btn-register-label").textContent = `Registrar ${getNextPunchLabel(punches.length)}`;
}

function createTimelineBar(punches, isOpen, nowMinutes) {
  const bar = document.createElement("div");
  bar.className = "timeline-bar";
  bar.title = "Linha do tempo da jornada (06:00 às 22:00)";

  const startMin = 360; // 06:00
  const spanMin = 960; // 16h -> 22:00

  const mins = punches
    .map(parseTimeToMinutes)
    .filter((m) => m !== null)
    .sort((a, b) => a - b);

  for (let i = 0; i + 1 < mins.length; i += 2) {
    const segStart = Math.max(startMin, Math.min(startMin + spanMin, mins[i]));
    const segEnd = Math.max(startMin, Math.min(startMin + spanMin, mins[i + 1]));
    if (segEnd > segStart) {
      const seg = document.createElement("div");
      seg.className = "timeline-segment";
      seg.style.left = `${((segStart - startMin) / spanMin) * 100}%`;
      seg.style.width = `${((segEnd - segStart) / spanMin) * 100}%`;
      bar.appendChild(seg);
    }
  }

  if (isOpen && mins.length > 0 && nowMinutes !== null) {
    const last = mins[mins.length - 1];
    if (nowMinutes > last) {
      const segStart = Math.max(startMin, Math.min(startMin + spanMin, last));
      const segEnd = Math.max(startMin, Math.min(startMin + spanMin, nowMinutes));
      if (segEnd > segStart) {
        const seg = document.createElement("div");
        seg.className = "timeline-segment is-live";
        seg.style.left = `${((segStart - startMin) / spanMin) * 100}%`;
        seg.style.width = `${((segEnd - segStart) / spanMin) * 100}%`;
        bar.appendChild(seg);
      }
    }
  }

  return bar;
}

function renderEspelho() {
  const todayStr = getTodayDateStr();
  const nowMinutes = getNowMinutes();
  const nowDate = new Date();
  const isCurrentMonth =
    viewYear === nowDate.getFullYear() && viewMonth === nowDate.getMonth() + 1;

  $("month-title").textContent = `${PT_MONTHS[viewMonth - 1]} ${viewYear}`;
  $("btn-current-month").classList.toggle("hidden", isCurrentMonth);

  const allDates = getMonthDates(viewYear, viewMonth);
  const tbody = $("espelho-tbody");
  tbody.innerHTML = "";

  // Show newest first; for current month show up to today plus any future dates that have records
  const visibleDates = allDates
    .filter((dateStr) => {
      if (dateStr <= todayStr) return true;
      const rec = appState.days[dateStr];
      return Boolean(rec && ((rec.punches && rec.punches.length > 0) || rec.status !== "normal" || rec.note));
    })
    .reverse();

  let renderedCount = 0;

  for (const dateStr of visibleDates) {
    const rec = appState.days[dateStr] || {
      date: dateStr,
      punches: [],
      status: "normal",
      note: ""
    };
    const punches = Array.isArray(rec.punches) ? rec.punches : [];
    const dayNow = dateStr === todayStr ? nowMinutes : null;
    const dayWeekKey = getISOWeekKey(dateStr);
    const dayWeekConfig = dayWeekKey ? getWeekConfig(appState, dayWeekKey, dateStr) : null;
    const stats = calculateDayStats(rec, appState.settings, dayNow, dayWeekConfig);
    const hasPending = punches.length % 2 === 1;

    // Apply filter
    if (activeFilter === "worked" && stats.workedMinutes === 0 && punches.length === 0) {
      continue;
    }
    if (activeFilter === "pending" && !hasPending) {
      continue;
    }
    if (activeFilter === "diff" && stats.balanceMinutes === 0) {
      continue;
    }

    renderedCount += 1;

    const tr = document.createElement("tr");
    const weekday = getWeekdayNamePT(dateStr);
    const isWeekend = weekday === "Sáb" || weekday === "Dom";
    if (dateStr === todayStr) tr.classList.add("is-today");
    if (isWeekend && punches.length === 0) tr.classList.add("is-weekend");

    // 1. Data
    const tdDate = document.createElement("td");
    const dateCell = document.createElement("div");
    dateCell.className = "date-cell";
    const dateMain = document.createElement("span");
    dateMain.className = "date-main mono";
    dateMain.textContent = formatDateBR(dateStr);

    const dateSub = document.createElement("span");
    dateSub.className = "date-sub";
    dateSub.textContent = weekday;
    if (dateStr === todayStr) {
      const tag = document.createElement("span");
      tag.className = "today-tag";
      tag.textContent = "Hoje";
      dateSub.appendChild(tag);
    }
    dateCell.append(dateMain, dateSub);
    tdDate.appendChild(dateCell);

    // 2. Status
    const tdStatus = document.createElement("td");
    const statusSpan = document.createElement("span");
    if (hasPending && dateStr !== todayStr) {
      statusSpan.className = "day-status-badge badge-pending";
      statusSpan.textContent = "Pendência";
    } else {
      statusSpan.className = `day-status-badge badge-${rec.status}`;
      statusSpan.textContent = STATUS_LABELS[rec.status] || rec.status;
    }
    tdStatus.appendChild(statusSpan);

    if (appState.settings.regime === "apprentice" && (punches.length > 0 || stats.workedMinutes > 0)) {
      const prevRec = appState.days[getPrevDateStr(dateStr)] || null;
      const clt = validateApprenticeDayCLT(rec, stats, appState.settings, prevRec);
      const cltSpan = document.createElement("span");
      cltSpan.className = `clt-badge clt-${clt.level}`;
      cltSpan.style.marginLeft = "6px";
      cltSpan.textContent = `${getCltBadgeIcon(clt.level)} ${clt.level === "ok" ? "OK" : clt.level === "warning" ? "Atenção" : "Limite"}`;
      if (clt.reasons.length > 0) {
        cltSpan.title = clt.reasons.join(" | ");
      }
      tdStatus.appendChild(cltSpan);

      const typeSpan = document.createElement("span");
      typeSpan.className = "day-type-badge";
      typeSpan.textContent = DAY_TYPE_LABELS[rec.dayType || "pratica"] || "Prática";
      tdStatus.appendChild(typeSpan);
    }

    // 3. Batidas & Timeline
    const tdPunches = document.createElement("td");
    const punchesWrap = document.createElement("div");
    punchesWrap.className = "punches-cell";

    if (punches.length > 0) {
      const pillsRow = document.createElement("div");
      pillsRow.className = "mini-punches-row";
      punches.forEach((p) => {
        const pill = document.createElement("span");
        pill.className = "mini-punch-pill";
        pill.textContent = p;
        pillsRow.appendChild(pill);
      });
      punchesWrap.appendChild(pillsRow);
      punchesWrap.appendChild(createTimelineBar(punches, stats.isOpen, dayNow));
    } else {
      const emptyDash = document.createElement("span");
      emptyDash.className = "hint-text";
      emptyDash.textContent = "—";
      punchesWrap.appendChild(emptyDash);
    }
    tdPunches.appendChild(punchesWrap);

    // 4. Trabalhado
    const tdWorked = document.createElement("td");
    tdWorked.className = "num-col mono";
    tdWorked.textContent = stats.workedMinutes > 0 ? formatDuration(stats.workedMinutes) : "—";

    // 5. Meta
    const tdTarget = document.createElement("td");
    tdTarget.className = "num-col mono";
    tdTarget.textContent = stats.targetMinutes > 0 ? formatDuration(stats.targetMinutes) : "—";

    // 6. Saldo
    const tdBalance = document.createElement("td");
    tdBalance.className = "num-col mono";
    if (stats.workedMinutes === 0 && stats.targetMinutes === 0) {
      tdBalance.textContent = "—";
    } else if (dateStr === todayStr && stats.isOpen && stats.workedMinutes < stats.targetMinutes) {
      tdBalance.textContent = formatDuration(stats.balanceMinutes, { signed: true });
      tdBalance.style.color = "var(--text-muted)";
    } else {
      tdBalance.textContent = formatDuration(stats.balanceMinutes, { signed: true });
      applyBalanceClass(tdBalance, stats.balanceMinutes);
    }

    // 7. Observação
    const tdNote = document.createElement("td");
    tdNote.className = "note-cell";
    tdNote.textContent = rec.note || "";
    if (rec.note) tdNote.title = rec.note;

    // 8. Ações
    const tdAction = document.createElement("td");
    tdAction.className = "action-col";
    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-ghost btn-xs";
    editBtn.textContent = "Editar";
    editBtn.setAttribute("aria-label", `Editar dia ${formatDateBR(dateStr)}`);
    editBtn.addEventListener("click", () => openEditDayModal(dateStr));
    tdAction.appendChild(editBtn);

    tr.append(tdDate, tdStatus, tdPunches, tdWorked, tdTarget, tdBalance, tdNote, tdAction);
    tbody.appendChild(tr);
  }

  $("espelho-empty").classList.toggle("hidden", renderedCount > 0);
}

function renderAll() {
  renderKPIs();
  renderHeroToday();
  renderEspelho();
}

/* ==========================================================================
   Live Clock Tick
   ========================================================================== */

function tickClock() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");

  $("live-clock").textContent = `${hh}:${mm}:${ss}`;
  $("live-date").textContent = formatFullDatePT(now);

  const quickInput = $("quick-punch-time");
  if (!quickTimeUserEdited && document.activeElement !== quickInput) {
    quickInput.value = `${hh}:${mm}`;
  }

  const currentMinute = now.getHours() * 60 + now.getMinutes();
  if (currentMinute !== lastRenderedMinute) {
    lastRenderedMinute = currentMinute;
    renderAll();
  }
}

/* ==========================================================================
   Modals Management
   ========================================================================== */

function openModal(modalId) {
  const el = $(modalId);
  if (el) el.classList.remove("hidden");
}

function closeModal(modalId) {
  const el = $(modalId);
  if (el) el.classList.add("hidden");
}

function closeAllModals() {
  document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
}

/* --- Modal 1: Editar Dia --- */
function loadDayIntoEditModal(dateStr) {
  const rec = appState.days[dateStr] || {
    date: dateStr,
    punches: [],
    status: "normal",
    note: ""
  };
  $("edit-day-date").value = dateStr;
  $("edit-day-status").value = rec.status || "normal";
  $("edit-day-note").value = rec.note || "";
  $("edit-day-type").value = rec.dayType || "pratica";
  $("edit-includes-theory").checked = Boolean(rec.includesTheory);
  $("edit-apprentice-fields").classList.toggle("hidden", appState.settings.regime !== "apprentice");
  $("edit-day-paste-quick").value = "";
  $("edit-add-punch-input").value = getCurrentHHMM();
  editModalDraftPunches = sortPunches(rec.punches || []);
  renderEditModalPunches();
}

function renderEditModalPunches() {
  const list = $("edit-punches-list");
  list.innerHTML = "";

  if (editModalDraftPunches.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-inline";
    empty.textContent = "Nenhuma batida neste dia.";
    list.appendChild(empty);
  } else {
    editModalDraftPunches.forEach((timeStr, idx) => {
      const row = document.createElement("div");
      row.className = "edit-punch-row";

      const lbl = document.createElement("span");
      lbl.className = "edit-punch-row-label";
      lbl.textContent = getNextPunchLabel(idx);

      const input = document.createElement("input");
      input.type = "time";
      input.className = "input input-time mono";
      input.value = timeStr;
      input.addEventListener("change", () => {
        if (parseTimeToMinutes(input.value) !== null) {
          editModalDraftPunches[idx] = input.value;
          editModalDraftPunches = sortPunches(editModalDraftPunches);
          renderEditModalPunches();
        }
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-danger-ghost btn-xs";
      delBtn.textContent = "Remover";
      delBtn.addEventListener("click", () => {
        editModalDraftPunches.splice(idx, 1);
        renderEditModalPunches();
      });

      row.append(lbl, input, delBtn);
      list.appendChild(row);
    });
  }

  // Update preview summary
  const dateStr = $("edit-day-date").value || getTodayDateStr();
  const status = $("edit-day-status").value || "normal";
  const stats = calculateDayStats(
    { date: dateStr, punches: editModalDraftPunches, status },
    appState.settings,
    null
  );
  $("edit-day-preview-summary").textContent = `Trabalhado: ${formatDuration(
    stats.workedMinutes
  )} · Meta: ${formatDuration(stats.targetMinutes)} · Saldo: ${formatDuration(
    stats.balanceMinutes,
    { signed: true }
  )}`;
}

function openEditDayModal(dateStr = getTodayDateStr()) {
  loadDayIntoEditModal(dateStr);
  openModal("modal-edit-day");
}

/* --- Modal 2: Colar Batidas --- */
function updatePastePreview() {
  const text = $("paste-textarea").value;
  const dateStr = $("paste-date").value || getTodayDateStr();
  const replace = $("paste-replace").checked;

  const parsed = parsePunchesFromText(text);
  const existing = appState.days[dateStr]?.punches || [];
  const finalPunches = replace ? parsed : sortPunches([...existing, ...parsed]);

  const chipsBox = $("paste-preview-chips");
  chipsBox.innerHTML = "";

  if (finalPunches.length === 0) {
    const empty = document.createElement("span");
    empty.className = "empty-inline";
    empty.textContent = "Digite ou cole horários HH:MM acima.";
    chipsBox.appendChild(empty);
  } else {
    finalPunches.forEach((p, idx) => {
      const chip = document.createElement("div");
      chip.className = "punch-chip";
      const lbl = document.createElement("span");
      lbl.className = "punch-chip-label";
      lbl.textContent = getNextPunchLabel(idx);
      const val = document.createElement("span");
      val.className = "punch-chip-time";
      val.textContent = p;
      chip.append(lbl, val);
      chipsBox.appendChild(chip);
    });
  }

  const stats = calculateDayStats(
    { date: dateStr, punches: finalPunches, status: appState.days[dateStr]?.status || "normal" },
    appState.settings,
    null
  );
  $("paste-preview-stats").textContent = `Trabalhado: ${formatDuration(
    stats.workedMinutes
  )} · Saldo: ${formatDuration(stats.balanceMinutes, { signed: true })}`;
}

function openPasteModal(dateStr = getTodayDateStr()) {
  $("paste-date").value = dateStr;
  $("paste-textarea").value = "";
  $("paste-replace").checked = true;
  updatePastePreview();
  openModal("modal-paste");
  setTimeout(() => $("paste-textarea").focus(), 50);
}

/* --- Modal 3: Configurações --- */
function openSettingsModal() {
  const s = appState.settings;
  $("set-regime").value = s.regime || "standard";
  $("apprentice-settings-section").classList.toggle("hidden", (s.regime || "standard") !== "apprentice");
  $("set-weekly-target").value = formatDuration(s.weeklyTargetMinutes ?? 960);
  $("set-fundamental-complete").checked = s.fundamentalComplete !== false;
  $("set-vacation-start").value = s.vacationPeriod?.start || "2026-12-26";
  $("set-vacation-end").value = s.vacationPeriod?.end || "2027-01-31";
  $("set-show-apprentice-total").checked = Boolean(s.showApprenticeTotalBalance);

  $("set-daily-target").value = formatDuration(s.dailyTargetMinutes);
  $("set-lunch-target").value = String(s.lunchTargetMinutes ?? 60);

  document.querySelectorAll(".wd-input").forEach((inp) => {
    const day = Number(inp.dataset.day);
    const val = s.weekdayTargets?.[day] ?? (day === 0 || day === 6 ? 0 : s.dailyTargetMinutes);
    inp.value = formatDuration(val);
  });

  const cltMins = s.cltToleranceMinutes ?? 10;
  $("set-clt-enabled").checked = cltMins > 0;
  $("set-clt-minutes").value = String(cltMins > 0 ? cltMins : 10);
  $("set-clt-minutes").disabled = cltMins === 0;

  $("set-initial-balance").value = formatSignedInput(s.initialBalanceMinutes || 0);
  openModal("modal-settings");
}

/* ==========================================================================
   Event Wiring
   ========================================================================== */

function initEvents() {
  // Theme Toggle
  $("btn-theme-toggle").addEventListener("click", () => {
    const nextTheme = appState.settings.theme === "dark" ? "light" : "dark";
    appState = {
      ...appState,
      settings: { ...appState.settings, theme: nextTheme }
    };
    saveState(appState);
    applyTheme(nextTheme);
  });

  // Load Demo Data
  $("btn-load-demo").addEventListener("click", () => {
    const hasData = Object.keys(appState.days).length > 0;
    if (
      hasData &&
      !window.confirm("Isso substituirá seus registros atuais pelos dados de exemplo dos últimos 10 dias. Deseja continuar?")
    ) {
      return;
    }
    const demo = generateDemoData(getTodayDateStr());
    demo.settings.theme = appState.settings.theme;
    appState = demo;
    saveState(appState);

    const now = new Date();
    viewYear = now.getFullYear();
    viewMonth = now.getMonth() + 1;
    renderAll();
    showToast("Dados de exemplo carregados!");
  });

  // Export CSV
  $("btn-export-csv").addEventListener("click", () => {
    const csv = exportToCSV(appState);
    const todayStr = getTodayDateStr();
    downloadFile(`pontosync-espelho-${todayStr}.csv`, csv, "text/csv;charset=utf-8;");
    showToast("CSV exportado com sucesso!");
  });

  // Quick Punch Form (Today)
  const quickTimeInput = $("quick-punch-time");
  quickTimeInput.addEventListener("input", () => {
    quickTimeUserEdited = true;
  });

  $("quick-punch-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const timeVal = quickTimeInput.value || getCurrentHHMM();
    if (parseTimeToMinutes(timeVal) === null) {
      showToast("Horário inválido. Use o formato HH:MM.", "error");
      return;
    }
    const todayStr = getTodayDateStr();
    appState = addPunch(appState, todayStr, timeVal);
    quickTimeUserEdited = false;
    quickTimeInput.value = getCurrentHHMM();
    renderAll();
    showToast(`Ponto ${timeVal} sincronizado!`);
  });

  // Hero secondary buttons
  $("btn-open-paste").addEventListener("click", () => openPasteModal(getTodayDateStr()));
  $("btn-hero-paste").addEventListener("click", () => openPasteModal(getTodayDateStr()));
  $("btn-hero-edit-today").addEventListener("click", () => openEditDayModal(getTodayDateStr()));
  $("btn-add-day").addEventListener("click", () => openEditDayModal(getTodayDateStr()));
  $("btn-open-settings").addEventListener("click", openSettingsModal);

  // Month Navigation
  $("btn-prev-month").addEventListener("click", () => {
    viewMonth -= 1;
    if (viewMonth < 1) {
      viewMonth = 12;
      viewYear -= 1;
    }
    renderAll();
  });

  $("btn-next-month").addEventListener("click", () => {
    viewMonth += 1;
    if (viewMonth > 12) {
      viewMonth = 1;
      viewYear += 1;
    }
    renderAll();
  });

  $("btn-current-month").addEventListener("click", () => {
    const now = new Date();
    viewYear = now.getFullYear();
    viewMonth = now.getMonth() + 1;
    renderAll();
  });

  // Filter Pills
  document.querySelectorAll(".filter-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".filter-pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      activeFilter = pill.dataset.filter || "all";
      renderEspelho();
    });
  });

  // Modal Close Buttons & Backdrop Click
  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });

  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllModals();
  });

  // Modal 1: Editar Dia events
  $("edit-day-date").addEventListener("change", (e) => {
    if (e.target.value) loadDayIntoEditModal(e.target.value);
  });

  $("edit-day-status").addEventListener("change", renderEditModalPunches);

  $("btn-edit-add-punch").addEventListener("click", () => {
    const val = $("edit-add-punch-input").value;
    if (parseTimeToMinutes(val) === null) {
      showToast("Informe um horário válido para adicionar.", "error");
      return;
    }
    editModalDraftPunches = sortPunches([...editModalDraftPunches, val]);
    renderEditModalPunches();
  });

  $("btn-edit-apply-paste").addEventListener("click", () => {
    const raw = $("edit-day-paste-quick").value;
    const parsed = parsePunchesFromText(raw);
    if (parsed.length === 0) {
      showToast("Nenhum horário HH:MM encontrado.", "error");
      return;
    }
    editModalDraftPunches = parsed;
    renderEditModalPunches();
    showToast(`${parsed.length} batida(s) aplicada(s) à prévia`);
  });

  $("btn-edit-clear-day").addEventListener("click", () => {
    const dateStr = $("edit-day-date").value;
    if (!dateStr) return;
    if (!window.confirm(`Limpar todas as batidas e observações de ${formatDateBR(dateStr)}?`)) {
      return;
    }
    appState = upsertDay(appState, dateStr, { punches: [], status: "normal", note: "" });
    closeModal("modal-edit-day");
    renderAll();
    showToast(`Dia ${formatDateBR(dateStr)} limpo.`, "info");
  });

  $("form-edit-day").addEventListener("submit", (e) => {
    e.preventDefault();
    const dateStr = $("edit-day-date").value;
    if (!dateStr) {
      showToast("Selecione uma data válida.", "error");
      return;
    }
    const status = $("edit-day-status").value;
    const note = $("edit-day-note").value.trim();
    const dayType = $("edit-day-type").value;
    const includesTheory = $("edit-includes-theory").checked;

    appState = upsertDay(appState, dateStr, {
      punches: sortPunches(editModalDraftPunches),
      status,
      note,
      dayType,
      includesTheory
    });
    closeModal("modal-edit-day");
    renderAll();
    showToast(`Dia ${formatDateBR(dateStr)} salvo com sucesso!`);
  });

  // Modal 2: Colar Batidas events
  $("paste-textarea").addEventListener("input", updatePastePreview);
  $("paste-date").addEventListener("change", updatePastePreview);
  $("paste-replace").addEventListener("change", updatePastePreview);

  $("form-paste").addEventListener("submit", (e) => {
    e.preventDefault();
    const dateStr = $("paste-date").value || getTodayDateStr();
    const parsed = parsePunchesFromText($("paste-textarea").value);
    if (parsed.length === 0) {
      showToast("Nenhuma batida válida (HH:MM) encontrada no texto.", "error");
      return;
    }
    const replace = $("paste-replace").checked;
    const existing = appState.days[dateStr]?.punches || [];
    const nextPunches = replace ? parsed : sortPunches([...existing, ...parsed]);

    appState = upsertDay(appState, dateStr, { punches: nextPunches });
    closeModal("modal-paste");
    renderAll();
    showToast(`${nextPunches.length} batida(s) sincronizada(s) em ${formatDateBR(dateStr)}!`);
  });

  // Modal 3: Configurações events
  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = btn.dataset.preset;
      $("set-daily-target").value = preset;
      for (let d = 1; d <= 5; d += 1) {
        const inp = $(`wd-${d}`);
        if (inp) inp.value = preset;
      }
    });
  });

  $("set-clt-enabled").addEventListener("change", (e) => {
    $("set-clt-minutes").disabled = !e.target.checked;
  });

  $("form-settings").addEventListener("submit", (e) => {
    e.preventDefault();

    const dailyMins = parseTimeToMinutes($("set-daily-target").value);
    if (dailyMins === null) {
      showToast("Meta diária inválida. Use HH:MM (ex: 08:00).", "error");
      return;
    }

    const lunchMins = Number($("set-lunch-target").value);
    if (!Number.isFinite(lunchMins) || lunchMins < 0) {
      showToast("Meta de almoço inválida.", "error");
      return;
    }

    const weekdayTargets = { ...appState.settings.weekdayTargets };
    for (const inp of document.querySelectorAll(".wd-input")) {
      const day = Number(inp.dataset.day);
      const mins = parseTimeToMinutes(inp.value);
      if (mins === null) {
        showToast(`Meta inválida para o dia da semana. Use HH:MM.`, "error");
        return;
      }
      weekdayTargets[day] = mins;
    }

    const cltEnabled = $("set-clt-enabled").checked;
    const cltMins = cltEnabled ? Math.max(0, Math.round(Number($("set-clt-minutes").value) || 0)) : 0;

    const initialBalance = parseSignedBalanceToMinutes($("set-initial-balance").value);
    if (initialBalance === null) {
      showToast("Saldo inicial inválido. Use +HH:MM ou -HH:MM (ex: +04:30).", "error");
      return;
    }

    const regime = $("set-regime").value === "apprentice" ? "apprentice" : "standard";
    const weeklyTargetMins = parseTimeToMinutes($("set-weekly-target").value);
    if (regime === "apprentice" && weeklyTargetMins === null) {
      showToast("Meta semanal inválida. Use HH:MM (ex: 16:00).", "error");
      return;
    }

    appState = {
      ...appState,
      settings: {
        ...appState.settings,
        regime,
        weeklyTargetMinutes: weeklyTargetMins ?? appState.settings.weeklyTargetMinutes,
        fundamentalComplete: $("set-fundamental-complete").checked,
        vacationPeriod: {
          start: $("set-vacation-start").value || "2026-12-26",
          end: $("set-vacation-end").value || "2027-01-31"
        },
        showApprenticeTotalBalance: $("set-show-apprentice-total").checked,
        dailyTargetMinutes: dailyMins,
        lunchTargetMinutes: Math.round(lunchMins),
        weekdayTargets,
        cltToleranceMinutes: cltMins,
        initialBalanceMinutes: initialBalance
      }
    };

    saveState(appState);
    closeModal("modal-settings");
    renderAll();
    showToast("Configurações salvas!");
  });

  // Resumo Legal Rápido (?)
  $("btn-open-legal").addEventListener("click", () => openModal("modal-legal"));

  // Regime toggle inside Settings
  $("set-regime").addEventListener("change", (e) => {
    $("apprentice-settings-section").classList.toggle("hidden", e.target.value !== "apprentice");
  });

  // Weekly Preset Switcher (Apprentice)
  document.querySelectorAll(".weekly-preset-group .preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = btn.dataset.weekPreset;
      const todayStr = getTodayDateStr();
      const weekKey = getISOWeekKey(todayStr);
      if (!weekKey) return;

      const weeklyTarget = appState.settings.weeklyTargetMinutes ?? 960;
      const defaults = getWeekPresetDefaults(preset, weeklyTarget);
      appState = setWeekConfig(appState, weekKey, {
        preset,
        weekdayTargets: defaults,
        weeklyTargetMinutes: weeklyTarget
      });
      renderAll();
      if (preset !== "personalizado") {
        showToast(`Modelo da semana ${weekKey} atualizado!`);
      }
    });
  });

  $("btn-save-week-custom").addEventListener("click", () => {
    const todayStr = getTodayDateStr();
    const weekKey = getISOWeekKey(todayStr);
    if (!weekKey) return;

    const customTargets = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    for (const inp of document.querySelectorAll(".wk-wd-input")) {
      const day = Number(inp.dataset.day);
      const mins = parseTimeToMinutes(inp.value);
      if (mins === null) {
        showToast("Horário inválido na semana personalizada. Use HH:MM.", "error");
        return;
      }
      customTargets[day] = mins;
    }

    const totalWeekTarget = Object.values(customTargets).reduce((acc, v) => acc + v, 0);
    appState = setWeekConfig(appState, weekKey, {
      preset: "personalizado",
      weekdayTargets: customTargets,
      weeklyTargetMinutes: totalWeekTarget
    });
    renderAll();
    showToast(`Metas da semana ${weekKey} salvas!`);
  });

  // Backup JSON
  $("btn-export-json").addEventListener("click", () => {
    const json = exportToJSON(appState);
    downloadFile(`pontosync-backup-${getTodayDateStr()}.json`, json, "application/json;charset=utf-8;");
    showToast("Backup JSON exportado!");
  });

  $("btn-import-json").addEventListener("click", () => {
    $("input-import-json").click();
  });

  $("input-import-json").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      appState = importFromJSON(text);
      applyTheme(appState.settings.theme);
      closeModal("modal-settings");
      renderAll();
      showToast("Backup restaurado com sucesso!");
    } catch (err) {
      showToast(err?.message || "Erro ao importar backup JSON.", "error");
    }
  });

  $("btn-clear-all").addEventListener("click", () => {
    if (
      !window.confirm(
        "ATENÇÃO: Isso apagará permanentemente todos os seus registros e restaurará as configurações padrão. Deseja continuar?"
      )
    ) {
      return;
    }
    appState = {
      version: 1,
      settings: {
        ...DEFAULT_SETTINGS,
        weekdayTargets: { ...DEFAULT_SETTINGS.weekdayTargets },
        theme: appState.settings.theme
      },
      days: {}
    };
    saveState(appState);
    closeModal("modal-settings");
    renderAll();
    showToast("Todos os dados foram limpos.", "info");
  });
}

/* ==========================================================================
   Bootstrap
   ========================================================================== */

function init() {
  applyTheme(appState.settings.theme);
  initEvents();
  $("quick-punch-time").value = getCurrentHHMM();
  tickClock();
  setInterval(tickClock, 1000);
}

init();
