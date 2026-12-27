'use strict';
/** The one folder Dex may use. Reads documents as text, and changes sheets with a copy kept first. */
const fs = require('node:fs');
const path = require('node:path');
const rules = require('./rules');

const PART = 5000;
const KEEP = 'Dex backups';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ext = (p) => path.extname(p).toLowerCase();
const letter = (n) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const day = (d) => `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

/** One long text in parts, cut between lines. */
function parts(lines, part, what) {
  const all = [[]];
  let size = 0;
  for (const l of lines) {
    const s = l.length > PART ? `${l.slice(0, PART)} ...` : l;
    if (size + s.length > PART && all.at(-1).length) { all.push([]); size = 0; }
    all.at(-1).push(s);
    size += s.length + 1;
  }
  const n = Math.min(Math.max(1, part || 1), all.length);
  return `${all.length > 1 ? `${what}, part ${n} of ${all.length}\n` : ''}${all[n - 1].join('\n')}`;
}

function shown(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return day(v);
  if (typeof v === 'object') {
    if (v.formula || v.sharedFormula) return `${shown(v.result)} (=${v.formula ?? v.sharedFormula})`;
    if (v.richText) return v.richText.map((x) => x.text).join('');
    if ('text' in v) return shown(v.text);
    if (v.error) return String(v.error);
    return '';
  }
  return String(v).replace(/\s*\n\s*/g, ' / ');
}
/** What was typed -> what the sheet keeps: amounts as numbers, dates as dates, phone numbers left alone. */
function kept(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return raw;
  const s = String(raw).trim();
  // Only sums over cells: nothing that reaches outside the sheet.
  if (s.startsWith('=')) { if (/\b(WEBSERVICE|HYPERLINK|IMPORT\w*|DDE|CALL|EXEC|FILTERXML|RTD)\b|[|!]\s*'?[^']*\.xl|\bcmd\b/i.test(s)) throw new Error('That formula is not allowed.'); return { formula: s.slice(1) }; }
  const n = s.replace(/^(₹|rs\.?|inr)\s*/i, '');
  if (/^-?(\d{1,3}(,\d{2,3})+|\d{1,9})(\.\d+)?$/.test(n) && !/^-?0\d/.test(n)) return Number(n.replace(/,/g, ''));
  const d = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (d) { const x = new Date(Date.UTC(+d[1], d[2] - 1, +d[3])); if (x.getUTCMonth() === d[2] - 1) return x; }
  return String(raw);
}
const splitCsv = (s, sep) => {
  const rows = [[]];
  let cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && !cell) q = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell); else rows.pop();
  return rows;
};

class Files {
  /** `now()` gives { settings, folder }; `allow(kind)` uses up a yes; `picture(file, part)` gives a JPEG of a photo or scanned page. */
  constructor({ now, allow, picture }) { Object.assign(this, { now, allow, picture }); this.saved = new Set(); }
  root() {
    const { settings, folder } = this.now();
    if (!settings.files) throw new Error('Files and sheets are switched off for Dex.');
    fs.mkdirSync(folder, { recursive: true });
    return fs.realpathSync(folder);
  }
  /** A file in the folder; `make` allows one that is not there yet. */
  find(rel, make = false) {
    const root = this.root();
    const full = rules.inside(root, rel);
    if (!full) throw new Error('That is outside the folder.');
    if (!fs.existsSync(full)) {
      if (!make) throw new Error('There is no such file in the folder. Use list_files.');
      if (path.dirname(full) !== root && !fs.existsSync(path.dirname(full))) throw new Error('There is no such folder inside.');
      if (!rules.inside(root, path.relative(root, path.join(fs.realpathSync(path.dirname(full)), path.basename(full))))) throw new Error('That is outside the folder.');
      return full;
    }
    if (!rules.inside(root, path.relative(root, fs.realpathSync(full)))) throw new Error('That file is outside the folder.');
    return full;
  }
  list() {
    const root = this.root();
    const out = [];
    const walk = (dir, depth) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (out.length >= 300 || e.name.startsWith('.') || e.name.startsWith('~$') || (depth === 0 && e.name === KEEP)) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory() && depth < 3) walk(full, depth + 1);
        else if (e.isFile()) { const s = fs.statSync(full); out.push({ t: s.mtimeMs, s: `${path.relative(root, full).replaceAll('\\', '/')}  (${Math.max(1, Math.round(s.size / 1024))} KB, changed ${day(s.mtime)})` }); }
      }
    };
    walk(root, 0);
    return out.length ? parts(out.sort((a, b) => b.t - a.t).map((x) => x.s), 1, 'Newest first') : 'The folder is empty.';
  }

  async book(full) {
    const { default: Excel } = { default: require('exceljs') };
    const wb = new Excel.Workbook();
    try { await wb.xlsx.load(fs.readFileSync(full)); } catch { throw new Error('This sheet could not be read. It may have a password or be damaged.'); }
    return wb;
  }
  sheetOf(wb, name) {
    const s = name ? wb.worksheets.find((x) => x.name.toLowerCase() === String(name).trim().toLowerCase()) : wb.worksheets.find((x) => x.state === 'visible') ?? wb.worksheets[0];
    if (!s) throw new Error(`There is no sheet called ${name}. There are: ${wb.worksheets.map((x) => x.name).join(', ')}.`);
    return s;
  }
  rowsOf(ws) {
    const out = [];
    ws.eachRow((row, n) => {
      const cells = [];
      row.eachCell((c, i) => { const v = c.master !== c ? '' : shown(c.value); if (v !== '') cells.push(`${letter(i)}: ${v}`); });
      if (cells.length) out.push(`${n} | ${cells.join(' | ')}`);
    });
    return out;
  }
  async read(rel, sheet, part) {
    const full = this.find(rel);
    if (fs.statSync(full).size > 25_000_000) throw new Error('The file is too big to read.');
    const kind = ext(full);
    if (['.xls', '.xlsm', '.ods', '.doc', '.numbers'].includes(kind)) throw new Error('This kind of file cannot be read. Ask the owner to save it as .xlsx or .pdf.');
    if (!rules.isDoc(full)) throw new Error('Only sheets, PDFs, documents and pictures can be read.');
    if (kind === '.xlsx') {
      const wb = await this.book(full);
      const ws = this.sheetOf(wb, sheet);
      const others = wb.worksheets.filter((x) => x !== ws).map((x) => x.name);
      const rows = this.rowsOf(ws);
      return { text: `Sheet "${ws.name}"${others.length ? ` (others: ${others.join(', ')})` : ''}. Each line: row number | cells.\n${parts(rows.length ? rows : ['(empty)'], part, 'Rows')}` };
    }
    if (kind === '.csv' || kind === '.tsv') {
      const rows = splitCsv(fs.readFileSync(full, 'utf8').replace(/^\ufeff/, ''), kind === '.tsv' ? '\t' : ',');
      return { text: parts(rows.map((r, i) => `${i + 1} | ${r.map((c, k) => [k, c]).filter(([, c]) => c !== '').map(([k, c]) => `${letter(k + 1)}: ${c}`).join(' | ')}`), part, 'Rows') };
    }
    if (kind === '.pdf') {
      const lines = await this.pdf(full);
      if (lines.join('').replace(/\W/gu, '').length > 20) return { text: parts(lines, part, 'PDF') };
      return { image: await this.picture(full, part || 1) }; // a scan
    }
    if (kind === '.docx') {
      const zip = await require('jszip').loadAsync(fs.readFileSync(full));
      const xml = (await zip.file('word/document.xml')?.async('string')) ?? '';
      const text = xml.replace(/<w:tab\/>/g, '\t').replace(/<w:br\/>|<\/w:p>/g, '\n').replace(/<\/w:tc>/g, ' | ').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
      return { text: parts(text.split('\n').map((x) => x.trim()).filter(Boolean), part, 'Document') };
    }
    if (kind === '.txt' || kind === '.md') return { text: parts(fs.readFileSync(full, 'utf8').split(/\r?\n/), part, 'Text') };
    return { image: await this.picture(full, 1) };
  }
  async pdf(full) {
    const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = lib.getDocument({ data: new Uint8Array(fs.readFileSync(full)), verbosity: 0, isEvalSupported: false, disableFontFace: true, useSystemFonts: false });
    try {
      const doc = await task.promise;
      const out = [];
      for (let i = 1; i <= Math.min(doc.numPages, 30); i++) {
        const { items } = await (await doc.getPage(i)).getTextContent();
        if (doc.numPages > 1) out.push(`-- page ${i} --`);
        const rows = [];
        for (const it of items.filter((x) => x.str?.trim())) {
          const [x, y] = [it.transform[4], it.transform[5]];
          const row = rows.find((r) => Math.abs(r.y - y) < 3) ?? (rows.push({ y, at: [] }), rows.at(-1));
          row.at.push({ x, end: x + it.width, s: it.str.trim() });
        }
        for (const r of rows.sort((a, b) => b.y - a.y)) {
          r.at.sort((a, b) => a.x - b.x);
          out.push(r.at.map((c, k) => (k ? (c.x - r.at[k - 1].end > 12 ? ' | ' : ' ') : '') + c.s).join(''));
        }
      }
      return out;
    } catch (e) {
      if (e?.name === 'PasswordException') throw new Error('This PDF has a password. The owner has to save a copy without one.');
      throw new Error('This PDF could not be read. It may be damaged.');
    } finally { await task.destroy().catch(() => undefined); }
  }

  /** The file as it was before this job first touched it. */
  backup(full) {
    if (this.saved.has(full) || !fs.existsSync(full)) return;
    const dir = path.join(this.root(), KEEP);
    fs.mkdirSync(dir, { recursive: true });
    const d = new Date();
    const p2 = (n) => String(n).padStart(2, '0');
    const { name, ext: e } = path.parse(full);
    fs.copyFileSync(full, path.join(dir, `${name} ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}${e}`));
    this.saved.add(full);
  }
  write(full, data) {
    // Whole or not at all: a full disk or a crash never leaves half a sheet.
    const tmp = path.join(path.dirname(full), `.${path.basename(full)}.dex`);
    try {
      if (fs.existsSync(full)) fs.closeSync(fs.openSync(full, 'r+')); // open in Excel: says so before anything changes
      fs.writeFileSync(tmp, data);
      fs.renameSync(tmp, full);
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      if (['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw new Error('The file is open in another program, so it could not be saved. Ask the owner to close it, then try again.');
      throw new Error('The file could not be saved.');
    }
  }
  /** Sets cells and adds rows at the end. Emptying a filled cell counts as deleting. */
  async edit({ path: rel, sheet, cells = [], rows = [] }) {
    cells ??= []; rows ??= [];
    const full = this.find(rel, true);
    const kind = ext(full);
    if (!['.xlsx', '.csv'].includes(kind)) throw new Error('Only .xlsx and .csv sheets can be changed.');
    const isNew = !fs.existsSync(full);
    const wipes = (old) => { if (old !== '') this.wipe = true; };
    this.wipe = false;
    const said = [];
    const touched = new Set();
    const put = (at, before, v) => { if (v === null) wipes(before); said.push(`${at}: ${before === '' ? '' : `was ${before}, `}now ${v === null ? 'empty' : shown(v)}`); };
    let save, view;
    if (kind === '.csv') {
      const text = isNew ? '' : fs.readFileSync(full, 'utf8');
      const bom = text.startsWith('\ufeff') || isNew ? '\ufeff' : ''; // without it Excel garbles ₹ and Hindi
      const all = splitCsv(text.replace(/^\ufeff/, ''), ',');
      const eol = text.includes('\r\n') || isNew ? '\r\n' : '\n';
      for (const c of cells) {
        const [, col, r] = c.at.toUpperCase().match(/^([A-Z]+)(\d+)$/);
        const i = [...col].reduce((a, x) => a * 26 + x.charCodeAt(0) - 64, 0) - 1;
        while (all.length < r) all.push([]);
        while (all[r - 1].length <= i) all[r - 1].push('');
        put(c.at.toUpperCase(), all[r - 1][i], c.value === '' ? null : c.value);
        all[r - 1][i] = c.value;
        touched.add(+r);
      }
      for (const r of rows) { all.push(r.map((x) => String(x ?? ''))); touched.add(all.length); said.push(`row ${all.length} added`); }
      save = () => bom + all.map((r) => r.map((x) => (/[",\r\n]/.test(x) ? `"${x.replaceAll('"', '""')}"` : x)).join(',')).join(eol) + eol;
      view = () => ({ name: path.basename(full), rows: all.map((r, i) => ({ n: i + 1, cells: r, on: touched.has(i + 1) })) });
    } else {
      let wb;
      if (isNew) { wb = new (require('exceljs').Workbook)(); wb.addWorksheet(sheet || 'Sheet1'); } else {
        const zip = await require('jszip').loadAsync(fs.readFileSync(full)).catch(() => null);
        // These would be lost when the file is saved here, so it is left alone.
        if (zip && Object.keys(zip.files).some((f) => /^xl\/(charts|pivotTables|slicers|externalLinks|vbaProject|embeddings)/.test(f))) throw new Error('This sheet has charts or pivot tables that would be lost, so it was not changed. Make a new sheet instead, or tell the owner.');
        wb = await this.book(full);
      }
      const ws = this.sheetOf(wb, sheet);
      for (const c of cells) {
        const cell = ws.getCell(c.at.toUpperCase());
        const v = kept(c.value);
        put(c.at.toUpperCase(), shown(cell.value), v);
        cell.value = v;
        if (v instanceof Date && !/[dy]/i.test(cell.numFmt ?? '')) cell.numFmt = 'dd mmm yyyy';
        touched.add(cell.row);
      }
      let last = 0;
      ws.eachRow((row, n) => { if (row.hasValues && row.values.some((x) => x !== null && x !== undefined && x !== '')) last = n; });
      for (const r of rows) {
        const above = last > 1 ? ws.getRow(last) : null;
        const row = ws.getRow(++last);
        r.forEach((raw, i) => {
          const cell = row.getCell(i + 1);
          const v = kept(raw);
          if (above) { const st = above.getCell(i + 1).style; cell.style = JSON.parse(JSON.stringify(st ?? {})); }
          cell.value = v;
          if (v instanceof Date && !/[dy]/i.test(cell.numFmt ?? '')) cell.numFmt = 'dd mmm yyyy';
        });
        if (isNew && last === 1) row.font = { bold: true };
        touched.add(last);
        said.push(`row ${last} added`);
      }
      if (isNew) ws.columns.forEach((c) => { let w = 8; c.eachCell?.((x) => { w = Math.max(w, Math.min(40, shown(x.value).length + 2)); }); c.width = w; });
      wb.calcProperties.fullCalcOnLoad = true; // sums are worked out again when it is opened
      save = async () => Buffer.from(await wb.xlsx.writeBuffer());
      view = () => { const out = []; ws.eachRow((row, n) => { const v = []; row.eachCell({ includeEmpty: true }, (c, i) => { v[i - 1] = c.master !== c ? '' : shown(c.value).replace(/^ \(=(.*)\)$/, '=$1').replace(/ \(=.*\)$/, ''); }); out.push({ n, cells: v, on: touched.has(n) }); }); return { name: path.basename(full), rows: out }; };
    }
    if (this.wipe && !this.allow('delete')) throw new Error('Refused by the laptop: emptying filled cells is deleting and needs a fresh yes. Call ask_owner with kind "delete" first.');
    this.backup(full);
    this.write(full, await save());
    this.last = view();
    return `Saved ${path.basename(full)}.\n${said.slice(0, 60).join('\n')}`.slice(0, 4000);
  }

  /** One file for the owner's phone. It must fit in one request. */
  take(rel) {
    const full = this.find(rel);
    if (fs.statSync(full).size > 3_000_000) throw new Error('The file is too big to send to the phone.');
    return { name: path.basename(full), data: fs.readFileSync(full).toString('base64') };
  }
  end() { this.saved.clear(); this.last = null; }
}
module.exports = { Files, kept, splitCsv, letter };
