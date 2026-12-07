(() => {
  'use strict';

  const STORAGE_KEY = 'my_finance_mvp_v1';
  const LAST_USER_KEY = 'my_finance_last_user_v1';
  const SUPABASE_URL = 'https://pbgagvfpygnxjnhsboii.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable__mzhBT9Vuxu46LhMjvt1DQ_cvgu_2ej';
  const CLOUD_SAVE_DEBOUNCE_MS = 500;
  const supabaseClient =
    window.supabase && typeof window.supabase.createClient === 'function'
      ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
      : null;

  const CURRENCIES = ['BYN', 'RUB', 'USD'];
  const CURRENCY_SYMBOLS = {
    BYN: 'Br',
    RUB: '₽',
    USD: '$',
  };
  const SHORT_MONTHS_RU = [
    'янв', 'фев', 'мар', 'апр', 'мая', 'июн',
    'июл', 'авг', 'сен', 'окт', 'ноя', 'дек',
  ];
  const SHORT_MONTHS_CAP_RU = [
    'Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн',
    'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек',
  ];
  const FULL_MONTHS_RU = [
    'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
    'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
  ];
  const DEFAULT_RATES = {
    BYN: 1,
    USD: 3.30,
    RUB: 0.034,
  };
  const NBRB_ENDPOINTS = {
    USD: 'https://api.nbrb.by/exrates/rates/USD?parammode=2',
    RUB: 'https://api.nbrb.by/exrates/rates/RUB?parammode=2',
  };
  const TAB_TITLES = {
    incomes: 'Оплаты и доходы',
    debts: 'Учёт долгов',
    planning: 'Планирование',
    stats: 'Статистика',
  };

  // --- Utilities ---

  function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getCurrentMonthISO() {
    return getTodayISO().slice(0, 7);
  }

  function shiftMonthISO(isoMonth, delta) {
    const base = isoMonth && /^\d{4}-\d{2}$/.test(isoMonth)
      ? isoMonth
      : getCurrentMonthISO();
    const [y, m] = base.split('-').map(Number);
    const shifted = new Date(y, m - 1 + delta, 1);
    const ny = shifted.getFullYear();
    const nm = String(shifted.getMonth() + 1).padStart(2, '0');
    return `${ny}-${nm}`;
  }

  function getDaysInMonth(isoMonth) {
    const [y, m] = isoMonth.split('-').map(Number);
    if (!y || !m) return 30;
    return new Date(y, m, 0).getDate();
  }

  function generateId(prefix = 'id') {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function roundMoney(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
  }

  function getCurrencySymbol(currency) {
    return CURRENCY_SYMBOLS[currency] || currency;
  }

  function formatMoney(amount, currency) {
    const safeAmount = Number.isFinite(amount) ? roundMoney(amount) : 0;
    const hasFraction = Math.abs(safeAmount % 1) > 0.001;
    const formatted = new Intl.NumberFormat('ru-RU', {
      minimumFractionDigits: hasFraction ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(safeAmount);
    return `${formatted} ${getCurrencySymbol(currency)}`;
  }

  function formatDateRu(isoDate) {
    if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '';
    const [y, m, d] = isoDate.split('-').map(Number);
    const monthName = SHORT_MONTHS_RU[m - 1] || '';
    const currentYear = new Date().getFullYear();
    return y === currentYear ? `${d} ${monthName}` : `${d} ${monthName} ${y}`;
  }

  function formatMonthRu(isoMonth) {
    if (!isoMonth || !/^\d{4}-\d{2}$/.test(isoMonth)) return 'Все месяцы';
    const [y, m] = isoMonth.split('-').map(Number);
    const monthName = FULL_MONTHS_RU[m - 1] || '';
    return `${monthName} ${y}`;
  }

  function formatDateTimeRu(isoDateTime) {
    if (!isoDateTime) return '';
    const date = new Date(isoDateTime);
    if (Number.isNaN(date.getTime())) return '';
    const day = date.getDate();
    const monthName = SHORT_MONTHS_RU[date.getMonth()] || '';
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${day} ${monthName}, ${hh}:${mm}`;
  }

  function pluralizeRu(count, one, few, many) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return `${count} ${one}`;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      return `${count} ${few}`;
    }
    return `${count} ${many}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  // --- Rates & State Persistence ---

  function sanitizeRates(rawRates) {
    const usd = Number(rawRates?.USD);
    const rub = Number(rawRates?.RUB);
    return {
      BYN: 1,
      USD: Number.isFinite(usd) && usd > 0 ? usd : DEFAULT_RATES.USD,
      RUB: Number.isFinite(rub) && rub > 0 ? rub : DEFAULT_RATES.RUB,
    };
  }

  function sanitizeRateSnapshot(rawSnapshot) {
    if (!rawSnapshot || typeof rawSnapshot !== 'object') return null;
    const usd = Number(rawSnapshot.USD);
    const rub = Number(rawSnapshot.RUB);
    if (!Number.isFinite(usd) || usd <= 0 || !Number.isFinite(rub) || rub <= 0) {
      return null;
    }
    return {
      BYN: 1,
      USD: usd,
      RUB: rub,
    };
  }

  function createDefaultState() {
    return {
      version: 1,
      settings: {
        baseCurrency: 'BYN',
      },
      rates: { ...DEFAULT_RATES },
      updatedAt: null,
      incomes: [],
      debts: [],
      plans: {},
    };
  }

  function sanitizeIncome(item) {
    if (!item || typeof item !== 'object') return null;
    const amount = roundMoney(item.amount);
    const date = typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
      ? item.date
      : getTodayISO();
    const currency = CURRENCIES.includes(item.currency) ? item.currency : 'BYN';
    const source = typeof item.source === 'string' ? item.source.trim() : '';
    if (!Number.isFinite(amount) || amount <= 0 || !source) return null;

    const entry = {
      id: typeof item.id === 'string' && item.id ? item.id : generateId('inc'),
      date,
      amount,
      currency,
      source,
      comment: typeof item.comment === 'string' ? item.comment.trim() : '',
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || new Date().toISOString(),
    };

    const rateSnapshot = sanitizeRateSnapshot(item.rateSnapshot);
    if (rateSnapshot) {
      entry.rateSnapshot = rateSnapshot;
    }

    return entry;
  }

  function sanitizeDebtPayment(item) {
    if (!item || typeof item !== 'object') return null;
    const amount = roundMoney(item.amount);
    const date = typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
      ? item.date
      : getTodayISO();
    if (!Number.isFinite(amount) || amount <= 0) return null;

    return {
      id: typeof item.id === 'string' && item.id ? item.id : generateId('pay'),
      amount,
      date,
      createdAt: item.createdAt || new Date().toISOString(),
    };
  }

  function sanitizeDebt(item) {
    if (!item || typeof item !== 'object') return null;
    const creditor = typeof item.creditor === 'string' ? item.creditor.trim() : '';
    const totalAmount = roundMoney(item.totalAmount);
    const currency = CURRENCIES.includes(item.currency) ? item.currency : 'BYN';
    const deadline = typeof item.deadline === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.deadline)
      ? item.deadline
      : '';
    if (!creditor || !Number.isFinite(totalAmount) || totalAmount <= 0) return null;

    const payments = Array.isArray(item.payments)
      ? item.payments.map(sanitizeDebtPayment).filter(Boolean)
      : [];

    return {
      id: typeof item.id === 'string' && item.id ? item.id : generateId('debt'),
      creditor,
      totalAmount,
      currency,
      deadline,
      comment: typeof item.comment === 'string' ? item.comment.trim() : '',
      payments,
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || new Date().toISOString(),
    };
  }

  function sanitizePlanItem(item) {
    if (!item || typeof item !== 'object') return null;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const amount = roundMoney(item.amount);
    const currency = CURRENCIES.includes(item.currency) ? item.currency : 'BYN';
    if (!title || !Number.isFinite(amount) || amount <= 0) return null;

    return {
      id: typeof item.id === 'string' && item.id ? item.id : generateId('plan'),
      title,
      amount,
      currency,
      done: Boolean(item.done),
      createdAt: item.createdAt || new Date().toISOString(),
      updatedAt: item.updatedAt || new Date().toISOString(),
    };
  }

  function sanitizeMonthPlan(rawPlan, fallbackCurrency = 'BYN') {
    if (!rawPlan || typeof rawPlan !== 'object') {
      return { expectedIncome: 0, expectedCurrency: fallbackCurrency, items: [] };
    }
    const expectedRaw = Number(rawPlan.expectedIncome);
    const expectedIncome = Number.isFinite(expectedRaw) && expectedRaw > 0
      ? roundMoney(expectedRaw)
      : 0;
    const expectedCurrency = CURRENCIES.includes(rawPlan.expectedCurrency)
      ? rawPlan.expectedCurrency
      : fallbackCurrency;
    const items = Array.isArray(rawPlan.items)
      ? rawPlan.items.map(sanitizePlanItem).filter(Boolean)
      : [];
    return { expectedIncome, expectedCurrency, items };
  }

  function sanitizePlansMap(rawPlans, fallbackCurrency = 'BYN') {
    const result = {};
    if (!rawPlans || typeof rawPlans !== 'object' || Array.isArray(rawPlans)) {
      return result;
    }
    for (const [monthKey, monthVal] of Object.entries(rawPlans)) {
      if (!/^\d{4}-\d{2}$/.test(monthKey)) continue;
      const clean = sanitizeMonthPlan(monthVal, fallbackCurrency);
      if (clean.expectedIncome > 0 || clean.items.length > 0) {
        result[monthKey] = clean;
      }
    }
    return result;
  }

  function parseStateObject(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createDefaultState();
    }
    const baseCurrency = CURRENCIES.includes(parsed?.settings?.baseCurrency)
      ? parsed.settings.baseCurrency
      : 'BYN';
    const rates = sanitizeRates(parsed?.rates);
    const updatedAt = typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : null;
    const incomes = Array.isArray(parsed?.incomes)
      ? parsed.incomes.map(sanitizeIncome).filter(Boolean)
      : [];
    const debts = Array.isArray(parsed?.debts)
      ? parsed.debts.map(sanitizeDebt).filter(Boolean)
      : [];
    const plans = sanitizePlansMap(parsed?.plans, baseCurrency);

    return {
      version: 1,
      settings: { baseCurrency },
      rates,
      updatedAt,
      incomes,
      debts,
      plans,
    };
  }

  function cloneStateForStorage() {
    return {
      version: 1,
      settings: state.settings,
      rates: state.rates,
      updatedAt: state.updatedAt,
      incomes: state.incomes,
      debts: state.debts,
      plans: state.plans,
    };
  }

  function applyStateObject(parsed) {
    const clean = parseStateObject(parsed);
    state.settings = clean.settings;
    state.rates = clean.rates;
    state.updatedAt = clean.updatedAt;
    state.incomes = clean.incomes;
    state.debts = clean.debts;
    state.plans = clean.plans;
  }

  function hasCloudStateData(rawData) {
    if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
      return false;
    }
    if (Object.keys(rawData).length === 0) return false;
    return (
      'incomes' in rawData ||
      'debts' in rawData ||
      'plans' in rawData ||
      'settings' in rawData ||
      'version' in rawData
    );
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      return parseStateObject(JSON.parse(raw));
    } catch {
      return createDefaultState();
    }
  }

  function persistLocalState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cloneStateForStorage()));
      if (ui.currentUser && ui.currentUser.id) {
        localStorage.setItem(LAST_USER_KEY, ui.currentUser.id);
      }
    } catch (err) {
      console.error('Не удалось сохранить данные в localStorage:', err);
    }
  }

  function saveState() {
    persistLocalState();
    scheduleCloudSave();
  }

  // --- Application State ---

  const state = loadState();
  const ui = {
    activeTab: 'incomes',
    selectedMonth: getCurrentMonthISO(), // '' means all months
    editingId: null,
    pendingDeleteId: null,
    sourceSuggestionsOpen: false,
    sourceSuggestionsShowAll: false,

    activeCalendar: null,
    datePickerMonth: getCurrentMonthISO(),

    editingDebtId: null,
    pendingDeleteDebtId: null,
    payingDebtId: null,
    payFormDate: getTodayISO(),
    payFormAmount: '',
    expandedHistoryIds: new Set(),
    closedDebtsExpanded: false,

    planningMonth: getCurrentMonthISO(),
    editingPlanId: null,
    pendingDeletePlanId: null,

    statsPeriod: 'all', // 'month' | 'year' | 'all'
    statsProgressSource: 'plan', // 'plan' | 'debts'

    currentUser: null,
    authenticatingUserId: null,
    authView: 'loading',
    authSubmitting: false,
    authInitialized: false,
    mobileMenuOpen: false,

    syncStatus: 'idle', // 'idle' | 'saving' | 'saved' | 'error'
    syncErrorText: '',
    lastSyncedAt: null,
    cloudSaveTimer: null,
    cloudSaveSeq: 0,

    toastTimer: null,
    ratesLoading: false,
  };

  // --- DOM Elements ---

  const els = {
    authLoadingScreen: document.getElementById('auth-loading-screen'),
    authLoginScreen: document.getElementById('auth-login-screen'),
    authLoginForm: document.getElementById('auth-login-form'),
    authEmail: document.getElementById('auth-email'),
    authPassword: document.getElementById('auth-password'),
    authError: document.getElementById('auth-error'),
    authSubmitBtn: document.getElementById('auth-submit-btn'),
    authSubmitText: document.getElementById('auth-submit-text'),
    appShell: document.getElementById('app-shell'),

    syncStatusBtn: document.getElementById('sync-status-btn'),
    syncStatusDot: document.getElementById('sync-status-dot'),
    syncIconIdle: document.getElementById('sync-icon-idle'),
    syncIconSaving: document.getElementById('sync-icon-saving'),
    syncIconError: document.getElementById('sync-icon-error'),

    baseCurrencySelect: document.getElementById('base-currency-select'),
    baseCurrencyButtons: Array.from(document.querySelectorAll('.currency-pill-btn')),
    nbrbRatesText: document.getElementById('nbrb-rates-text'),
    nbrbRefreshBtn: document.getElementById('nbrb-refresh-btn'),
    workspaceHeader: document.getElementById('workspace-header'),
    workspaceTitle: document.getElementById('workspace-title'),
    headerCurrentMonthText: document.getElementById('header-current-month-text'),

    kpiEarnedMonth: document.getElementById('kpi-earned-month'),
    kpiEarnedMonthSub: document.getElementById('kpi-earned-month-sub'),
    kpiDebtsTotal: document.getElementById('kpi-debts-total'),
    kpiDebtsSub: document.getElementById('kpi-debts-sub'),
    kpiFreePlan: document.getElementById('kpi-free-plan'),
    kpiFreePlanSub: document.getElementById('kpi-free-plan-sub'),

    exportJsonBtn: document.getElementById('export-json-btn'),
    importJsonBtn: document.getElementById('import-json-btn'),
    importJsonInput: document.getElementById('import-json-input'),
    logoutBtn: document.getElementById('logout-btn'),
    mobileNavMoreBtn: document.getElementById('mobile-nav-more-btn'),
    mobileRailMenu: document.getElementById('mobile-rail-menu'),
    mobileExportBtn: document.getElementById('mobile-export-btn'),
    mobileImportBtn: document.getElementById('mobile-import-btn'),
    mobileLogoutBtn: document.getElementById('mobile-logout-btn'),
    toastBanner: document.getElementById('toast-banner'),

    tabButtons: Array.from(document.querySelectorAll('.tab-btn')),
    tabPanels: {
      incomes: document.getElementById('panel-incomes'),
      debts: document.getElementById('panel-debts'),
      planning: document.getElementById('panel-planning'),
      stats: document.getElementById('panel-stats'),
    },

    // Income form & list
    incomeForm: document.getElementById('income-form'),
    incomeFormHeader: document.getElementById('income-form-header'),
    incomeFormTitle: document.getElementById('income-form-title'),
    incomeCancelEdit: document.getElementById('income-cancel-edit'),
    incomeEditId: document.getElementById('income-edit-id'),

    incomeDate: document.getElementById('income-date'),
    incomeDateTrigger: document.getElementById('income-date-trigger'),
    incomeDateDisplay: document.getElementById('income-date-display'),

    currencyPickerWrapper: document.getElementById('currency-picker-wrapper'),
    incomeCurrency: document.getElementById('income-currency'),
    incomeCurrencyTrigger: document.getElementById('income-currency-trigger'),
    incomeCurrencyDisplay: document.getElementById('income-currency-display'),
    currencyPickerPopover: document.getElementById('currency-picker-popover'),
    currencyOptionButtons: Array.from(document.querySelectorAll('[data-currency-option]')),

    incomeAmount: document.getElementById('income-amount'),
    incomeSourceWrapper: document.getElementById('income-source-wrapper'),
    incomeSource: document.getElementById('income-source'),
    incomeSourcePopover: document.getElementById('income-source-popover'),
    incomeSourceOptions: document.getElementById('income-source-options'),
    incomeSourceShowAll: document.getElementById('income-source-show-all'),
    incomeComment: document.getElementById('income-comment'),
    incomeSubmitBtn: document.getElementById('income-submit-btn'),

    activityMonthLabel: document.getElementById('activity-month-label'),
    activityStrip: document.getElementById('income-activity-strip'),
    activityTooltip: document.getElementById('activity-tooltip'),

    monthPrevBtn: document.getElementById('income-month-prev'),
    monthNextBtn: document.getElementById('income-month-next'),
    monthLabel: document.getElementById('income-month-label'),
    allMonthsBtn: document.getElementById('income-all-months-btn'),
    filterTotalLabel: document.getElementById('income-filter-total-label'),
    filterTotal: document.getElementById('income-filter-total'),
    incomeList: document.getElementById('income-list'),
    incomeEmpty: document.getElementById('income-empty'),

    // Shared calendar popover
    datePickerPopover: document.getElementById('date-picker-popover'),
    dpPrevMonth: document.getElementById('dp-prev-month'),
    dpNextMonth: document.getElementById('dp-next-month'),
    dpMonthLabel: document.getElementById('dp-month-label'),
    dpDaysGrid: document.getElementById('dp-days-grid'),
    dpTodayBtn: document.getElementById('dp-today-btn'),
    dpClearBtn: document.getElementById('dp-clear-btn'),

    // Debt form & list
    debtForm: document.getElementById('debt-form'),
    debtFormHeader: document.getElementById('debt-form-header'),
    debtFormTitle: document.getElementById('debt-form-title'),
    debtCancelEdit: document.getElementById('debt-cancel-edit'),
    debtEditId: document.getElementById('debt-edit-id'),
    debtCreditor: document.getElementById('debt-creditor'),
    debtAmount: document.getElementById('debt-amount'),

    debtCurrencyPickerWrapper: document.getElementById('debt-currency-picker-wrapper'),
    debtCurrency: document.getElementById('debt-currency'),
    debtCurrencyTrigger: document.getElementById('debt-currency-trigger'),
    debtCurrencyDisplay: document.getElementById('debt-currency-display'),
    debtCurrencyPopover: document.getElementById('debt-currency-popover'),
    debtCurrencyOptionButtons: Array.from(document.querySelectorAll('[data-debt-currency-option]')),

    debtDeadline: document.getElementById('debt-deadline'),
    debtDeadlineTrigger: document.getElementById('debt-deadline-trigger'),
    debtDeadlineDisplay: document.getElementById('debt-deadline-display'),
    debtDeadlineClear: document.getElementById('debt-deadline-clear'),
    debtComment: document.getElementById('debt-comment'),
    debtSubmitBtn: document.getElementById('debt-submit-btn'),

    debtOverallPercent: document.getElementById('debt-overall-percent'),
    debtOverallBar: document.getElementById('debt-overall-bar'),
    debtOverallSub: document.getElementById('debt-overall-sub'),

    debtActiveList: document.getElementById('debt-active-list'),
    debtEmpty: document.getElementById('debt-empty'),
    debtClosedSection: document.getElementById('debt-closed-section'),
    debtClosedToggle: document.getElementById('debt-closed-toggle'),
    debtClosedCount: document.getElementById('debt-closed-count'),
    debtClosedChevron: document.getElementById('debt-closed-chevron'),
    debtClosedList: document.getElementById('debt-closed-list'),

    // Planning form & list
    planForm: document.getElementById('plan-form'),
    planFormHeader: document.getElementById('plan-form-header'),
    planFormTitle: document.getElementById('plan-form-title'),
    planCancelEdit: document.getElementById('plan-cancel-edit'),
    planEditId: document.getElementById('plan-edit-id'),
    planTitle: document.getElementById('plan-title'),
    planAmount: document.getElementById('plan-amount'),
    planSubmitBtn: document.getElementById('plan-submit-btn'),

    planCurrencyPickerWrapper: document.getElementById('plan-currency-picker-wrapper'),
    planCurrency: document.getElementById('plan-currency'),
    planCurrencyTrigger: document.getElementById('plan-currency-trigger'),
    planCurrencyDisplay: document.getElementById('plan-currency-display'),
    planCurrencyPopover: document.getElementById('plan-currency-popover'),
    planCurrencyOptionButtons: Array.from(document.querySelectorAll('[data-plan-currency-option]')),

    planExpectedIncome: document.getElementById('plan-expected-income'),
    planExpectedCurrencyWrapper: document.getElementById('plan-expected-currency-wrapper'),
    planExpectedCurrency: document.getElementById('plan-expected-currency'),
    planExpectedCurrencyTrigger: document.getElementById('plan-expected-currency-trigger'),
    planExpectedCurrencyDisplay: document.getElementById('plan-expected-currency-display'),
    planExpectedCurrencyPopover: document.getElementById('plan-expected-currency-popover'),
    planExpectedCurrencyOptionButtons: Array.from(document.querySelectorAll('[data-plan-expected-currency-option]')),

    planSummaryPercent: document.getElementById('plan-summary-percent'),
    planSummaryPlanned: document.getElementById('plan-summary-planned'),
    planSummaryEarned: document.getElementById('plan-summary-earned'),
    planSummaryDiffLabel: document.getElementById('plan-summary-diff-label'),
    planSummaryDiff: document.getElementById('plan-summary-diff'),
    planSummaryBar: document.getElementById('plan-summary-bar'),
    planSummaryExpectedHint: document.getElementById('plan-summary-expected-hint'),

    planMonthPrev: document.getElementById('plan-month-prev'),
    planMonthLabel: document.getElementById('plan-month-label'),
    planMonthNext: document.getElementById('plan-month-next'),
    planListTotal: document.getElementById('plan-list-total'),
    planList: document.getElementById('plan-list'),
    planEmpty: document.getElementById('plan-empty'),
    planCopyPrevBtn: document.getElementById('plan-copy-prev-btn'),
    planCopyPrevLabel: document.getElementById('plan-copy-prev-label'),

    // Statistics
    statsPeriodButtons: Array.from(document.querySelectorAll('[data-stats-period]')),
    statsProgressButtons: Array.from(document.querySelectorAll('[data-stats-progress]')),
    stats6mTotal: document.getElementById('stats-6m-total'),
    statsMonthlyChart: document.getElementById('stats-monthly-chart'),
    statsGaugeSvg: document.getElementById('stats-gauge-svg'),
    statsGaugePercent: document.getElementById('stats-gauge-percent'),
    statsGaugeLabel: document.getElementById('stats-gauge-label'),
    statsGaugeMeta: document.getElementById('stats-gauge-meta'),
    statsSourcesCount: document.getElementById('stats-sources-count'),
    statsSourcesList: document.getElementById('stats-sources-list'),
    statsSourcesEmpty: document.getElementById('stats-sources-empty'),
    statsKpiTotal: document.getElementById('stats-kpi-total'),
    statsKpiTotalSub: document.getElementById('stats-kpi-total-sub'),
    statsKpiAvg: document.getElementById('stats-kpi-avg'),
    statsKpiBestMonth: document.getElementById('stats-kpi-best-month'),
    statsKpiBestMonthSub: document.getElementById('stats-kpi-best-month-sub'),
    statsKpiTopClient: document.getElementById('stats-kpi-top-client'),
    statsKpiTopClientSub: document.getElementById('stats-kpi-top-client-sub'),
  };

  // --- NBRB API ---

  async function fetchSingleNbrbRate(currencyCode) {
    const url = NBRB_ENDPOINTS[currencyCode];
    if (!url) throw new Error(`Unsupported currency: ${currencyCode}`);

    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    const officialRate = Number(data?.Cur_OfficialRate);
    const scale = Number(data?.Cur_Scale);

    if (
      !Number.isFinite(officialRate) ||
      officialRate <= 0 ||
      !Number.isFinite(scale) ||
      scale <= 0
    ) {
      throw new Error(`Invalid rate payload for ${currencyCode}`);
    }

    return officialRate / scale;
  }

  async function fetchNbrbRates() {
    if (ui.ratesLoading) return;
    ui.ratesLoading = true;
    renderRatesLine();

    try {
      const [usdRes, rubRes] = await Promise.allSettled([
        fetchSingleNbrbRate('USD'),
        fetchSingleNbrbRate('RUB'),
      ]);

      if (!ui.currentUser) return;

      let updated = false;
      const nextRates = { ...state.rates, BYN: 1 };

      if (usdRes.status === 'fulfilled') {
        nextRates.USD = usdRes.value;
        updated = true;
      }
      if (rubRes.status === 'fulfilled') {
        nextRates.RUB = rubRes.value;
        updated = true;
      }

      if (updated && ui.currentUser) {
        state.rates = nextRates;
        state.updatedAt = new Date().toISOString();
        persistLocalState();
      }
    } catch {
      // Silently fall back to last saved or default rates
    } finally {
      ui.ratesLoading = false;
      renderAll();
    }
  }

  // --- Currency Conversion & Calculations ---

  function convertAmount(amount, fromCurrency, toCurrency, rates = state.rates) {
    if (fromCurrency === toCurrency) {
      return roundMoney(amount);
    }
    const rateFrom = rates[fromCurrency] || state.rates[fromCurrency] || 1;
    const rateTo = rates[toCurrency] || state.rates[toCurrency] || 1;
    return roundMoney((amount * rateFrom) / rateTo);
  }

  function getEntryRates(entry) {
    return entry && entry.rateSnapshot ? entry.rateSnapshot : state.rates;
  }

  function convertEntryToBase(entry, baseCurrency = state.settings.baseCurrency) {
    return convertAmount(entry.amount, entry.currency, baseCurrency, getEntryRates(entry));
  }

  function sumInBaseCurrency(entries, baseCurrency = state.settings.baseCurrency) {
    let total = 0;
    for (const entry of entries) {
      total = roundMoney(total + convertEntryToBase(entry, baseCurrency));
    }
    return total;
  }

  function getFilteredIncomes() {
    return state.incomes
      .filter((item) => !ui.selectedMonth || item.date.startsWith(ui.selectedMonth))
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
  }

  function getDebtStats(debt) {
    const rawPaid = debt.payments.reduce((sum, p) => roundMoney(sum + p.amount), 0);
    const paidAmount = roundMoney(rawPaid);
    const remaining = roundMoney(Math.max(0, debt.totalAmount - paidAmount));
    const isClosed = remaining <= 0;
    const percent = isClosed
      ? 100
      : debt.totalAmount > 0
        ? Math.min(99, Math.round((paidAmount / debt.totalAmount) * 100))
        : 0;

    return {
      paidAmount,
      remaining,
      isClosed,
      percent,
    };
  }

  function getOverallDebtProgress(baseCurrency = state.settings.baseCurrency) {
    if (state.debts.length === 0) {
      return { totalBase: 0, paidBase: 0, percent: 0, hasDebts: false };
    }

    let totalBase = 0;
    let paidBase = 0;
    let hasActive = false;

    for (const debt of state.debts) {
      const stats = getDebtStats(debt);
      if (!stats.isClosed) hasActive = true;
      const cappedPaid = Math.min(debt.totalAmount, stats.paidAmount);
      totalBase = roundMoney(
        totalBase + convertAmount(debt.totalAmount, debt.currency, baseCurrency)
      );
      paidBase = roundMoney(
        paidBase + convertAmount(cappedPaid, debt.currency, baseCurrency)
      );
    }

    const percent = !hasActive
      ? 100
      : totalBase > 0
        ? Math.min(99, Math.round((paidBase / totalBase) * 100))
        : 0;

    return { totalBase, paidBase, percent, hasDebts: true };
  }

  function getMonthPlan(monthISO) {
    const existing = state.plans && state.plans[monthISO];
    if (existing) return existing;
    return {
      expectedIncome: 0,
      expectedCurrency: state.settings.baseCurrency,
      items: [],
    };
  }

  function ensureMonthPlan(monthISO) {
    if (!state.plans || typeof state.plans !== 'object') {
      state.plans = {};
    }
    if (!state.plans[monthISO]) {
      state.plans[monthISO] = {
        expectedIncome: 0,
        expectedCurrency: state.settings.baseCurrency,
        items: [],
      };
    }
    return state.plans[monthISO];
  }

  function sumPlanItemsInBase(items, baseCurrency = state.settings.baseCurrency) {
    let total = 0;
    for (const item of items) {
      total = roundMoney(total + convertAmount(item.amount, item.currency, baseCurrency));
    }
    return total;
  }

  // --- Reusable Currency Picker ---

  function createCurrencyPicker({
    wrapperEl,
    selectEl,
    triggerEl,
    displayEl,
    popoverEl,
    optionButtons,
    optionAttr,
    onChange,
  }) {
    let isOpen = false;

    function setValue(currency) {
      const safeCurrency = CURRENCIES.includes(currency)
        ? currency
        : state.settings.baseCurrency;

      if (selectEl) selectEl.value = safeCurrency;
      if (displayEl) displayEl.textContent = getCurrencySymbol(safeCurrency);

      for (const btn of optionButtons) {
        const isSelected = btn.getAttribute(optionAttr) === safeCurrency;
        btn.setAttribute('aria-selected', String(isSelected));
        btn.classList.toggle('bg-neutral-900', isSelected);
        btn.classList.toggle('text-white', isSelected);
        btn.classList.toggle('font-medium', isSelected);
        btn.classList.toggle('text-neutral-700', !isSelected);
        btn.classList.toggle('hover:bg-[#F5F6F8]', !isSelected);
        btn.classList.toggle('font-normal', !isSelected);
      }
    }

    function open() {
      if (!popoverEl || !triggerEl) return;
      closeCalendar();
      closeSourceSuggestions();
      closeOtherPickers();
      isOpen = true;
      popoverEl.classList.remove('hidden');
      popoverEl.classList.add('flex');
      triggerEl.setAttribute('aria-expanded', 'true');
    }

    function close() {
      if (!isOpen || !popoverEl || !triggerEl) return;
      isOpen = false;
      popoverEl.classList.add('hidden');
      popoverEl.classList.remove('flex');
      triggerEl.setAttribute('aria-expanded', 'false');
    }

    function closeOtherPickers() {
      for (const picker of currencyPickers) {
        if (picker !== controller) picker.close();
      }
    }

    function bind() {
      if (!triggerEl || !selectEl) return;
      triggerEl.addEventListener('click', () => {
        if (isOpen) {
          close();
        } else {
          open();
        }
      });

      for (const btn of optionButtons) {
        btn.addEventListener('click', () => {
          const next = btn.getAttribute(optionAttr);
          setValue(next);
          close();
          if (typeof onChange === 'function') {
            onChange(selectEl.value);
          }
        });
      }

      selectEl.addEventListener('change', (e) => {
        setValue(e.target.value);
        if (typeof onChange === 'function') {
          onChange(selectEl.value);
        }
      });
    }

    const controller = {
      wrapperEl,
      triggerEl,
      isOpen: () => isOpen,
      setValue,
      open,
      close,
      bind,
    };

    return controller;
  }

  const incomeCurrencyPicker = createCurrencyPicker({
    wrapperEl: els.currencyPickerWrapper,
    selectEl: els.incomeCurrency,
    triggerEl: els.incomeCurrencyTrigger,
    displayEl: els.incomeCurrencyDisplay,
    popoverEl: els.currencyPickerPopover,
    optionButtons: els.currencyOptionButtons,
    optionAttr: 'data-currency-option',
  });

  const debtCurrencyPicker = createCurrencyPicker({
    wrapperEl: els.debtCurrencyPickerWrapper,
    selectEl: els.debtCurrency,
    triggerEl: els.debtCurrencyTrigger,
    displayEl: els.debtCurrencyDisplay,
    popoverEl: els.debtCurrencyPopover,
    optionButtons: els.debtCurrencyOptionButtons,
    optionAttr: 'data-debt-currency-option',
  });

  const planCurrencyPicker = createCurrencyPicker({
    wrapperEl: els.planCurrencyPickerWrapper,
    selectEl: els.planCurrency,
    triggerEl: els.planCurrencyTrigger,
    displayEl: els.planCurrencyDisplay,
    popoverEl: els.planCurrencyPopover,
    optionButtons: els.planCurrencyOptionButtons,
    optionAttr: 'data-plan-currency-option',
  });

  const planExpectedCurrencyPicker = createCurrencyPicker({
    wrapperEl: els.planExpectedCurrencyWrapper,
    selectEl: els.planExpectedCurrency,
    triggerEl: els.planExpectedCurrencyTrigger,
    displayEl: els.planExpectedCurrencyDisplay,
    popoverEl: els.planExpectedCurrencyPopover,
    optionButtons: els.planExpectedCurrencyOptionButtons,
    optionAttr: 'data-plan-expected-currency-option',
    onChange: (nextCurrency) => {
      updateExpectedIncome(els.planExpectedIncome.value, nextCurrency);
    },
  });

  const currencyPickers = [
    incomeCurrencyPicker,
    debtCurrencyPicker,
    planCurrencyPicker,
    planExpectedCurrencyPicker,
  ];

  // --- Shared Custom Calendar Popover ---

  function setIncomeDateValue(isoDate) {
    const safeDate = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)
      ? isoDate
      : getTodayISO();
    els.incomeDate.value = safeDate;
    els.incomeDateDisplay.textContent = formatDateRu(safeDate);
  }

  function setDebtDeadlineValue(isoDate) {
    const safeDate = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)
      ? isoDate
      : '';
    els.debtDeadline.value = safeDate;
    if (safeDate) {
      els.debtDeadlineDisplay.textContent = formatDateRu(safeDate);
      els.debtDeadlineTrigger.classList.remove('text-neutral-400');
      els.debtDeadlineTrigger.classList.add('text-neutral-900');
      els.debtDeadlineClear.classList.remove('hidden');
    } else {
      els.debtDeadlineDisplay.textContent = 'Дедлайн';
      els.debtDeadlineTrigger.classList.add('text-neutral-400');
      els.debtDeadlineTrigger.classList.remove('text-neutral-900');
      els.debtDeadlineClear.classList.add('hidden');
    }
  }

  function positionCalendarPopover(anchorEl) {
    const popover = els.datePickerPopover;
    const rect = anchorEl.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    const margin = 12;

    let left = rect.left;
    if (left + popRect.width > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - popRect.width - margin);
    }

    let top = rect.bottom + 8;
    if (top + popRect.height > window.innerHeight - margin && rect.top - popRect.height - 8 >= margin) {
      top = rect.top - popRect.height - 8;
    }

    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
  }

  function openCalendar({ anchorEl, getValue, allowClear = false, onSelect }) {
    for (const picker of currencyPickers) picker.close();
    closeSourceSuggestions();

    if (ui.activeCalendar && ui.activeCalendar.anchorEl === anchorEl) {
      closeCalendar();
      return;
    }

    if (ui.activeCalendar && ui.activeCalendar.anchorEl) {
      ui.activeCalendar.anchorEl.setAttribute('aria-expanded', 'false');
    }

    const currentVal = getValue();
    ui.activeCalendar = { anchorEl, getValue, allowClear, onSelect };
    ui.datePickerMonth = currentVal && /^\d{4}-\d{2}-\d{2}$/.test(currentVal)
      ? currentVal.slice(0, 7)
      : getCurrentMonthISO();

    els.dpClearBtn.classList.toggle('hidden', !allowClear);
    renderDatePicker();
    els.datePickerPopover.classList.remove('hidden');
    positionCalendarPopover(anchorEl);
    anchorEl.setAttribute('aria-expanded', 'true');
  }

  function closeCalendar() {
    if (!ui.activeCalendar) return;
    if (ui.activeCalendar.anchorEl) {
      ui.activeCalendar.anchorEl.setAttribute('aria-expanded', 'false');
    }
    ui.activeCalendar = null;
    els.datePickerPopover.classList.add('hidden');
  }

  // --- Smart Source / Client Autocomplete Popover ---

  function getRankedIncomeSources() {
    const byKey = new Map();
    for (const item of state.incomes) {
      const trimmed = typeof item.source === 'string' ? item.source.trim() : '';
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      let bucket = byKey.get(key);
      if (!bucket) {
        bucket = {
          key,
          count: 0,
          variants: new Map(),
          lastStamp: '',
        };
        byKey.set(key, bucket);
      }
      bucket.count += 1;
      bucket.variants.set(trimmed, (bucket.variants.get(trimmed) || 0) + 1);
      const stamp = `${item.date || ''}|${item.createdAt || ''}`;
      if (stamp > bucket.lastStamp) {
        bucket.lastStamp = stamp;
      }
    }

    const ranked = [];
    for (const bucket of byKey.values()) {
      let bestName = '';
      let bestCount = -1;
      for (const [name, variantCount] of bucket.variants.entries()) {
        if (variantCount > bestCount) {
          bestName = name;
          bestCount = variantCount;
        }
      }
      ranked.push({
        name: bestName,
        key: bucket.key,
        count: bucket.count,
        lastStamp: bucket.lastStamp,
      });
    }

    ranked.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      if (b.lastStamp !== a.lastStamp) {
        return b.lastStamp.localeCompare(a.lastStamp);
      }
      return a.name.localeCompare(b.name, 'ru');
    });

    return ranked;
  }

  function resolveCanonicalIncomeSource(rawSource, excludeEntryId = null) {
    const trimmed = typeof rawSource === 'string' ? rawSource.trim() : '';
    if (!trimmed) return '';
    const targetKey = trimmed.toLowerCase();

    const variantCounts = new Map();
    for (const item of state.incomes) {
      if (excludeEntryId && item.id === excludeEntryId) continue;
      const existing = typeof item.source === 'string' ? item.source.trim() : '';
      if (!existing || existing.toLowerCase() !== targetKey) continue;
      variantCounts.set(existing, (variantCounts.get(existing) || 0) + 1);
    }

    if (variantCounts.size === 0) return trimmed;

    let canonical = trimmed;
    let maxCount = -1;
    for (const [name, count] of variantCounts.entries()) {
      if (count > maxCount) {
        canonical = name;
        maxCount = count;
      }
    }
    return canonical;
  }

  function closeSourceSuggestions() {
    ui.sourceSuggestionsOpen = false;
    ui.sourceSuggestionsShowAll = false;
    if (els.incomeSourcePopover) {
      els.incomeSourcePopover.classList.add('hidden');
      els.incomeSourcePopover.classList.remove('flex');
    }
    if (els.incomeSource) {
      els.incomeSource.setAttribute('aria-expanded', 'false');
    }
  }

  function renderSourceSuggestions() {
    if (!els.incomeSource || !els.incomeSourcePopover || !els.incomeSourceOptions) {
      return;
    }

    const ranked = getRankedIncomeSources();
    if (ranked.length === 0) {
      closeSourceSuggestions();
      return;
    }

    const query = els.incomeSource.value.trim().toLowerCase();
    const isFiltering = query.length > 0;
    const filtered = isFiltering
      ? ranked.filter((item) => item.key.includes(query))
      : ranked;

    if (filtered.length === 0) {
      els.incomeSourceOptions.innerHTML = '';
      if (els.incomeSourceShowAll) {
        els.incomeSourceShowAll.classList.add('hidden');
      }
      ui.sourceSuggestionsOpen = false;
      els.incomeSourcePopover.classList.add('hidden');
      els.incomeSourcePopover.classList.remove('flex');
      els.incomeSource.setAttribute('aria-expanded', 'false');
      return;
    }

    const limitToTop3 = !isFiltering && !ui.sourceSuggestionsShowAll && filtered.length > 3;
    const visibleItems = limitToTop3 ? filtered.slice(0, 3) : filtered;

    els.incomeSourceOptions.innerHTML = visibleItems
      .map((item) => {
        const isExact = isFiltering && item.key === query;
        return `
          <button
            type="button"
            role="option"
            aria-selected="${String(isExact)}"
            data-source-option="${escapeHtml(item.name)}"
            class="w-full rounded-xl px-3 py-2 text-sm flex items-center justify-between gap-2 text-left transition cursor-pointer ${
              isExact
                ? 'bg-[#F5F6F8] text-neutral-900 font-medium'
                : 'text-neutral-900 font-normal hover:bg-[#F5F6F8]'
            }"
          >
            <span class="truncate">${escapeHtml(item.name)}</span>
            <span class="text-xs font-normal text-neutral-400 tabular-nums shrink-0">${item.count}</span>
          </button>
        `;
      })
      .join('');

    if (els.incomeSourceShowAll) {
      if (limitToTop3) {
        els.incomeSourceShowAll.textContent = `Показать все (${filtered.length})`;
        els.incomeSourceShowAll.classList.remove('hidden');
      } else {
        els.incomeSourceShowAll.classList.add('hidden');
      }
    }

    ui.sourceSuggestionsOpen = true;
    els.incomeSourcePopover.classList.remove('hidden');
    els.incomeSourcePopover.classList.add('flex');
    els.incomeSource.setAttribute('aria-expanded', 'true');
  }

  function openSourceSuggestions({ resetShowAll = false } = {}) {
    closeCalendar();
    for (const picker of currencyPickers) picker.close();
    if (resetShowAll) {
      ui.sourceSuggestionsShowAll = false;
    }
    renderSourceSuggestions();
  }

  function renderDatePicker() {
    const viewMonth = ui.datePickerMonth || getCurrentMonthISO();
    const [year, month] = viewMonth.split('-').map(Number);
    const daysInMonth = getDaysInMonth(viewMonth);
    const firstWeekday = (new Date(year, month - 1, 1).getDay() + 6) % 7;

    const selectedDate = ui.activeCalendar ? ui.activeCalendar.getValue() : '';
    const todayDate = getTodayISO();

    els.dpMonthLabel.textContent = formatMonthRu(viewMonth);

    const cells = [];
    for (let i = 0; i < firstWeekday; i += 1) {
      cells.push('<span class="w-8 h-8"></span>');
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const iso = `${viewMonth}-${String(day).padStart(2, '0')}`;
      const isSelected = iso === selectedDate;
      const isToday = iso === todayDate;

      let stateClass = 'text-neutral-700 hover:bg-[#F5F6F8] font-normal';
      if (isSelected) {
        stateClass = 'bg-neutral-900 text-white font-medium hover:bg-neutral-800';
      } else if (isToday) {
        stateClass = 'ring-1 ring-neutral-900/40 text-neutral-900 font-medium hover:bg-[#F5F6F8]';
      }

      cells.push(`
        <button
          type="button"
          data-dp-date="${iso}"
          class="w-8 h-8 mx-auto rounded-lg text-xs tabular-nums flex items-center justify-center transition cursor-pointer ${stateClass}"
        >
          ${day}
        </button>
      `);
    }

    els.dpDaysGrid.innerHTML = cells.join('');
  }

  // --- Rendering: Header, Tabs & Incomes ---

  function renderBaseCurrencyCapsule() {
    const active = state.settings.baseCurrency;
    if (els.baseCurrencySelect) {
      els.baseCurrencySelect.value = active;
    }
    for (const btn of els.baseCurrencyButtons) {
      const isSelected = btn.dataset.baseCurrency === active;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-checked', String(isSelected));
    }
  }

  function renderRatesLine() {
    if (!els.nbrbRatesText || !els.nbrbRefreshBtn) return;

    const usdStr = state.rates.USD.toFixed(2);
    const rub100Str = (state.rates.RUB * 100).toFixed(2);
    els.nbrbRatesText.textContent = `$ ${usdStr} · 100 ₽ ${rub100Str}`;

    const updatedLabel = state.updatedAt
      ? `Курсы НБРБ (обновлено ${formatDateTimeRu(state.updatedAt)})`
      : 'Курсы НБРБ (резервные значения)';
    els.nbrbRatesText.title = updatedLabel;
    els.nbrbRefreshBtn.title = 'Обновить курсы НБРБ';
    els.nbrbRefreshBtn.disabled = ui.ratesLoading;

    const icon = els.nbrbRefreshBtn.querySelector('svg, i');
    if (icon) {
      icon.classList.toggle('animate-spin', ui.ratesLoading);
    }
  }

  function renderHeaderKpis() {
    const baseCurrency = state.settings.baseCurrency;
    const currentMonth = getCurrentMonthISO();

    // Banner 1: Earned this month
    const currentMonthEntries = state.incomes.filter((item) =>
      item.date.startsWith(currentMonth)
    );
    if (els.headerCurrentMonthText) {
      els.headerCurrentMonthText.textContent = formatMonthRu(currentMonth);
    }
    const incomeTotal = sumInBaseCurrency(currentMonthEntries, baseCurrency);
    if (els.kpiEarnedMonth) {
      els.kpiEarnedMonth.textContent = formatMoney(incomeTotal, baseCurrency);
    }
    if (els.kpiEarnedMonthSub) {
      els.kpiEarnedMonthSub.textContent = pluralizeRu(
        currentMonthEntries.length,
        'поступление',
        'поступления',
        'поступлений'
      );
    }

    // Banner 2: Remaining debts
    const activeDebts = state.debts.filter((debt) => getDebtStats(debt).remaining > 0);
    let remainingTotalBase = 0;
    for (const debt of activeDebts) {
      const stats = getDebtStats(debt);
      remainingTotalBase = roundMoney(
        remainingTotalBase + convertAmount(stats.remaining, debt.currency, baseCurrency)
      );
    }

    if (els.kpiDebtsTotal) {
      els.kpiDebtsTotal.textContent = formatMoney(remainingTotalBase, baseCurrency);
    }
    if (els.kpiDebtsSub) {
      els.kpiDebtsSub.textContent =
        activeDebts.length === 0
          ? 'Долгов нет'
          : pluralizeRu(
              activeDebts.length,
              'активный долг',
              'активных долга',
              'активных долгов'
            );
    }

    // Banner 3: Free plan (current calendar month)
    const currentPlan = getMonthPlan(currentMonth);
    if (currentPlan.items.length === 0) {
      if (els.kpiFreePlan) els.kpiFreePlan.textContent = '—';
      if (els.kpiFreePlanSub) els.kpiFreePlanSub.textContent = 'План не задан';
    } else {
      const plannedBase = sumPlanItemsInBase(currentPlan.items, baseCurrency);
      const diff = roundMoney(incomeTotal - plannedBase);

      if (diff >= 0) {
        if (els.kpiFreePlan) {
          els.kpiFreePlan.textContent = diff > 0
            ? `+${formatMoney(diff, baseCurrency)}`
            : formatMoney(0, baseCurrency);
        }
        if (els.kpiFreePlanSub) els.kpiFreePlanSub.textContent = 'План закрыт';
      } else {
        if (els.kpiFreePlan) {
          els.kpiFreePlan.textContent = `−${formatMoney(Math.abs(diff), baseCurrency)}`;
        }
        if (els.kpiFreePlanSub) els.kpiFreePlanSub.textContent = 'Нужно дозаработать';
      }
    }
  }

  function renderTabs() {
    if (els.workspaceTitle) {
      els.workspaceTitle.textContent = TAB_TITLES[ui.activeTab] || 'Оплаты и доходы';
    }

    for (const btn of els.tabButtons) {
      const tab = btn.dataset.tab;
      const isActive = tab === ui.activeTab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    }

    for (const [tabName, panel] of Object.entries(els.tabPanels)) {
      if (!panel) continue;
      panel.classList.toggle('hidden', tabName !== ui.activeTab);
    }
  }

  function renderFormState() {
    const isEditing = Boolean(ui.editingId);
    if (els.incomeFormHeader) {
      els.incomeFormHeader.classList.toggle('hidden', !isEditing);
      els.incomeFormHeader.classList.toggle('flex', isEditing);
    }
    if (isEditing) {
      els.incomeFormTitle.innerHTML =
        '<i data-lucide="pencil" class="w-4 h-4 text-neutral-900"></i><span>Редактировать поступление</span>';
      els.incomeSubmitBtn.innerHTML =
        '<i data-lucide="save" class="w-4 h-4"></i><span>Сохранить</span>';
    } else {
      els.incomeSubmitBtn.innerHTML =
        '<i data-lucide="check" class="w-4 h-4"></i><span>Добавить</span>';
    }
  }

  function getActivityBarToneClass(dayTotal, maxDayTotal) {
    if (dayTotal <= 0 || maxDayTotal <= 0) return 'bg-neutral-100';
    const ratio = dayTotal / maxDayTotal;
    if (ratio <= 0.25) return 'bg-[#BBF7D0] hover:bg-[#86EFAC]';
    if (ratio <= 0.5) return 'bg-[#86EFAC] hover:bg-[#4ADE80]';
    if (ratio <= 0.75) return 'bg-[#4ADE80] hover:bg-[#22C55E]';
    return 'bg-[#22C55E] hover:bg-[#16A34A]';
  }

  function renderActivityStrip() {
    if (!els.activityStrip) return;

    const baseCurrency = state.settings.baseCurrency;
    const targetMonth = ui.selectedMonth || getCurrentMonthISO();
    const daysCount = getDaysInMonth(targetMonth);

    if (els.activityMonthLabel) {
      els.activityMonthLabel.textContent = formatMonthRu(targetMonth);
    }

    const byDay = new Map();
    for (const entry of state.incomes) {
      if (!entry.date.startsWith(targetMonth)) continue;
      const dayNum = Number(entry.date.slice(8, 10));
      if (!dayNum || dayNum < 1 || dayNum > daysCount) continue;
      if (!byDay.has(dayNum)) {
        byDay.set(dayNum, { entries: [], totalBase: 0 });
      }
      const bucket = byDay.get(dayNum);
      bucket.entries.push(entry);
      bucket.totalBase = roundMoney(
        bucket.totalBase + convertEntryToBase(entry, baseCurrency)
      );
    }

    let maxTotal = 0;
    for (const bucket of byDay.values()) {
      if (bucket.totalBase > maxTotal) maxTotal = bucket.totalBase;
    }

    const barsHtml = [];
    for (let day = 1; day <= daysCount; day += 1) {
      const bucket = byDay.get(day);
      const hasIncome = Boolean(bucket && bucket.entries.length > 0);
      const isoDate = `${targetMonth}-${String(day).padStart(2, '0')}`;
      const ratio = hasIncome && maxTotal > 0 ? bucket.totalBase / maxTotal : 0;
      const heightPx = hasIncome ? Math.round(24 + ratio * 34) : 12;
      const toneClass = hasIncome
        ? getActivityBarToneClass(bucket.totalBase, maxTotal)
        : 'bg-neutral-100';

      let tooltipAttrs = '';
      if (hasIncome) {
        const dateText = formatDateRu(isoDate);
        const sumText = formatMoney(bucket.totalBase, baseCurrency);
        const uniqueClients = Array.from(
          new Set(bucket.entries.map((item) => item.source))
        );
        const clientsText = uniqueClients.join(', ');
        const nativeTitle = `${dateText} — ${sumText} (${clientsText})`;

        tooltipAttrs =
          `data-has-income="true" ` +
          `data-tooltip-date="${escapeHtml(dateText)}" ` +
          `data-tooltip-sum="${escapeHtml(sumText)}" ` +
          `data-tooltip-clients="${escapeHtml(clientsText)}" ` +
          `title="${escapeHtml(nativeTitle)}" ` +
          `tabindex="0"`;
      }

      const showDayTick =
        day === 1 || (day % 5 === 0 && day < daysCount - 1) || day === daysCount;
      const tickLabel = showDayTick ? String(day) : '';

      barsHtml.push(`
        <div class="flex-1 min-w-0 flex flex-col items-center justify-end gap-1.5 h-full">
          <div class="w-full flex items-end justify-center flex-1">
            <div
              style="height: ${heightPx}px"
              class="w-full max-w-[7px] rounded-full activity-day-bar ${toneClass} ${hasIncome ? 'cursor-pointer' : ''}"
              ${tooltipAttrs}
              aria-label="${escapeHtml(formatDateRu(isoDate))}"
            ></div>
          </div>
          <span class="h-4 text-xs leading-4 tabular-nums select-none whitespace-nowrap ${hasIncome ? 'text-neutral-700 font-medium' : 'text-neutral-400 font-normal'}">${tickLabel}</span>
        </div>
      `);
    }

    hideActivityTooltip();
    els.activityStrip.innerHTML = barsHtml.join('');
  }

  function showFloatingTooltip(anchorEl, html) {
    if (!els.activityTooltip || !anchorEl) return;
    els.activityTooltip.innerHTML = html;
    els.activityTooltip.classList.remove('hidden');

    const rect = anchorEl.getBoundingClientRect();
    const tooltipRect = els.activityTooltip.getBoundingClientRect();
    const halfWidth = tooltipRect.width / 2;
    const margin = 12;

    let centerX = rect.left + rect.width / 2;
    centerX = Math.max(halfWidth + margin, Math.min(window.innerWidth - halfWidth - margin, centerX));
    const topY = Math.max(tooltipRect.height + margin, rect.top - 8);

    els.activityTooltip.style.left = `${centerX}px`;
    els.activityTooltip.style.top = `${topY}px`;
  }

  function showActivityTooltip(bar) {
    if (!bar) return;
    const date = bar.dataset.tooltipDate || '';
    const sum = bar.dataset.tooltipSum || '';
    const clients = bar.dataset.tooltipClients || '';

    showFloatingTooltip(
      bar,
      `
        <div class="font-medium text-white tabular-nums">${escapeHtml(sum)}</div>
        <div class="font-normal text-neutral-300 mt-0.5">${escapeHtml(date)}</div>
        <div class="font-normal text-neutral-400 mt-0.5 truncate">${escapeHtml(clients)}</div>
      `
    );
  }

  function showStatsBarTooltip(bar) {
    if (!bar) return;
    const month = bar.dataset.tooltipMonth || '';
    const sum = bar.dataset.tooltipSum || '';
    const count = bar.dataset.tooltipCount || '';

    showFloatingTooltip(
      bar,
      `
        <div class="font-medium text-white tabular-nums">${escapeHtml(sum)}</div>
        <div class="font-normal text-neutral-300 mt-0.5">${escapeHtml(month)}</div>
        <div class="font-normal text-neutral-400 mt-0.5">${escapeHtml(count)}</div>
      `
    );
  }

  function hideActivityTooltip() {
    if (!els.activityTooltip) return;
    els.activityTooltip.classList.add('hidden');
  }

  function renderFilterBar(filteredEntries) {
    const baseCurrency = state.settings.baseCurrency;
    const isAllMonths = !ui.selectedMonth;

    if (els.monthLabel) {
      els.monthLabel.textContent = isAllMonths
        ? 'Все месяцы'
        : formatMonthRu(ui.selectedMonth);
      els.monthLabel.classList.toggle('text-neutral-400', isAllMonths);
      els.monthLabel.classList.toggle('text-neutral-700', !isAllMonths);
    }

    els.allMonthsBtn.classList.toggle('bg-neutral-900', isAllMonths);
    els.allMonthsBtn.classList.toggle('text-white', isAllMonths);
    els.allMonthsBtn.classList.toggle('bg-[#F5F6F8]', !isAllMonths);
    els.allMonthsBtn.classList.toggle('text-neutral-600', !isAllMonths);
    els.allMonthsBtn.classList.toggle('hover:bg-neutral-200/70', !isAllMonths);

    els.filterTotalLabel.textContent = 'Итого:';
    els.filterTotal.textContent = formatMoney(
      sumInBaseCurrency(filteredEntries, baseCurrency),
      baseCurrency
    );
  }

  function buildRowOriginalAmountCell(amount, currency, baseCurrency) {
    if (currency === baseCurrency) {
      return '<div class="hidden sm:block" aria-hidden="true"></div>';
    }
    return `<div class="text-left tabular-nums text-xs font-normal text-neutral-400 whitespace-nowrap">${escapeHtml(
      formatMoney(amount, currency)
    )}</div>`;
  }

  function buildRowActionsHtml({
    id,
    isPendingDelete,
    actionAttr,
    editLabel,
    deleteLabel,
  }) {
    const safeId = escapeHtml(id);
    if (isPendingDelete) {
      return `
        <div class="flex items-center justify-end gap-1.5 shrink-0">
          <button
            type="button"
            ${actionAttr}="confirm-delete"
            data-id="${safeId}"
            class="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium transition cursor-pointer"
          >
            Удалить
          </button>
          <button
            type="button"
            ${actionAttr}="cancel-delete"
            data-id="${safeId}"
            class="px-2.5 py-1 rounded-lg bg-[#F5F6F8] hover:bg-neutral-200 text-neutral-600 text-xs font-medium transition cursor-pointer"
          >
            Отмена
          </button>
        </div>
      `;
    }

    return `
      <div class="flex items-center justify-end gap-1 shrink-0">
        <button
          type="button"
          ${actionAttr}="edit"
          data-id="${safeId}"
          title="Редактировать"
          aria-label="${escapeHtml(editLabel)}"
          class="p-2 rounded-lg text-neutral-400 hover:text-neutral-900 hover:bg-white transition cursor-pointer"
        >
          <i data-lucide="pencil" class="w-4 h-4"></i>
        </button>
        <button
          type="button"
          ${actionAttr}="delete"
          data-id="${safeId}"
          title="Удалить"
          aria-label="${escapeHtml(deleteLabel)}"
          class="p-2 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
        >
          <i data-lucide="trash-2" class="w-4 h-4"></i>
        </button>
      </div>
    `;
  }

  function buildGridListRowHtml({
    gridColsClass,
    isEditing,
    leadAlignClass = 'items-center',
    leadHtml,
    mainHtml,
    originalCellHtml,
    amountHtml,
    actionsHtml,
  }) {
    return `
      <div class="px-3 py-3 rounded-[14px] min-w-0 max-w-full flex flex-col gap-2 sm:grid ${gridColsClass} sm:items-center sm:gap-3 transition-colors ${
        isEditing ? 'income-row-editing' : 'hover:bg-[#F5F6F8]'
      }">
        <div class="flex ${leadAlignClass} gap-3 min-w-0 max-w-full sm:contents">
          ${leadHtml}
          ${mainHtml}
        </div>
        <div class="min-w-0 max-w-full flex items-center justify-between gap-2 flex-wrap sm:contents">
          <div class="flex items-baseline gap-2 min-w-0 max-w-full sm:contents">
            ${originalCellHtml}
            ${amountHtml}
          </div>
          ${actionsHtml}
        </div>
      </div>
    `;
  }

  function renderIncomeList() {
    const baseCurrency = state.settings.baseCurrency;
    const entries = getFilteredIncomes();
    renderFilterBar(entries);

    if (entries.length === 0) {
      els.incomeList.innerHTML = '';
      els.incomeList.classList.add('hidden');
      els.incomeEmpty.classList.remove('hidden');
      els.incomeEmpty.classList.add('flex');
      return;
    }

    els.incomeList.classList.remove('hidden');
    els.incomeEmpty.classList.add('hidden');
    els.incomeEmpty.classList.remove('flex');
    els.incomeList.innerHTML = entries
      .map((item) => {
        const isEditing = ui.editingId === item.id;
        const isPendingDelete = ui.pendingDeleteId === item.id;
        const convertedAmount = convertEntryToBase(item, baseCurrency);

        const commentHtml = item.comment
          ? `<p class="text-xs font-normal text-neutral-400 mt-0.5 truncate">${escapeHtml(item.comment)}</p>`
          : '';

        return buildGridListRowHtml({
          gridColsClass: 'sm:grid-cols-[68px_minmax(0,1fr)_92px_116px_auto]',
          isEditing,
          leadAlignClass: 'items-start',
          leadHtml: `
            <div class="w-[68px] shrink-0 sm:w-full px-1.5 py-1 rounded-lg bg-[#F5F6F8] text-neutral-500 text-xs leading-tight font-medium tabular-nums text-center">
              ${escapeHtml(formatDateRu(item.date))}
            </div>
          `,
          mainHtml: `
            <div class="min-w-0 flex-1 text-left">
              <p class="text-sm font-normal text-neutral-900 truncate">${escapeHtml(item.source)}</p>
              ${commentHtml}
            </div>
          `,
          originalCellHtml: buildRowOriginalAmountCell(
            item.amount,
            item.currency,
            baseCurrency
          ),
          amountHtml: `
            <div class="text-left tabular-nums text-sm font-medium text-neutral-900 whitespace-nowrap">
              +${escapeHtml(formatMoney(convertedAmount, baseCurrency))}
            </div>
          `,
          actionsHtml: buildRowActionsHtml({
            id: item.id,
            isPendingDelete,
            actionAttr: 'data-action',
            editLabel: 'Редактировать запись',
            deleteLabel: 'Удалить запись',
          }),
        });
      })
      .join('');
  }

  // --- Rendering: Stage 2 Debts ---

  function renderDebtFormState() {
    const isEditing = Boolean(ui.editingDebtId);
    if (els.debtFormHeader) {
      els.debtFormHeader.classList.toggle('hidden', !isEditing);
      els.debtFormHeader.classList.toggle('flex', isEditing);
    }
    if (isEditing) {
      els.debtFormTitle.innerHTML =
        '<i data-lucide="pencil" class="w-4 h-4 text-neutral-900"></i><span>Редактировать долг</span>';
      els.debtSubmitBtn.innerHTML =
        '<i data-lucide="save" class="w-4 h-4"></i><span>Сохранить</span>';
    } else {
      els.debtSubmitBtn.innerHTML =
        '<i data-lucide="check" class="w-4 h-4"></i><span>Добавить долг</span>';
    }
  }

  function renderDebtOverallProgress() {
    const baseCurrency = state.settings.baseCurrency;
    const progress = getOverallDebtProgress(baseCurrency);
    if (els.debtOverallPercent) {
      els.debtOverallPercent.textContent = `${progress.percent}%`;
    }
    if (els.debtOverallBar) {
      els.debtOverallBar.style.width = `${progress.percent}%`;
    }
    if (els.debtOverallSub) {
      els.debtOverallSub.textContent = progress.hasDebts
        ? `Отдано ${formatMoney(progress.paidBase, baseCurrency)} из ${formatMoney(progress.totalBase, baseCurrency)}`
        : 'Долгов пока нет';
    }
  }

  function buildDebtCardHtml(debt, isClosed) {
    const baseCurrency = state.settings.baseCurrency;
    const stats = getDebtStats(debt);
    const isEditing = ui.editingDebtId === debt.id;
    const isPendingDelete = ui.pendingDeleteDebtId === debt.id;
    const isPaying = !isClosed && ui.payingDebtId === debt.id;
    const isHistoryExpanded = ui.expandedHistoryIds.has(debt.id);

    const deadlineBadge = debt.deadline
      ? `<span class="shrink-0 inline-flex items-center gap-1 rounded-lg bg-white border border-black/[0.04] px-2 py-0.5 text-xs font-normal text-neutral-500 tabular-nums">
           <i data-lucide="calendar" class="w-3 h-3 text-neutral-400"></i>
           <span>до ${escapeHtml(formatDateRu(debt.deadline))}</span>
         </span>`
      : '';

    const commentHtml = debt.comment
      ? `<p class="text-xs font-normal text-neutral-400 mt-1 break-words">${escapeHtml(debt.comment)}</p>`
      : '';

    const actionsHtml = isPendingDelete
      ? `
        <div class="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-debt-action="confirm-delete"
            data-id="${escapeHtml(debt.id)}"
            class="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium transition cursor-pointer"
          >
            Удалить
          </button>
          <button
            type="button"
            data-debt-action="cancel-delete"
            data-id="${escapeHtml(debt.id)}"
            class="px-2.5 py-1 rounded-lg bg-white hover:bg-neutral-200/70 text-neutral-600 text-xs font-medium transition cursor-pointer"
          >
            Отмена
          </button>
        </div>
      `
      : `
        <div class="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-debt-action="edit"
            data-id="${escapeHtml(debt.id)}"
            title="Редактировать долг"
            aria-label="Редактировать долг"
            class="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-900 hover:bg-white transition cursor-pointer"
          >
            <i data-lucide="pencil" class="w-4 h-4"></i>
          </button>
          <button
            type="button"
            data-debt-action="delete"
            data-id="${escapeHtml(debt.id)}"
            title="Удалить долг"
            aria-label="Удалить долг"
            class="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
          >
            <i data-lucide="trash-2" class="w-4 h-4"></i>
          </button>
        </div>
      `;

    const convertedRemaining = convertAmount(stats.remaining, debt.currency, baseCurrency);
    const equivalentHtml = debt.currency !== baseCurrency && stats.remaining > 0
      ? `<span class="text-xs font-normal text-neutral-400 tabular-nums">≈ ${escapeHtml(formatMoney(convertedRemaining, baseCurrency))}</span>`
      : '';

    const mainAmountHtml = isClosed
      ? `<span class="text-sm font-medium text-[#15803D]">Погашен полностью</span>`
      : `
        <div class="flex flex-wrap items-baseline gap-2">
          <span class="text-xs font-normal text-neutral-500">Осталось:</span>
          <span class="text-[22px] leading-tight font-semibold tracking-tight text-neutral-900 tabular-nums">
            ${escapeHtml(formatMoney(stats.remaining, debt.currency))}
          </span>
          ${equivalentHtml}
        </div>
      `;

    const payButtonHtml = !isClosed && !isPaying
      ? `
        <button
          type="button"
          data-debt-action="toggle-pay"
          data-id="${escapeHtml(debt.id)}"
          class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer bg-white border border-black/[0.06] text-neutral-900 hover:bg-neutral-900 hover:text-white"
        >
          <i data-lucide="plus" class="w-3.5 h-3.5"></i>
          <span>Внести платёж</span>
        </button>
      `
      : '';

    const historyToggleHtml = debt.payments.length > 0
      ? `
        <button
          type="button"
          data-debt-action="toggle-history"
          data-id="${escapeHtml(debt.id)}"
          aria-expanded="${String(isHistoryExpanded)}"
          class="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-normal text-neutral-500 hover:text-neutral-900 hover:bg-white transition cursor-pointer"
        >
          <span>История платежей (${debt.payments.length})</span>
          <i data-lucide="chevron-down" class="w-3.5 h-3.5 transition-transform ${isHistoryExpanded ? 'rotate-180' : ''}"></i>
        </button>
      `
      : '';

    const inlinePayHtml = isPaying
      ? `
        <div class="mt-3 rounded-[16px] bg-white p-3 flex flex-col gap-2.5 min-w-0 max-w-full">
          <!-- Row 1: Amount with Quick Fill Chip + Date Picker -->
          <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 min-w-0 max-w-full">
            <div class="min-w-0 sm:col-span-8 flex items-center rounded-[14px] bg-[#F5F6F8] focus-within:ring-2 focus-within:ring-neutral-900/15 transition pr-1.5">
              <div class="pl-3.5 text-neutral-400 shrink-0 flex items-center">
                <i data-lucide="banknote" class="w-4 h-4"></i>
              </div>
              <input
                type="number"
                data-role="debt-pay-amount"
                data-id="${escapeHtml(debt.id)}"
                step="0.01"
                min="0.01"
                max="${stats.remaining}"
                placeholder="Сумма"
                aria-label="Сумма платежа"
                value="${escapeHtml(ui.payFormAmount)}"
                class="w-full min-w-0 bg-transparent px-2.5 py-2.5 text-sm font-normal text-neutral-900 tabular-nums placeholder:text-neutral-400 focus:outline-none"
              >
              <button
                type="button"
                data-debt-action="fill-full"
                data-id="${escapeHtml(debt.id)}"
                data-remaining="${stats.remaining}"
                class="shrink-0 rounded-lg bg-neutral-200/70 hover:bg-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-600 hover:text-neutral-900 transition whitespace-nowrap cursor-pointer"
              >
                Закрыть всё
              </button>
            </div>

            <button
              type="button"
              data-debt-action="pick-pay-date"
              data-id="${escapeHtml(debt.id)}"
              aria-haspopup="dialog"
              aria-expanded="false"
              class="min-w-0 sm:col-span-4 w-full flex items-center gap-2.5 rounded-[14px] bg-[#F5F6F8] hover:bg-neutral-200/60 px-3.5 py-2.5 text-sm font-normal text-neutral-900 focus:ring-2 focus:ring-neutral-900/15 focus:outline-none transition cursor-pointer"
            >
              <i data-lucide="calendar" class="w-4 h-4 text-neutral-400 shrink-0"></i>
              <span data-role="debt-pay-date-display" class="truncate tabular-nums">${escapeHtml(formatDateRu(ui.payFormDate || getTodayISO()))}</span>
            </button>
          </div>

          <!-- Row 2: Submit Capsule + Cancel Capsule -->
          <div class="flex items-center gap-2 min-w-0 max-w-full">
            <button
              type="button"
              data-debt-action="submit-pay"
              data-id="${escapeHtml(debt.id)}"
              class="flex-1 min-w-0 inline-flex items-center justify-center gap-2 rounded-full bg-neutral-900 hover:bg-neutral-800 active:bg-black text-white font-medium text-sm px-4 sm:px-5 py-2.5 transition cursor-pointer"
            >
              <i data-lucide="check" class="w-4 h-4 shrink-0"></i>
              <span>Внести</span>
            </button>
            <button
              type="button"
              data-debt-action="cancel-pay"
              class="shrink-0 inline-flex items-center justify-center rounded-full bg-[#F5F6F8] hover:bg-neutral-200/70 text-neutral-700 hover:text-neutral-900 font-medium text-sm px-4 sm:px-5 py-2.5 transition cursor-pointer"
            >
              Отмена
            </button>
          </div>
        </div>
      `
      : '';

    let historyListHtml = '';
    if (debt.payments.length > 0 && isHistoryExpanded) {
      const sortedPayments = [...debt.payments].sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
      const rows = sortedPayments
        .map(
          (p) => `
          <div class="flex items-center justify-between gap-3 py-1.5 px-2.5 rounded-lg bg-white/80">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="text-xs font-normal text-neutral-500 tabular-nums">${escapeHtml(formatDateRu(p.date))}</span>
              <span class="text-xs font-medium text-neutral-900 tabular-nums">+${escapeHtml(formatMoney(p.amount, debt.currency))}</span>
            </div>
            <button
              type="button"
              data-debt-action="delete-payment"
              data-id="${escapeHtml(debt.id)}"
              data-payment-id="${escapeHtml(p.id)}"
              title="Удалить платёж"
              aria-label="Удалить платёж"
              class="p-1 rounded-md text-neutral-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
            >
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        `
        )
        .join('');

      historyListHtml = `
        <div class="mt-3 pt-3 border-t border-black/[0.04] space-y-1.5">
          ${rows}
        </div>
      `;
    }

    return `
      <div class="rounded-[14px] border p-4 min-w-0 max-w-full transition-colors ${
        isEditing
          ? 'bg-[#F0FDF4]/60 border-[#86EFAC]'
          : 'bg-[#F5F6F8]/80 border-black/[0.04]'
      }">
        <!-- Top Row -->
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm font-medium text-neutral-900 truncate">${escapeHtml(debt.creditor)}</span>
              ${deadlineBadge}
            </div>
            ${commentHtml}
          </div>
          ${actionsHtml}
        </div>

        <!-- Figures -->
        <div class="mt-3 flex flex-wrap items-baseline justify-between gap-2">
          ${mainAmountHtml}
          <span class="text-xs font-normal text-neutral-500 tabular-nums">
            Отдано ${escapeHtml(formatMoney(stats.paidAmount, debt.currency))} из ${escapeHtml(formatMoney(debt.totalAmount, debt.currency))}
          </span>
        </div>

        <!-- Progress Bar -->
        <div class="mt-3 flex items-center gap-2.5">
          <div class="flex-1 h-2 rounded-full bg-neutral-200/70 overflow-hidden">
            <div
              style="width: ${stats.percent}%"
              class="h-full rounded-full bg-[#22C55E] transition-all duration-300"
            ></div>
          </div>
          <span class="text-xs font-medium text-neutral-600 tabular-nums shrink-0">${stats.percent}%</span>
        </div>

        <!-- Action Bar -->
        ${
          payButtonHtml || historyToggleHtml
            ? `<div class="mt-3 flex flex-wrap items-center justify-between gap-2">
                 <div class="flex items-center gap-2">${payButtonHtml}</div>
                 ${historyToggleHtml}
               </div>`
            : ''
        }

        ${inlinePayHtml}
        ${historyListHtml}
      </div>
    `;
  }

  function renderDebtsSection() {
    renderDebtFormState();
    renderDebtOverallProgress();

    const sortedDebts = [...state.debts].sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || '')
    );
    const activeDebts = [];
    const closedDebts = [];

    for (const debt of sortedDebts) {
      if (getDebtStats(debt).isClosed) {
        closedDebts.push(debt);
      } else {
        activeDebts.push(debt);
      }
    }

    if (activeDebts.length === 0) {
      els.debtActiveList.innerHTML = '';
      els.debtActiveList.classList.add('hidden');
      els.debtEmpty.classList.remove('hidden');
      els.debtEmpty.classList.add('flex');
      const emptyTextEl = els.debtEmpty.querySelector('p');
      if (emptyTextEl) {
        emptyTextEl.textContent = closedDebts.length > 0
          ? 'Все долги закрыты'
          : 'Активных долгов нет';
      }
    } else {
      els.debtActiveList.classList.remove('hidden');
      els.debtEmpty.classList.add('hidden');
      els.debtEmpty.classList.remove('flex');
      els.debtActiveList.innerHTML = activeDebts
        .map((debt) => buildDebtCardHtml(debt, false))
        .join('');
    }

    if (closedDebts.length === 0) {
      els.debtClosedSection.classList.add('hidden');
      els.debtClosedList.innerHTML = '';
    } else {
      els.debtClosedSection.classList.remove('hidden');
      els.debtClosedCount.textContent = String(closedDebts.length);
      els.debtClosedToggle.setAttribute('aria-expanded', String(ui.closedDebtsExpanded));
      els.debtClosedChevron.classList.toggle('rotate-180', ui.closedDebtsExpanded);
      els.debtClosedList.classList.toggle('hidden', !ui.closedDebtsExpanded);
      els.debtClosedList.innerHTML = ui.closedDebtsExpanded
        ? closedDebts.map((debt) => buildDebtCardHtml(debt, true)).join('')
        : '';
    }
  }

  // --- Rendering: Stage 3 Planning ---

  function renderPlanFormState() {
    const isEditing = Boolean(ui.editingPlanId);
    if (els.planFormHeader) {
      els.planFormHeader.classList.toggle('hidden', !isEditing);
      els.planFormHeader.classList.toggle('flex', isEditing);
    }
    if (isEditing) {
      els.planFormTitle.innerHTML =
        '<i data-lucide="pencil" class="w-4 h-4 text-neutral-900"></i><span>Редактировать позицию</span>';
      els.planSubmitBtn.innerHTML =
        '<i data-lucide="save" class="w-4 h-4"></i><span>Сохранить</span>';
    } else {
      els.planSubmitBtn.innerHTML =
        '<i data-lucide="check" class="w-4 h-4"></i><span>Добавить в план</span>';
    }
  }

  function renderPlanningSummary() {
    const baseCurrency = state.settings.baseCurrency;
    const monthPlan = getMonthPlan(ui.planningMonth);
    const plannedBase = sumPlanItemsInBase(monthPlan.items, baseCurrency);

    const monthIncomes = state.incomes.filter((item) =>
      item.date.startsWith(ui.planningMonth)
    );
    const earnedBase = sumInBaseCurrency(monthIncomes, baseCurrency);

    const expectedBase = monthPlan.expectedIncome > 0
      ? convertAmount(monthPlan.expectedIncome, monthPlan.expectedCurrency, baseCurrency)
      : 0;

    els.planSummaryPlanned.textContent = formatMoney(plannedBase, baseCurrency);
    els.planSummaryEarned.textContent = formatMoney(earnedBase, baseCurrency);

    if (earnedBase >= plannedBase) {
      const surplus = roundMoney(earnedBase - plannedBase);
      els.planSummaryDiffLabel.textContent = 'Свободно сверх плана';
      els.planSummaryDiff.textContent = surplus > 0
        ? `+${formatMoney(surplus, baseCurrency)}`
        : formatMoney(0, baseCurrency);
      els.planSummaryDiff.className = surplus > 0
        ? 'text-sm font-medium text-[#15803D] tabular-nums'
        : 'text-sm font-medium text-neutral-900 tabular-nums';
    } else {
      const deficit = roundMoney(plannedBase - earnedBase);
      els.planSummaryDiffLabel.textContent = 'Осталось дозаработать';
      els.planSummaryDiff.textContent = formatMoney(deficit, baseCurrency);
      els.planSummaryDiff.className = 'text-sm font-medium text-neutral-900 tabular-nums';
    }

    let percent = 0;
    if (plannedBase > 0) {
      percent = earnedBase >= plannedBase
        ? 100
        : Math.min(99, Math.round((earnedBase / plannedBase) * 100));
    } else if (expectedBase > 0) {
      percent = earnedBase >= expectedBase
        ? 100
        : Math.min(99, Math.round((earnedBase / expectedBase) * 100));
    }

    els.planSummaryPercent.textContent = `${percent}%`;
    els.planSummaryBar.style.width = `${percent}%`;

    if (monthPlan.expectedIncome > 0) {
      const expectedFree = roundMoney(expectedBase - plannedBase);
      const sign = expectedFree > 0 ? '+' : expectedFree < 0 ? '−' : '';
      els.planSummaryExpectedHint.textContent =
        `При ожидаемых ${formatMoney(expectedBase, baseCurrency)} свободный остаток: ${sign}${formatMoney(Math.abs(expectedFree), baseCurrency)}`;
      els.planSummaryExpectedHint.classList.remove('hidden');
    } else {
      els.planSummaryExpectedHint.classList.add('hidden');
    }
  }

  function renderPlanningSection() {
    renderPlanFormState();

    const baseCurrency = state.settings.baseCurrency;
    const monthPlan = getMonthPlan(ui.planningMonth);

    if (document.activeElement !== els.planExpectedIncome) {
      els.planExpectedIncome.value = monthPlan.expectedIncome > 0
        ? String(monthPlan.expectedIncome)
        : '';
    }
    planExpectedCurrencyPicker.setValue(monthPlan.expectedCurrency || baseCurrency);

    els.planMonthLabel.textContent = formatMonthRu(ui.planningMonth);

    const plannedBase = sumPlanItemsInBase(monthPlan.items, baseCurrency);
    els.planListTotal.textContent = formatMoney(plannedBase, baseCurrency);

    renderPlanningSummary();

    if (monthPlan.items.length === 0) {
      els.planList.innerHTML = '';
      els.planList.classList.add('hidden');
      els.planEmpty.classList.remove('hidden');
      els.planEmpty.classList.add('flex');

      const prevMonth = shiftMonthISO(ui.planningMonth, -1);
      const prevPlan = getMonthPlan(prevMonth);
      if (prevPlan.items.length > 0) {
        els.planCopyPrevLabel.textContent = 'Скопировать план с прошлого месяца';
        els.planCopyPrevBtn.classList.remove('hidden');
        els.planCopyPrevBtn.classList.add('inline-flex');
      } else {
        els.planCopyPrevBtn.classList.add('hidden');
        els.planCopyPrevBtn.classList.remove('inline-flex');
      }
      return;
    }

    els.planList.classList.remove('hidden');
    els.planEmpty.classList.add('hidden');
    els.planEmpty.classList.remove('flex');

    els.planList.innerHTML = monthPlan.items
      .map((item) => {
        const isEditing = ui.editingPlanId === item.id;
        const isPendingDelete = ui.pendingDeletePlanId === item.id;
        const convertedAmount = convertAmount(item.amount, item.currency, baseCurrency);

        const checkboxHtml = `
          <button
            type="button"
            role="checkbox"
            aria-checked="${String(item.done)}"
            aria-label="${item.done ? 'Снять отметку выполнения' : 'Отметить выполненным'}"
            data-plan-action="toggle-done"
            data-id="${escapeHtml(item.id)}"
            class="w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition cursor-pointer ${
              item.done
                ? 'bg-neutral-900 border border-neutral-900 text-white'
                : 'bg-white border border-black/15 hover:border-neutral-900/40 text-transparent'
            }"
          >
            <i data-lucide="check" class="w-3 h-3"></i>
          </button>
        `;

        return buildGridListRowHtml({
          gridColsClass: 'sm:grid-cols-[24px_minmax(0,1fr)_92px_116px_auto]',
          isEditing,
          leadAlignClass: 'items-center',
          leadHtml: `
            <div class="w-6 shrink-0 flex items-center justify-start sm:justify-center">
              ${checkboxHtml}
            </div>
          `,
          mainHtml: `
            <span class="min-w-0 flex-1 text-left text-sm font-normal truncate ${
              item.done ? 'line-through text-neutral-400' : 'text-neutral-900'
            }">
              ${escapeHtml(item.title)}
            </span>
          `,
          originalCellHtml: buildRowOriginalAmountCell(
            item.amount,
            item.currency,
            baseCurrency
          ),
          amountHtml: `
            <div class="text-left tabular-nums text-sm font-medium whitespace-nowrap ${
              item.done ? 'text-neutral-400' : 'text-neutral-900'
            }">
              ${escapeHtml(formatMoney(convertedAmount, baseCurrency))}
            </div>
          `,
          actionsHtml: buildRowActionsHtml({
            id: item.id,
            isPendingDelete,
            actionAttr: 'data-plan-action',
            editLabel: 'Редактировать позицию',
            deleteLabel: 'Удалить позицию',
          }),
        });
      })
      .join('');
  }

  // --- Rendering: Statistics ---

  function getStatsPeriodIncomes() {
    const currentMonth = getCurrentMonthISO();
    const currentYearPrefix = `${currentMonth.slice(0, 4)}-`;

    return state.incomes.filter((item) => {
      if (ui.statsPeriod === 'month') return item.date.startsWith(currentMonth);
      if (ui.statsPeriod === 'year') return item.date.startsWith(currentYearPrefix);
      return true;
    });
  }

  function formatShortMonthCapRu(isoMonth) {
    if (!isoMonth || !/^\d{4}-\d{2}$/.test(isoMonth)) return '';
    const m = Number(isoMonth.slice(5, 7));
    return SHORT_MONTHS_CAP_RU[m - 1] || '';
  }

  function renderStatsSwitchers() {
    for (const btn of els.statsPeriodButtons) {
      const isSelected = btn.dataset.statsPeriod === ui.statsPeriod;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-checked', String(isSelected));
    }
    for (const btn of els.statsProgressButtons) {
      const isSelected = btn.dataset.statsProgress === ui.statsProgressSource;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-checked', String(isSelected));
    }
  }

  function renderStatsMonthlyChart() {
    const baseCurrency = state.settings.baseCurrency;
    const currentMonth = getCurrentMonthISO();
    const months = [];

    for (let offset = -5; offset <= 0; offset += 1) {
      const monthISO = shiftMonthISO(currentMonth, offset);
      const entries = state.incomes.filter((item) => item.date.startsWith(monthISO));
      const total = sumInBaseCurrency(entries, baseCurrency);
      months.push({
        monthISO,
        shortLabel: formatShortMonthCapRu(monthISO),
        fullLabel: formatMonthRu(monthISO),
        total,
        count: entries.length,
      });
    }

    const total6m = roundMoney(months.reduce((sum, m) => sum + m.total, 0));
    const maxTotal = months.reduce((max, m) => (m.total > max ? m.total : max), 0);

    if (els.stats6mTotal) {
      els.stats6mTotal.textContent = formatMoney(total6m, baseCurrency);
    }

    if (!els.statsMonthlyChart) return;

    els.statsMonthlyChart.innerHTML = months
      .map((m) => {
        const isCurrent = m.monthISO === currentMonth;
        const heightPx = m.total > 0 && maxTotal > 0
          ? Math.max(16, Math.round((m.total / maxTotal) * 110))
          : 8;
        const colorClass = isCurrent
          ? 'bg-[#22C55E] hover:bg-[#16A34A]'
          : 'bg-[#E5E7EB] hover:bg-[#22C55E]';

        const sumText = formatMoney(m.total, baseCurrency);
        const countText = pluralizeRu(m.count, 'оплата', 'оплаты', 'оплат');
        const nativeTitle = `${m.fullLabel} — ${sumText} (${countText})`;

        return `
          <div class="flex flex-col items-center justify-end gap-2 h-full min-w-0">
            <div class="w-full flex items-end justify-center flex-1">
              <div
                style="height: ${heightPx}px"
                data-stats-bar="true"
                data-tooltip-month="${escapeHtml(m.fullLabel)}"
                data-tooltip-sum="${escapeHtml(sumText)}"
                data-tooltip-count="${escapeHtml(countText)}"
                title="${escapeHtml(nativeTitle)}"
                tabindex="0"
                aria-label="${escapeHtml(nativeTitle)}"
                class="w-full max-w-[44px] rounded-xl transition-all duration-200 cursor-pointer ${colorClass}"
              ></div>
            </div>
            <span class="text-xs leading-none select-none ${isCurrent ? 'text-neutral-900 font-medium' : 'text-neutral-500 font-normal'}">
              ${escapeHtml(m.shortLabel)}
            </span>
          </div>
        `;
      })
      .join('');
  }

  function getStatsPlanProgress(baseCurrency) {
    const currentMonth = getCurrentMonthISO();
    const currentYearPrefix = `${currentMonth.slice(0, 4)}-`;

    let targetMonths = [];
    if (ui.statsPeriod === 'month') {
      targetMonths = [currentMonth];
    } else {
      const allPlannedMonths = Object.keys(state.plans || {}).filter((m) => {
        const plan = getMonthPlan(m);
        if (plan.items.length === 0) return false;
        if (ui.statsPeriod === 'year') return m.startsWith(currentYearPrefix);
        return true;
      });
      targetMonths = allPlannedMonths.length > 0 ? allPlannedMonths : [currentMonth];
    }

    let targetBase = 0;
    let actualBase = 0;
    for (const monthISO of targetMonths) {
      const plan = getMonthPlan(monthISO);
      targetBase = roundMoney(targetBase + sumPlanItemsInBase(plan.items, baseCurrency));
      const monthIncomes = state.incomes.filter((item) => item.date.startsWith(monthISO));
      actualBase = roundMoney(actualBase + sumInBaseCurrency(monthIncomes, baseCurrency));
    }

    const percent = targetBase > 0
      ? (actualBase >= targetBase ? 100 : Math.min(99, Math.round((actualBase / targetBase) * 100)))
      : 0;

    return {
      percent,
      label: 'План закрыт',
      meta: `${formatMoney(actualBase, baseCurrency)} / ${formatMoney(targetBase, baseCurrency)}`,
    };
  }

  function getStatsDebtProgress(baseCurrency) {
    const progress = getOverallDebtProgress(baseCurrency);
    return {
      percent: progress.percent,
      label: 'Долгов погашено',
      meta: `${formatMoney(progress.paidBase, baseCurrency)} / ${formatMoney(progress.totalBase, baseCurrency)}`,
    };
  }

  function renderStatsProgressGauge() {
    const baseCurrency = state.settings.baseCurrency;
    const progress = ui.statsProgressSource === 'debts'
      ? getStatsDebtProgress(baseCurrency)
      : getStatsPlanProgress(baseCurrency);

    if (els.statsGaugePercent) {
      els.statsGaugePercent.textContent = `${progress.percent}%`;
    }
    if (els.statsGaugeLabel) {
      els.statsGaugeLabel.textContent = progress.label;
    }
    if (els.statsGaugeMeta) {
      els.statsGaugeMeta.textContent = progress.meta;
    }

    if (!els.statsGaugeSvg) return;

    const totalSegments = 20;
    const filledCount = progress.percent <= 0
      ? 0
      : Math.max(1, Math.min(totalSegments, Math.round((progress.percent / 100) * totalSegments)));

    const cx = 130;
    const cy = 128;
    const radius = 94;
    const segW = 8;
    const segH = 24;
    const rects = [];

    for (let i = 0; i < totalSegments; i += 1) {
      const angleDeg = 180 - (i + 0.5) * (180 / totalSegments);
      const rad = (angleDeg * Math.PI) / 180;
      const px = +(cx + radius * Math.cos(rad)).toFixed(2);
      const py = +(cy - radius * Math.sin(rad)).toFixed(2);
      const rot = +(90 - angleDeg).toFixed(2);

      let fill = '#F3F4F6';
      if (i < filledCount) {
        const t = i / (totalSegments - 1);
        const r = Math.round(134 + (34 - 134) * t);
        const g = Math.round(239 + (197 - 239) * t);
        const b = Math.round(172 + (94 - 172) * t);
        fill = `rgb(${r}, ${g}, ${b})`;
      }

      rects.push(
        `<rect x="${(px - segW / 2).toFixed(2)}" y="${(py - segH / 2).toFixed(2)}" width="${segW}" height="${segH}" rx="4" fill="${fill}" transform="rotate(${rot} ${px} ${py})" />`
      );
    }

    els.statsGaugeSvg.innerHTML = rects.join('');
  }

  function renderStatsSourcesAndKpis() {
    const baseCurrency = state.settings.baseCurrency;
    const periodEntries = getStatsPeriodIncomes();

    // Group by normalized client/source key
    const sourceMap = new Map();
    let periodTotal = 0;

    for (const item of periodEntries) {
      const rawName = (item.source || '').trim();
      const key = rawName.toLowerCase();
      if (!key) continue;

      const converted = convertEntryToBase(item, baseCurrency);
      periodTotal = roundMoney(periodTotal + converted);

      if (!sourceMap.has(key)) {
        sourceMap.set(key, {
          name: rawName,
          totalBase: 0,
          count: 0,
        });
      }

      const bucket = sourceMap.get(key);
      // Prefer capitalized original label if encountered
      if (
        rawName[0] &&
        rawName[0] !== rawName[0].toLowerCase() &&
        bucket.name[0] === bucket.name[0].toLowerCase()
      ) {
        bucket.name = rawName;
      }
      bucket.totalBase = roundMoney(bucket.totalBase + converted);
      bucket.count += 1;
    }

    const clients = Array.from(sourceMap.values()).sort((a, b) => b.totalBase - a.totalBase);

    // Sources List
    if (els.statsSourcesCount) {
      els.statsSourcesCount.textContent = clients.length > 0
        ? pluralizeRu(clients.length, 'источник', 'источника', 'источников')
        : '';
    }

    if (els.statsSourcesList && els.statsSourcesEmpty) {
      if (clients.length === 0) {
        els.statsSourcesList.innerHTML = '';
        els.statsSourcesList.classList.add('hidden');
        els.statsSourcesEmpty.classList.remove('hidden');
        els.statsSourcesEmpty.classList.add('flex');
      } else {
        els.statsSourcesList.classList.remove('hidden');
        els.statsSourcesEmpty.classList.add('hidden');
        els.statsSourcesEmpty.classList.remove('flex');

        els.statsSourcesList.innerHTML = clients
          .map((c) => {
            const rawShare = periodTotal > 0 ? (c.totalBase / periodTotal) * 100 : 0;
            const shareRounded = Math.round(rawShare);
            const shareLabel = c.totalBase > 0 && shareRounded === 0 ? '<1%' : `${shareRounded}%`;
            const barWidth = Math.min(100, Math.max(2, rawShare)).toFixed(1);
            const countBadge = pluralizeRu(c.count, 'оплата', 'оплаты', 'оплат');

            return `
              <div class="space-y-2 min-w-0 max-w-full">
                <div class="flex items-center justify-between gap-2 sm:gap-3 min-w-0">
                  <div class="flex items-center gap-2 min-w-0 flex-1">
                    <span class="text-sm font-normal text-neutral-900 truncate">${escapeHtml(c.name)}</span>
                    <span class="shrink-0 rounded-lg bg-[#F5F6F8] px-2 py-0.5 text-xs font-medium text-neutral-500 tabular-nums">
                      ${escapeHtml(countBadge)}
                    </span>
                  </div>
                  <div class="flex items-baseline gap-2 shrink-0">
                    <span class="text-sm font-medium text-neutral-900 tabular-nums">${escapeHtml(formatMoney(c.totalBase, baseCurrency))}</span>
                    <span class="text-xs font-normal text-neutral-400 tabular-nums w-9 text-right">${escapeHtml(shareLabel)}</span>
                  </div>
                </div>
                <div class="w-full h-1.5 rounded-full bg-neutral-100 overflow-hidden">
                  <div style="width: ${barWidth}%" class="h-full rounded-full bg-[#22C55E] transition-all duration-300"></div>
                </div>
              </div>
            `;
          })
          .join('');
      }
    }

    // Key Numbers 2x2:
    // 1. Total Earned (period)
    if (els.statsKpiTotal) {
      els.statsKpiTotal.textContent = formatMoney(periodTotal, baseCurrency);
    }
    if (els.statsKpiTotalSub) {
      els.statsKpiTotalSub.textContent = pluralizeRu(
        periodEntries.length,
        'оплата',
        'оплаты',
        'оплат'
      );
    }

    // 2. Average Check (period)
    if (els.statsKpiAvg) {
      els.statsKpiAvg.textContent = periodEntries.length > 0
        ? formatMoney(periodTotal / periodEntries.length, baseCurrency)
        : '—';
    }

    // 3. Best Month (all time)
    const allMonthTotals = new Map();
    for (const item of state.incomes) {
      const mKey = item.date.slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(mKey)) continue;
      const prev = allMonthTotals.get(mKey) || 0;
      allMonthTotals.set(mKey, roundMoney(prev + convertEntryToBase(item, baseCurrency)));
    }

    let bestMonth = null;
    for (const [monthISO, total] of allMonthTotals.entries()) {
      if (!bestMonth || total > bestMonth.total) {
        bestMonth = { monthISO, total };
      }
    }

    if (els.statsKpiBestMonth && els.statsKpiBestMonthSub) {
      if (bestMonth) {
        els.statsKpiBestMonth.textContent = formatMoney(bestMonth.total, baseCurrency);
        els.statsKpiBestMonthSub.textContent = formatMonthRu(bestMonth.monthISO);
      } else {
        els.statsKpiBestMonth.textContent = '—';
        els.statsKpiBestMonthSub.textContent = 'Нет данных';
      }
    }

    // 4. Top Client (period)
    if (els.statsKpiTopClient && els.statsKpiTopClientSub) {
      if (clients.length > 0) {
        const leader = clients[0];
        const share = periodTotal > 0 ? Math.round((leader.totalBase / periodTotal) * 100) : 0;
        els.statsKpiTopClient.textContent = leader.name;
        els.statsKpiTopClient.title = leader.name;
        els.statsKpiTopClientSub.textContent = `Доля ${share}% · ${formatMoney(leader.totalBase, baseCurrency)}`;
      } else {
        els.statsKpiTopClient.textContent = '—';
        els.statsKpiTopClient.title = '';
        els.statsKpiTopClientSub.textContent = 'Нет данных';
      }
    }
  }

  function renderStatsSection() {
    renderStatsSwitchers();
    renderStatsMonthlyChart();
    renderStatsProgressGauge();
    renderStatsSourcesAndKpis();
  }

  function renderSyncStatus() {
    if (!els.syncStatusBtn) return;

    const status = ui.syncStatus;
    if (els.syncStatusDot) {
      els.syncStatusDot.className = 'w-1.5 h-1.5 rounded-full shrink-0';
      if (status === 'saving') {
        els.syncStatusDot.classList.add('bg-amber-400', 'animate-pulse');
      } else if (status === 'saved') {
        els.syncStatusDot.classList.add('bg-[#22C55E]');
      } else if (status === 'error') {
        els.syncStatusDot.classList.add('bg-rose-500');
      } else {
        els.syncStatusDot.classList.add('bg-neutral-300');
      }
    }

    if (els.syncIconIdle) {
      const showIdle = status === 'idle' || status === 'saved';
      els.syncIconIdle.classList.toggle('hidden', !showIdle);
      els.syncIconIdle.classList.toggle('inline-flex', showIdle);
    }
    if (els.syncIconSaving) {
      const showSaving = status === 'saving';
      els.syncIconSaving.classList.toggle('hidden', !showSaving);
      els.syncIconSaving.classList.toggle('inline-flex', showSaving);
    }
    if (els.syncIconError) {
      const showError = status === 'error';
      els.syncIconError.classList.toggle('hidden', !showError);
      els.syncIconError.classList.toggle('inline-flex', showError);
    }

    if (status === 'saving') {
      els.syncStatusBtn.title = 'Сохраняется в облако…';
      els.syncStatusBtn.classList.remove('cursor-pointer');
      els.syncStatusBtn.classList.add('cursor-default');
    } else if (status === 'saved') {
      els.syncStatusBtn.title = ui.lastSyncedAt
        ? `Сохранено в облаке (${formatDateTimeRu(ui.lastSyncedAt)})`
        : 'Сохранено в облаке';
      els.syncStatusBtn.classList.remove('cursor-pointer');
      els.syncStatusBtn.classList.add('cursor-default');
    } else if (status === 'error') {
      const detail = ui.syncErrorText || 'Ошибка синхронизации';
      els.syncStatusBtn.title = `${detail}. Нажмите, чтобы повторить`;
      els.syncStatusBtn.classList.remove('cursor-default');
      els.syncStatusBtn.classList.add('cursor-pointer');
    } else {
      els.syncStatusBtn.title = 'Локальные данные — сохранятся в облако при первом изменении';
      els.syncStatusBtn.classList.remove('cursor-pointer');
      els.syncStatusBtn.classList.add('cursor-default');
    }
  }

  function renderAll() {
    renderBaseCurrencyCapsule();
    renderHeaderKpis();
    renderTabs();
    renderFormState();
    renderActivityStrip();
    renderIncomeList();
    renderDebtsSection();
    renderPlanningSection();
    renderStatsSection();
    refreshIcons();
    renderRatesLine();
    renderSyncStatus();
  }

  // --- Actions: General & Incomes ---

  function setBaseCurrency(nextCurrency) {
    if (!CURRENCIES.includes(nextCurrency)) return;
    state.settings.baseCurrency = nextCurrency;
    if (!ui.editingId) {
      incomeCurrencyPicker.setValue(nextCurrency);
    }
    if (!ui.editingDebtId) {
      debtCurrencyPicker.setValue(nextCurrency);
    }
    if (!ui.editingPlanId) {
      planCurrencyPicker.setValue(nextCurrency);
    }
    saveState();
    renderAll();
  }

  function resetIncomeForm() {
    ui.editingId = null;
    els.incomeEditId.value = '';
    setIncomeDateValue(getTodayISO());
    closeCalendar();
    closeSourceSuggestions();
    els.incomeAmount.value = '';
    incomeCurrencyPicker.setValue(state.settings.baseCurrency);
    incomeCurrencyPicker.close();
    els.incomeSource.value = '';
    els.incomeComment.value = '';
    renderFormState();
    refreshIcons();
  }

  function startEditIncome(id) {
    const item = state.incomes.find((entry) => entry.id === id);
    if (!item) return;

    ui.editingId = item.id;
    ui.pendingDeleteId = null;
    els.incomeEditId.value = item.id;
    setIncomeDateValue(item.date);
    closeCalendar();
    closeSourceSuggestions();
    els.incomeAmount.value = String(item.amount);
    incomeCurrencyPicker.setValue(item.currency);
    incomeCurrencyPicker.close();
    els.incomeSource.value = item.source;
    els.incomeComment.value = item.comment;

    renderAll();
    els.incomeForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    els.incomeAmount.focus();
  }

  function handleIncomeFormSubmit(event) {
    event.preventDefault();

    const date = els.incomeDate.value || getTodayISO();
    const amount = roundMoney(els.incomeAmount.value);
    const currency = CURRENCIES.includes(els.incomeCurrency.value)
      ? els.incomeCurrency.value
      : state.settings.baseCurrency;
    const source = resolveCanonicalIncomeSource(els.incomeSource.value, ui.editingId);
    const comment = els.incomeComment.value.trim();

    if (!Number.isFinite(amount) || amount <= 0 || !source) {
      return;
    }

    const nowISO = new Date().toISOString();

    if (ui.editingId) {
      const idx = state.incomes.findIndex((item) => item.id === ui.editingId);
      if (idx !== -1) {
        const existing = state.incomes[idx];
        state.incomes[idx] = {
          ...existing,
          date,
          amount,
          currency,
          source,
          comment,
          updatedAt: nowISO,
        };
      }
    } else {
      state.incomes.push({
        id: generateId('inc'),
        date,
        amount,
        currency,
        source,
        comment,
        rateSnapshot: { ...state.rates },
        createdAt: nowISO,
        updatedAt: nowISO,
      });
    }

    const entryMonth = date.slice(0, 7);
    if (ui.selectedMonth && ui.selectedMonth !== entryMonth) {
      ui.selectedMonth = entryMonth;
    }

    ui.pendingDeleteId = null;
    saveState();
    resetIncomeForm();
    renderAll();
  }

  function deleteIncome(id) {
    state.incomes = state.incomes.filter((item) => item.id !== id);
    if (ui.editingId === id) {
      resetIncomeForm();
    }
    ui.pendingDeleteId = null;
    saveState();
    renderAll();
  }

  // --- Actions: Stage 2 Debts ---

  function resetDebtForm() {
    ui.editingDebtId = null;
    els.debtEditId.value = '';
    els.debtCreditor.value = '';
    els.debtAmount.value = '';
    debtCurrencyPicker.setValue(state.settings.baseCurrency);
    debtCurrencyPicker.close();
    setDebtDeadlineValue('');
    closeCalendar();
    els.debtComment.value = '';
    renderDebtFormState();
    refreshIcons();
  }

  function startEditDebt(id) {
    const debt = state.debts.find((d) => d.id === id);
    if (!debt) return;

    ui.editingDebtId = debt.id;
    ui.pendingDeleteDebtId = null;
    els.debtEditId.value = debt.id;
    els.debtCreditor.value = debt.creditor;
    els.debtAmount.value = String(debt.totalAmount);
    debtCurrencyPicker.setValue(debt.currency);
    debtCurrencyPicker.close();
    setDebtDeadlineValue(debt.deadline);
    closeCalendar();
    els.debtComment.value = debt.comment;

    renderAll();
    els.debtForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    els.debtCreditor.focus();
  }

  function handleDebtFormSubmit(event) {
    event.preventDefault();

    const creditor = els.debtCreditor.value.trim();
    const totalAmount = roundMoney(els.debtAmount.value);
    const currency = CURRENCIES.includes(els.debtCurrency.value)
      ? els.debtCurrency.value
      : state.settings.baseCurrency;
    const deadline = els.debtDeadline.value || '';
    const comment = els.debtComment.value.trim();

    if (!creditor || !Number.isFinite(totalAmount) || totalAmount <= 0) {
      return;
    }

    const nowISO = new Date().toISOString();

    if (ui.editingDebtId) {
      const idx = state.debts.findIndex((d) => d.id === ui.editingDebtId);
      if (idx !== -1) {
        const existing = state.debts[idx];
        state.debts[idx] = {
          ...existing,
          creditor,
          totalAmount,
          currency,
          deadline,
          comment,
          updatedAt: nowISO,
        };
      }
    } else {
      state.debts.push({
        id: generateId('debt'),
        creditor,
        totalAmount,
        currency,
        deadline,
        comment,
        payments: [],
        createdAt: nowISO,
        updatedAt: nowISO,
      });
    }

    ui.pendingDeleteDebtId = null;
    saveState();
    resetDebtForm();
    renderAll();
  }

  function deleteDebt(id) {
    state.debts = state.debts.filter((d) => d.id !== id);
    if (ui.editingDebtId === id) {
      resetDebtForm();
    }
    if (ui.payingDebtId === id) {
      ui.payingDebtId = null;
    }
    ui.pendingDeleteDebtId = null;
    ui.expandedHistoryIds.delete(id);
    saveState();
    renderAll();
  }

  function openDebtPaymentRow(id) {
    if (ui.payingDebtId === id) {
      ui.payingDebtId = null;
      closeCalendar();
    } else {
      ui.payingDebtId = id;
      ui.payFormDate = getTodayISO();
      ui.payFormAmount = '';
      closeCalendar();
    }
    renderDebtsSection();
    refreshIcons();

    if (ui.payingDebtId) {
      const input = els.debtActiveList.querySelector(
        `input[data-role="debt-pay-amount"][data-id="${CSS.escape(id)}"]`
      );
      if (input) input.focus();
    }
  }

  function submitDebtPayment(debtId) {
    const debt = state.debts.find((d) => d.id === debtId);
    if (!debt) return;

    const stats = getDebtStats(debt);
    if (stats.remaining <= 0) return;

    const input = els.debtActiveList.querySelector(
      `input[data-role="debt-pay-amount"][data-id="${CSS.escape(debtId)}"]`
    );
    const rawAmount = input ? roundMoney(input.value) : roundMoney(ui.payFormAmount);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      if (input) input.focus();
      return;
    }

    const amount = roundMoney(Math.min(rawAmount, stats.remaining));
    const date = ui.payFormDate && /^\d{4}-\d{2}-\d{2}$/.test(ui.payFormDate)
      ? ui.payFormDate
      : getTodayISO();

    debt.payments.push({
      id: generateId('pay'),
      amount,
      date,
      createdAt: new Date().toISOString(),
    });
    debt.updatedAt = new Date().toISOString();

    ui.payingDebtId = null;
    ui.payFormAmount = '';
    closeCalendar();
    saveState();
    renderAll();
  }

  function deleteDebtPayment(debtId, paymentId) {
    const debt = state.debts.find((d) => d.id === debtId);
    if (!debt) return;

    debt.payments = debt.payments.filter((p) => p.id !== paymentId);
    debt.updatedAt = new Date().toISOString();

    saveState();
    renderAll();
  }

  // --- Actions: Stage 3 Planning ---

  function resetPlanForm() {
    ui.editingPlanId = null;
    els.planEditId.value = '';
    els.planTitle.value = '';
    els.planAmount.value = '';
    planCurrencyPicker.setValue(state.settings.baseCurrency);
    planCurrencyPicker.close();
    renderPlanFormState();
    refreshIcons();
  }

  function startEditPlanItem(id) {
    const monthPlan = getMonthPlan(ui.planningMonth);
    const item = monthPlan.items.find((entry) => entry.id === id);
    if (!item) return;

    ui.editingPlanId = item.id;
    ui.pendingDeletePlanId = null;
    els.planEditId.value = item.id;
    els.planTitle.value = item.title;
    els.planAmount.value = String(item.amount);
    planCurrencyPicker.setValue(item.currency);
    planCurrencyPicker.close();

    renderAll();
    els.planForm.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    els.planTitle.focus();
  }

  function handlePlanFormSubmit(event) {
    event.preventDefault();

    const title = els.planTitle.value.trim();
    const amount = roundMoney(els.planAmount.value);
    const currency = CURRENCIES.includes(els.planCurrency.value)
      ? els.planCurrency.value
      : state.settings.baseCurrency;

    if (!title || !Number.isFinite(amount) || amount <= 0) {
      return;
    }

    const monthPlan = ensureMonthPlan(ui.planningMonth);
    const nowISO = new Date().toISOString();

    if (ui.editingPlanId) {
      const idx = monthPlan.items.findIndex((item) => item.id === ui.editingPlanId);
      if (idx !== -1) {
        const existing = monthPlan.items[idx];
        monthPlan.items[idx] = {
          ...existing,
          title,
          amount,
          currency,
          updatedAt: nowISO,
        };
      }
    } else {
      monthPlan.items.push({
        id: generateId('plan'),
        title,
        amount,
        currency,
        done: false,
        createdAt: nowISO,
        updatedAt: nowISO,
      });
    }

    ui.pendingDeletePlanId = null;
    saveState();
    resetPlanForm();
    renderAll();
  }

  function togglePlanItemDone(id) {
    const monthPlan = getMonthPlan(ui.planningMonth);
    const item = monthPlan.items.find((entry) => entry.id === id);
    if (!item) return;
    item.done = !item.done;
    item.updatedAt = new Date().toISOString();
    saveState();
    renderAll();
  }

  function deletePlanItem(id) {
    const monthPlan = ensureMonthPlan(ui.planningMonth);
    monthPlan.items = monthPlan.items.filter((item) => item.id !== id);
    if (monthPlan.items.length === 0 && monthPlan.expectedIncome <= 0) {
      delete state.plans[ui.planningMonth];
    }
    if (ui.editingPlanId === id) {
      resetPlanForm();
    }
    ui.pendingDeletePlanId = null;
    saveState();
    renderAll();
  }

  function updateExpectedIncome(rawVal, nextCurrency) {
    const parsed = Number(rawVal);
    const safeIncome = Number.isFinite(parsed) && parsed > 0 ? roundMoney(parsed) : 0;
    const currency = CURRENCIES.includes(nextCurrency)
      ? nextCurrency
      : els.planExpectedCurrency.value || state.settings.baseCurrency;

    const monthPlan = ensureMonthPlan(ui.planningMonth);
    monthPlan.expectedIncome = safeIncome;
    monthPlan.expectedCurrency = currency;

    if (monthPlan.items.length === 0 && monthPlan.expectedIncome <= 0) {
      delete state.plans[ui.planningMonth];
    }

    saveState();
    renderPlanningSummary();
    renderHeaderKpis();
  }

  function copyPreviousMonthPlan() {
    const prevMonth = shiftMonthISO(ui.planningMonth, -1);
    const prevPlan = getMonthPlan(prevMonth);
    if (prevPlan.items.length === 0) return;

    const nowISO = new Date().toISOString();
    const targetPlan = ensureMonthPlan(ui.planningMonth);
    for (const item of prevPlan.items) {
      targetPlan.items.push({
        id: generateId('plan'),
        title: item.title,
        amount: item.amount,
        currency: item.currency,
        done: false,
        createdAt: nowISO,
        updatedAt: nowISO,
      });
    }
    if (targetPlan.expectedIncome <= 0 && prevPlan.expectedIncome > 0) {
      targetPlan.expectedIncome = prevPlan.expectedIncome;
      targetPlan.expectedCurrency = prevPlan.expectedCurrency;
    }

    saveState();
    renderAll();
    showToast(`Перенесено из ${formatMonthRu(prevMonth).toLowerCase()}`);
  }

  // --- Actions: Export / Import JSON & Toast ---

  function showToast(message) {
    if (!els.toastBanner) return;
    if (ui.toastTimer) {
      clearTimeout(ui.toastTimer);
    }
    els.toastBanner.textContent = message;
    els.toastBanner.classList.remove('hidden');
    ui.toastTimer = setTimeout(() => {
      els.toastBanner.classList.add('hidden');
      ui.toastTimer = null;
    }, 3000);
  }

  function exportBackupJson() {
    const payload = {
      ...cloneStateForStorage(),
      exportedAt: new Date().toISOString(),
    };

    const jsonStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `my-finance-backup-${getTodayISO()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Резервная копия сохранена');
  }

  function isValidBackupObject(parsed) {
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return false;
    }
    const hasRecognizedKey =
      'incomes' in parsed ||
      'debts' in parsed ||
      'plans' in parsed ||
      'settings' in parsed;
    if (!hasRecognizedKey) return false;

    if ('incomes' in parsed && !Array.isArray(parsed.incomes)) return false;
    if ('debts' in parsed && !Array.isArray(parsed.debts)) return false;
    if (
      'plans' in parsed &&
      (!parsed.plans || typeof parsed.plans !== 'object' || Array.isArray(parsed.plans))
    ) {
      return false;
    }
    if (
      'settings' in parsed &&
      (!parsed.settings || typeof parsed.settings !== 'object' || Array.isArray(parsed.settings))
    ) {
      return false;
    }
    return true;
  }

  function resetTransientUiState() {
    ui.pendingDeleteId = null;
    ui.pendingDeleteDebtId = null;
    ui.pendingDeletePlanId = null;
    ui.payingDebtId = null;
    ui.expandedHistoryIds.clear();
    closeMobileRailMenu();
    resetIncomeForm();
    resetDebtForm();
    resetPlanForm();
  }

  async function handleImportFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!isValidBackupObject(parsed)) {
        showToast('Неверный формат JSON-файла');
        return;
      }

      applyStateObject(parsed);
      saveState();
      resetTransientUiState();
      renderAll();
      showToast('Данные восстановлены из JSON');
    } catch {
      showToast('Не удалось прочитать JSON-файл');
    }
  }

  // --- Auth, Cloud Sync & Mobile Menu ---

  function setAuthView(view) {
    ui.authView = view;
    if (els.authLoadingScreen) {
      const isLoading = view === 'loading';
      els.authLoadingScreen.classList.toggle('hidden', !isLoading);
      els.authLoadingScreen.classList.toggle('flex', isLoading);
    }
    if (els.authLoginScreen) {
      const isLogin = view === 'login';
      els.authLoginScreen.classList.toggle('hidden', !isLogin);
      els.authLoginScreen.classList.toggle('flex', isLogin);
    }
    if (els.appShell) {
      els.appShell.classList.toggle('hidden', view !== 'app');
    }
  }

  function setAuthError(message) {
    if (!els.authError) return;
    if (!message) {
      els.authError.textContent = '';
      els.authError.classList.add('hidden');
      return;
    }
    els.authError.textContent = message;
    els.authError.classList.remove('hidden');
  }

  function setAuthSubmitting(isSubmitting) {
    ui.authSubmitting = Boolean(isSubmitting);
    if (els.authSubmitBtn) {
      els.authSubmitBtn.disabled = ui.authSubmitting;
    }
    if (els.authSubmitText) {
      els.authSubmitText.textContent = ui.authSubmitting ? 'Вход…' : 'Войти';
    }
  }

  function translateAuthError(error) {
    const raw = String(error?.message || '').toLowerCase();
    if (raw.includes('invalid login credentials')) {
      return 'Неверный email или пароль';
    }
    if (raw.includes('email not confirmed')) {
      return 'Email не подтверждён';
    }
    if (raw.includes('too many requests') || raw.includes('rate limit')) {
      return 'Слишком много попыток входа. Попробуйте позже';
    }
    if (raw.includes('failed to fetch') || raw.includes('network')) {
      return 'Ошибка сети. Проверьте подключение к интернету';
    }
    return error?.message || 'Не удалось выполнить вход';
  }

  function closeMobileRailMenu() {
    ui.mobileMenuOpen = false;
    if (els.mobileRailMenu) {
      els.mobileRailMenu.classList.add('hidden');
      els.mobileRailMenu.classList.remove('flex');
    }
    if (els.mobileNavMoreBtn) {
      els.mobileNavMoreBtn.setAttribute('aria-expanded', 'false');
    }
  }

  function toggleMobileRailMenu() {
    if (!els.mobileRailMenu) return;
    const nextOpen = !ui.mobileMenuOpen;
    ui.mobileMenuOpen = nextOpen;
    els.mobileRailMenu.classList.toggle('hidden', !nextOpen);
    els.mobileRailMenu.classList.toggle('flex', nextOpen);
    if (els.mobileNavMoreBtn) {
      els.mobileNavMoreBtn.setAttribute('aria-expanded', String(nextOpen));
    }
  }

  function scheduleCloudSave() {
    if (!supabaseClient || !ui.currentUser) return;
    if (ui.cloudSaveTimer) {
      clearTimeout(ui.cloudSaveTimer);
    }
    ui.cloudSaveSeq += 1;
    ui.syncStatus = 'saving';
    renderSyncStatus();
    ui.cloudSaveTimer = setTimeout(() => {
      ui.cloudSaveTimer = null;
      flushCloudSave();
    }, CLOUD_SAVE_DEBOUNCE_MS);
  }

  async function flushCloudSave() {
    if (!supabaseClient || !ui.currentUser) return;
    if (ui.cloudSaveTimer) {
      clearTimeout(ui.cloudSaveTimer);
      ui.cloudSaveTimer = null;
    }

    const userId = ui.currentUser.id;
    const seq = ui.cloudSaveSeq;
    const payload = cloneStateForStorage();
    const nowIso = new Date().toISOString();

    ui.syncStatus = 'saving';
    renderSyncStatus();

    try {
      const { error } = await supabaseClient
        .from('finance_state')
        .upsert(
          {
            user_id: userId,
            data: payload,
            updated_at: nowIso,
          },
          { onConflict: 'user_id' }
        );

      if (!ui.currentUser || ui.currentUser.id !== userId) return;
      if (seq !== ui.cloudSaveSeq) return;

      if (error) {
        ui.syncStatus = 'error';
        ui.syncErrorText = error.message || 'Ошибка синхронизации с облаком';
        renderSyncStatus();
        return;
      }

      ui.syncStatus = 'saved';
      ui.lastSyncedAt = nowIso;
      ui.syncErrorText = '';
      try {
        localStorage.setItem(LAST_USER_KEY, userId);
      } catch {
        // Ignore storage quota issues
      }
      renderSyncStatus();
    } catch {
      if (!ui.currentUser || ui.currentUser.id !== userId) return;
      if (seq !== ui.cloudSaveSeq) return;
      ui.syncStatus = 'error';
      ui.syncErrorText = 'Ошибка сети при сохранении';
      renderSyncStatus();
    }
  }

  async function loadCloudStateForUser(user) {
    if (!supabaseClient || !user) return;
    ui.syncStatus = 'saving';
    ui.syncErrorText = '';
    renderSyncStatus();

    try {
      const { data: row, error } = await supabaseClient
        .from('finance_state')
        .select('data, updated_at')
        .eq('user_id', user.id)
        .maybeSingle();

      if (!ui.currentUser || ui.currentUser.id !== user.id) return;

      if (error) {
        ui.syncStatus = 'error';
        ui.syncErrorText = 'Не удалось загрузить облачные данные';
        renderSyncStatus();
        showToast('Ошибка загрузки из облака — показаны локальные данные');
        return;
      }

      if (row && hasCloudStateData(row.data)) {
        applyStateObject(row.data);
        persistLocalState();
        ui.syncStatus = 'saved';
        ui.lastSyncedAt = row.updated_at || new Date().toISOString();
      } else {
        let prevUserId = null;
        try {
          prevUserId = localStorage.getItem(LAST_USER_KEY);
        } catch {
          prevUserId = null;
        }
        if (prevUserId && prevUserId !== user.id) {
          applyStateObject(createDefaultState());
          persistLocalState();
        }
        ui.syncStatus = 'idle';
        ui.lastSyncedAt = null;
      }
    } catch {
      if (!ui.currentUser || ui.currentUser.id !== user.id) return;
      ui.syncStatus = 'error';
      ui.syncErrorText = 'Ошибка сети при загрузке из облака';
      renderSyncStatus();
      showToast('Нет сети — показаны локальные данные');
    }
  }

  async function handleAuthenticatedUser(user) {
    if (!user) return;
    if (ui.authenticatingUserId === user.id || ui.currentUser?.id === user.id) {
      return;
    }

    ui.authenticatingUserId = user.id;
    ui.currentUser = user;

    try {
      await loadCloudStateForUser(user);
      if (!ui.currentUser || ui.currentUser.id !== user.id) return;

      if (els.authPassword) {
        els.authPassword.value = '';
      }
      setAuthError('');
      resetTransientUiState();
      setAuthView('app');
      renderAll();
      fetchNbrbRates();
    } finally {
      if (ui.authenticatingUserId === user.id) {
        ui.authenticatingUserId = null;
      }
    }
  }

  async function handleLoginSubmit(e) {
    e.preventDefault();
    if (ui.authSubmitting) return;

    if (!supabaseClient) {
      setAuthError('Supabase SDK недоступен. Обновите страницу.');
      return;
    }

    const email = els.authEmail ? els.authEmail.value.trim() : '';
    const password = els.authPassword ? els.authPassword.value : '';

    if (!email || !password) {
      setAuthError('Введите email и пароль');
      return;
    }

    setAuthError('');
    setAuthSubmitting(true);

    try {
      const { data, error } = await supabaseClient.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        setAuthError(translateAuthError(error));
        return;
      }

      if (data?.user) {
        await handleAuthenticatedUser(data.user);
      } else {
        setAuthError('Не удалось получить данные сессии');
      }
    } catch {
      setAuthError('Ошибка сети. Проверьте подключение к интернету');
    } finally {
      setAuthSubmitting(false);
    }
  }

  function clearClientSessionData() {
    if (ui.cloudSaveTimer) {
      clearTimeout(ui.cloudSaveTimer);
      ui.cloudSaveTimer = null;
    }
    ui.cloudSaveSeq += 1;

    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LAST_USER_KEY);
    } catch {
      // Ignore storage access restrictions
    }

    ui.currentUser = null;
    ui.authenticatingUserId = null;
    ui.syncStatus = 'idle';
    ui.syncErrorText = '';
    ui.lastSyncedAt = null;
    ui.activeTab = 'incomes';
    ui.selectedMonth = getCurrentMonthISO();
    ui.planningMonth = getCurrentMonthISO();
    ui.closedDebtsExpanded = false;
    ui.payFormAmount = '';
    ui.payFormDate = getTodayISO();

    applyStateObject(createDefaultState());
    resetTransientUiState();
    renderAll();

    if (els.authEmail) {
      els.authEmail.value = '';
    }
    if (els.authPassword) {
      els.authPassword.value = '';
    }
    setAuthError('');
  }

  async function handleLogout() {
    closeCalendar();
    closeSourceSuggestions();
    for (const picker of currencyPickers) picker.close();
    hideActivityTooltip();
    closeMobileRailMenu();

    if (ui.cloudSaveTimer) {
      await flushCloudSave();
    }

    clearClientSessionData();

    if (supabaseClient) {
      try {
        await supabaseClient.auth.signOut();
      } catch {
        // Complete local sign-out transition even if network is unavailable
      }
    }

    setAuthView('login');
    refreshIcons();
  }

  async function bootstrapAuth() {
    setAuthView('loading');
    refreshIcons();

    if (!supabaseClient) {
      ui.authInitialized = true;
      setAuthView('login');
      setAuthError('Не удалось подключить Supabase SDK. Проверьте интернет-соединение.');
      refreshIcons();
      return;
    }

    supabaseClient.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        if (ui.currentUser || ui.authView !== 'login') {
          clearClientSessionData();
        }
        setAuthView('login');
        refreshIcons();
        return;
      }

      if (event === 'TOKEN_REFRESHED' && session?.user) {
        if (ui.currentUser?.id === session.user.id) {
          ui.currentUser = session.user;
        }
        return;
      }

      if (event === 'SIGNED_IN' && session?.user && ui.authInitialized) {
        if (ui.currentUser?.id !== session.user.id && ui.authenticatingUserId !== session.user.id) {
          handleAuthenticatedUser(session.user);
        }
      }
    });

    try {
      const { data, error } = await supabaseClient.auth.getSession();
      ui.authInitialized = true;

      if (error || !data?.session?.user) {
        setAuthView('login');
        refreshIcons();
        return;
      }

      await handleAuthenticatedUser(data.session.user);
    } catch {
      ui.authInitialized = true;
      setAuthView('login');
      setAuthError('Не удалось проверить сессию. Войдите вручную.');
      refreshIcons();
    }
  }

  // --- Event Listeners ---

  function handleDebtActionClick(e) {
    const btn = e.target.closest('[data-debt-action]');
    if (!btn) return;

    const { debtAction, id, paymentId, remaining } = btn.dataset;
    if (!debtAction) return;

    if (debtAction === 'edit' && id) {
      startEditDebt(id);
    } else if (debtAction === 'delete' && id) {
      ui.pendingDeleteDebtId = id;
      renderDebtsSection();
      refreshIcons();
    } else if (debtAction === 'cancel-delete') {
      ui.pendingDeleteDebtId = null;
      renderDebtsSection();
      refreshIcons();
    } else if (debtAction === 'confirm-delete' && id) {
      deleteDebt(id);
    } else if (debtAction === 'toggle-pay' && id) {
      openDebtPaymentRow(id);
    } else if (debtAction === 'cancel-pay') {
      ui.payingDebtId = null;
      ui.payFormAmount = '';
      closeCalendar();
      renderDebtsSection();
      refreshIcons();
    } else if (debtAction === 'fill-full' && id) {
      const remVal = roundMoney(remaining);
      ui.payFormAmount = String(remVal);
      const input = els.debtActiveList.querySelector(
        `input[data-role="debt-pay-amount"][data-id="${CSS.escape(id)}"]`
      );
      if (input) {
        input.value = ui.payFormAmount;
        input.focus();
      }
    } else if (debtAction === 'pick-pay-date') {
      openCalendar({
        anchorEl: btn,
        getValue: () => ui.payFormDate || getTodayISO(),
        allowClear: false,
        onSelect: (iso) => {
          ui.payFormDate = iso || getTodayISO();
          const disp = btn.querySelector('[data-role="debt-pay-date-display"]');
          if (disp) disp.textContent = formatDateRu(ui.payFormDate);
        },
      });
    } else if (debtAction === 'submit-pay' && id) {
      submitDebtPayment(id);
    } else if (debtAction === 'toggle-history' && id) {
      if (ui.expandedHistoryIds.has(id)) {
        ui.expandedHistoryIds.delete(id);
      } else {
        ui.expandedHistoryIds.add(id);
      }
      renderDebtsSection();
      refreshIcons();
    } else if (debtAction === 'delete-payment' && id && paymentId) {
      deleteDebtPayment(id, paymentId);
    }
  }

  function bindEvents() {
    // Auth login form
    if (els.authLoginForm) {
      els.authLoginForm.addEventListener('submit', handleLoginSubmit);
    }
    if (els.authEmail) {
      els.authEmail.addEventListener('input', () => setAuthError(''));
    }
    if (els.authPassword) {
      els.authPassword.addEventListener('input', () => setAuthError(''));
    }

    // Cloud sync retry on error click & flush before page goes hidden
    if (els.syncStatusBtn) {
      els.syncStatusBtn.addEventListener('click', () => {
        if (ui.syncStatus === 'error') {
          flushCloudSave();
        }
      });
    }

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && ui.cloudSaveTimer) {
        flushCloudSave();
      }
    });

    // Tab switching
    for (const btn of els.tabButtons) {
      btn.addEventListener('click', () => {
        const nextTab = btn.dataset.tab;
        closeMobileRailMenu();
        if (!nextTab || nextTab === ui.activeTab) return;
        ui.activeTab = nextTab;
        closeCalendar();
        closeSourceSuggestions();
        for (const picker of currencyPickers) picker.close();
        hideActivityTooltip();
        renderTabs();
        refreshIcons();
      });
    }

    // Base currency switcher & synced select
    for (const btn of els.baseCurrencyButtons) {
      btn.addEventListener('click', () => {
        setBaseCurrency(btn.dataset.baseCurrency);
      });
    }

    if (els.baseCurrencySelect) {
      els.baseCurrencySelect.addEventListener('change', (e) => {
        setBaseCurrency(e.target.value);
      });
    }

    // Manual NBRB rates refresh
    if (els.nbrbRefreshBtn) {
      els.nbrbRefreshBtn.addEventListener('click', () => {
        fetchNbrbRates();
      });
    }

    // Bind reusable currency pickers
    for (const picker of currencyPickers) {
      picker.bind();
    }

    // Shared Calendar Popover events
    if (els.incomeDateTrigger) {
      els.incomeDateTrigger.addEventListener('click', () => {
        openCalendar({
          anchorEl: els.incomeDateTrigger,
          getValue: () => (els.incomeDate && els.incomeDate.value) || getTodayISO(),
          allowClear: false,
          onSelect: (iso) => setIncomeDateValue(iso),
        });
      });
    }

    if (els.debtDeadlineTrigger) {
      els.debtDeadlineTrigger.addEventListener('click', () => {
        openCalendar({
          anchorEl: els.debtDeadlineTrigger,
          getValue: () => (els.debtDeadline && els.debtDeadline.value) || '',
          allowClear: true,
          onSelect: (iso) => setDebtDeadlineValue(iso),
        });
      });
    }

    if (els.debtDeadlineClear) {
      els.debtDeadlineClear.addEventListener('click', () => {
        setDebtDeadlineValue('');
        closeCalendar();
      });
    }

    if (els.dpPrevMonth) {
      els.dpPrevMonth.addEventListener('click', () => {
        ui.datePickerMonth = shiftMonthISO(ui.datePickerMonth, -1);
        renderDatePicker();
      });
    }

    if (els.dpNextMonth) {
      els.dpNextMonth.addEventListener('click', () => {
        ui.datePickerMonth = shiftMonthISO(ui.datePickerMonth, 1);
        renderDatePicker();
      });
    }

    if (els.dpTodayBtn) {
      els.dpTodayBtn.addEventListener('click', () => {
        if (ui.activeCalendar) {
          ui.activeCalendar.onSelect(getTodayISO());
        }
        closeCalendar();
      });
    }

    if (els.dpClearBtn) {
      els.dpClearBtn.addEventListener('click', () => {
        if (ui.activeCalendar) {
          ui.activeCalendar.onSelect('');
        }
        closeCalendar();
      });
    }

    if (els.dpDaysGrid) {
      els.dpDaysGrid.addEventListener('click', (e) => {
        const dayBtn = e.target.closest('button[data-dp-date]');
        if (!dayBtn || !ui.activeCalendar) return;
        ui.activeCalendar.onSelect(dayBtn.dataset.dpDate);
        closeCalendar();
      });
    }

    // Close popovers & mobile rail menu on outside click & Escape
    document.addEventListener('click', (e) => {
      if (ui.activeCalendar && els.datePickerPopover) {
        const clickedInsidePopover = els.datePickerPopover.contains(e.target);
        const clickedAnchor =
          ui.activeCalendar.anchorEl && ui.activeCalendar.anchorEl.contains(e.target);
        if (!clickedInsidePopover && !clickedAnchor) {
          closeCalendar();
        }
      }

      for (const picker of currencyPickers) {
        if (picker.isOpen() && picker.wrapperEl && !picker.wrapperEl.contains(e.target)) {
          picker.close();
        }
      }

      if (ui.mobileMenuOpen) {
        const clickedInsideMenu = els.mobileRailMenu && els.mobileRailMenu.contains(e.target);
        const clickedMoreBtn =
          els.mobileNavMoreBtn && els.mobileNavMoreBtn.contains(e.target);
        if (!clickedInsideMenu && !clickedMoreBtn) {
          closeMobileRailMenu();
        }
      }

      if (ui.sourceSuggestionsOpen) {
        const clickedInsideSource =
          els.incomeSourceWrapper && els.incomeSourceWrapper.contains(e.target);
        if (!clickedInsideSource) {
          closeSourceSuggestions();
        }
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (ui.activeCalendar) {
        const anchor = ui.activeCalendar.anchorEl;
        closeCalendar();
        if (anchor) anchor.focus();
      }
      for (const picker of currencyPickers) {
        if (picker.isOpen()) {
          picker.close();
          if (picker.triggerEl) picker.triggerEl.focus();
        }
      }
      if (ui.sourceSuggestionsOpen) {
        closeSourceSuggestions();
        if (els.incomeSource) els.incomeSource.focus();
      }
      if (ui.mobileMenuOpen) {
        closeMobileRailMenu();
        if (els.mobileNavMoreBtn) els.mobileNavMoreBtn.focus();
      }
    });

    // Source / Client smart autocomplete
    if (els.incomeSource) {
      els.incomeSource.addEventListener('focus', () => {
        openSourceSuggestions({ resetShowAll: true });
      });
      els.incomeSource.addEventListener('click', () => {
        if (!ui.sourceSuggestionsOpen) {
          openSourceSuggestions({ resetShowAll: true });
        }
      });
      els.incomeSource.addEventListener('input', () => {
        openSourceSuggestions();
      });
    }

    if (els.incomeSourceOptions) {
      els.incomeSourceOptions.addEventListener('click', (e) => {
        const optionBtn = e.target.closest('button[data-source-option]');
        if (!optionBtn || !els.incomeSource) return;
        els.incomeSource.value = optionBtn.dataset.sourceOption || '';
        closeSourceSuggestions();
      });
    }

    if (els.incomeSourceShowAll) {
      els.incomeSourceShowAll.addEventListener('click', () => {
        ui.sourceSuggestionsShowAll = true;
        renderSourceSuggestions();
      });
    }

    // Income form submit & cancel edit
    if (els.incomeForm) {
      els.incomeForm.addEventListener('submit', handleIncomeFormSubmit);
    }
    if (els.incomeCancelEdit) {
      els.incomeCancelEdit.addEventListener('click', () => {
        resetIncomeForm();
        renderAll();
      });
    }

    // Month Switcher in Income List
    if (els.monthPrevBtn) {
      els.monthPrevBtn.addEventListener('click', () => {
        const base = ui.selectedMonth || getCurrentMonthISO();
        ui.selectedMonth = shiftMonthISO(base, -1);
        ui.pendingDeleteId = null;
        renderAll();
      });
    }

    if (els.monthNextBtn) {
      els.monthNextBtn.addEventListener('click', () => {
        const base = ui.selectedMonth || getCurrentMonthISO();
        ui.selectedMonth = shiftMonthISO(base, 1);
        ui.pendingDeleteId = null;
        renderAll();
      });
    }

    if (els.allMonthsBtn) {
      els.allMonthsBtn.addEventListener('click', () => {
        ui.selectedMonth = ui.selectedMonth ? '' : getCurrentMonthISO();
        ui.pendingDeleteId = null;
        renderAll();
      });
    }

    // Activity bars hover/focus tooltip
    if (els.activityStrip) {
      els.activityStrip.addEventListener('mouseover', (e) => {
        const bar = e.target.closest('[data-has-income="true"]');
        if (bar) showActivityTooltip(bar);
      });
      els.activityStrip.addEventListener('mouseout', (e) => {
        const bar = e.target.closest('[data-has-income="true"]');
        if (bar) hideActivityTooltip();
      });
      els.activityStrip.addEventListener('focusin', (e) => {
        const bar = e.target.closest('[data-has-income="true"]');
        if (bar) showActivityTooltip(bar);
      });
      els.activityStrip.addEventListener('focusout', (e) => {
        const bar = e.target.closest('[data-has-income="true"]');
        if (bar) hideActivityTooltip();
      });
    }

    window.addEventListener(
      'scroll',
      () => {
        hideActivityTooltip();
        if (ui.activeCalendar && ui.activeCalendar.anchorEl) {
          positionCalendarPopover(ui.activeCalendar.anchorEl);
        }
      },
      { passive: true }
    );

    window.addEventListener(
      'resize',
      () => {
        if (ui.activeCalendar && ui.activeCalendar.anchorEl) {
          positionCalendarPopover(ui.activeCalendar.anchorEl);
        }
        if (window.innerWidth >= 1024 && ui.mobileMenuOpen) {
          closeMobileRailMenu();
        }
      },
      { passive: true }
    );

    // Delegated Income List actions
    if (els.incomeList) {
      els.incomeList.addEventListener('click', (e) => {
        const actionBtn = e.target.closest('button[data-action]');
        if (!actionBtn) return;

        const { action, id } = actionBtn.dataset;
        if (!id) return;

        if (action === 'edit') {
          startEditIncome(id);
        } else if (action === 'delete') {
          ui.pendingDeleteId = id;
          renderIncomeList();
          refreshIcons();
        } else if (action === 'cancel-delete') {
          ui.pendingDeleteId = null;
          renderIncomeList();
          refreshIcons();
        } else if (action === 'confirm-delete') {
          deleteIncome(id);
        }
      });
    }

    // Debt form submit & cancel edit
    if (els.debtForm) {
      els.debtForm.addEventListener('submit', handleDebtFormSubmit);
    }
    if (els.debtCancelEdit) {
      els.debtCancelEdit.addEventListener('click', () => {
        resetDebtForm();
        renderAll();
      });
    }

    // Closed debts toggle
    if (els.debtClosedToggle) {
      els.debtClosedToggle.addEventListener('click', () => {
        ui.closedDebtsExpanded = !ui.closedDebtsExpanded;
        renderDebtsSection();
        refreshIcons();
      });
    }

    // Delegated Debt Lists actions (active + closed)
    if (els.debtActiveList) {
      els.debtActiveList.addEventListener('click', handleDebtActionClick);

      // Sync inline payment input state & support Enter key
      els.debtActiveList.addEventListener('input', (e) => {
        const input = e.target.closest('input[data-role="debt-pay-amount"]');
        if (input) {
          ui.payFormAmount = input.value;
        }
      });

      els.debtActiveList.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        const input = e.target.closest('input[data-role="debt-pay-amount"]');
        if (!input) return;
        e.preventDefault();
        submitDebtPayment(input.dataset.id);
      });
    }

    if (els.debtClosedList) {
      els.debtClosedList.addEventListener('click', handleDebtActionClick);
    }

    // Planning form, expected income & month switcher
    if (els.planForm) {
      els.planForm.addEventListener('submit', handlePlanFormSubmit);
    }
    if (els.planCancelEdit) {
      els.planCancelEdit.addEventListener('click', () => {
        resetPlanForm();
        renderAll();
      });
    }

    if (els.planExpectedIncome) {
      els.planExpectedIncome.addEventListener('input', (e) => {
        const cur = els.planExpectedCurrency
          ? els.planExpectedCurrency.value
          : state.settings.baseCurrency;
        updateExpectedIncome(e.target.value, cur);
      });
    }

    if (els.planMonthPrev) {
      els.planMonthPrev.addEventListener('click', () => {
        ui.planningMonth = shiftMonthISO(ui.planningMonth, -1);
        ui.pendingDeletePlanId = null;
        if (ui.editingPlanId) resetPlanForm();
        renderAll();
      });
    }

    if (els.planMonthNext) {
      els.planMonthNext.addEventListener('click', () => {
        ui.planningMonth = shiftMonthISO(ui.planningMonth, 1);
        ui.pendingDeletePlanId = null;
        if (ui.editingPlanId) resetPlanForm();
        renderAll();
      });
    }

    if (els.planCopyPrevBtn) {
      els.planCopyPrevBtn.addEventListener('click', copyPreviousMonthPlan);
    }

    if (els.planList) {
      els.planList.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-plan-action]');
        if (!btn) return;
        const { planAction, id } = btn.dataset;
        if (!planAction || !id) return;

        if (planAction === 'toggle-done') {
          togglePlanItemDone(id);
        } else if (planAction === 'edit') {
          startEditPlanItem(id);
        } else if (planAction === 'delete') {
          ui.pendingDeletePlanId = id;
          renderPlanningSection();
          refreshIcons();
        } else if (planAction === 'cancel-delete') {
          ui.pendingDeletePlanId = null;
          renderPlanningSection();
          refreshIcons();
        } else if (planAction === 'confirm-delete') {
          deletePlanItem(id);
        }
      });
    }

    // Export, Import JSON, Logout & Mobile Bottom Menu
    if (els.exportJsonBtn) {
      els.exportJsonBtn.addEventListener('click', exportBackupJson);
    }

    if (els.importJsonBtn && els.importJsonInput) {
      els.importJsonBtn.addEventListener('click', () => {
        els.importJsonInput.click();
      });
    }

    if (els.importJsonInput) {
      els.importJsonInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (file) {
          handleImportFile(file);
        }
      });
    }

    if (els.logoutBtn) {
      els.logoutBtn.addEventListener('click', handleLogout);
    }

    if (els.mobileNavMoreBtn) {
      els.mobileNavMoreBtn.addEventListener('click', toggleMobileRailMenu);
    }

    if (els.mobileExportBtn) {
      els.mobileExportBtn.addEventListener('click', () => {
        closeMobileRailMenu();
        exportBackupJson();
      });
    }

    if (els.mobileImportBtn && els.importJsonInput) {
      els.mobileImportBtn.addEventListener('click', () => {
        closeMobileRailMenu();
        els.importJsonInput.click();
      });
    }

    if (els.mobileLogoutBtn) {
      els.mobileLogoutBtn.addEventListener('click', handleLogout);
    }

    // Statistics period & progress switchers + bar hover tooltip
    for (const btn of els.statsPeriodButtons) {
      btn.addEventListener('click', () => {
        const period = btn.dataset.statsPeriod;
        if (!period || period === ui.statsPeriod) return;
        ui.statsPeriod = period;
        renderStatsSection();
        refreshIcons();
      });
    }

    for (const btn of els.statsProgressButtons) {
      btn.addEventListener('click', () => {
        const source = btn.dataset.statsProgress;
        if (!source || source === ui.statsProgressSource) return;
        ui.statsProgressSource = source;
        renderStatsSwitchers();
        renderStatsProgressGauge();
      });
    }

    if (els.statsMonthlyChart) {
      els.statsMonthlyChart.addEventListener('mouseover', (e) => {
        const bar = e.target.closest('[data-stats-bar="true"]');
        if (bar) showStatsBarTooltip(bar);
      });
      els.statsMonthlyChart.addEventListener('mouseout', (e) => {
        const bar = e.target.closest('[data-stats-bar="true"]');
        if (bar) hideActivityTooltip();
      });
      els.statsMonthlyChart.addEventListener('focusin', (e) => {
        const bar = e.target.closest('[data-stats-bar="true"]');
        if (bar) showStatsBarTooltip(bar);
      });
      els.statsMonthlyChart.addEventListener('focusout', (e) => {
        const bar = e.target.closest('[data-stats-bar="true"]');
        if (bar) hideActivityTooltip();
      });
    }
  }

  // --- Init ---

  function init() {
    refreshIcons();
    bindEvents();
    bootstrapAuth();
  }

  init();
})();
