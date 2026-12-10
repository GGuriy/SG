/**
 * Расписание съёмок — Новостная редакция
 * Google Apps Script:
 * 1) JSON API (doGet / doPost) для быстрого сайта на GitHub Pages
 * 2) setupAndOptimizeSheet() — одноразовая оптимизация и причёсывание таблицы для работы на ПК
 *
 * Как подключить:
 * 1. Откройте вашу Google Таблицу -> Расширения -> Apps Script.
 * 2. Вставьте весь этот код в Code.gs и сохраните (Ctrl+S).
 * 3. Выберите функцию setupAndOptimizeSheet сверху и нажмите «Выполнить» (дайте разрешения).
 * 4. Нажмите «Развернуть» -> «Новое развёртывание» -> Тип: «Веб-приложение»:
 *    - Выполнять от имени: Меня
 *    - У кого есть доступ: Все (Anyone)
 * 5. Скопируйте URL веб-приложения и вставьте его в config.js (или в настройки на сайте).
 */

const SHEET_SHOOTS = 'Расписание съёмок';
const SHEET_AVAIL = 'Занятость сотрудников';
const SHEET_STAFF = 'Сотрудники';
const SHEET_TODAY_VIEW = 'Просмотр по дате';

const STATUS_OPTIONS = ['В процессе', 'Выполнена', 'Перенесена', 'Отменена'];
const AREA_OPTIONS = ['Норильск', 'Талнах', 'Кайеркан', 'Оганер', 'Дудинка', 'Другое'];

// ============================================================================
// WEB APP API (GitHub Pages <-> Google Sheets)
// ============================================================================

function doGet(e) {
  try {
    const payload = buildSnapshot_();
    return jsonResponse_(payload);
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = body.action;

    if (!action) {
      return jsonResponse_({ ok: false, error: 'Missing action' });
    }

    let result = null;
    switch (action) {
      case 'addShoot':
        result = addShoot_(body.data || {});
        break;
      case 'updateShoot':
        result = updateShoot_(body.data || {});
        break;
      case 'deleteShoot':
        result = deleteById_(SHEET_SHOOTS, 11, body.id);
        break;
      case 'addAvailability':
        result = addAvailability_(body.data || {});
        break;
      case 'updateAvailability':
        result = updateAvailability_(body.data || {});
        break;
      case 'deleteAvailability':
        result = deleteById_(SHEET_AVAIL, 5, body.id);
        break;
      case 'addStaff':
        result = addStaff_(body.data || {});
        break;
      default:
        return jsonResponse_({ ok: false, error: 'Unknown action: ' + action });
    }

    const snapshot = buildSnapshot_();
    snapshot.actionResult = result;
    return jsonResponse_(snapshot);
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  } finally {
    lock.releaseLock();
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ============================================================================
// DATA READERS
// ============================================================================

function buildSnapshot_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tz = ss.getSpreadsheetTimeZone() || 'Asia/Krasnoyarsk';

  const shootsSheet = ss.getSheetByName(SHEET_SHOOTS);
  const availSheet = ss.getSheetByName(SHEET_AVAIL);
  const staffSheet = ss.getSheetByName(SHEET_STAFF);

  const shoots = shootsSheet ? readShoots_(shootsSheet, tz) : [];
  const availability = availSheet ? readAvailability_(availSheet, tz) : [];
  const staff = staffSheet ? readStaff_(staffSheet) : { operators: [], correspondents: [], producers: [], all: [] };

  return {
    ok: true,
    updatedAt: new Date().toISOString(),
    shoots: shoots,
    availability: availability,
    staff: staff
  };
}

function readShoots_(sheet, tz) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const maxCols = Math.max(sheet.getLastColumn(), 11);
  const values = sheet.getRange(2, 1, lastRow - 1, maxCols).getValues();
  const list = [];

  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    const dateStr = formatDateCell_(r[0], tz);
    const title = String(r[3] || '').trim();
    if (!dateStr && !title) continue;

    let id = String(r[10] || '').trim();
    if (!id) {
      id = 'sh_' + Utilities.getUuid().slice(0, 12);
      sheet.getRange(i + 2, 11).setValue(id);
    }

    list.push({
      id: id,
      row: i + 2,
      date: dateStr,
      time: formatTimeCell_(r[1], tz),
      status: String(r[2] || 'В процессе').trim() || 'В процессе',
      title: title,
      area: String(r[4] || '').trim(),
      operator: String(r[5] || '').trim(),
      correspondent: String(r[6] || '').trim(),
      producer: String(r[7] || '').trim(),
      contact: String(r[8] || '').trim(),
      notes: String(r[9] || '').trim()
    });
  }
  return list;
}

