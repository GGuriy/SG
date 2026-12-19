(function () {
  'use strict';

  const STORAGE_CACHE_KEY = 'shoot_schedule_cache_v1';
  const STORAGE_API_KEY = 'shoot_schedule_api_url';
  const STORAGE_SHEET_KEY = 'shoot_schedule_sheet_url';
  const STORAGE_THEME_KEY = 'shoot_schedule_theme';
  const STORAGE_TOKEN_KEY = 'shoot_schedule_token_v1';
  const STORAGE_USER_KEY = 'shoot_schedule_user_v1';
  const STORAGE_NOTIFY_ENABLED_KEY = 'sg_notify_enabled_v1';
  const STORAGE_NOTIFIED_KEY = 'sg_notified_v1';
  const STATUS_OPTIONS = ['В процессе', 'Выполнена', 'Перенесена', 'Отменена'];
  const REMOTE_AREAS = new Set(['Талнах', 'Кайеркан', 'Оганер', 'Дудинка']);

  const state = {
    tab: 'day',
    monthMode: 'grid',
    peopleRole: 'all',
    peoplePeriod: 'day',
    selectedDateIso: todayIso(0),
    selectedMonth: new Date().getMonth(),
    selectedYear: new Date().getFullYear(),
    search: '',
    personFilter: '',
    areaFilter: '',
    shoots: [],
    availability: [],
    staff: { operators: [], correspondents: [], producers: [], all: [] },
    presets: { addresses: [], contacts: [] },
    dataVersion: '',
    user: null,
    syncing: false,
    syncSeq: 0,
    lastSyncTime: '',
    editingShootOrig: null,
    editingAvailOrig: null,
    saving: false
  };

  const el = {};
  let staffLoginAuto = true;

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    cacheDom();
    applyTheme(localStorage.getItem(STORAGE_THEME_KEY) || 'dark');
    bindEvents();
    syncNotifyButtonUi();
    updateSheetLink();
    loadInitialData();
    bindGlobalUx();
    registerPwa();
    setInterval(checkUpcomingNotifications, 30000);
  }

  function registerPwa() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    window.addEventListener('online', () => {
      if (getToken()) fetchRemoteData(false);
    });
    window.addEventListener('offline', () => {
      setSyncStatus('demo', 'Офлайн (кэш)');
    });
  }

  function bindGlobalUx() {
    // Esc closes open status menus first, then top-most open modal
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.status-menu')) {
        closeStatusMenus();
        return;
      }
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach(m => closeModal(m.id));
    });

    document.addEventListener('click', e => {
      if (!e.target.closest('.status-wrap')) closeStatusMenus();
    });

    // Whole date pill opens the native picker (desktop browsers only open it via the tiny icon otherwise)
    el.dayPicker.addEventListener('click', () => {
      try { if (el.dayPicker.showPicker) el.dayPicker.showPicker(); } catch (_) {}
    });

    // Auto-refresh so colleagues' edits show up without pressing ↻
    let lastSync = Date.now();
    const maybeRefresh = () => {
      if (document.hidden || !getToken() || state.saving) return;
      if (document.querySelector('.modal-backdrop:not(.hidden)')) return;
      if (Date.now() - lastSync < 30000) return;
      lastSync = Date.now();
      fetchRemoteData(false);
    };
    document.addEventListener('visibilitychange', maybeRefresh);
    window.addEventListener('focus', maybeRefresh);
    setInterval(maybeRefresh, 60000);
  }

  function cacheDom() {
    const ids = [
      'authScreen', 'appShell', 'loginForm', 'loginInput', 'passwordInput', 'loginError', 'btnLoginSubmit',
      'authNoApi', 'btnAuthSettings', 'btnAuthTheme',
      'userBadge', 'syncBadge', 'sheetLink', 'btnAddAvail', 'btnAddShoot', 'btnNotify', 'btnTheme', 'btnLogout', 'btnSettings',
      'btnMyShoots', 'searchInput', 'personFilter', 'areaFilter', 'btnRefresh',
      'btnPrevDay', 'btnToday', 'btnTomorrow', 'btnNextDay', 'dayPicker', 'dayHumanLabel', 'dayStats',
      'btnCopyDay', 'btnPrintDay',
      'btnAddAvailDay', 'dayAvailList', 'dayShootsList',
      'btnPrevMonth', 'btnThisMonth', 'btnNextMonth', 'monthLabel', 'btnMonthGrid', 'btnMonthList',
      'monthGridWrap', 'monthDayPreview', 'monthListWrap',
      'mobileBottomNav', 'btnMobileAddShoot',
      'peopleRolePills', 'peoplePeriodSwitch', 'btnAddStaff', 'peopleList',
      'shootModal', 'shootModalTitle', 'shootForm', 'fShootId', 'fDate', 'fTime', 'fTitle', 'fAddress',
      'addressPresets', 'contactPresets',
      'fStatus', 'fArea', 'conflictBox', 'fOperatorsChips', 'fCorrespondentsChips', 'fProducersChips',
      'fContact', 'fNotes', 'notesPresets', 'btnSaveShoot', 'btnDeleteShoot', 'btnDuplicateShoot', 'btnMoveTomorrow',
      'staffModal', 'staffForm', 'fStaffName', 'fStaffRolesChips', 'fStaffCreateAccess', 'staffAccessFields',
      'fStaffLogin', 'fStaffPassword', 'fStaffIsAdmin', 'btnSaveStaff',
      'availModal', 'availForm', 'fAvailId', 'fAvailDate', 'fAvailPerson', 'fAvailRole', 'fAvailComment',
      'availPresets', 'btnDeleteAvail',
      'settingsModal', 'settingsForm', 'fApiUrl', 'fSheetUrl', 'btnClearLocalApi', 'toast'
    ];
    ids.forEach(id => { el[id] = document.getElementById(id); });
  }

  function bindEvents() {
    // Tabs (desktop + mobile bottom nav)
    document.querySelectorAll('.tab, .mb-nav-btn').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    el.btnMobileAddShoot.addEventListener('click', () => openShootModal());

    // Auth
    el.loginForm.addEventListener('submit', handleLogin);
    el.btnLogout.addEventListener('click', handleLogout);
    el.btnAuthSettings.addEventListener('click', openSettingsModal);
    el.btnAuthTheme.addEventListener('click', toggleTheme);

    // Global filters
    el.btnMyShoots.addEventListener('click', () => {
      if (!state.user || !state.user.name) return;
      const isMine = state.personFilter === state.user.name;
      state.personFilter = isMine ? '' : state.user.name;
      el.personFilter.value = state.personFilter;
      el.btnMyShoots.classList.toggle('active', !isMine);
      renderActiveView();
    });
    el.searchInput.addEventListener('input', e => {
      state.search = e.target.value.trim().toLowerCase();
      renderActiveView();
    });
    el.personFilter.addEventListener('change', e => {
      state.personFilter = e.target.value;
      el.btnMyShoots.classList.toggle('active', Boolean(state.user && state.personFilter === state.user.name));
      renderActiveView();
    });
    el.areaFilter.addEventListener('change', e => {
      state.areaFilter = e.target.value;
      renderActiveView();
    });
    el.btnRefresh.addEventListener('click', () => fetchRemoteData(true));

    // Day controls
    el.btnPrevDay.addEventListener('click', () => shiftDay(-1));
    el.btnNextDay.addEventListener('click', () => shiftDay(1));
    el.btnToday.addEventListener('click', () => setDay(todayIso(0)));
    el.btnTomorrow.addEventListener('click', () => setDay(todayIso(1)));
    el.dayPicker.addEventListener('change', e => {
      if (e.target.value) setDay(e.target.value);
    });
    el.btnCopyDay.addEventListener('click', copyDaySchedule);
    el.btnPrintDay.addEventListener('click', () => window.print());

    // Month controls
    el.btnPrevMonth.addEventListener('click', () => shiftMonth(-1));
    el.btnNextMonth.addEventListener('click', () => shiftMonth(1));
    el.btnThisMonth.addEventListener('click', () => {
      const now = new Date();
      state.selectedMonth = now.getMonth();
      state.selectedYear = now.getFullYear();
      syncSelectedDateToMonth();
      renderMonth();
    });
    el.btnMonthGrid.addEventListener('click', () => {
      state.monthMode = 'grid';
      el.btnMonthGrid.classList.add('active');
      el.btnMonthList.classList.remove('active');
      renderMonth();
    });
    el.btnMonthList.addEventListener('click', () => {
      state.monthMode = 'list';
      el.btnMonthList.classList.add('active');
      el.btnMonthGrid.classList.remove('active');
      renderMonth();
    });

    // People controls
    el.peopleRolePills.addEventListener('click', e => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      state.peopleRole = btn.dataset.role;
      el.peopleRolePills.querySelectorAll('.pill').forEach(p => p.classList.toggle('active', p === btn));
      renderPeople();
    });
    el.peoplePeriodSwitch.addEventListener('click', e => {
      const btn = e.target.closest('button');
      if (!btn) return;
      state.peoplePeriod = btn.dataset.period;
      el.peoplePeriodSwitch.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
      renderPeople();
    });

    // Add buttons
    el.btnAddShoot.addEventListener('click', () => openShootModal());
    if (el.btnAddAvail) el.btnAddAvail.addEventListener('click', () => openAvailModal());
    el.btnAddAvailDay.addEventListener('click', () => openAvailModal(null, state.selectedDateIso));
    if (el.btnAddStaff) el.btnAddStaff.addEventListener('click', openStaffModal);

    // Notifications, Theme & Settings
    if (el.btnNotify) el.btnNotify.addEventListener('click', toggleNotifications);
    el.btnTheme.addEventListener('click', toggleTheme);
    el.btnSettings.addEventListener('click', openSettingsModal);
    el.settingsForm.addEventListener('submit', saveSettings);
    el.btnClearLocalApi.addEventListener('click', () => {
      localStorage.removeItem(STORAGE_API_KEY);
      localStorage.removeItem(STORAGE_SHEET_KEY);
      closeModal('settingsModal');
      updateSheetLink();
      loadInitialData();
      showToast('Локальные настройки сброшены');
    });

    // Modals close
    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
      backdrop.addEventListener('click', e => {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });

    // Forms
    el.btnSaveShoot.addEventListener('click', handleSaveShoot);
    el.btnDeleteShoot.addEventListener('click', handleDeleteShoot);
    el.btnDuplicateShoot.addEventListener('click', duplicateCurrentShoot);
    el.btnMoveTomorrow.addEventListener('click', moveCurrentShootNextDay);
    if (el.notesPresets) {
      el.notesPresets.addEventListener('click', e => {
        const pill = e.target.closest('.pill');
        if (!pill) return;
        toggleNotesTag(pill.dataset.tag);
      });
    }
    el.fNotes.addEventListener('input', syncNotesPresetsUi);
    el.fDate.addEventListener('change', refreshModalCrewState);
    el.fTime.addEventListener('input', refreshModalCrewState);

    el.availForm.addEventListener('submit', handleSaveAvail);
    el.btnDeleteAvail.addEventListener('click', handleDeleteAvail);
    el.availPresets.addEventListener('click', e => {
      const pill = e.target.closest('.pill');
      if (!pill) return;
      el.fAvailComment.value = pill.dataset.text;
    });
    el.fAvailPerson.addEventListener('change', () => {
      const name = el.fAvailPerson.value;
      if (state.staff.operators.includes(name)) el.fAvailRole.value = 'Оператор';
      else if (state.staff.correspondents.includes(name)) el.fAvailRole.value = 'Корреспондент';
      else if (state.staff.producers.includes(name)) el.fAvailRole.value = 'Продюсер';
      else setSelectValueSafely(el.fAvailRole, guessRole(name), 'Оператор');
    });

    if (el.fStaffRolesChips) {
      el.fStaffRolesChips.querySelectorAll('.chip-opt').forEach(btn => {
        btn.addEventListener('click', () => {
          btn.classList.toggle('selected');
        });
      });
    }
    if (el.fStaffCreateAccess) {
      el.fStaffCreateAccess.addEventListener('change', () => {
        const on = el.fStaffCreateAccess.checked;
        if (el.staffAccessFields) el.staffAccessFields.classList.toggle('hidden', !on);
        if (on && staffLoginAuto && el.fStaffName && el.fStaffLogin) {
          el.fStaffLogin.value = translitLogin(el.fStaffName.value);
        }
      });
    }
    if (el.fStaffName) {
      el.fStaffName.addEventListener('input', () => {
        if (staffLoginAuto && el.fStaffLogin) {
          el.fStaffLogin.value = translitLogin(el.fStaffName.value);
        }
      });
    }
    if (el.fStaffLogin) {
      el.fStaffLogin.addEventListener('input', () => {
        staffLoginAuto = false;
      });
    }
    if (el.btnSaveStaff) {
      el.btnSaveStaff.addEventListener('click', handleSaveStaff);
    }
  }

  // ============================================================================
  // DATA LOADING & API
  // ============================================================================

  function validateUrl(raw, allowLocalhost) {
    const s = String(raw || '').trim();
    if (!s) return '';
    try {
      const u = new URL(s);
      if (u.protocol === 'https:') return u.href;
      if (allowLocalhost && u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) {
        return u.href;
      }
      return '';
    } catch (_) {
      return '';
    }
  }

  function getApiUrl() {
    return validateUrl(localStorage.getItem(STORAGE_API_KEY) || (window.APP_CONFIG && window.APP_CONFIG.API_URL) || '', true);
  }

  function getSheetUrl() {
    return validateUrl(localStorage.getItem(STORAGE_SHEET_KEY) || (window.APP_CONFIG && window.APP_CONFIG.SPREADSHEET_URL) || '', false);
  }

  function updateSheetLink() {
    const url = getSheetUrl();
    if (url) {
      el.sheetLink.href = url;
      el.sheetLink.classList.remove('hidden');
    } else {
      el.sheetLink.href = '#';
      el.sheetLink.classList.add('hidden');
    }
  }

  function getToken() {
    return (localStorage.getItem(STORAGE_TOKEN_KEY) || '').trim();
  }

  function showAuthScreen(errorMsg) {
    el.appShell.classList.add('hidden');
    el.mobileBottomNav.classList.add('hidden');
    el.authScreen.classList.remove('hidden');
    el.authNoApi.classList.toggle('hidden', Boolean(getApiUrl()));
    if (errorMsg) {
      el.loginError.textContent = errorMsg;
      el.loginError.classList.remove('hidden');
    } else {
      el.loginError.classList.add('hidden');
    }
  }

  function syncAdminUi() {
    const isAdmin = Boolean(state.user && state.user.isAdmin === true);
    if (el.btnAddStaff) el.btnAddStaff.classList.toggle('hidden', !isAdmin);
  }

  function showAppShell() {
    el.authScreen.classList.add('hidden');
    el.appShell.classList.remove('hidden');
    el.mobileBottomNav.classList.remove('hidden');
    if (state.user && state.user.name) {
      el.userBadge.textContent = state.user.name;
      el.userBadge.classList.remove('hidden');
    } else {
      el.userBadge.classList.add('hidden');
    }
    syncAdminUi();
    syncNotifyButtonUi();
  }

  function clearAuthAndShowLogin(message) {
    closeStatusMenus();
    document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach(m => closeModal(m.id));
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    localStorage.removeItem(STORAGE_USER_KEY);
    localStorage.removeItem(STORAGE_CACHE_KEY);
    localStorage.removeItem(STORAGE_NOTIFIED_KEY);
    state.user = null;
    syncAdminUi();
    resetStaffModalFields();
    syncNotifyButtonUi();
    state.shoots = [];
    state.availability = [];
    state.staff = { operators: [], correspondents: [], producers: [], all: [] };
    state.presets = { addresses: [], contacts: [] };
    state.dataVersion = '';
    state.search = '';
    state.personFilter = '';
    state.areaFilter = '';
    state.lastSyncTime = '';
    state.editingShootOrig = null;
    state.editingAvailOrig = null;
    state.syncSeq++;
    state.syncing = false;

    if (el.searchInput) el.searchInput.value = '';
    if (el.personFilter) {
      el.personFilter.innerHTML = '<option value="">Сотрудник: все</option>';
      el.personFilter.value = '';
    }
    if (el.areaFilter) el.areaFilter.value = '';
    if (el.btnMyShoots) el.btnMyShoots.classList.remove('active');
    if (el.userBadge) {
      el.userBadge.textContent = '';
      el.userBadge.classList.add('hidden');
    }
    if (el.addressPresets) el.addressPresets.innerHTML = '';
    if (el.contactPresets) el.contactPresets.innerHTML = '';
    if (el.fOperatorsChips) el.fOperatorsChips.innerHTML = '';
    if (el.fCorrespondentsChips) el.fCorrespondentsChips.innerHTML = '';
    if (el.fProducersChips) el.fProducersChips.innerHTML = '';
    if (el.fShootId) el.fShootId.value = '';
    if (el.fDate) el.fDate.value = '';
    if (el.fTime) el.fTime.value = '';
    if (el.fTitle) el.fTitle.value = '';
    if (el.fAddress) el.fAddress.value = '';
    if (el.fStatus) setSelectValueSafely(el.fStatus, 'В процессе', 'В процессе');
    if (el.fArea) setSelectValueSafely(el.fArea, 'Норильск', 'Норильск');
    if (el.fContact) el.fContact.value = '';
    if (el.fNotes) el.fNotes.value = '';
    syncNotesPresetsUi();
    if (el.fAvailId) el.fAvailId.value = '';
    if (el.fAvailDate) el.fAvailDate.value = '';
    if (el.fAvailPerson) el.fAvailPerson.innerHTML = '';
    if (el.fAvailRole) setSelectValueSafely(el.fAvailRole, 'Оператор', 'Оператор');
    if (el.fAvailComment) el.fAvailComment.value = '';
    if (el.conflictBox) {
      el.conflictBox.innerHTML = '';
      el.conflictBox.classList.add('hidden');
    }
    if (el.dayAvailList) el.dayAvailList.innerHTML = '';
    if (el.dayShootsList) el.dayShootsList.innerHTML = '';
    if (el.dayStats) el.dayStats.textContent = '';
    if (el.monthGridWrap) el.monthGridWrap.innerHTML = '';
    if (el.monthDayPreview) el.monthDayPreview.innerHTML = '';
    if (el.monthListWrap) el.monthListWrap.innerHTML = '';
    if (el.monthLabel) el.monthLabel.textContent = '';
    if (el.peopleList) el.peopleList.innerHTML = '';

    showAuthScreen(message || '');
  }

  async function handleLogin(e) {
    e.preventDefault();
    const apiUrl = getApiUrl();
    if (!apiUrl) {
      showAuthScreen('Сначала подключите URL таблицы (кнопка ⚙ ниже).');
      return;
    }

    const login = el.loginInput.value.trim();
    const password = el.passwordInput.value;
    if (!login || !password) return;

    el.loginError.classList.add('hidden');
    el.btnLoginSubmit.disabled = true;
    el.btnLoginSubmit.textContent = 'Вход...';

    try {
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'login', login, password })
      });
      const data = await res.json();
      if (!data.ok || !data.token) {
        throw new Error(data.error || 'Неверный логин или пароль');
      }

      localStorage.setItem(STORAGE_TOKEN_KEY, data.token);
      if (data.user) {
        state.user = data.user;
        localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(data.user));
      }
      el.passwordInput.value = '';
      state.lastSyncTime = formatNowTime();
      applySnapshot(data);
      saveCache(data);
      showAppShell();
      el.dayPicker.value = state.selectedDateIso;
      renderAll();
      checkUpcomingNotifications();
      setSyncStatus('online', 'Синхронизировано');
    } catch (err) {
      showAuthScreen(err.message || 'Ошибка входа');
    } finally {
      el.btnLoginSubmit.disabled = false;
      el.btnLoginSubmit.textContent = 'Войти';
    }
  }

  async function handleLogout() {
    const apiUrl = getApiUrl();
    const token = getToken();
    clearAuthAndShowLogin('');
    if (apiUrl && token) {
      try {
        await fetch(apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'logout', token })
        });
      } catch (_) {}
    }
  }

  function loadInitialData() {
    const apiUrl = getApiUrl();
    const token = getToken();

    if (!apiUrl || !token) {
      showAuthScreen('');
      return;
    }

    try {
      const savedUser = localStorage.getItem(STORAGE_USER_KEY);
      if (savedUser) state.user = JSON.parse(savedUser);
    } catch (_) {}

    showAppShell();

    // Instant render from localStorage cache ONLY when authenticated
    try {
      const cached = localStorage.getItem(STORAGE_CACHE_KEY);
      if (cached) applySnapshot(JSON.parse(cached));
    } catch (_) {}

    el.dayPicker.value = state.selectedDateIso;
    renderAll();
    checkUpcomingNotifications();
    fetchRemoteData(false);
  }

  async function fetchRemoteData(showNotification) {
    const apiUrl = getApiUrl();
    const token = getToken();
    if (!apiUrl || !token) {
      clearAuthAndShowLogin('');
      return;
    }
    if (state.syncing && !showNotification) return;

    const reqId = ++state.syncSeq;
    state.syncing = true;
    setSyncStatus('syncing', 'Обновление...');
    try {
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'getSnapshot', token, clientVersion: state.dataVersion || '' })
      });
      const data = await res.json();
      if (reqId !== state.syncSeq) return;
      if (data.unauthorized) {
        clearAuthAndShowLogin(data.error || 'Сессия истекла, войдите снова');
        return;
      }
      if (!data.ok) throw new Error(data.error || 'Ошибка API');
      state.lastSyncTime = formatNowTime();
      if (data.user) {
        state.user = data.user;
        localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(data.user));
        showAppShell();
      }
      if (data.notModified) {
        setSyncStatus('online', 'Синхронизировано');
        checkUpcomingNotifications();
        if (showNotification) showToast('У вас актуальные данные');
        return;
      }
      applySnapshot(data);
      saveCache(data);
      renderAll();
      checkUpcomingNotifications();
      setSyncStatus('online', 'Синхронизировано');
      if (showNotification) showToast('Данные обновлены');
    } catch (err) {
      if (reqId !== state.syncSeq) return;
      console.error(err);
      if (!navigator.onLine) {
        setSyncStatus('demo', 'Офлайн (кэш)');
      } else {
        setSyncStatus('error', 'Ошибка связи');
      }
      if (showNotification) showToast('Не удалось обновить: ' + err.message);
    } finally {
      if (reqId === state.syncSeq) state.syncing = false;
    }
  }

  function setSavingControlsDisabled(disabled) {
    [
      el.btnSaveShoot, el.btnDeleteShoot, el.btnDuplicateShoot, el.btnMoveTomorrow,
      el.btnSaveStaff, el.btnDeleteAvail,
      el.availForm ? el.availForm.querySelector('button[type="submit"]') : null,
      el.settingsForm ? el.settingsForm.querySelector('button[type="submit"]') : null
    ].forEach(btn => {
      if (btn) btn.disabled = disabled;
    });
    document.querySelectorAll('.status-btn, .status-menu-item').forEach(btn => {
      btn.disabled = disabled;
    });
  }

  async function postApi(action, payload) {
    const apiUrl = getApiUrl();
    const token = getToken();
    if (!apiUrl || !token) {
      clearAuthAndShowLogin('Требуется вход');
      return false;
    }

    if (state.saving) {
      showToast('Подождите, идёт сохранение...');
      return false;
    }
    state.saving = true;
    state.syncSeq++;
    state.syncing = false;
    document.body.classList.add('is-saving');
    setSavingControlsDisabled(true);
    setSyncStatus('syncing', 'Сохранение...');
    try {
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ action: action, token: token }, payload))
      });
      const data = await res.json();
      if (data.unauthorized) {
        clearAuthAndShowLogin(data.error || 'Сессия истекла, войдите снова');
        return false;
      }
      if (data.conflict) {
        setSyncStatus('error', 'Конфликт версии');
        showToast(data.error || 'Запись изменена другим пользователем. Обновите данные и проверьте изменения.');
        return false;
      }
      if (!data.ok) throw new Error(data.error || 'Ошибка сохранения');
      state.syncSeq++;
      state.lastSyncTime = formatNowTime();
      if (data.user) {
        state.user = data.user;
        localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(data.user));
        showAppShell();
      }
      applySnapshot(data);
      saveCache(data);
      renderAll();
      checkUpcomingNotifications();
      setSyncStatus('online', 'Сохранено');
      return true;
    } catch (err) {
      console.error(err);
      setSyncStatus('error', 'Ошибка сохранения');
      showToast('Ошибка: ' + err.message);
      return false;
    } finally {
      state.saving = false;
      document.body.classList.remove('is-saving');
      setSavingControlsDisabled(false);
    }
  }

  function normalizeRuDateStr(val) {
    const iso = toIsoDate(val);
    return iso ? toRuDate(iso) : String(val || '').trim();
  }

  function applySnapshot(data) {
    state.shoots = Array.isArray(data.shoots)
      ? data.shoots.map(s => Object.assign({}, s, { date: normalizeRuDateStr(s.date) }))
      : [];
    state.availability = Array.isArray(data.availability)
      ? data.availability.map(a => Object.assign({}, a, { date: normalizeRuDateStr(a.date) }))
      : [];
    state.staff = data.staff || { operators: [], correspondents: [], producers: [], all: [] };
    state.presets = data.presets || { addresses: [], contacts: [] };
    if (data.dataVersion) state.dataVersion = String(data.dataVersion);
    populatePersonFilter();
    populateDatalists();
  }

  function saveCache(data) {
    try {
      localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify({
        updatedAt: data.updatedAt,
        dataVersion: data.dataVersion || state.dataVersion,
        shoots: data.shoots,
        availability: data.availability,
        staff: data.staff,
        presets: data.presets || state.presets
      }));
    } catch (_) {}
  }

  function formatNowTime() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function setSyncStatus(type, text) {
    el.syncBadge.className = 'sync-badge sync-' + type;
    el.syncBadge.textContent = text;
    el.syncBadge.title = state.lastSyncTime
      ? `Последняя синхронизация: ${state.lastSyncTime}`
      : 'Статус синхронизации';
  }

  // ============================================================================
  // RENDERING
  // ============================================================================

  function renderAll() {
    renderActiveView();
  }

  function switchTab(tab) {
    const viewEl = document.getElementById('view-' + tab);
    if (!viewEl) return;
    closeStatusMenus();
    state.tab = tab;
    document.querySelectorAll('.tab, .mb-nav-btn').forEach(b => {
      const active = b.dataset.tab === tab;
      b.classList.toggle('active', active);
      if (b.hasAttribute('aria-selected')) b.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    viewEl.classList.add('active');
    renderActiveView();
  }

  function renderActiveView() {
    if (state.tab === 'day') renderDay();
    else if (state.tab === 'month') renderMonth();
    else if (state.tab === 'people') renderPeople();
  }

  function populatePersonFilter() {
    const prev = el.personFilter.value;
    const all = state.staff.all || [];
    el.personFilter.innerHTML = '<option value="">Сотрудник: все</option>' +
      all.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    el.personFilter.value = all.includes(prev) ? prev : '';
  }

  function populateDatalists() {
    const addrs = new Set(state.presets.addresses || []);
    const contacts = new Set(state.presets.contacts || []);
    state.shoots.forEach(s => {
      if (s.address) addrs.add(s.address);
      if (s.contact) contacts.add(s.contact);
    });
    el.addressPresets.innerHTML = Array.from(addrs).sort((a, b) => a.localeCompare(b, 'ru'))
      .map(v => `<option value="${esc(v)}"></option>`).join('');
    el.contactPresets.innerHTML = Array.from(contacts).sort((a, b) => a.localeCompare(b, 'ru'))
      .map(v => `<option value="${esc(v)}"></option>`).join('');
  }

  function getFilteredShoots() {
    return state.shoots.filter(s => {
      if (state.areaFilter && s.area !== state.areaFilter) return false;
      if (state.personFilter) {
        const crew = [...splitNames(s.operator), ...splitNames(s.correspondent), ...splitNames(s.producer)];
        if (!crew.includes(state.personFilter)) return false;
      }
      if (state.search) {
        const hay = [s.title, s.address, s.area, s.operator, s.correspondent, s.producer, s.contact, s.notes].join(' ').toLowerCase();
        if (!hay.includes(state.search)) return false;
      }
      return true;
    });
  }

  function resetAllFilters() {
    state.search = '';
    state.personFilter = '';
    state.areaFilter = '';
    el.searchInput.value = '';
    el.personFilter.value = '';
    el.areaFilter.value = '';
    el.btnMyShoots.classList.remove('active');
    renderActiveView();
  }

  function renderDay() {
    const ruDate = toRuDate(state.selectedDateIso);
    el.dayPicker.value = state.selectedDateIso;
    el.dayHumanLabel.textContent = formatHumanDate(state.selectedDateIso);

    const avails = state.availability.filter(a => a.date === ruDate && (!state.personFilter || a.person === state.personFilter));
    const allDayShoots = state.shoots.filter(s => s.date === ruDate);
    const shoots = sortShoots(getFilteredShoots().filter(s => s.date === ruDate));

    el.dayStats.textContent = `Съёмок: ${shoots.length} · Занятость/выходные: ${avails.length}`;

    if (avails.length === 0) {
      el.dayAvailList.innerHTML = '<span class="avail-empty">На эту дату все в строю (записей о выходных нет)</span>';
    } else {
      el.dayAvailList.innerHTML = avails.map(a => `
        <button type="button" class="avail-chip" data-avail-id="${esc(a.id)}">
          <strong>${esc(a.person)}</strong>
          <span>· ${esc(a.comment)}</span>
        </button>
      `).join('');
      el.dayAvailList.querySelectorAll('[data-avail-id]').forEach(btn => {
        btn.addEventListener('click', () => {
          const item = state.availability.find(x => x.id === btn.dataset.availId);
          if (item) openAvailModal(item);
        });
      });
    }

    if (shoots.length === 0) {
      const hiddenCount = allDayShoots.length;
      el.dayShootsList.innerHTML = `
        <div class="empty-state">
          <p>На ${esc(ruDate)} съёмок не найдено.</p>
          ${hiddenCount > 0 ? `
            <div class="filter-notice">
              <span>Скрыто фильтрами: ${hiddenCount}</span>
              <button class="btn btn-secondary btn-sm" type="button" id="btnResetFilters">Сбросить фильтры</button>
            </div>
          ` : ''}
          <div>
            <button class="btn btn-primary" type="button" id="btnEmptyAdd">+ Добавить съёмку на этот день</button>
          </div>
        </div>
      `;
      const resetBtn = document.getElementById('btnResetFilters');
      if (resetBtn) resetBtn.addEventListener('click', resetAllFilters);
      const btn = document.getElementById('btnEmptyAdd');
      if (btn) btn.addEventListener('click', () => openShootModal(null, state.selectedDateIso));
      return;
    }

    el.dayShootsList.innerHTML = shoots.map(renderShootCard).join('');
    attachShootCardListeners(el.dayShootsList);
  }

  function buildYandexMapsUrl(address, area) {
    const addr = String(address || '').trim();
    if (!addr) return '';
    const lower = addr.toLowerCase();
    const hasCity = ['норильск', 'талнах', 'кайеркан', 'оганер', 'дудинка'].some(c => lower.includes(c));
    const prefix = hasCity ? '' : ((area && area !== 'Другое') ? area + ', ' : 'Норильск, ');
    return 'https://yandex.ru/maps/?text=' + encodeURIComponent(prefix + addr);
  }

  function renderShootCard(s) {
    const stClass = statusCardClass(s.status);
    const stBadge = statusBadgeClass(s.status);
    const timeHtml = s.time
      ? `<span class="time-badge">${esc(s.time)}</span>`
      : `<span class="time-badge all-day">Без времени</span>`;

    const operators = splitNames(s.operator);
    const correspondents = splitNames(s.correspondent);
    const producers = splitNames(s.producer);
    const myName = state.user && state.user.name ? state.user.name : '';
    const isMyShoot = Boolean(myName && [...operators, ...correspondents, ...producers].includes(myName));

    const crewTags = [];
    operators.forEach(n => crewTags.push(`<span class="crew-tag"><strong>Оп:</strong>${esc(n)}</span>`));
    correspondents.forEach(n => crewTags.push(`<span class="crew-tag"><strong>Кор:</strong>${esc(n)}</span>`));
    producers.forEach(n => crewTags.push(`<span class="crew-tag"><strong>Прод:</strong>${esc(n)}</span>`));

    const mapUrl = s.address ? buildYandexMapsUrl(s.address, s.area) : '';

    return `
      <article class="shoot-card ${stClass}${isMyShoot ? ' is-my-shoot' : ''}" data-id="${esc(s.id)}">
        <div class="shoot-top">
          <div class="shoot-time-area">
            ${timeHtml}
            ${s.area ? `<span class="area-badge">${esc(s.area)}</span>` : ''}
            ${isMyShoot ? '<span class="my-shoot-badge">Моё</span>' : ''}
          </div>
          <div class="status-wrap">
            <button type="button" class="status-btn ${stBadge}" data-status-menu-btn="${esc(s.id)}" aria-haspopup="menu" aria-expanded="false" title="Нажмите для смены статуса">
              ${esc(s.status || 'В процессе')} ▾
            </button>
          </div>
        </div>
        <h3 class="shoot-title" tabindex="0" role="button" data-edit-shoot="${esc(s.id)}">${esc(s.title)}</h3>
        ${s.address ? `<div class="shoot-address"><a class="shoot-address-link" href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer" title="Открыть в Яндекс.Картах">📍 ${esc(s.address)} ↗</a></div>` : ''}
        ${crewTags.length ? `<div class="crew-row">${crewTags.join('')}</div>` : ''}
        <div class="shoot-meta">
          ${s.notes ? `<div>${esc(s.notes)}</div>` : ''}
          ${s.contact ? `<div>Контакт: ${linkifyPhones(esc(s.contact))}</div>` : ''}
        </div>
        <div class="shoot-actions">
          <button type="button" class="btn btn-ghost btn-sm" data-edit-shoot="${esc(s.id)}">Изменить</button>
        </div>
      </article>
    `;
  }

  function closeStatusMenus() {
    document.querySelectorAll('.status-menu').forEach(menu => menu.remove());
    document.querySelectorAll('[data-status-menu-btn][aria-expanded="true"]').forEach(btn => {
      btn.setAttribute('aria-expanded', 'false');
    });
  }

  async function updateShootStatus(shoot, nextStatus) {
    closeStatusMenus();
    if (!shoot || shoot.status === nextStatus) return;
    const updated = Object.assign({}, shoot, { status: nextStatus });
    const extra = {};
    if (state.dataVersion) extra._expectedVersion = state.dataVersion;
    if (String(shoot.id).startsWith('row_')) {
      extra._origTitle = shoot.title || '';
      extra._origDate = shoot.date || '';
    }
    const ok = await postApi('updateShoot', Object.assign({ data: updated }, extra));
    if (ok) showToast(`Статус: ${nextStatus}`);
  }

  function attachShootCardListeners(container) {
    container.querySelectorAll('[data-edit-shoot]').forEach(node => {
      node.addEventListener('click', () => {
        const s = state.shoots.find(x => x.id === node.dataset.editShoot);
        if (s) openShootModal(s);
      });
      if (node.tagName !== 'BUTTON' && node.tagName !== 'A') {
        node.addEventListener('keydown', e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            node.click();
          }
        });
      }
    });

    container.querySelectorAll('[data-status-menu-btn]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (state.saving) {
          showToast('Подождите, идёт сохранение...');
          return;
        }
        const wrap = btn.closest('.status-wrap');
        const existing = wrap ? wrap.querySelector('.status-menu') : null;
        closeStatusMenus();
        if (existing) return;

        const s = state.shoots.find(x => x.id === btn.dataset.statusMenuBtn);
        if (!s || !wrap) return;

        const curStatus = s.status || 'В процессе';
        const menu = document.createElement('div');
        menu.className = 'status-menu';
        menu.setAttribute('role', 'menu');
        menu.innerHTML = STATUS_OPTIONS.map(st => {
          const active = st === curStatus;
          return `<button type="button" class="status-menu-item${active ? ' active' : ''}" role="menuitem" data-pick-status="${esc(st)}"><span>${esc(st)}</span>${active ? '<span>✓</span>' : ''}</button>`;
        }).join('');
        wrap.appendChild(menu);
        btn.setAttribute('aria-expanded', 'true');

        menu.querySelectorAll('[data-pick-status]').forEach(item => {
          item.addEventListener('click', ev => {
            ev.stopPropagation();
            updateShootStatus(s, item.dataset.pickStatus);
          });
        });
      });
    });
  }

  function renderMonth() {
    const monthDate = new Date(state.selectedYear, state.selectedMonth, 1);
    const rawMonth = monthDate.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
    el.monthLabel.textContent = rawMonth.charAt(0).toUpperCase() + rawMonth.slice(1);

    const shoots = getFilteredShoots();

    if (state.monthMode === 'list') {
      el.monthGridWrap.classList.add('hidden');
      el.monthDayPreview.classList.add('hidden');
      el.monthListWrap.classList.remove('hidden');
      renderMonthList(shoots);
      return;
    }

    el.monthGridWrap.classList.remove('hidden');
    el.monthDayPreview.classList.remove('hidden');
    el.monthListWrap.classList.add('hidden');

    const firstDay = new Date(state.selectedYear, state.selectedMonth, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Monday = 0
    const startDate = new Date(state.selectedYear, state.selectedMonth, 1 - startOffset);
    const todayStr = todayRu(0);

    const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
    let html = `<div class="cal-weekdays">${weekdays.map(w => `<div class="cal-weekday">${w}</div>`).join('')}</div>`;
    html += '<div class="cal-grid">';

    for (let i = 0; i < 42; i++) {
      const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
      const iso = dateObjToIso(d);
      const ru = toRuDate(iso);
      const isCurrentMonth = d.getMonth() === state.selectedMonth;
      const dayShoots = sortShoots(shoots.filter(s => s.date === ru));
      const dayAvailCount = state.availability.filter(a => a.date === ru).length;

      const classes = ['cal-cell'];
      if (!isCurrentMonth) classes.push('other-month');
      if (ru === todayStr) classes.push('is-today');
      if (iso === state.selectedDateIso) classes.push('is-selected');

      const itemsHtml = dayShoots.slice(0, 3).map(s => {
        const cls = s.status === 'Выполнена' ? 'done' : (s.status === 'Отменена' ? 'cancelled' : '');
        const label = (s.time ? s.time + ' ' : '') + s.title;
        return `<div class="cal-item ${cls}" title="${esc(label)}">${esc(label)}</div>`;
      }).join('');
      const moreHtml = dayShoots.length > 3 ? `<div class="cal-more">+ ещё ${dayShoots.length - 3}</div>` : '';

      const dotsHtml = dayShoots.slice(0, 4).map(s => {
        const cls = s.status === 'Выполнена' ? 'done' : (s.status === 'Отменена' ? 'cancelled' : '');
        return `<span class="cal-dot ${cls}"></span>`;
      }).join('') + (dayShoots.length > 4 ? `<span class="cal-dot-count">+${dayShoots.length - 4}</span>` : '');

      html += `
        <div class="${classes.join(' ')}" tabindex="0" role="button" data-cal-iso="${iso}">
          <div class="cal-cell-head">
            <span>${d.getDate()}</span>
            ${dayAvailCount ? `<span class="cal-avail-dot" title="Выходные/ограничения">👤${dayAvailCount}</span>` : ''}
          </div>
          <div class="cal-items">${itemsHtml}${moreHtml}</div>
          <div class="cal-mobile-dots">${dotsHtml}</div>
        </div>
      `;
    }
    html += '</div>';
    el.monthGridWrap.innerHTML = html;

    renderMonthDayPreview(shoots);

    el.monthGridWrap.querySelectorAll('[data-cal-iso]').forEach(cell => {
      const openCell = () => {
        const iso = cell.dataset.calIso;
        if (window.innerWidth <= 720) {
          state.selectedDateIso = iso;
          renderMonth();
        } else {
          setDay(iso);
          switchTab('day');
        }
      };
      cell.addEventListener('click', openCell);
      cell.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openCell();
        }
      });
    });
  }

  function renderMonthDayPreview(shoots) {
    const iso = state.selectedDateIso;
    const ru = toRuDate(iso);
    const dayShoots = sortShoots(shoots.filter(s => s.date === ru));

    el.monthDayPreview.innerHTML = `
      <div class="preview-header">
        <span>${esc(ru)} · ${esc(formatHumanDate(iso))}</span>
        <button type="button" class="btn btn-ghost btn-sm" id="btnPreviewOpenDay">Открыть день →</button>
      </div>
      <div class="shoots-grid">
        ${dayShoots.length ? dayShoots.map(renderShootCard).join('') : '<div class="empty-state">На этот день съёмок нет</div>'}
      </div>
    `;
    attachShootCardListeners(el.monthDayPreview);
    const openBtn = document.getElementById('btnPreviewOpenDay');
    if (openBtn) {
      openBtn.addEventListener('click', () => {
        setDay(iso);
        switchTab('day');
      });
    }
  }

  function renderMonthList(shoots) {
    const mm = String(state.selectedMonth + 1).padStart(2, '0');
    const yyyy = String(state.selectedYear);
    const prefix = `${yyyy}-${mm}-`;
    const monthShoots = sortShoots(shoots.filter(s => s.date && toIsoDate(s.date).startsWith(prefix)));

    if (!monthShoots.length) {
      el.monthListWrap.innerHTML = '<div class="empty-state">В этом месяце съёмок нет</div>';
      return;
    }

    const groups = new Map();
    monthShoots.forEach(s => {
      if (!groups.has(s.date)) groups.set(s.date, []);
      groups.get(s.date).push(s);
    });

    let html = '';
    groups.forEach((items, ruDate) => {
      const iso = toIsoDate(ruDate);
      html += `
        <div class="month-day-group">
          <div class="month-day-header">
            <span>${esc(ruDate)} · ${esc(formatHumanDate(iso))}</span>
            <button type="button" class="btn btn-ghost btn-sm" data-open-day="${iso}">Открыть день →</button>
          </div>
          <div class="shoots-grid">${items.map(renderShootCard).join('')}</div>
        </div>
      `;
    });
    el.monthListWrap.innerHTML = html;
    attachShootCardListeners(el.monthListWrap);
    el.monthListWrap.querySelectorAll('[data-open-day]').forEach(b => {
      b.addEventListener('click', () => {
        setDay(b.dataset.openDay);
        switchTab('day');
      });
    });
  }

  function renderPeople() {
    let peopleList = [];
    if (state.peopleRole === 'all') {
      peopleList = state.staff.all.map(name => ({ name, role: guessRole(name) }));
    } else if (state.peopleRole === 'Оператор') {
      peopleList = state.staff.operators.map(name => ({ name, role: 'Оператор' }));
    } else if (state.peopleRole === 'Корреспондент') {
      peopleList = state.staff.correspondents.map(name => ({ name, role: 'Корреспондент' }));
    } else if (state.peopleRole === 'Продюсер') {
      peopleList = state.staff.producers.map(name => ({ name, role: 'Продюсер' }));
    }

    if (state.personFilter) {
      peopleList = peopleList.filter(p => p.name === state.personFilter);
    }

    const validDates = getPeriodRuDates(state.selectedDateIso, state.peoplePeriod);
    const shoots = getFilteredShoots().filter(s => validDates.has(s.date));
    const avails = state.availability.filter(a => validDates.has(a.date));

    if (!peopleList.length) {
      el.peopleList.innerHTML = '<div class="empty-state">Список сотрудников пуст</div>';
      return;
    }

    el.peopleList.innerHTML = peopleList.map(p => {
      const pShoots = sortShoots(shoots.filter(s => {
        const crew = [...splitNames(s.operator), ...splitNames(s.correspondent), ...splitNames(s.producer)];
        return crew.includes(p.name);
      }));
      const activeShoots = pShoots.filter(s => s.status !== 'Отменена');
      const remoteCount = activeShoots.filter(s => REMOTE_AREAS.has(s.area)).length;
      const eveningOrWeekendCount = activeShoots.filter(s => {
        const iv = parseTimeInterval(s.time);
        if (iv && iv.start >= 18 * 60) return true;
        const dt = isoToDateObj(toIsoDate(s.date));
        if (dt) {
          const dow = dt.getDay();
          if (dow === 0 || dow === 6) return true;
        }
        return false;
      }).length;
      const pAvails = avails.filter(a => a.person === p.name);

      return `
        <div class="person-card">
          <div class="person-head">
            <div>
              <div class="person-name">${esc(p.name)}</div>
              <div class="person-role">${esc(p.role)}</div>
            </div>
            <div class="person-badges">
              <span class="area-badge">${activeShoots.length} съём.</span>
              ${remoteCount > 0 ? `<span class="workload-badge" title="Выезды в удалённые районы (Талнах, Кайеркан, Оганер, Дудинка)">🚐 ${remoteCount}</span>` : ''}
              ${eveningOrWeekendCount > 0 ? `<span class="workload-badge warn" title="Вечерние (с 18:00) и выходные съёмки">🌙 ${eveningOrWeekendCount}</span>` : ''}
            </div>
          </div>
          ${pAvails.map(a => `<button type="button" class="avail-chip" data-avail-id="${esc(a.id)}"><strong>${esc(a.date)}:</strong> ${esc(a.comment)}</button>`).join('')}
          <div class="person-items">
            ${pShoots.length === 0
              ? '<span class="avail-empty">Съёмок нет</span>'
              : pShoots.map(s => `
                  <div class="person-shoot-row${s.status === 'Отменена' ? ' is-cancelled' : ''}" tabindex="0" role="button" data-edit-shoot="${esc(s.id)}">
                    <div><strong>${esc(s.date)} ${esc(s.time || 'без времени')}</strong> · ${esc(s.area || '')}${s.status === 'Отменена' ? ' · Отменена' : ''}</div>
                    <div>${esc(s.title)}</div>
                  </div>
                `).join('')}
          </div>
        </div>
      `;
    }).join('');

    attachShootCardListeners(el.peopleList);
    el.peopleList.querySelectorAll('[data-avail-id]').forEach(node => {
      node.addEventListener('click', () => {
        const item = state.availability.find(x => x.id === node.dataset.availId);
        if (item) openAvailModal(item);
      });
    });
  }

  // ============================================================================
  // MODALS: SHOOT & AVAILABILITY
  // ============================================================================

  function setSelectValueSafely(selectEl, val, fallback) {
    if (!selectEl) return;
    const target = String(val || '').trim();
    selectEl.querySelectorAll('option[data-dynamic="1"]').forEach(o => o.remove());
    const opts = Array.from(selectEl.options).map(o => o.value);
    if (target) {
      if (!opts.includes(target)) {
        const opt = document.createElement('option');
        opt.value = target;
        opt.textContent = target;
        opt.dataset.dynamic = '1';
        selectEl.appendChild(opt);
      }
      selectEl.value = target;
    } else if (fallback !== undefined) {
      selectEl.value = opts.includes(fallback) ? fallback : (opts[0] || '');
    }
  }

  function toggleNotesTag(tag) {
    if (!tag) return;
    const parts = el.fNotes.value.split(',').map(s => s.trim()).filter(Boolean);
    const idx = parts.findIndex(p => p.toLowerCase() === tag.toLowerCase());
    if (idx >= 0) parts.splice(idx, 1);
    else parts.push(tag);
    el.fNotes.value = parts.join(', ');
    syncNotesPresetsUi();
  }

  function syncNotesPresetsUi() {
    if (!el.notesPresets) return;
    const parts = el.fNotes.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    el.notesPresets.querySelectorAll('.pill').forEach(btn => {
      const tag = String(btn.dataset.tag || '').toLowerCase();
      btn.classList.toggle('active', Boolean(tag && parts.includes(tag)));
    });
  }

  function openShootModal(shoot, defaultIsoDate) {
    const isEdit = Boolean(shoot);
    state.editingShootOrig = isEdit ? { id: shoot.id, title: shoot.title || '', date: shoot.date || '' } : null;
    el.shootModalTitle.textContent = isEdit ? 'Редактировать съёмку' : 'Новая съёмка';
    el.btnDeleteShoot.classList.toggle('hidden', !isEdit);
    el.btnDuplicateShoot.classList.toggle('hidden', !isEdit);
    el.btnMoveTomorrow.classList.toggle('hidden', !isEdit);

    el.fShootId.value = isEdit ? shoot.id : '';
    el.fDate.value = isEdit ? toIsoDate(shoot.date) : (defaultIsoDate || state.selectedDateIso);
    el.fTime.value = isEdit ? (shoot.time || '') : '';
    el.fTitle.value = isEdit ? (shoot.title || '') : '';
    el.fAddress.value = isEdit ? (shoot.address || '') : '';
    setSelectValueSafely(el.fStatus, isEdit ? (shoot.status || 'В процессе') : 'В процессе', 'В процессе');
    setSelectValueSafely(el.fArea, isEdit ? (shoot.area || 'Норильск') : 'Норильск', 'Норильск');
    el.fContact.value = isEdit ? (shoot.contact || '') : '';
    el.fNotes.value = isEdit ? (shoot.notes || '') : '';
    syncNotesPresetsUi();

    renderChipPicker(el.fOperatorsChips, state.staff.operators, isEdit ? splitNames(shoot.operator) : []);
    renderChipPicker(el.fCorrespondentsChips, state.staff.correspondents, isEdit ? splitNames(shoot.correspondent) : []);
    renderChipPicker(el.fProducersChips, state.staff.producers, isEdit ? splitNames(shoot.producer) : []);

    updateConflictWarnings();
    openModal('shootModal');
  }

  function refreshModalCrewState() {
    renderChipPicker(el.fOperatorsChips, state.staff.operators, getSelectedChips(el.fOperatorsChips));
    renderChipPicker(el.fCorrespondentsChips, state.staff.correspondents, getSelectedChips(el.fCorrespondentsChips));
    renderChipPicker(el.fProducersChips, state.staff.producers, getSelectedChips(el.fProducersChips));
    updateConflictWarnings();
  }

  function getPersonDayStatus(person) {
    const iso = el.fDate.value;
    if (!iso) return 'free';
    const ru = toRuDate(iso);
    const editId = el.fShootId.value;
    if (state.availability.some(a => a.date === ru && a.person === person)) return 'off';
    const hasShoot = state.shoots.some(s => {
      if (s.date !== ru || s.id === editId || s.status === 'Отменена') return false;
      const crew = [...splitNames(s.operator), ...splitNames(s.correspondent), ...splitNames(s.producer)];
      return crew.includes(person);
    });
    return hasShoot ? 'busy' : 'free';
  }

  function renderChipPicker(container, options, selected) {
    const selectedSet = new Set(selected);
    const merged = Array.from(new Set([...options, ...selected]));
    container.innerHTML = merged.map(name => {
      const st = getPersonDayStatus(name);
      const dotCls = st === 'off' ? 'off' : (st === 'busy' ? 'busy' : '');
      const chipCls = [selectedSet.has(name) ? 'selected' : '', st === 'off' ? 'chip-off' : ''].filter(Boolean).join(' ');
      const title = st === 'off' ? 'Выходной или ограничение' : (st === 'busy' ? 'Есть съёмка в этот день' : 'Свободен');
      return `<button type="button" class="chip-opt ${chipCls}" data-name="${esc(name)}" title="${title}"><span class="chip-dot ${dotCls}"></span>${esc(name)}</button>`;
    }).join('');
    container.querySelectorAll('.chip-opt').forEach(btn => {
      btn.addEventListener('click', () => {
        btn.classList.toggle('selected');
        updateConflictWarnings();
      });
    });
  }

  function getSelectedChips(container) {
    return Array.from(container.querySelectorAll('.chip-opt.selected')).map(b => b.dataset.name);
  }

  function parseMinutesSingle(str) {
    const m = String(str || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const hh = Number(m[1]), mm = Number(m[2]);
    if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
    return hh * 60 + mm;
  }

  function parseTimeInterval(timeStr) {
    const matches = String(timeStr || '').match(/\b\d{1,2}:\d{2}\b/g);
    if (!matches || matches.length === 0) return null;
    const valid = matches.map(parseMinutesSingle).filter(v => v !== null);
    if (valid.length === 0) return null;
    const start = valid[0];
    let end = start + 90;
    if (valid.length >= 2) {
      let rawEnd = valid[1];
      if (rawEnd < start) rawEnd += 24 * 60;
      end = Math.max(rawEnd, start + 30);
    }
    return { start, end };
  }

  function intervalsOverlap(a, b) {
    return a.start < b.end && b.start < a.end;
  }

  function updateConflictWarnings() {
    const iso = el.fDate.value;
    if (!iso) { el.conflictBox.classList.add('hidden'); return; }
    const ru = toRuDate(iso);
    const editId = el.fShootId.value;
    const curInterval = parseTimeInterval(el.fTime.value);

    const selectedCrew = new Set([
      ...getSelectedChips(el.fOperatorsChips),
      ...getSelectedChips(el.fCorrespondentsChips),
      ...getSelectedChips(el.fProducersChips)
    ]);

    if (selectedCrew.size === 0) {
      el.conflictBox.classList.add('hidden');
      return;
    }

    const warnings = [];
    selectedCrew.forEach(person => {
      state.availability
        .filter(a => a.date === ru && a.person === person)
        .forEach(a => warnings.push(`⚠ ${person}: ${a.comment}`));

      state.shoots
        .filter(s => s.date === ru && s.id !== editId && s.status !== 'Отменена')
        .forEach(s => {
          const crew = [...splitNames(s.operator), ...splitNames(s.correspondent), ...splitNames(s.producer)];
          if (!crew.includes(person)) return;
          const otherInterval = parseTimeInterval(s.time);
          if (!curInterval || !otherInterval) {
            warnings.push(`ℹ ${person} в этот день (${s.time || 'без времени'}): «${s.title}»`);
          } else if (intervalsOverlap(curInterval, otherInterval)) {
            warnings.push(`⚠ ${person} занят(а) в ${s.time}: «${s.title}»`);
          }
        });
    });

    if (warnings.length === 0) {
      el.conflictBox.classList.add('hidden');
      el.conflictBox.innerHTML = '';
    } else {
      el.conflictBox.classList.remove('hidden');
      el.conflictBox.innerHTML = warnings.map(w => `<div>${esc(w)}</div>`).join('');
    }
  }

  function collectShootFormDraft() {
    const id = el.fShootId.value;
    return {
      id: id || undefined,
      date: toRuDate(el.fDate.value),
      time: el.fTime.value.trim(),
      status: el.fStatus.value,
      title: el.fTitle.value.trim(),
      address: el.fAddress.value.trim(),
      area: el.fArea.value,
      operator: getSelectedChips(el.fOperatorsChips).join(', '),
      correspondent: getSelectedChips(el.fCorrespondentsChips).join(', '),
      producer: getSelectedChips(el.fProducersChips).join(', '),
      contact: el.fContact.value.trim(),
      notes: el.fNotes.value.trim()
    };
  }

  async function handleSaveShoot(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (!el.fDate.value) { el.fDate.focus(); showToast('Укажите дату'); return; }
    if (!el.fTitle.value.trim()) { el.fTitle.focus(); showToast('Укажите название съёмки'); return; }
    const id = el.fShootId.value;
    const data = collectShootFormDraft();

    if (!data.date || !data.title) return;
    const extra = {};
    if (id) {
      if (state.dataVersion) extra._expectedVersion = state.dataVersion;
      if (String(id).startsWith('row_') && state.editingShootOrig && state.editingShootOrig.id === id) {
        extra._origTitle = state.editingShootOrig.title;
        extra._origDate = state.editingShootOrig.date;
      }
    }
    const ok = await postApi(id ? 'updateShoot' : 'addShoot', Object.assign({ data }, extra));
    if (ok) {
      closeModal('shootModal');
      setDay(el.fDate.value);
      showToast(id ? 'Съёмка обновлена' : 'Съёмка добавлена');
    }
  }

  function duplicateCurrentShoot() {
    el.fShootId.value = '';
    state.editingShootOrig = null;
    el.shootModalTitle.textContent = 'Копия съёмки';
    setSelectValueSafely(el.fStatus, 'В процессе', 'В процессе');
    el.btnDeleteShoot.classList.add('hidden');
    el.btnDuplicateShoot.classList.add('hidden');
    el.btnMoveTomorrow.classList.add('hidden');
    const today = todayIso(0);
    if (!el.fDate.value || el.fDate.value < today) {
      el.fDate.value = state.selectedDateIso >= today ? state.selectedDateIso : today;
    }
    refreshModalCrewState();
    el.fDate.focus();
    showToast('Поля скопированы — выберите дату и сохраните');
  }

  function moveCurrentShootNextDay() {
    const d = isoToDateObj(el.fDate.value) || new Date();
    d.setDate(d.getDate() + 1);
    el.fDate.value = dateObjToIso(d);
    if (el.fStatus.value === 'Выполнена') el.fStatus.value = 'В процессе';
    refreshModalCrewState();
    showToast('Дата сдвинута на +1 день — нажмите «Сохранить»');
  }

  async function copyDaySchedule() {
    const ruDate = toRuDate(state.selectedDateIso);
    const shoots = sortShoots(getFilteredShoots().filter(s => s.date === ruDate && s.status !== 'Отменена'));
    const avails = state.availability.filter(a => a.date === ruDate);

    let lines = [`📅 ${ruDate} (${formatHumanDate(state.selectedDateIso)})`];
    if (shoots.length === 0) {
      lines.push('Съёмок нет.');
    } else {
      shoots.forEach((s, idx) => {
        const parts = [`${idx + 1}. ${s.time || 'Без времени'} — ${s.title}`];
        if (s.area) parts.push(`[${s.area}]`);
        if (s.address) parts.push(`📍 ${s.address}`);
        const crew = [];
        if (s.operator) crew.push(`Оп: ${s.operator}`);
        if (s.correspondent) crew.push(`Кор: ${s.correspondent}`);
        if (s.producer) crew.push(`Прод: ${s.producer}`);
        if (crew.length) parts.push(crew.join(' · '));
        lines.push(parts.join('\n   '));
      });
    }
    if (avails.length) {
      lines.push('');
      lines.push('👤 Занятость:');
      avails.forEach(a => lines.push(`• ${a.person}: ${a.comment}`));
    }

    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      showToast('Расписание дня скопировано для чата');
    } catch (_) {
      prompt('Скопируйте текст:', text);
    }
  }

  async function handleDeleteShoot() {
    const id = el.fShootId.value;
    if (!id) return;
    if (!confirm('Удалить эту съёмку?')) return;
    const payload = { id };
    if (state.dataVersion) payload._expectedVersion = state.dataVersion;
    if (String(id).startsWith('row_') && state.editingShootOrig && state.editingShootOrig.id === id) {
      payload._origTitle = state.editingShootOrig.title;
      payload._origDate = state.editingShootOrig.date;
    }
    const ok = await postApi('deleteShoot', payload);
    if (ok) {
      closeModal('shootModal');
      showToast('Съёмка удалена');
    }
  }

  function openAvailModal(item, defaultIso) {
    const isEdit = Boolean(item);
    state.editingAvailOrig = isEdit ? { id: item.id, person: item.person || '', date: item.date || '' } : null;
    el.btnDeleteAvail.classList.toggle('hidden', !isEdit);
    el.fAvailId.value = isEdit ? item.id : '';
    el.fAvailDate.value = isEdit ? toIsoDate(item.date) : (defaultIso || state.selectedDateIso);

    const all = state.staff.all || [];
    el.fAvailPerson.innerHTML = all.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    if (isEdit && item.person) {
      setSelectValueSafely(el.fAvailPerson, item.person);
    } else if (!isEdit && state.user && state.user.name && all.includes(state.user.name)) {
      setSelectValueSafely(el.fAvailPerson, state.user.name);
    }

    setSelectValueSafely(
      el.fAvailRole,
      isEdit ? (item.role || guessRole(item.person)) : guessRole(el.fAvailPerson.value),
      'Оператор'
    );
    el.fAvailComment.value = isEdit ? (item.comment || '') : '';
    openModal('availModal');
  }

  async function handleSaveAvail(e) {
    e.preventDefault();
    const id = el.fAvailId.value;
    const data = {
      id: id || undefined,
      date: toRuDate(el.fAvailDate.value),
      person: el.fAvailPerson.value,
      role: el.fAvailRole.value,
      comment: el.fAvailComment.value.trim()
    };
    const extra = {};
    if (id) {
      if (state.dataVersion) extra._expectedVersion = state.dataVersion;
      if (String(id).startsWith('avrow_') && state.editingAvailOrig && state.editingAvailOrig.id === id) {
        extra._origPerson = state.editingAvailOrig.person;
        extra._origDate = state.editingAvailOrig.date;
      }
    }
    const ok = await postApi(id ? 'updateAvailability' : 'addAvailability', Object.assign({ data }, extra));
    if (ok) {
      closeModal('availModal');
      showToast('Занятость сохранена');
    }
  }

  async function handleDeleteAvail() {
    const id = el.fAvailId.value;
    if (!id) return;
    if (!confirm('Удалить запись о занятости?')) return;
    const payload = { id };
    if (state.dataVersion) payload._expectedVersion = state.dataVersion;
    if (String(id).startsWith('avrow_') && state.editingAvailOrig && state.editingAvailOrig.id === id) {
      payload._origPerson = state.editingAvailOrig.person;
      payload._origDate = state.editingAvailOrig.date;
    }
    const ok = await postApi('deleteAvailability', payload);
    if (ok) {
      closeModal('availModal');
      showToast('Запись удалена');
    }
  }

  function openSettingsModal() {
    el.fApiUrl.value = getApiUrl();
    el.fSheetUrl.value = getSheetUrl();
    openModal('settingsModal');
  }

  function saveSettings(e) {
    e.preventDefault();
    const rawApi = el.fApiUrl.value.trim();
    const rawSheet = el.fSheetUrl.value.trim();
    if (rawApi && !validateUrl(rawApi, true)) {
      showToast('Некорректный URL API (требуется https://)');
      el.fApiUrl.focus();
      return;
    }
    if (rawSheet && !validateUrl(rawSheet, false)) {
      showToast('Некорректный URL таблицы (требуется https://)');
      el.fSheetUrl.focus();
      return;
    }
    const api = rawApi ? validateUrl(rawApi, true) : '';
    const sheet = rawSheet ? validateUrl(rawSheet, false) : '';
    if (api) localStorage.setItem(STORAGE_API_KEY, api);
    else localStorage.removeItem(STORAGE_API_KEY);
    if (sheet) localStorage.setItem(STORAGE_SHEET_KEY, sheet);
    else localStorage.removeItem(STORAGE_SHEET_KEY);

    updateSheetLink();
    closeModal('settingsModal');
    loadInitialData();
    showToast('Настройки сохранены');
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  }

  function applyTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem(STORAGE_THEME_KEY, t);
    const icon = t === 'dark' ? '☀️' : '🌙';
    const title = t === 'dark' ? 'Светлая тема' : 'Тёмная тема';
    [el.btnTheme, el.btnAuthTheme].forEach(btn => {
      if (btn) { btn.textContent = icon; btn.title = title; }
    });
  }

  function openModal(id) {
    closeStatusMenus();
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.classList.remove('hidden');
    const focusable = modal.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])');
    if (focusable) focusable.focus();
  }
  function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.classList.add('hidden');
    if (id === 'staffModal' && el.fStaffPassword) {
      el.fStaffPassword.value = '';
    }
  }

  // ============================================================================
  // STAFF MODAL (ADMIN ONLY)
  // ============================================================================

  function translitLogin(name) {
    const trimmed = String(name || '').trim();
    if (!trimmed) return '';
    const firstWord = trimmed.split(/\s+/)[0] || '';
    if (!firstWord) return '';
    const map = {
      'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e', 'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y',
      'к': 'k', 'л': 'l', 'м': 'm', 'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f',
      'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sch', 'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya'
    };
    return firstWord.toLowerCase().split('').map(ch => (map[ch] !== undefined ? map[ch] : ch)).join('').replace(/[^a-z0-9]/g, '');
  }

  function resetStaffModalFields() {
    staffLoginAuto = true;
    if (el.fStaffName) el.fStaffName.value = '';
    if (el.fStaffLogin) el.fStaffLogin.value = '';
    if (el.fStaffPassword) el.fStaffPassword.value = '';
    if (el.fStaffCreateAccess) el.fStaffCreateAccess.checked = false;
    if (el.fStaffIsAdmin) el.fStaffIsAdmin.checked = false;
    if (el.staffAccessFields) el.staffAccessFields.classList.add('hidden');
    if (el.fStaffRolesChips) {
      el.fStaffRolesChips.querySelectorAll('.chip-opt').forEach(b => b.classList.remove('selected'));
    }
  }

  function openStaffModal() {
    if (!(state.user && state.user.isAdmin === true)) return;
    resetStaffModalFields();
    openModal('staffModal');
  }

  async function handleSaveStaff() {
    if (!(state.user && state.user.isAdmin === true)) {
      showToast('Добавлять сотрудников могут только администраторы');
      return;
    }
    const name = el.fStaffName ? el.fStaffName.value.trim() : '';
    if (!name) {
      if (el.fStaffName) el.fStaffName.focus();
      showToast('Укажите ФИО сотрудника');
      return;
    }
    const roles = el.fStaffRolesChips
      ? Array.from(el.fStaffRolesChips.querySelectorAll('.chip-opt.selected')).map(b => b.dataset.role).filter(Boolean)
      : [];
    if (roles.length === 0) {
      showToast('Выберите хотя бы одну роль');
      return;
    }
    const createAccess = Boolean(el.fStaffCreateAccess && el.fStaffCreateAccess.checked);
    const login = createAccess && el.fStaffLogin ? el.fStaffLogin.value.trim().toLowerCase() : '';
    const password = createAccess && el.fStaffPassword ? el.fStaffPassword.value : '';
    const isAdmin = Boolean(createAccess && el.fStaffIsAdmin && el.fStaffIsAdmin.checked);

    if (createAccess) {
      if (!login) {
        if (el.fStaffLogin) el.fStaffLogin.focus();
        showToast('Укажите логин для входа');
        return;
      }
      if (!password) {
        if (el.fStaffPassword) el.fStaffPassword.focus();
        showToast('Укажите пароль / PIN для входа');
        return;
      }
    }

    const payloadData = { name, roles, role: roles[0], createAccess };
    if (createAccess) {
      payloadData.login = login;
      payloadData.password = password;
      payloadData.isAdmin = isAdmin;
    }

    const ok = await postApi('addStaff', { data: payloadData });
    if (ok) {
      if (el.fStaffPassword) el.fStaffPassword.value = '';
      closeModal('staffModal');
      showToast('Сотрудник добавлен');
    }
  }

  // ============================================================================
  // BROWSER NOTIFICATIONS (30 MIN BEFORE SHOOT)
  // ============================================================================

  function syncNotifyButtonUi() {
    if (!el.btnNotify) return;
    const supported = typeof window !== 'undefined' && 'Notification' in window;
    const enabled = supported &&
      localStorage.getItem(STORAGE_NOTIFY_ENABLED_KEY) === '1' &&
      Notification.permission === 'granted';
    el.btnNotify.classList.toggle('active', enabled);
    el.btnNotify.setAttribute('aria-pressed', String(enabled));
    el.btnNotify.title = enabled
      ? 'Уведомления о съёмках (вкл)'
      : 'Уведомления о съёмках (выкл)';
  }

  async function toggleNotifications() {
    if (!('Notification' in window)) {
      showToast('Браузер не поддерживает уведомления');
      return;
    }
    const isEnabled = localStorage.getItem(STORAGE_NOTIFY_ENABLED_KEY) === '1' &&
      Notification.permission === 'granted';
    if (isEnabled) {
      localStorage.setItem(STORAGE_NOTIFY_ENABLED_KEY, '0');
      syncNotifyButtonUi();
      showToast('Уведомления выключены');
      return;
    }
    if (Notification.permission === 'denied') {
      localStorage.setItem(STORAGE_NOTIFY_ENABLED_KEY, '0');
      syncNotifyButtonUi();
      showToast('Уведомления заблокированы в браузере');
      return;
    }
    if (Notification.permission === 'default') {
      let perm = 'default';
      try {
        perm = await Notification.requestPermission();
      } catch (_) {
        perm = 'denied';
      }
      if (perm !== 'granted') {
        localStorage.setItem(STORAGE_NOTIFY_ENABLED_KEY, '0');
        syncNotifyButtonUi();
        showToast('Разрешение на уведомления не выдано');
        return;
      }
    }
    localStorage.setItem(STORAGE_NOTIFY_ENABLED_KEY, '1');
    syncNotifyButtonUi();
    showToast('Уведомления за 30 мин до съёмки включены');
    checkUpcomingNotifications();
  }

  function loadNotifiedCache(todayRuStr) {
    let parsed = {};
    try {
      const raw = localStorage.getItem(STORAGE_NOTIFIED_KEY);
      if (raw) {
        const obj = JSON.parse(raw);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          parsed = obj;
        }
      }
    } catch (_) {
      parsed = {};
    }
    const prefix = String(todayRuStr || '') + '_';
    const cleaned = {};
    let pruned = false;
    Object.keys(parsed).forEach(k => {
      if (k.startsWith(prefix)) cleaned[k] = parsed[k];
      else pruned = true;
    });
    if (pruned) saveNotifiedCache(cleaned);
    return cleaned;
  }

  function saveNotifiedCache(map) {
    try {
      localStorage.setItem(STORAGE_NOTIFIED_KEY, JSON.stringify(map || {}));
    } catch (_) {}
  }

  function checkUpcomingNotifications() {
    if (!getToken() || !state.user || !state.user.name) return;
    if (localStorage.getItem(STORAGE_NOTIFY_ENABLED_KEY) !== '1') return;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;

    const todayStr = todayRu(0);
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const notified = loadNotifiedCache(todayStr);

    state.shoots.forEach(s => {
      if (!s || s.date !== todayStr) return;
      if (s.status === 'Выполнена' || s.status === 'Отменена') return;
      const crew = [...splitNames(s.operator), ...splitNames(s.correspondent), ...splitNames(s.producer)];
      if (!crew.includes(state.user.name)) return;
      const startMin = parseMinutes(s.time);
      if (startMin === null) return;
      const diffMin = startMin - nowMin;
      if (diffMin > 0 && diffMin <= 30) {
        const key = `${s.date}_${s.id}_${s.time || ''}`;
        if (!notified[key]) {
          notified[key] = Date.now();
          saveNotifiedCache(notified);
          sendBrowserNotification(s, diffMin);
        }
      }
    });
  }

  async function sendBrowserNotification(shoot, diffMin) {
    const title = `Съёмка в ${shoot.time} (через ${diffMin} мин)`;
    const loc = shoot.address ? ' · ' + shoot.address : (shoot.area ? ' · ' + shoot.area : '');
    const body = `${shoot.title || 'Съёмка'}${loc}`;
    const options = {
      body,
      tag: `sg-shoot-${shoot.id}`,
      icon: 'icon.svg'
    };
    try {
      if ('serviceWorker' in navigator) {
        const reg = (await navigator.serviceWorker.getRegistration('./')) ||
          (await navigator.serviceWorker.getRegistration());
        if (reg && reg.active && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, options);
          return;
        }
      }
    } catch (_) {}
    try {
      new Notification(title, options);
    } catch (_) {}
  }

  // ============================================================================
  // DATE & TEXT HELPERS
  // ============================================================================

  function setDay(iso) {
    const d = isoToDateObj(iso);
    if (!d) return;
    state.selectedDateIso = dateObjToIso(d);
    state.selectedMonth = d.getMonth();
    state.selectedYear = d.getFullYear();
    renderActiveView();
  }

  function shiftDay(delta) {
    const d = isoToDateObj(state.selectedDateIso) || new Date();
    d.setDate(d.getDate() + delta);
    setDay(dateObjToIso(d));
  }

  function syncSelectedDateToMonth() {
    const cur = isoToDateObj(state.selectedDateIso);
    if (cur && cur.getMonth() === state.selectedMonth && cur.getFullYear() === state.selectedYear) {
      return;
    }
    const now = new Date();
    if (now.getMonth() === state.selectedMonth && now.getFullYear() === state.selectedYear) {
      state.selectedDateIso = todayIso(0);
    } else {
      state.selectedDateIso = dateObjToIso(new Date(state.selectedYear, state.selectedMonth, 1, 12, 0, 0));
    }
    if (el.dayPicker) el.dayPicker.value = state.selectedDateIso;
  }

  function shiftMonth(delta) {
    const d = new Date(state.selectedYear, state.selectedMonth + delta, 1);
    state.selectedMonth = d.getMonth();
    state.selectedYear = d.getFullYear();
    syncSelectedDateToMonth();
    renderMonth();
  }

  function todayIso(offsetDays) {
    const d = new Date();
    d.setDate(d.getDate() + (offsetDays || 0));
    return dateObjToIso(d);
  }

  function todayRu(offsetDays) {
    return toRuDate(todayIso(offsetDays));
  }

  function dateObjToIso(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function isoToDateObj(iso) {
    const m = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    const dt = new Date(y, mo - 1, d, 12, 0, 0);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return dt;
  }

  function toRuDate(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
  }

  function toIsoDate(ru) {
    const m = String(ru || '').trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    if (!m) return '';
    const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
    const dt = new Date(y, mo - 1, d, 12, 0, 0);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return '';
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function formatHumanDate(iso) {
    const d = isoToDateObj(iso);
    if (!d) return '';
    const s = d.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function getPeriodRuDates(baseIso, period) {
    const set = new Set();
    const base = isoToDateObj(baseIso) || new Date();
    if (period === 'day') {
      set.add(toRuDate(baseIso));
    } else if (period === 'week') {
      for (let i = 0; i < 7; i++) {
        const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
        set.add(toRuDate(dateObjToIso(d)));
      }
    } else {
      const y = base.getFullYear();
      const m = base.getMonth();
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      for (let i = 1; i <= daysInMonth; i++) {
        set.add(toRuDate(dateObjToIso(new Date(y, m, i))));
      }
    }
    return set;
  }

  function parseMinutes(timeStr) {
    const matches = String(timeStr || '').match(/\b\d{1,2}:\d{2}\b/g);
    if (!matches) return null;
    for (const tok of matches) {
      const mins = parseMinutesSingle(tok);
      if (mins !== null) return mins;
    }
    return null;
  }

  function sortShoots(list) {
    return list.slice().sort((a, b) => {
      const da = toIsoDate(a.date);
      const db = toIsoDate(b.date);
      if (da !== db) return da.localeCompare(db);
      const ta = parseMinutes(a.time);
      const tb = parseMinutes(b.time);
      if (ta === null && tb === null) return 0;
      if (ta === null) return 1;
      if (tb === null) return -1;
      return ta - tb;
    });
  }

  function splitNames(str) {
    return String(str || '').split(',').map(s => s.trim()).filter(Boolean);
  }

  function guessRole(name) {
    const roles = [];
    if (state.staff.operators.includes(name)) roles.push('Оператор');
    if (state.staff.correspondents.includes(name)) roles.push('Корреспондент');
    if (state.staff.producers.includes(name)) roles.push('Продюсер');
    return roles.length ? roles.join(' / ') : 'Сотрудник';
  }

  function statusCardClass(status) {
    if (status === 'Выполнена') return 'status-done';
    if (status === 'Перенесена') return 'status-moved';
    if (status === 'Отменена') return 'status-cancelled';
    return '';
  }

  function statusBadgeClass(status) {
    if (status === 'Выполнена') return 'st-done';
    if (status === 'Перенесена') return 'st-moved';
    if (status === 'Отменена') return 'st-cancelled';
    return 'st-progress';
  }

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function linkifyPhones(escapedHtml) {
    return escapedHtml.replace(/(\+?\d[\d\s\-()]{7,}\d)/g, m => {
      const clean = m.replace(/[^\d+]/g, '');
      return `<a href="tel:${clean}">${m}</a>`;
    });
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 2600);
  }

  window.__SG_GET_STATE__ = function () {
    if (!getToken() || !state.user) return null;
    return {
      selectedYear: state.selectedYear,
      selectedMonth: state.selectedMonth,
      shoots: state.shoots.slice(),
      availability: state.availability.slice(),
      staff: state.staff,
      user: state.user
    };
  };
  window.__SG_TOAST__ = showToast;
})();
