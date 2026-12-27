const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Excel = require('exceljs');
const { Files, kept, splitCsv } = require('../src/files');

const make = (o = {}) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'dex-'));
  const yes = [];
  return { folder, yes, f: new Files({ now: () => ({ settings: { files: true, ...o }, folder }), allow: (k) => (yes.includes(k) ? !!yes.splice(yes.indexOf(k), 1) : false), picture: async () => 'JPEG' }) };
};
async function bills(folder) {
  const wb = new Excel.Workbook();
  const ws = wb.addWorksheet('December');
  ws.addRow(['Date', 'Supplier', 'Amount']).font = { bold: true };
  ws.addRow([new Date(Date.UTC(2026, 11, 5)), 'Prestige Estates', 18000]);
  ws.getCell('A2').numFmt = 'dd/mm/yyyy';
  ws.getCell('C2').numFmt = '#,##0.00';
  ws.getCell('E1').value = { formula: 'SUM(C2:C99)', result: 18000 };
  wb.addWorksheet('Old').addRow(['x']);
  await wb.xlsx.writeFile(path.join(folder, 'Bills.xlsx'));
}
test('values: amounts, dates, phone numbers, formulas', () => {
  assert.equal(kept('₹4,250'), 4250);
  assert.equal(kept('Rs. 1,25,000.50'), 125000.5);
  assert.equal(kept('09845012345'), '09845012345');
  assert.equal(kept('9845012345'), '9845012345');
  assert.equal(kept('2026-12-22').toISOString().slice(0, 10), '2026-12-22');
  assert.equal(kept('2026-13-40'), '2026-13-40');
  assert.deepEqual(kept('=SUM(C2:C9)'), { formula: 'SUM(C2:C9)' });
  assert.throws(() => kept('=WEBSERVICE("http://x")'));
  assert.throws(() => kept("=cmd|' /C calc'!A0"));
  assert.equal(kept(''), null);
  assert.deepEqual(splitCsv('a,"b ""c"", d"\r\n1,2\n', ','), [['a', 'b "c", d'], ['1', '2']]);
});
test('a sheet: read, add rows in the same style, keep a copy, and keep everything else', async () => {
  const { folder, f } = make();
  await bills(folder);
  const t = (await f.read('Bills.xlsx')).text;
  assert.match(t, /Sheet "December" \(others: Old\)/);
  assert.match(t, /2 \| A: 05 Dec 2026 \| B: Prestige Estates \| C: 18000/);
  assert.match(t, /E: 18000 \(=SUM\(C2:C99\)\)/);
  assert.match(await f.edit({ path: 'Bills.xlsx', rows: [['2026-12-22', 'Sharma', '5,900'], ['2026-12-23', 'BESCOM', 4120]] }), /row 3 added\nrow 4 added/);
  const wb = new Excel.Workbook();
  await wb.xlsx.readFile(path.join(folder, 'Bills.xlsx'));
  const ws = wb.getWorksheet('December');
  assert.equal(ws.getCell('C3').value, 5900);
  assert.equal(ws.getCell('C3').numFmt, '#,##0.00');
  assert.equal(ws.getCell('A4').numFmt, 'dd/mm/yyyy');
  assert.equal(ws.getCell('E1').value.formula, 'SUM(C2:C99)');
  assert.equal(ws.getCell('A1').font.bold, true);
  assert.ok(wb.getWorksheet('Old'));
  await f.edit({ path: 'Bills.xlsx', cells: [{ at: 'c4', value: '4,200' }] });
  assert.equal(fs.readdirSync(path.join(folder, 'Dex backups')).length, 1);
  assert.ok(!f.list().includes('backups'));
  assert.deepEqual(f.last.rows.map((r) => r.on), [false, false, false, true]);
  await assert.rejects(f.edit({ path: 'Bills.xlsx', sheet: 'January', cells: [{ at: 'A1', value: 'x' }] }), /There are: December, Old/);
});
test('emptying cells needs a yes, once', async () => {
  const { folder, f, yes } = make();
  await bills(folder);
  const wipe = { path: 'Bills.xlsx', cells: [{ at: 'B2', value: '' }] };
  await assert.rejects(f.edit(wipe), /needs a fresh yes/);
  assert.match((await f.read('Bills.xlsx')).text, /Prestige/);
  yes.push('delete');
  assert.match(await f.edit(wipe), /was Prestige Estates, now empty/);
  assert.deepEqual(yes, []);
});
test('sheets with charts or macros are left alone', async () => {
  const { folder, f } = make();
  await bills(folder);
  const p = path.join(folder, 'Bills.xlsx');
  const zip = await require('jszip').loadAsync(fs.readFileSync(p));
  zip.file('xl/charts/chart1.xml', '<x/>');
  fs.writeFileSync(p, await zip.generateAsync({ type: 'nodebuffer' }));
  await assert.rejects(f.edit({ path: 'Bills.xlsx', rows: [['x']] }), /charts/);
});
test('csv, new sheets, text, and long files in parts', async () => {
  const { folder, f } = make();
  await f.edit({ path: 'New.csv', rows: [['नाम', 'Amount'], ['Lakme, India', '₹4,250']] });
  assert.equal(fs.readFileSync(path.join(folder, 'New.csv'), 'utf8'), '\ufeffनाम,Amount\r\n"Lakme, India","₹4,250"\r\n');
  await f.edit({ path: 'New.csv', cells: [{ at: 'C2', value: 'paid' }] });
  assert.match((await f.read('New.csv')).text, /2 \| A: Lakme, India \| B: ₹4,250 \| C: paid/);
  await f.edit({ path: 'Fresh.xlsx', rows: [['Name', 'Amount'], ['A', '10']] });
  assert.match((await f.read('Fresh.xlsx')).text, /2 \| A: A \| B: 10/);
  fs.writeFileSync(path.join(folder, 'long.txt'), Array.from({ length: 900 }, (_, i) => `line ${i}`).join('\n'));
  assert.match((await f.read('long.txt', null, 2)).text, /^Text, part 2 of 2/);
  assert.deepEqual(await f.read('long.txt').then(() => f.read('../x.txt')).catch((e) => e.message), 'That is outside the folder.');
});
test('only the folder, also through links; nothing when files are off', async () => {
  const { folder, f } = make();
  const away = fs.mkdtempSync(path.join(os.tmpdir(), 'away-'));
  fs.writeFileSync(path.join(away, 'secret.txt'), 'x');
  fs.symlinkSync(away, path.join(folder, 'link'), 'junction');
  await assert.rejects(f.read('link/secret.txt'), /outside/);
  await assert.rejects(f.edit({ path: 'link/new.csv', rows: [['x']] }), /outside/);
  await assert.rejects(f.read('a.exe'), /no such file/);
  await assert.rejects(make({ files: false }).f.read('x.txt'), /switched off/);
});
test('pdf: words in lines; a scan becomes a picture', async () => {
  const { folder, f } = make();
  const pdf = (text) => {
    const body = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 400]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>', `<</Length ${text.length}>>stream\n${text}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
    let s = '%PDF-1.4\n'; const at = [];
    body.forEach((b, i) => { at.push(s.length); s += `${i + 1} 0 obj${b}endobj\n`; });
    const x = s.length;
    return `${s}xref\n0 6\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  };
  fs.writeFileSync(path.join(folder, 'bill.pdf'), pdf('BT /F 12 Tf 20 300 Td (Lakme Lever Pvt Ltd) Tj 250 0 Td (4,250.00) Tj -250 -30 Td (Due 22 Dec) Tj ET'));
  assert.equal((await f.read('bill.pdf')).text, 'Lakme Lever Pvt Ltd | 4,250.00\nDue 22 Dec');
  fs.writeFileSync(path.join(folder, 'scan.pdf'), pdf(''));
  assert.deepEqual(await f.read('scan.pdf'), { image: 'JPEG' });
});
