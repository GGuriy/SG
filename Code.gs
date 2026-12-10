/**
 * Расписание съёмок — Новостная редакция
 * Google Apps Script с закрытым доступом, личными профилями, хэшированием паролей и журналом истории.
 *
 * ВАЖНО ПО БЕЗОПАСНОСТИ:
 * В настройках доступа самой Google Таблицы («Настройки доступа») выберите «Доступ ограничен»
 * (только вы и нужные сотрудники в конторе). Публичный доступ по ссылке НЕ нужен.
 */

const SHEET_SHOOTS = 'Расписание съёмок';
const SHEET_AVAIL = 'Занятость сотрудников';
const SHEET_STAFF = 'Сотрудники';
const SHEET_ACCESS = 'Доступы';
const SHEET_AUDIT = 'История';

const STATUS_OPTIONS = ['В процессе', 'Выполнена', 'Перенесена', 'Отменена'];
const AREA_OPTIONS = ['Норильск', 'Талнах', 'Кайеркан', 'Оганер', 'Дудинка', 'Другое'];

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 дней
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 900; // 15 минут

// ============================================================================
// WEB APP API (GitHub Pages <-> Google Sheets)
// ============================================================================

function doGet(e) {
  try {
    const token = e && e.parameter ? String(e.parameter.token || '').trim() : '';
    const session = verifySession_(token);
    if (!session) {
      return jsonResponse_({ ok: false, unauthorized: true, error: 'Требуется вход в профиль' });
    }
    const payload = buildSnapshot_();
    payload.user = { login: session.login, name: session.name };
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

    // Публичные auth-действия
    if (action === 'login') {
      return jsonResponse_(handleLogin_(body.login, body.password));
    }
    if (action === 'logout') {
      revokeSession_(body.token);
      return jsonResponse_({ ok: true });
    }

    // Все остальные действия строго по токену сессии
    const session = verifySession_(body.token);
    if (!session) {
      return jsonResponse_({ ok: false, unauthorized: true, error: 'Сессия истекла, войдите заново' });
    }

    if (action === 'getSnapshot') {
      const snap = buildSnapshot_();
      snap.user = { login: session.login, name: session.name };
      return jsonResponse_(snap);
    }

    let result = null;
    switch (action) {
      case 'addShoot':
        result = addShoot_(body.data || {}, session);
        break;
      case 'updateShoot':
        result = updateShoot_(body.data || {}, session);
        break;
      case 'deleteShoot':
        result = deleteShoot_(body.id, session);
        break;
      case 'addAvailability':
        result = addAvailability_(body.data || {}, session);
        break;
      case 'updateAvailability':
        result = updateAvailability_(body.data || {}, session);
        break;
      case 'deleteAvailability':
        result = deleteAvailability_(body.id, session);
        break;
      case 'addStaff':
        result = addStaff_(body.data || {}, session);
        break;
      default:
        return jsonResponse_({ ok: false, error: 'Unknown action: ' + action });
    }

    const snapshot = buildSnapshot_();
    snapshot.user = { login: session.login, name: session.name };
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
// AUTHENTICATION, HASHING & SESSIONS
// ============================================================================

function handleLogin_(loginInput, passwordInput) {
  const login = String(loginInput || '').trim().toLowerCase();
  const password = String(passwordInput || '');
  if (!login || !password) {
    return { ok: false, error: 'Введите логин и пароль' };
  }

  // Защита от перебора (rate limit)
  const cache = CacheService.getScriptCache();
  const failKey = 'fail_' + login;
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= MAX_LOGIN_ATTEMPTS) {
    return { ok: false, error: 'Слишком много неудачных попыток. Подождите 15 минут.' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const accessSheet = ss.getSheetByName(SHEET_ACCESS);
  if (!accessSheet) {
    return { ok: false, error: 'Лист "Доступы" не настроен. Запустите setupAndOptimizeSheet().' };
  }

  const lastRow = accessSheet.getLastRow();
  if (lastRow < 2) {
    return { ok: false, error: 'Нет ни одного пользователя в листе "Доступы"' };
  }

  const rows = accessSheet.getRange(2, 1, lastRow - 1, 5).getValues();
  let matchedRow = -1;
  let userRecord = null;

  for (let i = 0; i < rows.length; i++) {
    const rLogin = String(rows[i][0] || '').trim().toLowerCase();
    const rName = String(rows[i][1] || '').trim();
    if (rLogin === login || (rName && rName.toLowerCase() === login)) {
      matchedRow = i + 2;
      userRecord = {
        login: rLogin || rName.toLowerCase(),
        name: rName || rLogin,
        plain: String(rows[i][2] || '').trim(),
        hash: String(rows[i][3] || '').trim(),
        active: String(rows[i][4] || '').trim().toLowerCase()
      };
      break;
    }
  }

  if (!userRecord || (userRecord.active !== 'да' && userRecord.active !== 'yes' && userRecord.active !== 'true')) {
    cache.put(failKey, String(fails + 1), LOCKOUT_SECONDS);
    return { ok: false, error: 'Неверный логин/пароль или профиль отключён' };
  }

  // Если админ вписал новый открытый пароль — сразу хэшируем его и затираем открытый текст
  if (userRecord.plain && userRecord.plain !== '*** (защищено)') {
    const newHash = hashPassword_(userRecord.plain);
    accessSheet.getRange(matchedRow, 4).setValue(newHash);
    accessSheet.getRange(matchedRow, 3).setValue('*** (защищено)');
    userRecord.hash = newHash;
  }

  if (!userRecord.hash || !verifyPassword_(password, userRecord.hash)) {
    cache.put(failKey, String(fails + 1), LOCKOUT_SECONDS);
    return { ok: false, error: 'Неверный логин или пароль' };
  }

  cache.remove(failKey);

  // Создаём токен сессии
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  const sessionObj = {
    login: userRecord.login,
    name: userRecord.name,
    exp: Date.now() + SESSION_TTL_MS
  };
  PropertiesService.getScriptProperties().setProperty('sess_' + token, JSON.stringify(sessionObj));

  logAudit_(userRecord.name, 'Вход', 'Профиль', 'Успешная авторизация');

  const snapshot = buildSnapshot_();
  snapshot.token = token;
  snapshot.user = { login: userRecord.login, name: userRecord.name };
  return snapshot;
}

function verifySession_(token) {
  const clean = String(token || '').trim();
  if (!clean) return null;

  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty('sess_' + clean);
  if (!raw) return null;

  try {
    const session = JSON.parse(raw);
    if (!session.exp || Date.now() > session.exp) {
      props.deleteProperty('sess_' + clean);
      return null;
    }
    // Проверяем, что сотрудник не отключён в таблице
    if (!isUserStillActive_(session.login, session.name)) {
      props.deleteProperty('sess_' + clean);
      return null;
    }
    return session;
  } catch (_) {
    return null;
  }
}

function revokeSession_(token) {
  const clean = String(token || '').trim();
  if (!clean) return;
  PropertiesService.getScriptProperties().deleteProperty('sess_' + clean);
}

function isUserStillActive_(login, name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_ACCESS);
  if (!sheet) return false;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;

  const rows = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
  for (let i = 0; i < rows.length; i++) {
    const rLogin = String(rows[i][0] || '').trim().toLowerCase();
    const rName = String(rows[i][1] || '').trim();
    const active = String(rows[i][4] || '').trim().toLowerCase();
    if (rLogin === login || rName === name) {
      return active === 'да' || active === 'yes' || active === 'true';
    }
  }
  return false;
}

function hashPassword_(plain) {
  const salt = Utilities.getUuid().slice(0, 12);
  const digest = sha256Hex_(salt + ':' + plain);
  return salt + '$' + digest;
}

function verifyPassword_(plain, storedHash) {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 2) return false;
  const expected = sha256Hex_(parts[0] + ':' + plain);
  return expected === parts[1];
}

function sha256Hex_(str) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, str, Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    const v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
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

  return {
    ok: true,
    updatedAt: new Date().toISOString(),
    shoots: shootsSheet ? readShoots_(shootsSheet, tz) : [],
    availability: availSheet ? readAvailability_(availSheet, tz) : [],
    staff: staffSheet ? readStaff_(staffSheet) : { operators: [], correspondents: [], producers: [], all: [] }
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
// DATA WRITERS + AUDIT LOG
// ============================================================================

function addShoot_(d, session) {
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

  if (rowValues[0]) {
    const parsed = parseRuDate_(rowValues[0]);
    if (parsed) {
      sheet.getRange(nextRow, 1).setValue(parsed).setNumberFormat('dd.MM.yyyy');
    }
  }

  sortShootsSheet_(sheet);
  logAudit_(session.name, 'Добавил съёмку', rowValues[3], rowValues[0] + ' ' + rowValues[1]);
  return { id: id };
}

function updateShoot_(d, session) {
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
  logAudit_(session.name, 'Изменил съёмку', rowValues[3], rowValues[0] + ' · ' + rowValues[2]);
  return { id: d.id };
}

function deleteShoot_(id, session) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_SHOOTS);
  if (!sheet) throw new Error('Не найден лист "' + SHEET_SHOOTS + '"');

  ensureIds_(sheet, 11, 'sh_');
  const rowIndex = findRowById_(sheet, 11, id);
  if (rowIndex < 2) throw new Error('Запись не найдена');

  const title = String(sheet.getRange(rowIndex, 4).getValue() || '');
  sheet.deleteRow(rowIndex);
  logAudit_(session.name, 'Удалил съёмку', title, 'id=' + id);
  return { deleted: id };
}

