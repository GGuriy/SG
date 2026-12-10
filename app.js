(function () {
  'use strict';

  const STORAGE_CACHE_KEY = 'shoot_schedule_cache_v1';
  const STORAGE_API_KEY = 'shoot_schedule_api_url';
  const STORAGE_SHEET_KEY = 'shoot_schedule_sheet_url';
  const STORAGE_THEME_KEY = 'shoot_schedule_theme';
  const STORAGE_TOKEN_KEY = 'shoot_schedule_token_v1';
  const STORAGE_USER_KEY = 'shoot_schedule_user_v1';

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
    saving: false
  };

  const el = {};

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    cacheDom();
    applyTheme(localStorage.getItem(STORAGE_THEME_KEY) || 'dark');
    bindEvents();
    updateSheetLink();
    loadInitialData();
    bindGlobalUx();
    registerPwa();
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
    // Esc closes the top-most open modal
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach(m => closeModal(m.id));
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
      'userBadge', 'syncBadge', 'sheetLink', 'btnAddAvail', 'btnAddShoot', 'btnTheme', 'btnLogout', 'btnSettings',
      'btnMyShoots', 'searchInput', 'personFilter', 'areaFilter', 'btnRefresh',
      'btnPrevDay', 'btnToday', 'btnTomorrow', 'btnNextDay', 'dayPicker', 'dayHumanLabel', 'dayStats',
      'btnCopyDay', 'btnPrintDay',
      'btnAddAvailDay', 'dayAvailList', 'dayShootsList',
      'btnPrevMonth', 'btnThisMonth', 'btnNextMonth', 'monthLabel', 'btnMonthGrid', 'btnMonthList',
      'monthGridWrap', 'monthDayPreview', 'monthListWrap',
      'mobileBottomNav', 'btnMobileAddShoot',
      'peopleRolePills', 'peoplePeriodSwitch', 'peopleList',
      'shootModal', 'shootModalTitle', 'shootForm', 'fShootId', 'fDate', 'fTime', 'fTitle', 'fAddress',
      'addressPresets', 'contactPresets',
      'fStatus', 'fArea', 'conflictBox', 'fOperatorsChips', 'fCorrespondentsChips', 'fProducersChips',
      'fContact', 'fNotes', 'btnDeleteShoot', 'btnDuplicateShoot', 'btnMoveTomorrow',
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
    el.btnAddAvail.addEventListener('click', () => openAvailModal());
    el.btnAddAvailDay.addEventListener('click', () => openAvailModal(null, state.selectedDateIso));

    // Theme & Settings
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
    el.shootForm.addEventListener('submit', handleSaveShoot);
    el.btnDeleteShoot.addEventListener('click', handleDeleteShoot);
    el.btnDuplicateShoot.addEventListener('click', duplicateCurrentShoot);
    el.btnMoveTomorrow.addEventListener('click', moveCurrentShootNextDay);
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
    });
  }

  // ============================================================================
  // DATA LOADING & API
  // ============================================================================

  function getApiUrl() {
    return (localStorage.getItem(STORAGE_API_KEY) || (window.APP_CONFIG && window.APP_CONFIG.API_URL) || '').trim();
  }

  function getSheetUrl() {
    return (localStorage.getItem(STORAGE_SHEET_KEY) || (window.APP_CONFIG && window.APP_CONFIG.SPREADSHEET_URL) || '').trim();
  }

  function updateSheetLink() {
    const url = getSheetUrl();
    if (url) {
      el.sheetLink.href = url;
      el.sheetLink.classList.remove('hidden');
    } else {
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
  }

  function clearAuthAndShowLogin(message) {
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    localStorage.removeItem(STORAGE_USER_KEY);
    localStorage.removeItem(STORAGE_CACHE_KEY);
    state.user = null;
    state.shoots = [];
    state.availability = [];
    state.staff = { operators: [], correspondents: [], producers: [], all: [] };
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
      applySnapshot(data);
      saveCache(data);
      showAppShell();
      el.dayPicker.value = state.selectedDateIso;
      renderAll();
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
    fetchRemoteData(false);
  }

  async function fetchRemoteData(showNotification) {
    const apiUrl = getApiUrl();
    const token = getToken();
    if (!apiUrl || !token) {
      clearAuthAndShowLogin('');
      return;
    }

    setSyncStatus('syncing', 'Обновление...');
    try {
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'getSnapshot', token, clientVersion: state.dataVersion || '' })
      });
      const data = await res.json();
      if (data.unauthorized) {
        clearAuthAndShowLogin(data.error || 'Сессия истекла, войдите снова');
        return;
      }
      if (!data.ok) throw new Error(data.error || 'Ошибка API');
      if (data.notModified) {
        setSyncStatus('online', 'Синхронизировано');
        if (showNotification) showToast('У вас актуальные данные');
        return;
      }
      if (data.user) {
        state.user = data.user;
        localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(data.user));
        showAppShell();
      }
      applySnapshot(data);
      saveCache(data);
      renderAll();
      setSyncStatus('online', 'Синхронизировано');
      if (showNotification) showToast('Данные обновлены');
    } catch (err) {
      console.error(err);
      if (!navigator.onLine) {
        setSyncStatus('demo', 'Офлайн (кэш)');
      } else {
        setSyncStatus('error', 'Ошибка связи');
      }
      if (showNotification) showToast('Не удалось обновить: ' + err.message);
    }
  }

  async function postApi(action, payload) {
    const apiUrl = getApiUrl();
    const token = getToken();
    if (!apiUrl || !token) {
      clearAuthAndShowLogin('Требуется вход');
      return false;
    }

    if (state.saving) return false;
    state.saving = true;
    document.body.classList.add('is-saving');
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
      if (!data.ok) throw new Error(data.error || 'Ошибка сохранения');
      applySnapshot(data);
      saveCache(data);
      renderAll();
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
    }
  }

  function applySnapshot(data) {
    state.shoots = Array.isArray(data.shoots) ? data.shoots : [];
    state.availability = Array.isArray(data.availability) ? data.availability : [];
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

  function setSyncStatus(type, text) {
    el.syncBadge.className = 'sync-badge sync-' + type;
    el.syncBadge.textContent = text;
  }

  // ============================================================================
  // RENDERING
  // ============================================================================

  function renderAll() {
    renderActiveView();
  }

  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tab, .mb-nav-btn').forEach(b => {
      const active = b.dataset.tab === tab;
      b.classList.toggle('active', active);
      if (b.hasAttribute('aria-selected')) b.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById('view-' + tab).classList.add('active');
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

  function renderDay() {
    const ruDate = toRuDate(state.selectedDateIso);
    el.dayPicker.value = state.selectedDateIso;
    el.dayHumanLabel.textContent = formatHumanDate(state.selectedDateIso);

    const avails = state.availability.filter(a => a.date === ruDate && (!state.personFilter || a.person === state.personFilter));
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
      el.dayShootsList.innerHTML = `
        <div class="empty-state">
          <p>На ${esc(ruDate)} съёмок не найдено.</p>
          <button class="btn btn-primary" type="button" id="btnEmptyAdd">+ Добавить съёмку на этот день</button>
        </div>
      `;
      const btn = document.getElementById('btnEmptyAdd');
      if (btn) btn.addEventListener('click', () => openShootModal(null, state.selectedDateIso));
      return;
    }

    el.dayShootsList.innerHTML = shoots.map(renderShootCard).join('');
    attachShootCardListeners(el.dayShootsList);
  }

  function renderShootCard(s) {
    const stClass = statusCardClass(s.status);
    const stBadge = statusBadgeClass(s.status);
    const timeHtml = s.time
      ? `<span class="time-badge">${esc(s.time)}</span>`
      : `<span class="time-badge all-day">Без времени</span>`;

    const crewTags = [];
    splitNames(s.operator).forEach(n => crewTags.push(`<span class="crew-tag"><strong>Оп:</strong>${esc(n)}</span>`));
    splitNames(s.correspondent).forEach(n => crewTags.push(`<span class="crew-tag"><strong>Кор:</strong>${esc(n)}</span>`));
    splitNames(s.producer).forEach(n => crewTags.push(`<span class="crew-tag"><strong>Прод:</strong>${esc(n)}</span>`));

    return `
      <article class="shoot-card ${stClass}" data-id="${esc(s.id)}">
        <div class="shoot-top">
          <div class="shoot-time-area">
            ${timeHtml}
            ${s.area ? `<span class="area-badge">${esc(s.area)}</span>` : ''}
          </div>
          <button type="button" class="status-btn ${stBadge}" data-toggle-status="${esc(s.id)}" title="Нажмите для смены статуса">
            ${esc(s.status || 'В процессе')}
          </button>
        </div>
        <h3 class="shoot-title" data-edit-shoot="${esc(s.id)}">${esc(s.title)}</h3>
        ${s.address ? `<div class="shoot-address">📍 ${esc(s.address)}</div>` : ''}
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

  function attachShootCardListeners(container) {
    container.querySelectorAll('[data-edit-shoot]').forEach(node => {
      node.addEventListener('click', () => {
        const s = state.shoots.find(x => x.id === node.dataset.editShoot);
        if (s) openShootModal(s);
      });
    });
    container.querySelectorAll('[data-toggle-status]').forEach(btn => {
      btn.addEventListener('click', async e => {
        e.stopPropagation();
        const s = state.shoots.find(x => x.id === btn.dataset.toggleStatus);
        if (!s) return;
        const nextStatus = s.status === 'Выполнена' ? 'В процессе' : 'Выполнена';
        const updated = Object.assign({}, s, { status: nextStatus });
        const ok = await postApi('updateShoot', { data: updated });
        if (ok) showToast(`Статус: ${nextStatus}`);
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
        <div class="${classes.join(' ')}" data-cal-iso="${iso}">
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
      cell.addEventListener('click', () => {
        const iso = cell.dataset.calIso;
        if (window.innerWidth <= 720) {
          state.selectedDateIso = iso;
          renderMonth();
        } else {
          setDay(iso);
          switchTab('day');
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
    const suffix = '.' + mm + '.' + yyyy;
    const monthShoots = sortShoots(shoots.filter(s => s.date && s.date.endsWith(suffix)));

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
      const pAvails = avails.filter(a => a.person === p.name);

      return `
        <div class="person-card">
          <div class="person-head">
            <div>
              <div class="person-name">${esc(p.name)}</div>
              <div class="person-role">${esc(p.role)}</div>
            </div>
            <span class="area-badge">${pShoots.length} съём.</span>
          </div>
          ${pAvails.map(a => `<div class="avail-chip" data-avail-id="${esc(a.id)}"><strong>${esc(a.date)}:</strong> ${esc(a.comment)}</div>`).join('')}
          <div class="person-items">
            ${pShoots.length === 0
              ? '<span class="avail-empty">Съёмок нет</span>'
              : pShoots.map(s => `
                  <div class="person-shoot-row" data-edit-shoot="${esc(s.id)}">
                    <div><strong>${esc(s.date)} ${esc(s.time || 'без времени')}</strong> · ${esc(s.area || '')}</div>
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

  function openShootModal(shoot, defaultIsoDate) {
    const isEdit = Boolean(shoot);
    el.shootModalTitle.textContent = isEdit ? 'Редактировать съёмку' : 'Новая съёмка';
    el.btnDeleteShoot.classList.toggle('hidden', !isEdit);
    el.btnDuplicateShoot.classList.toggle('hidden', !isEdit);
    el.btnMoveTomorrow.classList.toggle('hidden', !isEdit);

    el.fShootId.value = isEdit ? shoot.id : '';
    el.fDate.value = isEdit ? toIsoDate(shoot.date) : (defaultIsoDate || state.selectedDateIso);
    el.fTime.value = isEdit ? (shoot.time || '') : '';
    el.fTitle.value = isEdit ? (shoot.title || '') : '';
    el.fAddress.value = isEdit ? (shoot.address || '') : '';
    el.fStatus.value = isEdit ? (shoot.status || 'В процессе') : 'В процессе';
    el.fArea.value = isEdit ? (shoot.area || 'Норильск') : 'Норильск';
    el.fContact.value = isEdit ? (shoot.contact || '') : '';
    el.fNotes.value = isEdit ? (shoot.notes || '') : '';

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

  function parseTimeInterval(timeStr) {
    const matches = String(timeStr || '').match(/(\d{1,2}):(\d{2})/g);
    if (!matches || matches.length === 0) return null;
    const toMin = str => {
      const parts = str.split(':');
      return Number(parts[0]) * 60 + Number(parts[1]);
    };
    const start = toMin(matches[0]);
    const end = matches.length >= 2 ? Math.max(toMin(matches[1]), start + 30) : start + 90;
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

  async function handleSaveShoot(e) {
    e.preventDefault();
    const id = el.fShootId.value;
    const data = {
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

    if (!data.date || !data.title) return;
    const ok = await postApi(id ? 'updateShoot' : 'addShoot', { data });
    if (ok) {
      closeModal('shootModal');
      setDay(el.fDate.value);
      showToast(id ? 'Съёмка обновлена' : 'Съёмка добавлена');
    }
  }

  function duplicateCurrentShoot() {
    el.fShootId.value = '';
    el.shootModalTitle.textContent = 'Копия съёмки';
    el.fStatus.value = 'В процессе';
    el.btnDeleteShoot.classList.add('hidden');
    el.btnDuplicateShoot.classList.add('hidden');
    el.btnMoveTomorrow.classList.add('hidden');
    refreshModalCrewState();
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
    const ok = await postApi('deleteShoot', { id });
    if (ok) {
      closeModal('shootModal');
      showToast('Съёмка удалена');
    }
  }

  function openAvailModal(item, defaultIso) {
    const isEdit = Boolean(item);
    el.btnDeleteAvail.classList.toggle('hidden', !isEdit);
    el.fAvailId.value = isEdit ? item.id : '';
    el.fAvailDate.value = isEdit ? toIsoDate(item.date) : (defaultIso || state.selectedDateIso);

    const all = state.staff.all || [];
    el.fAvailPerson.innerHTML = all.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    if (isEdit && item.person) {
      el.fAvailPerson.value = item.person;
    } else if (!isEdit && state.user && state.user.name && all.includes(state.user.name)) {
      el.fAvailPerson.value = state.user.name;
    }

    el.fAvailRole.value = isEdit ? (item.role || guessRole(item.person)) : guessRole(el.fAvailPerson.value);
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
    const ok = await postApi(id ? 'updateAvailability' : 'addAvailability', { data });
    if (ok) {
      closeModal('availModal');
      showToast('Занятость сохранена');
    }
  }

  async function handleDeleteAvail() {
    const id = el.fAvailId.value;
    if (!id) return;
    if (!confirm('Удалить запись о занятости?')) return;
    const ok = await postApi('deleteAvailability', { id });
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
    const api = el.fApiUrl.value.trim();
    const sheet = el.fSheetUrl.value.trim();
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

  function openModal(id) { document.getElementById(id).classList.remove('hidden'); }
  function closeModal(id) { document.getElementById(id).classList.add('hidden'); }

  // ============================================================================
  // DATE & TEXT HELPERS
  // ============================================================================

  function setDay(iso) {
    state.selectedDateIso = iso;
    const d = isoToDateObj(iso);
    if (d) {
      state.selectedMonth = d.getMonth();
      state.selectedYear = d.getFullYear();
    }
    renderActiveView();
  }

  function shiftDay(delta) {
    const d = isoToDateObj(state.selectedDateIso) || new Date();
    d.setDate(d.getDate() + delta);
    setDay(dateObjToIso(d));
  }

  function shiftMonth(delta) {
    const d = new Date(state.selectedYear, state.selectedMonth + delta, 1);
    state.selectedMonth = d.getMonth();
    state.selectedYear = d.getFullYear();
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
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  }

  function toRuDate(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
  }

  function toIsoDate(ru) {
    const m = String(ru || '').match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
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
    const m = String(timeStr || '').match(/(\d{1,2}):(\d{2})/);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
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
    return roles.length ? roles.join(' / ') : 'Оператор';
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
      .replace(/"/g, '&quot;');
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
})();
