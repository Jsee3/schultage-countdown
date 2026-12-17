(() => {
  "use strict";

  const DAY = 86_400_000;
  const API_BASE = "https://schulferiendaten.de/api/v1";
  const COOKIE_NAME = "schultag_setup";
  const COOKIE_MAX_AGE = 60 * 60 * 24 * 365 * 5;
  const CACHE_PREFIX = "schultag_data_v2";
  const CACHE_TTL = 60 * 60 * 12 * 1000;
  const LAST_FACT_KEY = "schultag_last_fact_v1";
  const FETCH_TIMEOUT = 9_000;
  const MINUTEN_PRO_SCHULTAG = 270;

  const STATE_NAMES = {
    BW: "Baden-Württemberg",
    BY: "Bayern",
    BE: "Berlin",
    BB: "Brandenburg",
    HB: "Bremen",
    HH: "Hamburg",
    HE: "Hessen",
    MV: "Mecklenburg-Vorpommern",
    NI: "Niedersachsen",
    NW: "Nordrhein-Westfalen",
    RP: "Rheinland-Pfalz",
    SL: "Saarland",
    SN: "Sachsen",
    ST: "Sachsen-Anhalt",
    SH: "Schleswig-Holstein",
    TH: "Thüringen",
  };

  const FAKTEN = Array.isArray(window.SCHULTAG_FAKTEN)
    ? window.SCHULTAG_FAKTEN.filter(
        (fakt) =>
          fakt &&
          typeof fakt.text === "string" &&
          Number.isFinite(fakt.dauerInMinuten) &&
          fakt.dauerInMinuten > 0
      )
    : [];
  const zahlFormat = new Intl.NumberFormat("de-DE");

  const setupView = document.getElementById("setupView");
  const countdownView = document.getElementById("countdownView");
  const setupForm = document.getElementById("setupForm");
  const stateSelect = document.getElementById("stateSelect");
  const dateInput = document.getElementById("dateInput");
  const dateWrap = document.getElementById("dateWrap");
  const startButton = document.getElementById("startButton");
  const formError = document.getElementById("formError");
  const setupMark = document.getElementById("setupMark");
  const cancelSetup = document.getElementById("cancelSetup");

  const stateMark = document.getElementById("stateMark");
  const preEl = document.getElementById("preLabel");
  const numberEl = document.getElementById("dayCount");
  const unitEl = document.getElementById("unitLabel");
  const summaryEl = document.getElementById("liveSummary");
  const targetPrefixEl = document.getElementById("targetPrefix");
  const targetDateEl = document.getElementById("targetDate");
  const factBlock = document.getElementById("factBlock");
  const factAmountEl = document.getElementById("factAmount");
  const factActionEl = document.getElementById("factAction");
  const factRefresh = document.getElementById("factRefresh");

  const infoButton = document.getElementById("infoButton");
  const infoDialog = document.getElementById("infoDialog");
  const closeInfo = document.getElementById("closeInfo");
  const editSetup = document.getElementById("editSetup");
  const infoLead = document.getElementById("infoLead");
  const infoRules = document.getElementById("infoRules");
  const factInfoText = document.getElementById("factInfoText");
  const dataStand = document.getElementById("dataStand");

  const installDialog = document.getElementById("installDialog");
  const closeInstall = document.getElementById("closeInstall");
  const installIos = document.getElementById("installIos");
  const installAndroid = document.getElementById("installAndroid");
  const installDesktop = document.getElementById("installDesktop");
  const installButtons = [...document.querySelectorAll(".install-button")];

  const userAgent = navigator.userAgent || "";
  const isIosDevice =
    /iPad|iPhone|iPod/.test(userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroidDevice = /Android/.test(userAgent);
  const standaloneMedia = window.matchMedia("(display-mode: standalone)");
  let deferredInstallPrompt = null;

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const berlinDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const germanDate = new Intl.DateTimeFormat("de-DE", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const indexInfo = {
    maxYear: new Date(todayInBerlin()).getUTCFullYear() + 4,
    stand: null,
  };

  let savedSetup = null;
  let activeData = null;
  let isFetching = false;
  let hasRendered = false;
  let factState = {
    schoolDayCount: null,
    factIndex: null,
    amount: null,
  };
  let lastFactIndex = readLastFactIndex();

  class SetupError extends Error {}

  function parseIsoToUtc(iso) {
    if (typeof iso !== "string") return NaN;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!match) return NaN;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const value = Date.UTC(year, month - 1, day);
    const check = new Date(value);

    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return NaN;
    }

    return value;
  }

  function toIsoFromUtc(day) {
    return new Date(day).toISOString().slice(0, 10);
  }

  function todayInBerlin() {
    const parts = berlinDate.formatToParts(new Date());
    const date = {};

    for (const part of parts) {
      if (part.type !== "literal") date[part.type] = part.value;
    }

    return Date.UTC(Number(date.year), Number(date.month) - 1, Number(date.day));
  }

  function formatDate(day) {
    return germanDate.format(new Date(day));
  }

  function formatIsoDate(iso) {
    return formatDate(parseIsoToUtc(iso));
  }

  function isValidState(state) {
    return typeof state === "string" && Object.prototype.hasOwnProperty.call(STATE_NAMES, state);
  }

  function isValidSetup(setup) {
    return Boolean(
      setup &&
        isValidState(setup.state) &&
        typeof setup.date === "string" &&
        !Number.isNaN(parseIsoToUtc(setup.date))
    );
  }

  function readSetupCookie() {
    const prefix = `${COOKIE_NAME}=`;
    const row = document.cookie.split("; ").find((item) => item.startsWith(prefix));
    if (!row) return null;

    try {
      const value = JSON.parse(decodeURIComponent(row.slice(prefix.length)));
      return isValidSetup(value) ? { state: value.state, date: value.date } : null;
    } catch {
      return null;
    }
  }

  function saveSetupCookie(setup) {
    const value = encodeURIComponent(JSON.stringify({ state: setup.state, date: setup.date }));
    document.cookie = `${COOKIE_NAME}=${value}; path=/; max-age=${COOKIE_MAX_AGE}; SameSite=Lax`;
  }

  function cacheKey(state, date) {
    return `${CACHE_PREFIX}:${state}:${date}`;
  }

  function readCache(state, date) {
    try {
      const raw = window.localStorage.getItem(cacheKey(state, date));
      if (!raw) return null;

      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.holidays) || !Array.isArray(data.publicHolidays)) {
        return null;
      }

      const holidays = data.holidays.map((holiday) => ({
        start: Number(holiday.start),
        end: Number(holiday.end),
        name: String(holiday.name || "Ferien"),
      }));
      const publicHolidays = new Set(data.publicHolidays.map(Number));

      if (
        holidays.some(
          (holiday) => !Number.isFinite(holiday.start) || !Number.isFinite(holiday.end)
        )
      ) {
        return null;
      }
      if ([...publicHolidays].some((holiday) => !Number.isFinite(holiday))) {
        return null;
      }

      return {
        savedAt: Number(data.savedAt) || 0,
        holidays,
        publicHolidays,
      };
    } catch {
      return null;
    }
  }

  function writeCache(state, date, data) {
    try {
      window.localStorage.setItem(
        cacheKey(state, date),
        JSON.stringify({
          savedAt: Date.now(),
          holidays: data.holidays.map((holiday) => ({
            start: holiday.start,
            end: holiday.end,
            name: holiday.name,
          })),
          publicHolidays: [...data.publicHolidays],
        })
      );
    } catch {
      // Der Countdown funktioniert auch ohne Cache.
    }
  }

  async function fetchJson(url) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT);

    try {
      const response = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function fetchHolidayData(state, dateIso) {
    const target = parseIsoToUtc(dateIso);
    if (Number.isNaN(target)) throw new SetupError("Bitte wähle einen gültigen letzten Schultag.");

    const today = todayInBerlin();
    const startYear = new Date(today).getUTCFullYear();
    const endYear = new Date(target).getUTCFullYear();
    const years = [];

    for (let year = startYear; year <= endYear; year += 1) years.push(year);

    const code = state.toLowerCase();
    const requests = [
      fetchJson(`${API_BASE}/ferien/${code}.json`),
      ...years.map((year) => fetchJson(`${API_BASE}/feiertage/${code}/${year}.json`)),
    ];
    const [ferienRaw, ...feiertageRaw] = await Promise.all(requests);

    if (!Array.isArray(ferienRaw)) throw new Error("Ungültige Feriendaten");

    const holidays = ferienRaw
      .filter((item) => item && typeof item.start === "string" && typeof item.ende === "string")
      .map((item) => ({
        start: parseIsoToUtc(item.start),
        end: parseIsoToUtc(item.ende),
        name: String(item.name || item.ferienart || "Ferien"),
      }))
      .filter(
        (item) =>
          Number.isFinite(item.start) && Number.isFinite(item.end) && item.end >= item.start
      );

    const publicHolidays = new Set();

    for (const list of feiertageRaw) {
      if (!Array.isArray(list)) continue;

      for (const holiday of list) {
        if (!holiday || typeof holiday.datum !== "string") continue;
        const day = parseIsoToUtc(holiday.datum);
        if (Number.isFinite(day)) publicHolidays.add(day);
      }
    }

    return { holidays, publicHolidays };
  }

  async function loadHolidayData(state, dateIso) {
    const cached = readCache(state, dateIso);
    if (cached && Date.now() - cached.savedAt < CACHE_TTL) {
      return { holidays: cached.holidays, publicHolidays: cached.publicHolidays };
    }

    try {
      const fresh = await fetchHolidayData(state, dateIso);
      writeCache(state, dateIso, fresh);
      return fresh;
    } catch (error) {
      if (cached) {
        return { holidays: cached.holidays, publicHolidays: cached.publicHolidays };
      }
      throw error;
    }
  }

  async function loadIndex() {
    try {
      const index = await fetchJson(`${API_BASE}/index.json`);
      if (!index || typeof index !== "object") return;

      const publishedYears = Array.isArray(index.veroeffentlichungsstand)
        ? index.veroeffentlichungsstand
            .filter((item) => {
              const total =
                Number(item.bundeslaenderVollstaendig || 0) +
                Number(item.bundeslaenderTeilweise || 0);
              return total > 0;
            })
            .map((item) => Number(item.jahr))
            .filter(Number.isFinite)
        : [];

      const years = publishedYears.length
        ? publishedYears
        : Array.isArray(index.jahre)
          ? index.jahre.map(Number).filter(Number.isFinite)
          : [];

      if (years.length) indexInfo.maxYear = Math.max(...years);
      if (typeof index.stand === "string") indexInfo.stand = index.stand;

      applyDateLimits();
      updateDataStand();
      if (!setupView.hidden) updateButtonState();
      if (savedSetup) renderInfo();
    } catch {
      // Die zuletzt bekannten Jahre bleiben als Rückfallebene erhalten.
    }
  }

  function applyDateLimits() {
    const today = todayInBerlin();
    dateInput.min = toIsoFromUtc(today);
    dateInput.max = `${indexInfo.maxYear}-12-31`;
  }

  function updateDataStand() {
    if (!indexInfo.stand) {
      dataStand.textContent = "";
      return;
    }

    const standDay = parseIsoToUtc(indexInfo.stand);
    dataStand.textContent = Number.isFinite(standDay)
      ? `Stand: ${formatDate(standDay)}`
      : "";
  }

  function renderFactInfo() {
    const unterrichtsstunden = MINUTEN_PRO_SCHULTAG / 45;
    const zusatz = Number.isInteger(unterrichtsstunden)
      ? `, also ${unterrichtsstunden} Unterrichtsstunden à 45 Minuten`
      : "";

    factInfoText.textContent =
      `Ein Schultag zählt in dieser Rechnung mit ${zahlFormat.format(MINUTEN_PRO_SCHULTAG)} Minuten${zusatz}. ` +
      `Die Zahl wird abgerundet: verbleibende Schultage × ${zahlFormat.format(MINUTEN_PRO_SCHULTAG)} Minuten geteilt durch die Dauer des Fun-Facts.`;
  }

  function isStandaloneApp() {
    return window.navigator.standalone === true || standaloneMedia.matches;
  }

  function updateInstallVisibility() {
    const canInstall = (isIosDevice || isAndroidDevice) && !isStandaloneApp();

    for (const button of installButtons) {
      button.hidden = !canInstall;
    }

    if (!canInstall && installDialog.open) installDialog.close();
  }

  function showInstallGuide() {
    installIos.hidden = !isIosDevice;
    installAndroid.hidden = !isAndroidDevice;
    installDesktop.hidden = isIosDevice || isAndroidDevice;

    if (!installDialog.open) installDialog.showModal();
  }

  async function handleInstallClick() {
    if (deferredInstallPrompt) {
      const promptEvent = deferredInstallPrompt;
      deferredInstallPrompt = null;

      promptEvent.prompt();

      try {
        const choice = await promptEvent.userChoice;
        if (choice && choice.outcome === "accepted") updateInstallVisibility();
      } catch {
        // Der Installationsdialog des Browsers kann jederzeit geschlossen werden.
      }
      return;
    }

    showInstallGuide();
  }

  function isSchoolDay(day, data) {
    const weekday = new Date(day).getUTCDay();
    if (weekday === 0 || weekday === 6) return false;
    if (data.publicHolidays.has(day)) return false;

    for (const holiday of data.holidays) {
      if (day >= holiday.start && day <= holiday.end) return false;
    }

    return true;
  }

  function countSchoolDays(today, target, data) {
    let count = 0;

    for (let day = today + DAY; day <= target; day += DAY) {
      if (isSchoolDay(day, data)) count += 1;
    }

    return count;
  }

  function readLastFactIndex() {
    try {
      const raw = window.localStorage.getItem(LAST_FACT_KEY);
      if (raw === null) return null;
      const value = Number(raw);
      return Number.isInteger(value) && value >= 0 ? value : null;
    } catch {
      return null;
    }
  }

  function saveLastFactIndex(index) {
    try {
      window.localStorage.setItem(LAST_FACT_KEY, String(index));
    } catch {
      // Der Fun-Fact funktioniert auch ohne gespeicherten letzten Eintrag.
    }
  }

  function rememberFact(index) {
    lastFactIndex = index;
    saveLastFactIndex(index);
  }

  function getEligibleFacts(schoolDayCount) {
    const verbleibendeMinuten = Math.max(0, schoolDayCount) * MINUTEN_PRO_SCHULTAG;
    if (verbleibendeMinuten <= 0) return [];

    const eligible = [];

    FAKTEN.forEach((fakt, index) => {
      const amount = Math.floor(verbleibendeMinuten / fakt.dauerInMinuten);
      if (amount >= 1) eligible.push({ index, amount });
    });

    return eligible;
  }

  function pickFact(eligible, previousIndex) {
    const blocked = new Set();

    if (Number.isInteger(previousIndex)) blocked.add(previousIndex);
    if (Number.isInteger(lastFactIndex)) blocked.add(lastFactIndex);

    let pool = eligible.filter((item) => !blocked.has(item.index));

    if (!pool.length) {
      pool = eligible.filter((item) => item.index !== previousIndex);
    }
    if (!pool.length) pool = eligible;

    return pool[Math.floor(Math.random() * pool.length)];
  }

  function formatFactAmount(amount) {
    return `${zahlFormat.format(amount)}×`;
  }

  function resetFact() {
    factState = {
      schoolDayCount: null,
      factIndex: null,
      amount: null,
    };
    factBlock.hidden = true;
  }

  function renderFact(schoolDayCount, { forceNew = false } = {}) {
    if (!factBlock || !FAKTEN.length || schoolDayCount <= 0) {
      resetFact();
      return;
    }

    const eligible = getEligibleFacts(schoolDayCount);
    if (!eligible.length) {
      resetFact();
      return;
    }

    const dayChanged = factState.schoolDayCount !== schoolDayCount;
    const mustPick = forceNew || dayChanged || factState.factIndex === null;

    if (mustPick) {
      const picked = pickFact(eligible, factState.factIndex);
      factState = {
        schoolDayCount,
        factIndex: picked.index,
        amount: picked.amount,
      };
      rememberFact(picked.index);
    } else {
      const current = eligible.find((item) => item.index === factState.factIndex);
      if (current) {
        factState.amount = current.amount;
      } else {
        const picked = pickFact(eligible, factState.factIndex);
        factState = {
          schoolDayCount,
          factIndex: picked.index,
          amount: picked.amount,
        };
        rememberFact(picked.index);
      }
    }

    const fakt = FAKTEN[factState.factIndex];
    setText(factAmountEl, formatFactAmount(factState.amount));
    setText(factActionEl, fakt.text);
    factBlock.hidden = false;
  }

  function spinFactRefresh() {
    if (!factRefresh || reduceMotion.matches) return;
    factRefresh.classList.remove("is-spinning");
    void factRefresh.offsetWidth;
    factRefresh.classList.add("is-spinning");
  }

  function setText(element, value) {
    if (element.textContent !== value) element.textContent = value;
  }

  function setFormError(message) {
    formError.textContent = message;
    formError.hidden = false;
  }

  function clearFormError() {
    formError.textContent = "";
    formError.hidden = true;
  }

  function updateButtonState() {
    const date = dateInput.value;
    const state = stateSelect.value;
    const valid =
      Boolean(state) &&
      Boolean(date) &&
      dateInput.checkValidity() &&
      date >= dateInput.min;

    startButton.disabled = isFetching || !valid;
    dateWrap.classList.toggle("has-value", Boolean(date));
  }

  function renderInfo() {
    if (!savedSetup) {
      infoLead.textContent =
        "Die Zahl zeigt die Schultage bis zu deinem letzten Schultag. Wochenenden, Ferien und gesetzliche Feiertage zählen nicht mit.";
      infoRules.textContent =
        "Ferien und Feiertage werden automatisch für dein Bundesland geladen. Schulinterne bewegliche Ferientage sind nicht berücksichtigt.";
      return;
    }

    const today = todayInBerlin();
    const target = parseIsoToUtc(savedSetup.date);
    const targetText = formatIsoDate(savedSetup.date);
    const stateName = STATE_NAMES[savedSetup.state];

    if (target < today) {
      infoLead.textContent = `Dein letzter Schultag war am ${targetText}. Die Zahl steht deshalb bei 0.`;
    } else if (target === today) {
      infoLead.textContent = "Heute ist dein letzter Schultag. Die Zahl steht deshalb bei 0.";
    } else {
      infoLead.textContent = `Die Zahl zeigt die Schultage ab morgen bis zum ${targetText}.`;
    }

    infoRules.textContent =
      `Wochenenden, Ferien und gesetzliche Feiertage in ${stateName} zählen nicht mit. Schulinterne bewegliche Ferientage sind nicht berücksichtigt.`;
  }

  function renderCountdown() {
    if (!savedSetup || !activeData) return;

    const today = todayInBerlin();
    const target = parseIsoToUtc(savedSetup.date);
    const count = countSchoolDays(today, target, activeData);
    const stateName = STATE_NAMES[savedSetup.state];
    const targetText = formatIsoDate(savedSetup.date);

    let phase = "upcoming";
    if (target < today) phase = "past";
    else if (target === today) phase = "today";

    let pre = "noch";
    let unit = count === 1 ? "Schultag" : "Schultage";
    let prefix = "bis";
    let summary = `Noch ${count} ${unit} bis zum ${targetText} in ${stateName}.`;
    let title = `Noch ${count} ${unit} bis ${targetText}`;

    if (phase === "today") {
      pre = "heute";
      unit = "letzter Schultag";
      prefix = "am";
      summary = `Heute ist dein letzter Schultag, der ${targetText}, in ${stateName}.`;
      title = `Heute ist dein letzter Schultag – ${targetText}`;
    } else if (phase === "past") {
      pre = "vorbei";
      unit = "Schultage";
      prefix = "war am";
      summary = `Dein letzter Schultag war am ${targetText} in ${stateName}.`;
      title = `Dein letzter Schultag war am ${targetText}`;
    }

    const nextNumber = String(count);
    if (numberEl.textContent !== nextNumber) {
      numberEl.textContent = nextNumber;

      if (hasRendered && !reduceMotion.matches) {
        numberEl.classList.remove("is-swapping");
        void numberEl.offsetWidth;
        numberEl.classList.add("is-swapping");
      }
    }

    setText(preEl, pre);
    setText(unitEl, unit);
    renderFact(count);
    setText(targetPrefixEl, prefix);
    setText(summaryEl, summary);
    setText(stateMark, savedSetup.state);

    targetDateEl.textContent = targetText;
    targetDateEl.dateTime = savedSetup.date;
    document.title = title;

    renderInfo();
    hasRendered = true;
  }

  function showCountdown(setup, data, { fresh = false } = {}) {
    savedSetup = setup;
    activeData = data;
    if (fresh) {
      hasRendered = false;
      resetFact();
    }

    setupView.hidden = true;
    countdownView.hidden = false;
    document.body.classList.remove("is-setup");
    cancelSetup.hidden = true;
    clearFormError();
    renderCountdown();
  }

  function showCountdownLoading(setup) {
    savedSetup = setup;
    activeData = null;

    setupView.hidden = true;
    countdownView.hidden = false;
    document.body.classList.remove("is-setup");
    cancelSetup.hidden = true;
    resetFact();

    stateMark.textContent = setup.state;
    preEl.textContent = "noch";
    unitEl.textContent = "Schultage";
    numberEl.textContent = "–";
    targetPrefixEl.textContent = "bis";
    targetDateEl.textContent = formatIsoDate(setup.date);
    targetDateEl.dateTime = setup.date;
    summaryEl.textContent = "Ferien werden geladen.";
    document.title = "Schultage Countdown";
    renderInfo();
  }

  function showSetup({ editing = false, prefill = null } = {}) {
    const setup = prefill || (editing ? savedSetup : null);

    setupView.hidden = false;
    countdownView.hidden = true;
    document.body.classList.add("is-setup");
    cancelSetup.hidden = !editing;
    startButton.textContent = editing ? "Speichern" : "Countdown starten";
    clearFormError();
    applyDateLimits();

    if (setup) {
      stateSelect.value = setup.state;
      dateInput.value = setup.date;
      setupMark.textContent = setup.state;
    } else {
      stateSelect.value = "";
      dateInput.value = "";
      setupMark.textContent = "DE";
    }

    updateButtonState();
  }

  async function handleSetupSubmit(event) {
    event.preventDefault();
    if (isFetching) return;
    clearFormError();

    const state = stateSelect.value;
    const date = dateInput.value;

    if (!state || !date) {
      setFormError("Bitte wähle Bundesland und Datum.");
      return;
    }
    if (!dateInput.checkValidity() || !isValidSetup({ state, date })) {
      setFormError("Bitte wähle einen gültigen letzten Schultag.");
      return;
    }

    const today = todayInBerlin();
    const target = parseIsoToUtc(date);
    if (target < today) {
      setFormError("Der letzte Schultag muss heute oder später sein.");
      return;
    }

    const targetYear = new Date(target).getUTCFullYear();
    if (targetYear > indexInfo.maxYear) {
      setFormError(`Für ${targetYear} sind die Ferien noch nicht veröffentlicht.`);
      return;
    }

    isFetching = true;
    startButton.disabled = true;
    startButton.textContent = "Ferien werden geladen";
    startButton.setAttribute("aria-busy", "true");

    try {
      const data = await loadHolidayData(state, date);

      if (!isSchoolDay(target, data)) {
        throw new SetupError(
          `${formatDate(target)} ist kein Schultag in ${STATE_NAMES[state]}. Bitte wähle deinen letzten Schultag.`
        );
      }

      const setup = { state, date };
      saveSetupCookie(setup);

      const persisted = readSetupCookie();
      if (!persisted || persisted.state !== state || persisted.date !== date) {
        throw new SetupError(
          "Cookies sind blockiert. Bitte erlaube Cookies für diese Seite und versuche es erneut."
        );
      }

      showCountdown(setup, data, { fresh: true });
    } catch (error) {
      if (error instanceof SetupError) {
        setFormError(error.message);
      } else {
        setFormError("Ferien konnten nicht geladen werden. Bitte versuche es erneut.");
      }
    } finally {
      isFetching = false;
      startButton.removeAttribute("aria-busy");
      startButton.textContent = cancelSetup.hidden ? "Countdown starten" : "Speichern";
      updateButtonState();
    }
  }

  async function init() {
    applyDateLimits();
    updateDataStand();
    renderFactInfo();
    updateInstallVisibility();
    void loadIndex();

    const saved = readSetupCookie();
    if (!saved) {
      showSetup();
      return;
    }

    savedSetup = saved;

    const today = todayInBerlin();
    const target = parseIsoToUtc(saved.date);

    if (target <= today) {
      activeData = { holidays: [], publicHolidays: new Set() };
      showCountdown(saved, activeData, { fresh: true });
      return;
    }

    showCountdownLoading(saved);

    try {
      const data = await loadHolidayData(saved.state, saved.date);
      showCountdown(saved, data, { fresh: true });
    } catch {
      showSetup({ prefill: saved });
      setFormError(
        "Ferien konnten nicht geladen werden. Bitte prüfe deine Verbindung und versuche es erneut."
      );
    }
  }

  setupForm.addEventListener("submit", handleSetupSubmit);

  stateSelect.addEventListener("change", () => {
    setupMark.textContent = stateSelect.value || "DE";
    clearFormError();
    updateButtonState();
  });

  dateInput.addEventListener("input", () => {
    clearFormError();
    updateButtonState();
  });

  dateInput.addEventListener("change", () => {
    clearFormError();
    updateButtonState();
  });

  cancelSetup.addEventListener("click", () => {
    if (!activeData) return;
    setupView.hidden = true;
    countdownView.hidden = false;
    document.body.classList.remove("is-setup");
    cancelSetup.hidden = true;
    renderCountdown();
    infoButton.focus({ preventScroll: true });
  });

  numberEl.addEventListener("animationend", () => {
    numberEl.classList.remove("is-swapping");
  });

  factRefresh.addEventListener("click", () => {
    if (!savedSetup || !activeData) return;

    const count = countSchoolDays(
      todayInBerlin(),
      parseIsoToUtc(savedSetup.date),
      activeData
    );
    if (count <= 0) {
      renderFact(0);
      return;
    }

    renderFact(count, { forceNew: true });
    spinFactRefresh();
  });

  factRefresh.addEventListener("animationend", () => {
    factRefresh.classList.remove("is-spinning");
  });

  infoButton.addEventListener("click", () => {
    if (!infoDialog.open) {
      infoDialog.showModal();
      infoButton.setAttribute("aria-expanded", "true");
    }
  });

  closeInfo.addEventListener("click", () => {
    infoDialog.close();
  });

  infoDialog.addEventListener("click", (event) => {
    if (event.target === infoDialog) infoDialog.close();
  });

  infoDialog.addEventListener("close", () => {
    infoButton.setAttribute("aria-expanded", "false");
  });

  editSetup.addEventListener("click", () => {
    infoDialog.close();
    showSetup({ editing: true });
    window.setTimeout(() => {
      if (!setupView.hidden) stateSelect.focus({ preventScroll: true });
    }, 0);
  });

  for (const button of installButtons) {
    button.addEventListener("click", handleInstallClick);
  }

  closeInstall.addEventListener("click", () => {
    installDialog.close();
  });

  installDialog.addEventListener("click", (event) => {
    if (event.target === installDialog) installDialog.close();
  });

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
  });

  window.addEventListener("appinstalled", updateInstallVisibility);
  window.addEventListener("pageshow", updateInstallVisibility);

  if (typeof standaloneMedia.addEventListener === "function") {
    standaloneMedia.addEventListener("change", updateInstallVisibility);
  }

  window.setInterval(() => {
    if (!countdownView.hidden && activeData) renderCountdown();
  }, 30_000);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !countdownView.hidden && activeData) renderCountdown();
  });

  window.addEventListener("focus", () => {
    if (!countdownView.hidden && activeData) renderCountdown();
  });

  init();
})();
