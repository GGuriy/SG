(function () {
  'use strict';

  const STORAGE_CACHE_KEY = 'shoot_schedule_cache_v1';
  const STORAGE_API_KEY = 'shoot_schedule_api_url';
  const STORAGE_SHEET_KEY = 'shoot_schedule_sheet_url';
  const STORAGE_THEME_KEY = 'shoot_schedule_theme';

  const DEMO_DATA = {
    updatedAt: new Date().toISOString(),
    staff: {
      operators: ['Голубев Юрий', 'Желудков Никита', 'Зверев Геннадий', 'Казак Андрей', 'Казак Олег', 'Ульянов Александр', 'Усачёв Иван'],
      correspondents: ['Алексеева Екатерина', 'Говорун Софья', 'Дикхауф Ксения', 'Костицына Дарина', 'Спиридонова Вероника', 'Столяр Светлана'],
      producers: ['Григоренко Владислава', 'Картавцев Андрей', 'Мальсагова Асет', 'Томилина Анна', 'Трофимов Максим', 'Ферапонтова Светлана', 'Алексеева Екатерина'],
      all: ['Алексеева Екатерина', 'Говорун Софья', 'Голубев Юрий', 'Григоренко Владислава', 'Дикхауф Ксения', 'Желудков Никита', 'Зверев Геннадий', 'Казак Андрей', 'Казак Олег', 'Картавцев Андрей', 'Костицына Дарина', 'Мальсагова Асет', 'Спиридонова Вероника', 'Столяр Светлана', 'Томилина Анна', 'Трофимов Максим', 'Ульянов Александр', 'Усачёв Иван', 'Ферапонтова Светлана']
    },
    shoots: [
      { id: 'demo_1', date: todayRu(0), time: '11:00', status: 'В процессе', title: 'Заседание комиссии НГСД по БиС', area: 'Норильск', operator: 'Казак Олег', correspondent: 'Алексеева Екатерина', producer: 'Григоренко Владислава', contact: '', notes: '' },
      { id: 'demo_2', date: todayRu(0), time: '16:00', status: 'В процессе', title: 'Съёмка многодетной семьи для сюжета про подарки новорождённым', area: 'Норильск', operator: 'Казак Андрей', correspondent: 'Алексеева Екатерина', producer: 'Алексеева Екатерина', contact: '', notes: 'Адрес: Талнахская, д. 10А' },
      { id: 'demo_3', date: todayRu(0), time: '', status: 'В процессе', title: '"Правила Холода". КЦЗ', area: 'Норильск', operator: 'Желудков Никита, Ульянов Александр', correspondent: '', producer: '', contact: '', notes: 'Адрес: Медный завод или Z-clinic на Севастопольской' },
      { id: 'demo_4', date: todayRu(1), time: '10:00', status: 'В процессе', title: 'Открытие ледового городка (пример)', area: 'Талнах', operator: 'Голубев Юрий', correspondent: 'Говорун Софья', producer: 'Мальсагова Асет', contact: '+7 913 000 00 00', notes: 'Взять петли и запасной аккумулятор' }
    ],
    availability: [
      { id: 'demo_av1', date: todayRu(0), person: 'Костицына Дарина', role: 'Корреспондент', comment: 'Выходной' },
      { id: 'demo_av2', date: todayRu(0), person: 'Голубев Юрий', role: 'Оператор', comment: 'До 16:30 (за переработку)' }
    ]
  };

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
    isDemo: true,
    syncing: false
  };

  const el = {};

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    cacheDom();
    applyTheme(localStorage.getItem(STORAGE_THEME_KEY) || 'dark');
    bindEvents();
    updateSheetLink();
    loadInitialData();
  }

  function cacheDom() {
    const ids = [
      'syncBadge', 'sheetLink', 'btnAddAvail', 'btnAddShoot', 'btnTheme', 'btnSettings',
      'setupBanner', 'btnOpenSettingsFromBanner', 'searchInput', 'personFilter', 'areaFilter', 'btnRefresh',
      'btnPrevDay', 'btnToday', 'btnTomorrow', 'btnNextDay', 'dayPicker', 'dayHumanLabel', 'dayStats',
      'btnAddAvailDay', 'dayAvailList', 'dayShootsList',
      'btnPrevMonth', 'btnThisMonth', 'btnNextMonth', 'monthLabel', 'btnMonthGrid', 'btnMonthList',
      'monthGridWrap', 'monthListWrap',
      'peopleRolePills', 'peoplePeriodSwitch', 'peopleList',
      'shootModal', 'shootModalTitle', 'shootForm', 'fShootId', 'fDate', 'fTime', 'fTitle',
      'fStatus', 'fArea', 'conflictBox', 'fOperatorsChips', 'fCorrespondentsChips', 'fProducersChips',
      'fContact', 'fNotes', 'btnDeleteShoot',
      'availModal', 'availForm', 'fAvailId', 'fAvailDate', 'fAvailPerson', 'fAvailRole', 'fAvailComment',
      'availPresets', 'btnDeleteAvail',
      'settingsModal', 'settingsForm', 'fApiUrl', 'fSheetUrl', 'btnClearLocalApi', 'toast'
    ];
    ids.forEach(id => { el[id] = document.getElementById(id); });
  }

  function bindEvents() {
    // Tabs
    document.querySelectorAll('.tab').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Global filters
    el.searchInput.addEventListener('input', e => {
      state.search = e.target.value.trim().toLowerCase();
      renderActiveView();
    });
    el.personFilter.addEventListener('change', e => {
      state.personFilter = e.target.value;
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
    el.btnTheme.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'dark';
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });
    el.btnSettings.addEventListener('click', openSettingsModal);
    el.btnOpenSettingsFromBanner.addEventListener('click', openSettingsModal);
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
    el.fDate.addEventListener('change', updateConflictWarnings);
    el.fTime.addEventListener('input', updateConflictWarnings);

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

  function loadInitialData() {
    const apiUrl = getApiUrl();
    state.isDemo = !apiUrl;
    el.setupBanner.classList.toggle('hidden', !state.isDemo);

    // 1. Instant render from localStorage cache
    try {
      const cached = localStorage.getItem(STORAGE_CACHE_KEY);
      if (cached) {
        applySnapshot(JSON.parse(cached));
      } else {
        applySnapshot(DEMO_DATA);
      }
    } catch (_) {
      applySnapshot(DEMO_DATA);
    }

    el.dayPicker.value = state.selectedDateIso;
    renderAll();

    // 2. Background sync if API URL is set
    if (apiUrl) {
      fetchRemoteData(false);
    } else {
      setSyncStatus('demo', 'Демо-режим');
    }
  }

  async function fetchRemoteData(showNotification) {
    const apiUrl = getApiUrl();
    if (!apiUrl) {
      setSyncStatus('demo', 'Демо-режим');
      return;
    }

    setSyncStatus('syncing', 'Обновление...');
    try {
      const res = await fetch(apiUrl, { method: 'GET', cache: 'no-store' });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Ошибка API');
      applySnapshot(data);
      saveCache(data);
      renderAll();
      setSyncStatus('online', 'Синхронизировано');
      if (showNotification) showToast('Данные обновлены');
    } catch (err) {
      console.error(err);
      setSyncStatus('error', 'Ошибка связи');
      if (showNotification) showToast('Не удалось обновить: ' + err.message);
    }
  }

  async function postApi(action, payload) {
    const apiUrl = getApiUrl();
    if (!apiUrl) {
      // Demo mode local mutation
      mutateLocalDemo(action, payload);
      const snap = { updatedAt: new Date().toISOString(), shoots: state.shoots, availability: state.availability, staff: state.staff };
      saveCache(snap);
      renderAll();
      return true;
    }

    setSyncStatus('syncing', 'Сохранение...');
    try {
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ action: action }, payload))
      });
      const data = await res.json();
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
    }
  }

  function mutateLocalDemo(action, payload) {
    if (action === 'addShoot') {
      const d = Object.assign({ id: 'sh_' + Date.now() }, payload.data);
      state.shoots.push(d);
    } else if (action === 'updateShoot') {
      const idx = state.shoots.findIndex(s => s.id === payload.data.id);
      if (idx >= 0) state.shoots[idx] = Object.assign({}, state.shoots[idx], payload.data);
    } else if (action === 'deleteShoot') {
      state.shoots = state.shoots.filter(s => s.id !== payload.id);
    } else if (action === 'addAvailability') {
      state.availability.push(Object.assign({ id: 'av_' + Date.now() }, payload.data));
    } else if (action === 'updateAvailability') {
      const idx = state.availability.findIndex(a => a.id === payload.data.id);
      if (idx >= 0) state.availability[idx] = Object.assign({}, state.availability[idx], payload.data);
    } else if (action === 'deleteAvailability') {
      state.availability = state.availability.filter(a => a.id !== payload.id);
    }
  }

  function applySnapshot(data) {
    state.shoots = Array.isArray(data.shoots) ? data.shoots : [];
    state.availability = Array.isArray(data.availability) ? data.availability : [];
    state.staff = data.staff || { operators: [], correspondents: [], producers: [], all: [] };
    populatePersonFilter();
  }

  function saveCache(data) {
    try {
      localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify({
        updatedAt: data.updatedAt,
        shoots: data.shoots,
        availability: data.availability,
        staff: data.staff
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
    document.querySelectorAll('.tab').forEach(b => {
      const active = b.dataset.tab === tab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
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

  function getFilteredShoots() {
    return state.shoots.filter(s => {
      if (state.areaFilter && s.area !== state.areaFilter) return false;
      if (state.personFilter) {
        const crew = [...splitNames(s.operator), ...splitNames(s.correspondent), ...splitNames(s.producer)];
        if (!crew.includes(state.personFilter)) return false;
      }
      if (state.search) {
        const hay = [s.title, s.area, s.operator, s.correspondent, s.producer, s.contact, s.notes].join(' ').toLowerCase();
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
      : `<span class="time-badge all-day">В течение дня</span>`;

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
      el.monthListWrap.classList.remove('hidden');
      renderMonthList(shoots);
      return;
    }

    el.monthGridWrap.classList.remove('hidden');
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

      const itemsHtml = dayShoots.slice(0, 3).map(s => {
        const cls = s.status === 'Выполнена' ? 'done' : (s.status === 'Отменена' ? 'cancelled' : '');
        const label = (s.time ? s.time + ' ' : '') + s.title;
        return `<div class="cal-item ${cls}" title="${esc(label)}">${esc(label)}</div>`;
      }).join('');
      const moreHtml = dayShoots.length > 3 ? `<div class="cal-more">+ ещё ${dayShoots.length - 3}</div>` : '';

      html += `
        <div class="${classes.join(' ')}" data-cal-iso="${iso}">
          <div class="cal-cell-head">
            <span>${d.getDate()}</span>
            ${dayAvailCount ? `<span class="cal-avail-dot" title="Выходные/ограничения">👤 ${dayAvailCount}</span>` : ''}
          </div>
          <div class="cal-items">${itemsHtml}${moreHtml}</div>
        </div>
      `;
    }
    html += '</div>';
    el.monthGridWrap.innerHTML = html;

    el.monthGridWrap.querySelectorAll('[data-cal-iso]').forEach(cell => {
      cell.addEventListener('click', () => {
        setDay(cell.dataset.calIso);
        switchTab('day');
      });
    });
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
                    <div><strong>${esc(s.date)} ${esc(s.time || 'весь день')}</strong> · ${esc(s.area || '')}</div>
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

    el.fShootId.value = isEdit ? shoot.id : '';
    el.fDate.value = isEdit ? toIsoDate(shoot.date) : (defaultIsoDate || state.selectedDateIso);
    el.fTime.value = isEdit ? (shoot.time || '') : '';
    el.fTitle.value = isEdit ? (shoot.title || '') : '';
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

  function renderChipPicker(container, options, selected) {
    const selectedSet = new Set(selected);
    const merged = Array.from(new Set([...options, ...selected]));
    container.innerHTML = merged.map(name => `
      <button type="button" class="chip-opt ${selectedSet.has(name) ? 'selected' : ''}" data-name="${esc(name)}">${esc(name)}</button>
    `).join('');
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

  function updateConflictWarnings() {
    const iso = el.fDate.value;
    if (!iso) { el.conflictBox.classList.add('hidden'); return; }
    const ru = toRuDate(iso);
    const editId = el.fShootId.value;
    const timeMin = parseMinutes(el.fTime.value);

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
          const otherMin = parseMinutes(s.time);
          if (timeMin === null || otherMin === null || Math.abs(timeMin - otherMin) < 90) {
            warnings.push(`⚠ ${person} уже занят(а): ${s.time || 'весь день'} — «${s.title}»`);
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
    if (isEdit && item.person) el.fAvailPerson.value = item.person;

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

  function applyTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    localStorage.setItem(STORAGE_THEME_KEY, t);
    if (el.btnTheme) {
      el.btnTheme.textContent = t === 'dark' ? '☀️' : '🌙';
      el.btnTheme.title = t === 'dark' ? 'Светлая тема' : 'Тёмная тема';
    }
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
