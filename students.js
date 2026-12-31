// Reads the student list (Excel or CSV) on the superadmin's own computer. The file itself is never sent
// or stored anywhere. Only the chosen students go to Firebase, where nobody can read them as a list.
import { CATS, findCat, parseCsv, lookup, toLatinDigits } from './core.js';

// An .xlsx file is a zip of XML files. Browsers can unpack the parts, so no library is needed.
async function unzip(buffer) {
  const v = new DataView(buffer), bytes = new Uint8Array(buffer), files = new Map(), text = new TextDecoder();
  let end = buffer.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This is not a complete Excel file.');
  for (let i = 0, p = v.getUint32(end + 16, true); i < v.getUint16(end + 10, true); i++) {
    const how = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nameSize = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    files.set(text.decode(bytes.subarray(p + 46, p + 46 + nameSize)), { how, size, at });
    p += 46 + nameSize + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return async (name) => {
    const f = files.get(name);
    if (!f) return null;
    const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), data = bytes.slice(from, from + f.size);
    const xml = f.how ? await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : text.decode(data);
    return new DOMParser().parseFromString(xml, 'application/xml');
  };
}
const tags = (el, name) => [...(el?.getElementsByTagNameNS('*', name) || [])];
const words = (el) => tags(el, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');
const column = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
async function rowsOfExcel(buffer) {
  const open = await unzip(buffer), book = await open('xl/workbook.xml'), links = await open('xl/_rels/workbook.xml.rels');
  const id = tags(book, 'sheet')[0]?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const target = tags(links, 'Relationship').find((r) => r.getAttribute('Id') === id)?.getAttribute('Target') || 'worksheets/sheet1.xml';
  const sheet = await open(target.startsWith('/') ? target.slice(1) : `xl/${target}`), shared = tags(await open('xl/sharedStrings.xml'), 'si').map(words);
  if (!sheet) throw new Error('This Excel file has no sheet that can be read.');
  return tags(sheet, 'row').map((r) => {
    const out = [];
    tags(r, 'c').forEach((c, i) => {
      const type = c.getAttribute('t'), v = tags(c, 'v')[0]?.textContent ?? '';
      out[c.getAttribute('r') ? column(c.getAttribute('r')) : i] = type === 's' ? shared[+v] ?? '' : type === 'inlineStr' ? words(c) : v;
    });
    return Array.from(out, (x) => x ?? '');
  });
}

// The students in a table with a heading line, and what is wrong with the other lines.
export function studentsFrom(rows) {
  const lines = rows.filter((r) => r.some((x) => String(x).trim())), head = (lines.shift() || []).map((x) => String(x).trim().toLowerCase().replace(/[\s_]+/g, ' '));
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const at = { roll: col('username', 'user name', 'roll', 'roll no', 'roll number'), name: col('name', 'student name'), cls: col('class'), cat: col('category name', 'category', 'cat'), division: col('division'), district: col('district') };
  if (at.roll < 0 || at.name < 0 || at.cat < 0) throw new Error('The first line needs username, name and category_name. Class, division and district are optional.');
  const list = [], seen = new Set();
  let bad = 0, twice = 0;
  for (const r of lines) {
    const get = (k) => (at[k] < 0 ? '' : String(r[at[k]] ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)), roll = toLatinDigits(get('roll')), cat = findCat(get('cat'));
    if (!/^\d{1,9}$/.test(roll) || !cat || !get('name')) { bad++; continue; }
    const key = `${cat}-${+roll}`;
    if (seen.has(key)) { twice++; continue; }
    seen.add(key);
    list.push({ cat, roll: +roll, name: get('name'), cls: get('cls'), division: get('division'), district: get('district') });
  }
  if (!list.length) throw new Error('No student could be read from this file.');
  return { list, bad, twice };
}
export async function readStudents(file) {
  const buffer = await file.arrayBuffer(), zip = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength)).join() === '80,75';
  return studentsFrom(zip ? await rowsOfExcel(buffer) : parseCsv(new TextDecoder().decode(buffer)));
}

// The districts of the file, the most students first.
export function districtsOf(list) {
  const n = new Map();
  for (const s of list) n.set(s.district, (n.get(s.district) || 0) + 1);
  return [...n].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
export const withoutRoom = (plan, list) => list.filter((s) => !lookup(plan, s.cat, s.roll).room).length;
export const seatsIn = (plan) => plan.rooms.reduce((t, r) => t + CATS.reduce((n, c) => n + (r.cats[c]?.seats || 0), 0), 0);