function readAvailability_(sheet, tz) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const maxCols = Math.max(sheet.getLastColumn(), 5);
  const values = sheet.getRange(2, 1, lastRow - 1, maxCols).getValues();
  const list = [];

  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    const dateStr = formatDateCell_(r[0], tz);
    const person = String(r[1] || '').trim();
    if (!dateStr && !person) continue;

    let id = String(r[4] || '').trim();
    if (!id) {
      id = 'av_' + Utilities.getUuid().slice(0, 12);
      sheet.getRange(i + 2, 5).setValue(id);
    }

    list.push({
      id: id,
      row: i + 2,
      date: dateStr,
      person: person,
      role: String(r[2] || '').trim(),
      comment: String(r[3] || '').trim()
    });
  }
  return list;
}

function readStaff_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return { operators: [], correspondents: [], producers: [], all: [] };
  }
  const values = sheet.getRange(2, 1, lastRow - 1, 4).getValues();
  const operators = [];
  const correspondents = [];
  const producers = [];
  const allSet = new Set();

  for (let i = 0; i < values.length; i++) {
    const op = String(values[i][0] || '').trim();
    const cor = String(values[i][1] || '').trim();
    const prod = String(values[i][2] || '').trim();
    const all = String(values[i][3] || '').trim();

    if (op) { operators.push(op); allSet.add(op); }
    if (cor) { correspondents.push(cor); allSet.add(cor); }
    if (prod) { producers.push(prod); allSet.add(prod); }
    if (all) { allSet.add(all); }
  }

  return {
    operators: uniqueSorted_(operators),
    correspondents: uniqueSorted_(correspondents),
    producers: uniqueSorted_(producers),
    all: Array.from(allSet).sort(function (a, b) { return a.localeCompare(b, 'ru'); })
  };
}

// ============================================================================
// DATA WRITERS
// ============================================================================

function addShoot_(d) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_SHOOTS);
  if (!sheet) throw new Error('Не найден лист "' + SHEET_SHOOTS + '"');

  const id = d.id || ('sh_' + Utilities.getUuid().slice(0, 12));
  const rowValues = [
    String(d.date || '').trim(),
    String(d.time || '').trim(),
    String(d.status || 'В процессе').trim() || 'В процессе',
    String(d.title || '').trim(),
    String(d.area || 'Норильск').trim(),
    String(d.operator || '').trim(),
    String(d.correspondent || '').trim(),
    String(d.producer || '').trim(),
    String(d.contact || '').trim(),
    String(d.notes || '').trim(),
    id
  ];

  const nextRow = Math.max(sheet.getLastRow() + 1, 2);
  const range = sheet.getRange(nextRow, 1, 1, 11);
  range.setNumberFormat('@');
  range.setValues([rowValues]);

  // Формат даты и времени как в таблице
  if (rowValues[0]) {
    const parsed = parseRuDate_(rowValues[0]);
    if (parsed) {
      sheet.getRange(nextRow, 1).setValue(parsed).setNumberFormat('dd.MM.yyyy');
    }
  }

  sortShootsSheet_(sheet);
  return { id: id };
}

function updateShoot_(d) {
  if (!d.id) throw new Error('Missing shoot id');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_SHOOTS);
  if (!sheet) throw new Error('Не найден лист "' + SHEET_SHOOTS + '"');

  ensureIds_(sheet, 11, 'sh_');
  const rowIndex = findRowById_(sheet, 11, d.id);
  if (rowIndex < 2) throw new Error('Съёмка не найдена (id=' + d.id + ')');

  const rowValues = [
    String(d.date || '').trim(),
    String(d.time || '').trim(),
    String(d.status || 'В процессе').trim() || 'В процессе',
    String(d.title || '').trim(),
    String(d.area || '').trim(),
    String(d.operator || '').trim(),
    String(d.correspondent || '').trim(),
    String(d.producer || '').trim(),
    String(d.contact || '').trim(),
    String(d.notes || '').trim(),
    d.id
  ];

  sheet.getRange(rowIndex, 2, 1, 10).setNumberFormat('@');
  sheet.getRange(rowIndex, 1, 1, 11).setValues([rowValues]);

  const parsed = parseRuDate_(rowValues[0]);
  if (parsed) {
    sheet.getRange(rowIndex, 1).setValue(parsed).setNumberFormat('dd.MM.yyyy');
  }

  sortShootsSheet_(sheet);
  return { id: d.id };
}

function addAvailability_(d) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_AVAIL);
  if (!sheet) throw new Error('Не найден лист "' + SHEET_AVAIL + '"');

  const id = d.id || ('av_' + Utilities.getUuid().slice(0, 12));
  const nextRow = Math.max(sheet.getLastRow() + 1, 2);

  const rowValues = [
    String(d.date || '').trim(),
    String(d.person || '').trim(),
    String(d.role || '').trim(),
    String(d.comment || '').trim(),
    id
  ];

  sheet.getRange(nextRow, 1, 1, 5).setValues([rowValues]);
  const parsed = parseRuDate_(rowValues[0]);
  if (parsed) {
    sheet.getRange(nextRow, 1).setValue(parsed).setNumberFormat('dd.MM.yyyy');
  }

  sortAvailSheet_(sheet);
  return { id: id };
}

