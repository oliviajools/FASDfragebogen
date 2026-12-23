(function () {
  'use strict';

  // Text für den Mail-Versand: folgt vom Fachzentrum. Solange null, bleibt der Button ausgeblendet.
  // Platzhalter im Text: {CODE}, {DATUM}, {ERGEBNIS}
  const MAIL = null; // Beispiel: { to: '', subject: 'BSI-FASD Ergebnis {CODE}', body: '...' }

  const STORE = 'bsi-fasd-result';
  const KEY_AREAS = [
    { name: 'Kindheit', crit: 'zu 1b: „mehr als zwei“ Wohnsituationen' },
    { name: 'Mütterlicher Alkoholkonsum', crit: 'zwei oder mehr Antworten „Ja“ oder „unbekannt“', count: 'ma', of: 3 },
    { name: 'Alltagsverhalten', crit: 'fünf oder mehr Antworten „Ja“', count: 'av', of: 11 }
  ];
  const OTHER_AREAS = [
    { name: 'Schulischer Werdegang', crit: 'mindestens eine Antwort „Ja“' },
    { name: 'Vorstrafen', crit: 'mindestens eine Antwort „Ja“' },
    { name: 'Substanzgebrauch', crit: 'mindestens eine Antwort „Ja“' },
    { name: 'Beschäftigung / Einkommen', crit: 'mindestens eine Antwort „Ja“' },
    { name: 'Wohnsituation', crit: 'mindestens eine Antwort „Ja“' },
    { name: 'Psychische Gesundheit', crit: 'mindestens zwei Antworten „Ja“', count: 'ps', of: 3 }
  ];
  const RESULT_TEXT = {
    1: { title: 'a. Mindestkriterien für weiterführende Diagnostik erfüllt',
         text: 'Alarmierende Antworten in allen drei Schlüsselbereichen der Lebensgeschichte.' },
    2: { title: 'a. Mindestkriterien für weiterführende Diagnostik erfüllt',
         text: 'Alarmierende Antworten in zwei Schlüsselbereichen der Lebensgeschichte UND alarmierende Antworten in zwei oder mehr der anderen Lebensgeschichtsbereiche.' },
    0: { title: 'b. Mindestkriterien für weiterführende Diagnostik nicht erfüllt',
         text: 'Weniger als zwei Schlüsselbereiche mit alarmierenden Antworten oder zwei Schlüsselbereiche mit alarmierenden Antworten mit weniger als zwei der anderen Lebensgeschichtsbereiche mit alarmierenden Antworten.' }
  };
  const REC_YES = 'Empfehlung: Überweisung an eine FASD-Diagnostik-Einrichtung.';
  const REC_NO = 'Keine Überweisung aufgrund der Mindestkriterien. Bei weiter bestehendem Verdacht ist eine fachliche Einschätzung dennoch möglich.';

  // ---------- Daten lesen ----------
  function safeDecode(s) {
    try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch (e) { return s; }
  }

  function parseFragment(hash) {
    let h = hash.replace(/^#/, '');
    if (!h) return null;
    const out = {};
    // Der Code steht zuletzt und darf "&" oder "=" enthalten: alles nach "&c=" gehört dazu.
    const ci = h.indexOf('&c=');
    if (ci >= 0) { out.c = safeDecode(h.slice(ci + 3)); h = h.slice(0, ci); }
    h.split('&').forEach(function (p) {
      const i = p.indexOf('=');
      if (i > 0) out[p.slice(0, i)] = safeDecode(p.slice(i + 1));
    });
    return out;
  }

  function toInt(v) {
    const n = parseInt(String(v == null ? '' : v).trim(), 10);
    return isNaN(n) ? null : n;
  }

  function normalize(raw) {
    if (!raw || !/^[01]{9}$/.test(String(raw.f || '').trim())) return null;
    const f = String(raw.f).trim().split('').map(Number);
    const d = {
      flags: f,
      ma: toInt(raw.ma), av: toInt(raw.av), ps: toInt(raw.ps),
      kSent: toInt(raw.k),
      age: toInt(raw.a),
      date: formatDate(raw.d),
      dateIso: isoDate(raw.d),
      code: String(raw.c || '').trim().slice(0, 80)
    };
    d.nKey = f[0] + f[1] + f[2];
    d.nOther = f.slice(3).reduce(function (a, b) { return a + b; }, 0);
    d.krit = d.nKey === 3 ? 1 : (d.nKey === 2 && d.nOther >= 2 ? 2 : 0);
    d.positive = d.krit > 0;
    d.warnings = [];
    if (d.kSent !== null && d.kSent !== d.krit) d.warnings.push('Das von LimeSurvey übermittelte Ergebnis weicht von der Neuberechnung ab.');
    if (d.ma !== null && (d.ma >= 2) !== (f[1] === 1)) d.warnings.push('Mütterlicher Alkoholkonsum: Zählwert und Einstufung passen nicht zusammen.');
    if (d.av !== null && (d.av >= 5) !== (f[2] === 1)) d.warnings.push('Alltagsverhalten: Zählwert und Einstufung passen nicht zusammen.');
    if (d.ps !== null && (d.ps >= 2) !== (f[8] === 1)) d.warnings.push('Psychische Gesundheit: Zählwert und Einstufung passen nicht zusammen.');
    return d;
  }

  function isoDate(v) {
    const s = String(v || '').trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
    if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    return '';
  }
  function formatDate(v) {
    const iso = isoDate(v);
    if (!iso) return String(v || '').trim();
    const p = iso.split('-');
    return p[2] + '.' + p[1] + '.' + p[0];
  }

  function load() {
    let data = null;
    const raw = parseFragment(window.location.hash);
    if (raw) {
      data = normalize(raw);
      if (data) {
        try { sessionStorage.setItem(STORE, JSON.stringify(raw)); } catch (e) { /* privat */ }
      }
      // Daten aus der Adresszeile entfernen (Verlauf, Lesezeichen, Bildschirmfreigabe)
      try { history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) {}
    }
    if (!data) {
      try {
        const saved = sessionStorage.getItem(STORE);
        if (saved) data = normalize(JSON.parse(saved));
      } catch (e) {}
    }
    return data;
  }

  // ---------- Anzeige ----------
  function el(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function critText(area, d) {
    return area.crit + (area.count && d[area.count] !== null ? ' (' + d[area.count] + ' von ' + area.of + ')' : '');
  }

  function rowsHtml(areas, flags, d) {
    return areas.map(function (a, i) {
      const yes = flags[i] === 1;
      return '<tr><td><strong>' + esc(a.name) + '</strong></td><td>' + esc(critText(a, d)) + '</td>' +
        '<td class="flag"><span class="pill ' + (yes ? 'ja' : 'nein') + '">' + (yes ? 'Ja' : 'Nein') + '</span></td></tr>';
    }).join('');
  }

  function render(d) {
    el('report').hidden = false;
    el('m-code').textContent = d.code || '—';
    el('m-date').textContent = d.date || '—';
    el('m-age').textContent = d.age !== null ? d.age + ' Jahre' : '—';

    const r = RESULT_TEXT[d.krit];
    el('result').classList.add(d.positive ? 'yes' : 'no');
    el('r-key').textContent = d.nKey;
    el('r-title').textContent = r.title;
    el('r-text').textContent = r.text;
    el('r-rec').innerHTML = '<strong>' + esc(d.positive ? REC_YES : REC_NO) + '</strong>';

    el('t-key').innerHTML = rowsHtml(KEY_AREAS, d.flags.slice(0, 3), d);
    el('t-oth').innerHTML = rowsHtml(OTHER_AREAS, d.flags.slice(3), d);
    el('sum').textContent = 'Schlüsselbereiche mit alarmierenden Antworten: ' + d.nKey + ' von 3 · andere Bereiche: ' + d.nOther + ' von 6';

    if (d.warnings.length) {
      el('warn').hidden = false;
      el('warn').innerHTML = '<strong>Bitte prüfen:</strong> ' + d.warnings.map(esc).join(' ') +
        ' Angezeigt wird die Neuberechnung aus den Bereichsergebnissen.';
    }

    el('btn-pdf').addEventListener('click', function () { makePdf(d); });
    el('btn-print').addEventListener('click', function () { window.print(); });
    if (MAIL) {
      const btn = el('btn-mail');
      btn.hidden = false;
      btn.addEventListener('click', function () { openMail(d); });
    }
  }

  function fill(t, d) {
    return String(t || '').replace(/\{CODE\}/g, d.code || '').replace(/\{DATUM\}/g, d.date || '')
      .replace(/\{ERGEBNIS\}/g, RESULT_TEXT[d.krit].title);
  }
  function openMail(d) {
    window.location.href = 'mailto:' + encodeURIComponent(MAIL.to || '') +
      '?subject=' + encodeURIComponent(fill(MAIL.subject, d)) + '&body=' + encodeURIComponent(fill(MAIL.body, d));
  }

  // ---------- PDF ----------
  function loadImage(src) {
    return new Promise(function (resolve) {
      const img = new Image();
      img.onload = function () {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        resolve({ data: c.toDataURL('image/jpeg', 0.92), w: img.naturalWidth, h: img.naturalHeight });
      };
      img.onerror = function () { resolve(null); };
      img.src = src;
    });
  }

  function fileName(d) {
    const code = (d.code || 'ohne-Code').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'ohne-Code';
    return 'BSI-FASD_' + code + '_' + (d.dateIso || new Date().toISOString().slice(0, 10)) + '.pdf';
  }

  async function makePdf(d) {
    const jsPDF = window.jspdf && window.jspdf.jsPDF;
    if (!jsPDF) { window.print(); return; }
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const navy = [31, 60, 110], gold = [245, 185, 20], muted = [91, 107, 128];
    const W = 210, M = 16;
    let y = 16;

    const logo = await loadImage('assets/logo-pdf.jpg');
    if (logo) { const lw = 46; doc.addImage(logo.data, 'JPEG', W - M - lw, 11, lw, lw * logo.h / logo.w); }
    doc.setFillColor.apply(doc, navy); doc.rect(M, y - 6, 30, 1.2, 'F');
    doc.setFillColor.apply(doc, gold); doc.rect(M + 30, y - 6, 18, 1.2, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor.apply(doc, navy);
    doc.text('BSI-FASD – Ergebnis', M, y + 2);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor.apply(doc, muted);
    doc.text('Biographisches Screening-Interview für FASD bei Erwachsenen', M, y + 8);
    y += 20;

    doc.autoTable({
      startY: y, margin: { left: M, right: M }, theme: 'plain',
      styles: { fontSize: 10, cellPadding: { top: 1.6, bottom: 1.6, left: 2, right: 2 }, textColor: navy },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 45 } },
      body: [['Name / Code', d.code || '—'], ['Datum des Interviews', d.date || '—'], ['Alter', d.age !== null ? d.age + ' Jahre' : '—']]
    });
    y = doc.lastAutoTable.finalY + 6;

    const r = RESULT_TEXT[d.krit];
    const boxW = W - 2 * M;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
    const textLines = doc.splitTextToSize(r.text, boxW - 40);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
    const recLines = doc.splitTextToSize(d.positive ? REC_YES : REC_NO, boxW - 40);
    const boxH = 12 + textLines.length * 4.4 + recLines.length * 4.6 + 4;
    doc.setFillColor(240, 246, 250); doc.setDrawColor(184, 212, 224); doc.roundedRect(M, y, boxW, boxH, 2, 2, 'FD');
    doc.setFillColor.apply(doc, d.positive ? navy : muted); doc.roundedRect(M, y, 30, boxH, 2, 2, 'F'); doc.rect(M + 28, y, 2, boxH, 'F');
    doc.setTextColor.apply(doc, gold); doc.setFontSize(26); doc.text(String(d.nKey), M + 15, y + boxH / 2 + 1, { align: 'center' });
    doc.setTextColor(255, 255, 255); doc.setFontSize(6.5); doc.text('von 3 Schlüssel-', M + 15, y + boxH / 2 + 6, { align: 'center' });
    doc.text('bereichen', M + 15, y + boxH / 2 + 9, { align: 'center' });
    let ty = y + 7;
    doc.setTextColor.apply(doc, d.positive ? [162, 109, 0] : navy); doc.setFontSize(11.5); doc.setFont('helvetica', 'bold');
    doc.text(doc.splitTextToSize(r.title, boxW - 40), M + 35, ty); ty += 6;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor.apply(doc, navy);
    doc.text(textLines, M + 35, ty); ty += textLines.length * 4.4 + 1.5;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(recLines, M + 35, ty);
    y += boxH + 8;

    function table(title, areas, flags, startY) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor.apply(doc, navy);
      doc.text(title, M, startY);
      doc.autoTable({
        startY: startY + 2.5, margin: { left: M, right: M }, theme: 'grid',
        head: [['Bereich', 'Kriterium', 'Alarmierend?']],
        body: areas.map(function (a, i) { return [a.name, critText(a, d), flags[i] ? 'Ja' : 'Nein']; }),
        styles: { fontSize: 9, textColor: navy, lineColor: [210, 226, 234], lineWidth: 0.2, cellPadding: 2 },
        headStyles: { fillColor: navy, textColor: 255, fontStyle: 'bold' },
        columnStyles: { 0: { fontStyle: 'bold', cellWidth: 52 }, 2: { halign: 'center', cellWidth: 26 } },
        didParseCell: function (h) {
          if (h.section === 'body' && h.column.index === 2 && h.cell.raw === 'Ja') { h.cell.styles.fillColor = [253, 233, 168]; h.cell.styles.fontStyle = 'bold'; }
        }
      });
      return doc.lastAutoTable.finalY;
    }
    y = table('1. Alarmierende Antworten in den drei Schlüsselbereichen', KEY_AREAS, d.flags.slice(0, 3), y);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor.apply(doc, muted);
    doc.text('ODER', W / 2, y + 5.5, { align: 'center' });
    y = table('2. Zwei Schlüsselbereiche UND zwei oder mehr der anderen Bereiche', OTHER_AREAS, d.flags.slice(3), y + 12);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor.apply(doc, muted);
    doc.text('Schlüsselbereiche mit alarmierenden Antworten: ' + d.nKey + ' von 3 · andere Bereiche: ' + d.nOther + ' von 6', M, y + 6);
    y += 12;

    if (y > 235) { doc.addPage(); y = 20; }
    y = Math.max(y + 6, 238);
    doc.setDrawColor.apply(doc, muted); doc.setLineWidth(0.3);
    doc.line(M, y, M + 70, y); doc.line(W - M - 80, y, W - M, y);
    doc.setFontSize(8.5); doc.text('Ort, Datum', M, y + 4); doc.text('Unterschrift Interviewerin / Interviewer', W - M - 80, y + 4);

    const notes = [
      'Anmerkung: „Alarmierende Antworten“ weisen auf ein Risiko möglicher kognitiver Beeinträchtigungen hin. Das Screening ersetzt keine Diagnostik.',
      'BSI-FASD, adaptiert nach dem Life History Screen (LHS): Grant, T., Novick Brown, N., Graham, J., Whitney, N. & Dubovsky, D. (2013). The International Journal of Alcohol and Drug Research, 2(3), 37–49. © Schwerg, L., FASD-Fachzentrum Sonnenhof Berlin. Digitale Fassung: FASD-Fachzentrum Hamburg e.V.'
    ];
    doc.setFontSize(7.5);
    let ny = 272;
    notes.forEach(function (n) { const l = doc.splitTextToSize(n, W - 2 * M); doc.text(l, M, ny); ny += l.length * 3.3 + 1; });

    const pages = doc.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      doc.setPage(p); doc.setFontSize(7.5); doc.setTextColor.apply(doc, muted);
      doc.text('FASD-Fachzentrum Hamburg e.V. · Rothenbaumchaussee 114 · 20149 Hamburg', M, 290);
      doc.text('Seite ' + p + ' von ' + pages, W - M, 290, { align: 'right' });
    }
    doc.save(fileName(d));
  }

  // ---------- Start ----------
  function init() {
    el('year').textContent = String(new Date().getFullYear());
    const d = load();
    if (!d) { el('empty').hidden = false; return; }
    render(d);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  // Neue Ergebnisdaten im selben Tab (nur der #-Teil ändert sich): Seite neu aufbauen
  window.addEventListener('hashchange', function () { if (window.location.hash.length > 1) window.location.reload(); });

  // Für Tests
  window.__bsi = { parseFragment: parseFragment, normalize: normalize };
})();