function addAvailability_(d, session) {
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
  logAudit_(session.name, 'Добавил занятость', rowValues[1], rowValues[0] + ' · ' + rowValues[3]);
  return { id: id };
}

function updateAvailability_(d, session) {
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
  logAudit_(session.name, 'Изменил занятость', rowValues[1], rowValues[0] + ' · ' + rowValues[3]);
  return { id: d.id };
}

function deleteAvailability_(id, session) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_AVAIL);
  if (!sheet) throw new Error('Не найден лист "' + SHEET_AVAIL + '"');

  ensureIds_(sheet, 5, 'av_');
  const rowIndex = findRowById_(sheet, 5, id);
  if (rowIndex < 2) throw new Error('Запись не найдена');

  const person = String(sheet.getRange(rowIndex, 2).getValue() || '');
  sheet.deleteRow(rowIndex);
  logAudit_(session.name, 'Удалил занятость', person, 'id=' + id);
  return { deleted: id };
}

function addStaff_(d, session) {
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
  logAudit_(session.name, 'Добавил сотрудника', name, role);
  return { name: name, role: role };
}

function logAudit_(actor, action, target, details) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sheet = ss.getSheetByName(SHEET_AUDIT);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_AUDIT);
      sheet.getRange(1, 1, 1, 5).setValues([['Время', 'Сотрудник', 'Действие', 'Объект', 'Детали']]);
    }
    const tz = ss.getSpreadsheetTimeZone() || 'Asia/Krasnoyarsk';
    const nowStr = Utilities.formatDate(new Date(), tz, 'dd.MM.yyyy HH:mm:ss');
    sheet.appendRow([nowStr, actor || 'Система', action, target || '', details || '']);
  } catch (_) {}
}

