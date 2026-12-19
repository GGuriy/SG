(function () {
  'use strict';

  const CONTENT_WIDTH_DXA = 15398;
  const BRAND_NAVY = '06065C';
  const BRAND_ORANGE = 'FF6B00';
  const TABLE_HEADER_BG = 'EEF2FA';
  const TABLE_ALT_BG = 'F8FAFC';
  const BORDER_COLOR = 'CBD5E1';

  const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('btnOpenReport');
    if (!btn) return;
    btn.addEventListener('click', generateAndDownloadDocx);
  });

  function getApiState() {
    if (typeof window.__SG_GET_STATE__ !== 'function') return null;
    return window.__SG_GET_STATE__();
  }

  function generateAndDownloadDocx() {
    const st = getApiState();
    if (!st) return;

    const year = Number(st.selectedYear);
    const monthIndex = Number(st.selectedMonth);
    const mm = String(monthIndex + 1).padStart(2, '0');
    const reportData = computeMonthReportData(st, year, monthIndex);
    const docxBytes = buildDocxBytes(reportData);

    const blob = new Blob([docxBytes], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
    triggerDownload(blob, `otchet_sg_${year}_${mm}.docx`);
    toast('Отчёт .docx скачан');
  }

  function computeMonthReportData(st, year, monthIndex) {
    const mm = String(monthIndex + 1).padStart(2, '0');
    const yyyy = String(year);
    const suffix = `.${mm}.${yyyy}`;

    const monthDate = new Date(year, monthIndex, 1);
    const rawMonth = monthDate.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
    const monthTitle = rawMonth.charAt(0).toUpperCase() + rawMonth.slice(1);

    const monthShoots = (st.shoots || [])
      .filter(s => normalizeRuDate(s.date).endsWith(suffix))
      .slice()
      .sort(compareShoots);

    let done = 0;
    let inProgress = 0;
    let moved = 0;
    let cancelled = 0;

    const operatorMap = new Map();
    const correspondentMap = new Map();

    const addRoleStat = (map, rawField, isDone) => {
      const uniqueNames = new Set(splitNames(rawField));
      uniqueNames.forEach(name => {
        if (!map.has(name)) {
          map.set(name, { name, total: 0, done: 0 });
        }
        const entry = map.get(name);
        entry.total += 1;
        if (isDone) entry.done += 1;
      });
    };

    monthShoots.forEach(s => {
      const status = s.status || 'В процессе';
      if (status === 'Выполнена') done += 1;
      else if (status === 'Перенесена') moved += 1;
      else if (status === 'Отменена') cancelled += 1;
      else inProgress += 1;

      if (status !== 'Отменена') {
        const isDone = status === 'Выполнена';
        addRoleStat(operatorMap, s.operator, isDone);
        addRoleStat(correspondentMap, s.correspondent, isDone);
      }
    });

    const total = monthShoots.length;
    const activeTotal = total - cancelled;
    const donePct = activeTotal > 0 ? Math.round((done / activeTotal) * 100) : 0;

    const sortRoleStats = map => Array.from(map.values())
      .filter(item => item.total > 0)
      .sort((a, b) => (b.total - a.total) || (b.done - a.done) || a.name.localeCompare(b.name, 'ru'));

    return {
      year,
      monthIndex,
      monthTitle,
      total,
      done,
      donePct,
      inProgress,
      moved,
      cancelled,
      operators: sortRoleStats(operatorMap),
      correspondents: sortRoleStats(correspondentMap),
      shoots: monthShoots
    };
  }

  function compareShoots(a, b) {
    const da = toIsoDate(a.date);
    const db = toIsoDate(b.date);
    if (da !== db) return da.localeCompare(db);

    const ta = parseMinutes(a.time);
    const tb = parseMinutes(b.time);
    if (ta === null && tb === null) return 0;
    if (ta === null) return 1;
    if (tb === null) return -1;
    return ta - tb;
  }

  function buildDocxBytes(data) {
    const encoder = new TextEncoder();
    const files = [
      { name: '[Content_Types].xml', data: encoder.encode(buildContentTypesXml()) },
      { name: '_rels/.rels', data: encoder.encode(buildRootRelsXml()) },
      { name: 'word/_rels/document.xml.rels', data: encoder.encode(buildDocumentRelsXml()) },
      { name: 'word/styles.xml', data: encoder.encode(buildStylesXml()) },
      { name: 'word/document.xml', data: encoder.encode(buildDocumentXml(data)) }
    ];
    return buildStoreZip(files);
  }

  function buildContentTypesXml() {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '</Types>';
  }

  function buildRootRelsXml() {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>';
  }

  function buildDocumentRelsXml() {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>';
  }

  function buildStylesXml() {
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:docDefaults>' +
          '<w:rPrDefault>' +
            '<w:rPr>' +
              '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/>' +
              '<w:sz w:val="20"/>' +
              '<w:szCs w:val="20"/>' +
              '<w:color w:val="1E293B"/>' +
            '</w:rPr>' +
          '</w:rPrDefault>' +
          '<w:pPrDefault>' +
            '<w:pPr>' +
              '<w:spacing w:after="100" w:line="240" w:lineRule="auto"/>' +
            '</w:pPr>' +
          '</w:pPrDefault>' +
        '</w:docDefaults>' +
        '<w:style w:type="paragraph" w:default="1" w:styleId="Normal">' +
          '<w:name w:val="Normal"/>' +
          '<w:qFormat/>' +
        '</w:style>' +
        '<w:style w:type="table" w:default="1" w:styleId="TableNormal">' +
          '<w:name w:val="Normal Table"/>' +
          '<w:tblPr>' +
            '<w:tblCellMar>' +
              '<w:top w:w="80" w:type="dxa"/>' +
              '<w:left w:w="120" w:type="dxa"/>' +
              '<w:bottom w:w="80" w:type="dxa"/>' +
              '<w:right w:w="120" w:type="dxa"/>' +
            '</w:tblCellMar>' +
          '</w:tblPr>' +
        '</w:style>' +
      '</w:styles>';
  }

  function buildDocumentXml(data) {
    const headerTitle = `Итоговый отчёт редакции ТК «Северный Город» — ${data.monthTitle}`;
    const summaryText = `Всего съёмок: ${data.total} · Выполнено: ${data.done} (${data.donePct}%) · В процессе: ${data.inProgress} · Перенесено: ${data.moved} · Отменено: ${data.cancelled}`;

    const opWidths = [10398, 2500, 2500];
    const opRows = data.operators.map(p => [p.name, String(p.total), String(p.done)]);

    const corrWidths = [10398, 2500, 2500];
    const corrRows = data.correspondents.map(p => [p.name, String(p.total), String(p.done)]);

    const shootWidths = [650, 1450, 1450, 5148, 2400, 2400, 1900];
    const shootRows = data.shoots.map((sh, idx) => [
      String(idx + 1),
      normalizeRuDate(sh.date) || '—',
      sh.time || '—',
      sh.title || '—',
      sh.operator || '—',
      sh.correspondent || '—',
      sh.status || 'В процессе'
    ]);

    const bodyParts = [
      buildTitleParagraph(headerTitle),
      buildSummaryParagraph(summaryText),
      buildSectionHeading('Операторы'),
      buildTable(['Оператор', 'Всего съёмок', 'Выполнено'], opRows, opWidths, 'Нет данных', [false, true, true]),
      buildSectionHeading('Корреспонденты'),
      buildTable(['Корреспондент', 'Всего съёмок', 'Выполнено'], corrRows, corrWidths, 'Нет данных', [false, true, true]),
      buildSectionHeading('Перечень съёмок за месяц'),
      buildTable(
        ['№', 'Дата', 'Время', 'Наименование съёмки', 'Оператор', 'Корреспондент', 'Статус'],
        shootRows,
        shootWidths,
        'За этот месяц съёмок нет',
        [true, false, false, false, false, false, false]
      ),
      '<w:sectPr>' +
        '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>' +
        '<w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="400" w:footer="400" w:gutter="0"/>' +
      '</w:sectPr>'
    ];

    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        '<w:body>' + bodyParts.join('') + '</w:body>' +
      '</w:document>';
  }

  function buildTitleParagraph(text) {
    return '<w:p>' +
      '<w:pPr>' +
        '<w:pBdr>' +
          `<w:bottom w:val="single" w:sz="18" w:space="4" w:color="${BRAND_ORANGE}"/>` +
        '</w:pBdr>' +
        '<w:spacing w:before="0" w:after="140"/>' +
      '</w:pPr>' +
      '<w:r>' +
        '<w:rPr>' +
          '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/>' +
          '<w:b/>' +
          `<w:color w:val="${BRAND_NAVY}"/>` +
          '<w:sz w:val="32"/>' +
          '<w:szCs w:val="32"/>' +
        '</w:rPr>' +
        `<w:t xml:space="preserve">${escXml(text)}</w:t>` +
      '</w:r>' +
    '</w:p>';
  }

  function buildSummaryParagraph(text) {
    return '<w:p>' +
      '<w:pPr>' +
        '<w:spacing w:before="40" w:after="180"/>' +
      '</w:pPr>' +
      '<w:r>' +
        '<w:rPr>' +
          '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/>' +
          '<w:b/>' +
          '<w:color w:val="334155"/>' +
          '<w:sz w:val="21"/>' +
          '<w:szCs w:val="21"/>' +
        '</w:rPr>' +
        `<w:t xml:space="preserve">${escXml(text)}</w:t>` +
      '</w:r>' +
    '</w:p>';
  }

  function buildSectionHeading(text) {
    return '<w:p>' +
      '<w:pPr>' +
        '<w:keepNext/>' +
        '<w:spacing w:before="200" w:after="100"/>' +
      '</w:pPr>' +
      '<w:r>' +
        '<w:rPr>' +
          '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/>' +
          '<w:b/>' +
          `<w:color w:val="${BRAND_NAVY}"/>` +
          '<w:sz w:val="24"/>' +
          '<w:szCs w:val="24"/>' +
        '</w:rPr>' +
        `<w:t xml:space="preserve">${escXml(text)}</w:t>` +
      '</w:r>' +
    '</w:p>';
  }

  function buildTable(headers, rows, colWidths, emptyText, centerCols) {
    const gridCols = colWidths.map(w => `<w:gridCol w:w="${w}"/>`).join('');

    const tblPr = '<w:tblPr>' +
      `<w:tblW w:w="${CONTENT_WIDTH_DXA}" w:type="dxa"/>` +
      '<w:tblBorders>' +
        `<w:top w:val="single" w:sz="4" w:space="0" w:color="${BORDER_COLOR}"/>` +
        `<w:left w:val="single" w:sz="4" w:space="0" w:color="${BORDER_COLOR}"/>` +
        `<w:bottom w:val="single" w:sz="4" w:space="0" w:color="${BORDER_COLOR}"/>` +
        `<w:right w:val="single" w:sz="4" w:space="0" w:color="${BORDER_COLOR}"/>` +
        `<w:insideH w:val="single" w:sz="4" w:space="0" w:color="${BORDER_COLOR}"/>` +
        `<w:insideV w:val="single" w:sz="4" w:space="0" w:color="${BORDER_COLOR}"/>` +
      '</w:tblBorders>' +
      '<w:tblLayout w:type="fixed"/>' +
      '<w:tblCellMar>' +
        '<w:top w:w="70" w:type="dxa"/>' +
        '<w:left w:w="100" w:type="dxa"/>' +
        '<w:bottom w:w="70" w:type="dxa"/>' +
        '<w:right w:w="100" w:type="dxa"/>' +
      '</w:tblCellMar>' +
    '</w:tblPr>';

    const headerCells = headers.map((text, idx) => buildTableCell(text, colWidths[idx], {
      bold: true,
      fill: TABLE_HEADER_BG,
      color: BRAND_NAVY,
      center: Boolean(centerCols && centerCols[idx])
    })).join('');

    const headerRow = '<w:tr>' +
      '<w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>' +
      headerCells +
    '</w:tr>';

    let bodyRows = '';
    if (!rows.length) {
      bodyRows = '<w:tr>' +
        '<w:trPr><w:cantSplit/></w:trPr>' +
        buildTableCell(emptyText, CONTENT_WIDTH_DXA, {
          gridSpan: headers.length,
          center: true,
          color: '64748B'
        }) +
      '</w:tr>';
    } else {
      bodyRows = rows.map((row, rowIdx) => {
        const fill = rowIdx % 2 === 1 ? TABLE_ALT_BG : '';
        const cells = row.map((val, colIdx) => buildTableCell(val, colWidths[colIdx], {
          fill,
          center: Boolean(centerCols && centerCols[colIdx])
        })).join('');
        return '<w:tr>' +
          '<w:trPr><w:cantSplit/></w:trPr>' +
          cells +
        '</w:tr>';
      }).join('');
    }

    return '<w:tbl>' +
      tblPr +
      `<w:tblGrid>${gridCols}</w:tblGrid>` +
      headerRow +
      bodyRows +
    '</w:tbl>';
  }

  function buildTableCell(value, widthDxa, opts) {
    const o = opts || {};
    const cleanText = String(value == null ? '' : value).replace(/\r?\n/g, ' ');
    const spanXml = o.gridSpan > 1 ? `<w:gridSpan w:val="${o.gridSpan}"/>` : '';
    const shdXml = o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : '';
    const jcXml = o.center ? '<w:jc w:val="center"/>' : '';
    const boldXml = o.bold ? '<w:b/>' : '';
    const colorXml = o.color ? `<w:color w:val="${o.color}"/>` : '<w:color w:val="0F172A"/>';

    return '<w:tc>' +
      '<w:tcPr>' +
        `<w:tcW w:w="${widthDxa}" w:type="dxa"/>` +
        spanXml +
        shdXml +
        '<w:vAlign w:val="center"/>' +
      '</w:tcPr>' +
      '<w:p>' +
        '<w:pPr>' +
          '<w:spacing w:before="0" w:after="0" w:line="220" w:lineRule="auto"/>' +
          jcXml +
        '</w:pPr>' +
        '<w:r>' +
          '<w:rPr>' +
            '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Arial"/>' +
            boldXml +
            colorXml +
            '<w:sz w:val="19"/>' +
            '<w:szCs w:val="19"/>' +
          '</w:rPr>' +
          `<w:t xml:space="preserve">${escXml(cleanText)}</w:t>` +
        '</w:r>' +
      '</w:p>' +
    '</w:tc>';
  }

  function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function buildStoreZip(files) {
    const encoder = new TextEncoder();
    const now = new Date();
    const year = Math.max(1980, now.getFullYear());
    const dosDate = ((year - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);

    const prepared = [];
    let localSectionLength = 0;
    let centralDirLength = 0;

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const nameBytes = encoder.encode(f.name);
      const dataBytes = f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data);
      const crc = crc32(dataBytes);
      const localOffset = localSectionLength;

      prepared.push({
        nameBytes,
        dataBytes,
        crc,
        localOffset
      });

      localSectionLength += 30 + nameBytes.length + dataBytes.length;
      centralDirLength += 46 + nameBytes.length;
    }

    const totalSize = localSectionLength + centralDirLength + 22;
    const out = new Uint8Array(totalSize);
    const view = new DataView(out.buffer);
    let pos = 0;

    for (let i = 0; i < prepared.length; i++) {
      const entry = prepared[i];
      const nameLen = entry.nameBytes.length;
      const dataLen = entry.dataBytes.length;

      view.setUint32(pos, 0x04034b50, true);
      view.setUint16(pos + 4, 20, true);
      view.setUint16(pos + 6, 0x0800, true);
      view.setUint16(pos + 8, 0, true);
      view.setUint16(pos + 10, dosTime, true);
      view.setUint16(pos + 12, dosDate, true);
      view.setUint32(pos + 14, entry.crc, true);
      view.setUint32(pos + 18, dataLen, true);
      view.setUint32(pos + 22, dataLen, true);
      view.setUint16(pos + 26, nameLen, true);
      view.setUint16(pos + 28, 0, true);
      pos += 30;

      out.set(entry.nameBytes, pos);
      pos += nameLen;

      out.set(entry.dataBytes, pos);
      pos += dataLen;
    }

    const centralDirOffset = pos;

    for (let i = 0; i < prepared.length; i++) {
      const entry = prepared[i];
      const nameLen = entry.nameBytes.length;
      const dataLen = entry.dataBytes.length;

      view.setUint32(pos, 0x02014b50, true);
      view.setUint16(pos + 4, 20, true);
      view.setUint16(pos + 6, 20, true);
      view.setUint16(pos + 8, 0x0800, true);
      view.setUint16(pos + 10, 0, true);
      view.setUint16(pos + 12, dosTime, true);
      view.setUint16(pos + 14, dosDate, true);
      view.setUint32(pos + 16, entry.crc, true);
      view.setUint32(pos + 20, dataLen, true);
      view.setUint32(pos + 24, dataLen, true);
      view.setUint16(pos + 28, nameLen, true);
      view.setUint16(pos + 30, 0, true);
      view.setUint16(pos + 32, 0, true);
      view.setUint16(pos + 34, 0, true);
      view.setUint16(pos + 36, 0, true);
      view.setUint32(pos + 38, 0, true);
      view.setUint32(pos + 42, entry.localOffset, true);
      pos += 46;

      out.set(entry.nameBytes, pos);
      pos += nameLen;
    }

    view.setUint32(pos, 0x06054b50, true);
    view.setUint16(pos + 4, 0, true);
    view.setUint16(pos + 6, 0, true);
    view.setUint16(pos + 8, prepared.length, true);
    view.setUint16(pos + 10, prepared.length, true);
    view.setUint32(pos + 12, centralDirLength, true);
    view.setUint32(pos + 16, centralDirOffset, true);
    view.setUint16(pos + 20, 0, true);

    return out;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function normalizeRuDate(str) {
    const m = String(str || '').trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    if (!m) return String(str || '').trim();
    return `${m[1].padStart(2, '0')}.${m[2].padStart(2, '0')}.${m[3]}`;
  }

  function toIsoDate(ru) {
    const m = String(ru || '').trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    if (!m) return '';
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const y = Number(m[3]);
    const dt = new Date(y, mo - 1, d, 12, 0, 0);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return '';
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function parseMinutes(timeStr) {
    const matches = String(timeStr || '').match(/\b\d{1,2}:\d{2}\b/g);
    if (!matches) return null;
    for (let i = 0; i < matches.length; i++) {
      const parts = matches[i].split(':');
      const h = Number(parts[0]);
      const min = Number(parts[1]);
      if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
        return h * 60 + min;
      }
    }
    return null;
  }

  function splitNames(str) {
    return String(str || '').split(',').map(s => s.trim()).filter(Boolean);
  }

  function escXml(str) {
    return String(str == null ? '' : str)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function toast(msg) {
    if (typeof window.__SG_TOAST__ === 'function') window.__SG_TOAST__(msg);
  }
})();