function updateAvailability_(d) {
  if (!d.id) throw new Error('Missing availability id');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_AVAIL);
  if (!sheet) throw new Error('Не найден лист "' + SHEET_AVAIL + '"');

  ensureIds_(sheet, 5, 'av_');
  const rowIndex = findRowById_(sheet, 5, d.id);
  if (rowIndex < 2) throw new Error('Запись занятости не найдена');

  const rowValues = [
    String(d.date || '').trim(),
    String(d.person || '').trim(),
    String(d.role || '').trim(),
    String(d.comment || '').trim(),
    d.id
  ];

  sheet.getRange(rowIndex, 1, 1, 5).setValues([rowValues]);
  const parsed = parseRuDate_(rowValues[0]);
  if (parsed) {
    sheet.getRange(rowIndex, 1).setValue(parsed).setNumberFormat('dd.MM.yyyy');
  }

  sortAvailSheet_(sheet);
  return { id: d.id };
}

function deleteById_(sheetName, idCol, id) {
  if (!id) throw new Error('Missing id');
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('Не найден лист "' + sheetName + '"');

  ensureIds_(sheet, idCol, sheetName === SHEET_SHOOTS ? 'sh_' : 'av_');
  const rowIndex = findRowById_(sheet, idCol, id);
  if (rowIndex < 2) throw new Error('Запись не найдена');

  sheet.deleteRow(rowIndex);
  return { deleted: id };
}

function addStaff_(d) {
  const name = String(d.name || '').trim();
  const role = String(d.role || '').trim();
  if (!name) throw new Error('Укажите ФИО сотрудника');

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_STAFF);
  if (!sheet) throw new Error('Не найден лист "' + SHEET_STAFF + '"');

  let col = 4;
  if (role === 'Оператор') col = 1;
  else if (role === 'Корреспондент') col = 2;
  else if (role === 'Продюсер') col = 3;

  appendToColumn_(sheet, col, name);
  if (col !== 4) appendToColumn_(sheet, 4, name);
  return { name: name, role: role };
}

function appendToColumn_(sheet, col, value) {
  const lastRow = Math.max(sheet.getLastRow(), 1);
  const vals = sheet.getRange(1, col, lastRow, 1).getValues();
  for (let i = 1; i < vals.length; i++) {
    if (String(vals[i][0] || '').trim().toLowerCase() === value.toLowerCase()) {
      return; // уже есть
    }
  }
  let targetRow = 2;
  for (let i = vals.length - 1; i >= 1; i--) {
    if (String(vals[i][0] || '').trim() !== '') {
      targetRow = i + 2;
      break;
    }
  }
  sheet.getRange(targetRow, col).setValue(value);
}

// ============================================================================
// ONE-TIME SETUP & PC READABILITY OPTIMIZER
// ============================================================================

/**
 * Запустите эту функцию 1 раз вручную в Apps Script:
 * - Сохраняет все ваши текущие данные
 * - Проставляет скрытые ID в последний столбец (чтобы сайт работал без сбоев)
 * - Настраивает быстрое и чистое оформление для работы на ПК в конторе
 * - Включает выпадающие списки, цветовые статусы, заморозку шапок и сортировку
 */
function setupAndOptimizeSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const shoots = ss.getSheetByName(SHEET_SHOOTS);
  const avail = ss.getSheetByName(SHEET_AVAIL);
  const staff = ss.getSheetByName(SHEET_STAFF);

  if (shoots) optimizeShootsSheet_(shoots);
  if (avail) optimizeAvailSheet_(avail);
  if (staff) optimizeStaffSheet_(staff);

  SpreadsheetApp.flush();
}