function appendToColumn_(sheet, col, value) {
  const lastRow = Math.max(sheet.getLastRow(), 1);
  const vals = sheet.getRange(1, col, lastRow, 1).getValues();
  for (let i = 1; i < vals.length; i++) {
    if (String(vals[i][0] || '').trim().toLowerCase() === value.toLowerCase()) {
      return;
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
// ONE-TIME SETUP & SECURITY INITIALIZATION
// ============================================================================

/**
 * Запустите 1 раз вручную в Apps Script:
 * - Причёсывает листы расписания, занятости и сотрудников
 * - Создаёт лист «Доступы» (для логинов и паролей) и «История» (журнал правок)
 * - Хэширует открытые пароли в листе «Доступы»
 */
function setupAndOptimizeSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const shoots = ss.getSheetByName(SHEET_SHOOTS);
  const avail = ss.getSheetByName(SHEET_AVAIL);
  const staff = ss.getSheetByName(SHEET_STAFF);

  if (shoots) optimizeShootsSheet_(shoots);
  if (avail) optimizeAvailSheet_(avail);
  if (staff) optimizeStaffSheet_(staff);

  setupAccessSheet_(ss, staff);
  setupAuditSheet_(ss);

  SpreadsheetApp.flush();
}

function setupAccessSheet_(ss, staffSheet) {
  let sheet = ss.getSheetByName(SHEET_ACCESS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_ACCESS);
    sheet.getRange(1, 1, 1, 5).setValues([
      ['Логин', 'Сотрудник (ФИО)', 'Пароль / PIN (после входа сотрётся)', 'Хэш пароля', 'Активен (Да/Нет)']
    ]);
  }

  sheet.getRange(1, 1, 1, 5)
    .setBackground('#1e293b')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 34);
  sheet.setFrozenRows(1);

  const widths = [150, 220, 220, 260, 140];
  for (let c = 0; c < widths.length; c++) {
    sheet.setColumnWidth(c + 1, widths[c]);
  }

  // Если лист пустой — предзаполним ФИО сотрудников из листа «Сотрудники» (без паролей!)
  if (sheet.getLastRow() < 2 && staffSheet) {
    const staff = readStaff_(staffSheet);
    if (staff.all.length > 0) {
      const rows = staff.all.map(function (name) {
        return [translitLogin_(name), name, '', '', 'Да'];
      });
      sheet.getRange(2, 1, rows.length, 5).setValues(rows);
    }
  }

  // Хэшируем уже вписанные открытые пароли
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    const vals = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
    for (let i = 0; i < vals.length; i++) {
      const plain = String(vals[i][2] || '').trim();
      if (plain && plain !== '*** (защищено)') {
        sheet.getRange(i + 2, 4).setValue(hashPassword_(plain));
        sheet.getRange(i + 2, 3).setValue('*** (защищено)');
      }
    }
  }
}

function setupAuditSheet_(ss) {
  let sheet = ss.getSheetByName(SHEET_AUDIT);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_AUDIT);
    sheet.getRange(1, 1, 1, 5).setValues([['Время', 'Сотрудник', 'Действие', 'Объект', 'Детали']]);
  }
  sheet.getRange(1, 1, 1, 5)
    .setBackground('#1e293b')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 34);
  sheet.setFrozenRows(1);
  const widths = [155, 190, 160, 280, 260];
  for (let c = 0; c < widths.length; c++) {
    sheet.setColumnWidth(c + 1, widths[c]);
  }
}

function translitLogin_(name) {
  const firstWord = String(name || '').trim().split(/\s+/)[0] || 'user';
  const map = {
    'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'e','ж':'zh','з':'z','и':'i','й':'y',
    'к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r','с':'s','т':'t','у':'u','ф':'f',
    'х':'h','ц':'ts','ч':'ch','ш':'sh','щ':'sch','ъ':'','ы':'y','ь':'','э':'e','ю':'yu','я':'ya'
  };
  return firstWord.toLowerCase().split('').map(function (ch) {
    return map[ch] !== undefined ? map[ch] : ch;
  }).join('').replace(/[^a-z0-9]/g, '');
}

function optimizeShootsSheet_(sheet) {
  sheet.getRange(1, 11).setValue('ID');
  ensureIds_(sheet, 11, 'sh_');

  sheet.getRange(1, 1, 1, 11)
    .setBackground('#1e293b')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setFontSize(10)
    .setVerticalAlignment('middle');
  sheet.setRowHeight(1, 34);
  sheet.setFrozenRows(1);
  sheet.hideColumns(11);

  const widths = [105, 95, 115, 340, 120, 160, 160, 160, 210, 280];
  for (let c = 0; c < widths.length; c++) {
    sheet.setColumnWidth(c + 1, widths[c]);
  }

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

  sheet.getRange(2, 1, maxRows - 1, 10)
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP)
    .setVerticalAlignment('top')
    .setFontSize(10);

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