function optimizeShootsSheet_(sheet) {
  // 1. Заголовок ID в колонке K (11)
  sheet.getRange(1, 11).setValue('ID');
  ensureIds_(sheet, 11, 'sh_');

  // 2. Шапка: жирный, тёмно-синий фон, белый текст, заморозка
  const headerRange = sheet.getRange(1, 1, 1, 11);
  headerRange
    .setBackground('#1e293b')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setFontSize(10)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 34);
  sheet.setFrozenRows(1);

  // 3. Скрыть техническую колонку ID от глаз людей в конторе
  sheet.hideColumns(11);

  // 4. Комфортные ширины колонок для ПК
  const widths = [105, 95, 115, 340, 120, 160, 160, 160, 210, 280];
  for (let c = 0; c < widths.length; c++) {
    sheet.setColumnWidth(c + 1, widths[c]);
  }

  // 5. Выпадающие списки (Status и Город/район)
  const maxRows = Math.max(sheet.getMaxRows(), 300);
  const statusRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(STATUS_OPTIONS, true)
    .setAllowInvalid(true)
    .build();
  sheet.getRange(2, 3, maxRows - 1, 1).setDataValidation(statusRule);

  const areaRule = SpreadsheetApp.newDataValidation()
    .requireValueInList(AREA_OPTIONS, true)
    .setAllowInvalid(true)
    .build();
  sheet.getRange(2, 5, maxRows - 1, 1).setDataValidation(areaRule);

  // 6. Условное форматирование статусов (чистое, не режет глаз)
  const statusRange = sheet.getRange(2, 3, maxRows - 1, 1);
  const rules = [
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('Выполнена')
      .setBackground('#dcfce7').setFontColor('#166534')
      .setRanges([statusRange]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('В процессе')
      .setBackground('#dbeafe').setFontColor('#1e40af')
      .setRanges([statusRange]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('Перенесена')
      .setBackground('#fef3c7').setFontColor('#92400e')
      .setRanges([statusRange]).build(),
    SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo('Отменена')
      .setBackground('#fee2e2').setFontColor('#991b1b')
      .setRanges([statusRange]).build()
  ];
  sheet.setConditionalFormatRules(rules);

  // 7. Перенос текста и выравнивание по верху — удобно читать длинные названия
  sheet.getRange(2, 1, maxRows - 1, 10)
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP)
    .setVerticalAlignment('top')
    .setFontSize(10);

  // 8. Фильтр на шапке (если ещё нет)
  if (!sheet.getFilter()) {
    sheet.getRange(1, 1, Math.max(sheet.getLastRow(), 2), 10).createFilter();
  }

  sortShootsSheet_(sheet);
}

function optimizeAvailSheet_(sheet) {
  sheet.getRange(1, 5).setValue('ID');
  ensureIds_(sheet, 5, 'av_');

  sheet.getRange(1, 1, 1, 5)
    .setBackground('#1e293b')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 34);
  sheet.setFrozenRows(1);
  sheet.hideColumns(5);

  const widths = [110, 200, 140, 380];
  for (let c = 0; c < widths.length; c++) {
    sheet.setColumnWidth(c + 1, widths[c]);
  }
  sortAvailSheet_(sheet);
}

function optimizeStaffSheet_(sheet) {
  sheet.getRange(1, 1, 1, 4)
    .setBackground('#1e293b')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 34);
  sheet.setFrozenRows(1);

  for (let c = 1; c <= 4; c++) {
    sheet.setColumnWidth(c, 210);
  }
}

// ============================================================================
// HELPERS
// ============================================================================

function ensureIds_(sheet, idCol, prefix) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const range = sheet.getRange(2, idCol, lastRow - 1, 1);
  const vals = range.getValues();
  let changed = false;
  for (let i = 0; i < vals.length; i++) {
    if (!String(vals[i][0] || '').trim()) {
      vals[i][0] = prefix + Utilities.getUuid().slice(0, 12);
      changed = true;
    }
  }
  if (changed) {
    range.setValues(vals);
  }
}

function findRowById_(sheet, idCol, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  const vals = sheet.getRange(2, idCol, lastRow - 1, 1).getValues();
  for (let i = 0; i < vals.length; i++) {
    if (String(vals[i][0] || '').trim() === id) {
      return i + 2;
    }
  }
  return -1;
}

function sortShootsSheet_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 3) return;
  const maxCols = Math.max(sheet.getLastColumn(), 11);
  sheet.getRange(2, 1, lastRow - 1, maxCols).sort([
    { column: 1, ascending: true },
    { column: 2, ascending: true }
  ]);
}

function sortAvailSheet_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 3) return;
  const maxCols = Math.max(sheet.getLastColumn(), 5);
  sheet.getRange(2, 1, lastRow - 1, maxCols).sort([
    { column: 1, ascending: true },
    { column: 2, ascending: true }
  ]);
}

function formatDateCell_(val, tz) {
  if (!val) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, tz, 'dd.MM.yyyy');
  }
  const s = String(val).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[3] + '.' + m[2] + '.' + m[1];
  return s;
}

function formatTimeCell_(val, tz) {
  if (!val && val !== 0) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, tz, 'HH:mm');
  }
  return String(val).trim();
}

function parseRuDate_(str) {
  const m = String(str || '').trim().match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return null;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 12, 0, 0);
}

function uniqueSorted_(arr) {
  return Array.from(new Set(arr)).sort(function (a, b) {
    return a.localeCompare(b, 'ru');
  });
}
