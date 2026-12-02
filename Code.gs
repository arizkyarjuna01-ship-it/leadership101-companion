/**
 * Pendamping Leadership 101 - backend Google Apps Script.
 * Akun (nickname + password) dan data tiap akun disimpan di Google Sheet milik
 * pemilik script, sehingga bisa dipakai dari HP, tablet, dan laptop mana pun.
 *
 * Sheet database dibuat otomatis saat web dibuka pertama kali:
 *   Users    : nick, display, salt, hash, created, lastLogin
 *   Data     : nick, json, updated
 *   Sessions : token, nick, expires
 */

var APP_TITLE = 'Pendamping Leadership 101';
var SESSION_DAYS = 90;
var HASH_ROUNDS = 300;
var MAX_DATA_CHARS = 40000;
var MAX_FAILS = 6;

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle(APP_TITLE)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/* Dipanggil dari situs di GitHub Pages lewat fetch (teks biasa berisi JSON). */
function doPost(e) {
  var out;
  try {
    var body = (e && e.postData && e.postData.contents) || '{}';
    out = api(JSON.parse(body));
  } catch (err) {
    out = { ok: false, error: 'Permintaan tidak valid.' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------------- API tunggal yang dipanggil dari halaman ---------------- */
function api(req) {
  try {
    req = req || {};
    switch (req.action) {
      case 'ping':          return { ok: true };
      case 'signup':        return signup_(req);
      case 'login':         return login_(req);
      case 'me':            return me_(req);
      case 'save':          return save_(req);
      case 'logout':        return logout_(req);
      case 'deleteAccount': return deleteAccount_(req);
    }
    return { ok: false, error: 'Permintaan tidak dikenal.' };
  } catch (e) {
    console.error(e);
    return { ok: false, error: 'Terjadi kesalahan di server. Coba lagi sebentar lagi.' };
  }
}

/* ---------------- Database (Google Sheet) ---------------- */
function ss_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('DB_ID');
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (e) { /* dibuat ulang di bawah */ }
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    id = props.getProperty('DB_ID');
    if (id) {
      try { return SpreadsheetApp.openById(id); } catch (e2) { /* lanjut */ }
    }
    var ss = SpreadsheetApp.create('LD101 Pendamping - Database');
    var users = ss.getSheets()[0];
    users.setName('Users');
    users.appendRow(['nick', 'display', 'salt', 'hash', 'created', 'lastLogin']);
    ss.insertSheet('Data').appendRow(['nick', 'json', 'updated']);
    ss.insertSheet('Sessions').appendRow(['token', 'nick', 'expires']);
    props.setProperty('DB_ID', ss.getId());
    return ss;
  } finally {
    lock.releaseLock();
  }
}
function sheet_(name) { return ss_().getSheetByName(name); }

function findRow_(sheet, col, value) {
  var last = sheet.getLastRow();
  if (last < 2) return -1;
  var vals = sheet.getRange(2, col, last - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0]) === value) return i + 2;
  }
  return -1;
}

/* ---------------- Validasi dan hash ---------------- */
function normNick_(s) { return String(s || '').trim().toLowerCase(); }
function nickOk_(n) { return /^[a-z0-9._-]{3,20}$/.test(n); }
function toHex_(bytes) {
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}
function hash_(pw, salt) {
  var h = salt + ':' + pw;
  for (var i = 0; i < HASH_ROUNDS; i++) {
    h = toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  }
  return h;
}
function newToken_() { return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''); }

/* ---------------- Sesi ---------------- */
function createSession_(nick) {
  var token = newToken_();
  var exp = Date.now() + SESSION_DAYS * 86400000;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_('Sessions');
    sh.appendRow([token, nick, exp]);
    // bersihkan sesi kedaluwarsa sesekali
    var last = sh.getLastRow();
    if (last > 400) {
      var vals = sh.getRange(2, 1, last - 1, 3).getValues();
      var now = Date.now(), keep = vals.filter(function (r) { return Number(r[2]) > now; });
      sh.getRange(2, 1, last - 1, 3).clearContent();
      if (keep.length) sh.getRange(2, 1, keep.length, 3).setValues(keep);
    }
  } finally { lock.releaseLock(); }
  CacheService.getScriptCache().put('t:' + token, nick, 21600);
  return token;
}
function nickFromToken_(token) {
  token = String(token || '');
  if (token.length < 32) return null;
  var cache = CacheService.getScriptCache();
  var hit = cache.get('t:' + token);
  if (hit) return hit;
  var sh = sheet_('Sessions');
  var row = findRow_(sh, 1, token);
  if (row < 0) return null;
  var r = sh.getRange(row, 1, 1, 3).getValues()[0];
  if (Number(r[2]) < Date.now()) return null;
  cache.put('t:' + token, String(r[1]), 21600);
  return String(r[1]);
}

/* ---------------- Percobaan login ---------------- */
function failKey_(nick) { return 'f:' + nick; }
function tooManyFails_(nick) {
  var n = Number(CacheService.getScriptCache().get(failKey_(nick)) || 0);
  return n >= MAX_FAILS;
}
function addFail_(nick) {
  var c = CacheService.getScriptCache(), k = failKey_(nick);
  c.put(k, String(Number(c.get(k) || 0) + 1), 600);
}
function clearFails_(nick) { CacheService.getScriptCache().remove(failKey_(nick)); }

/* ---------------- Aksi ---------------- */
function loadData_(nick) {
  var sh = sheet_('Data');
  var row = findRow_(sh, 1, nick);
  if (row < 0) return { json: null, updated: 0 };
  var r = sh.getRange(row, 1, 1, 3).getValues()[0];
  return { json: r[1] ? String(r[1]) : null, updated: Number(r[2]) || 0 };
}

function signup_(req) {
  var nick = normNick_(req.nick), pw = String(req.pw || '');
  var display = String(req.display || nick).trim().slice(0, 20) || nick;
  if (!nickOk_(nick)) return { ok: false, error: 'Nickname 3 sampai 20 karakter: huruf, angka, titik, garis bawah, atau strip.' };
  if (pw.length < 4 || pw.length > 40) return { ok: false, error: 'Password 4 sampai 40 karakter.' };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var users = sheet_('Users');
    if (findRow_(users, 1, nick) > 0) return { ok: false, error: 'Nickname itu sudah dipakai. Pilih nama lain atau masuk.' };
    var salt = newToken_().slice(0, 24);
    users.appendRow([nick, display, salt, hash_(pw, salt), new Date(), new Date()]);
  } finally { lock.releaseLock(); }
  var token = createSession_(nick);
  return { ok: true, token: token, nick: nick, display: display, data: null, updated: 0 };
}

function login_(req) {
  var nick = normNick_(req.nick), pw = String(req.pw || '');
  if (!nickOk_(nick) || !pw) return { ok: false, error: 'Nickname atau password salah.' };
  if (tooManyFails_(nick)) return { ok: false, error: 'Terlalu banyak percobaan. Coba lagi 10 menit lagi.' };
  var users = sheet_('Users');
  var row = findRow_(users, 1, nick);
  if (row < 0) { addFail_(nick); return { ok: false, error: 'Nickname atau password salah.' }; }
  var r = users.getRange(row, 1, 1, 6).getValues()[0];
  if (hash_(pw, String(r[2])) !== String(r[3])) { addFail_(nick); return { ok: false, error: 'Nickname atau password salah.' }; }
  clearFails_(nick);
  users.getRange(row, 6).setValue(new Date());
  var token = createSession_(nick);
  var d = loadData_(nick);
  return { ok: true, token: token, nick: nick, display: String(r[1] || nick), data: d.json, updated: d.updated };
}

function me_(req) {
  var nick = nickFromToken_(req.token);
  if (!nick) return { ok: false, error: 'Sesi berakhir. Silakan masuk lagi.', expired: true };
  var users = sheet_('Users');
  var row = findRow_(users, 1, nick);
  if (row < 0) return { ok: false, error: 'Akun tidak ditemukan.', expired: true };
  var r = users.getRange(row, 1, 1, 2).getValues()[0];
  var d = loadData_(nick);
  return { ok: true, nick: nick, display: String(r[1] || nick), data: d.json, updated: d.updated };
}

function save_(req) {
  var nick = nickFromToken_(req.token);
  if (!nick) return { ok: false, error: 'Sesi berakhir. Silakan masuk lagi.', expired: true };
  var json = String(req.data || '');
  if (json.length > MAX_DATA_CHARS) return { ok: false, error: 'Data terlalu besar.' };
  try { JSON.parse(json); } catch (e) { return { ok: false, error: 'Data tidak valid.' }; }
  var now = Date.now();
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_('Data');
    var row = findRow_(sh, 1, nick);
    if (row < 0) sh.appendRow([nick, json, now]);
    else sh.getRange(row, 2, 1, 2).setValues([[json, now]]);
  } finally { lock.releaseLock(); }
  return { ok: true, updated: now };
}

function logout_(req) {
  var token = String(req.token || '');
  if (token.length < 32) return { ok: true };
  CacheService.getScriptCache().remove('t:' + token);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_('Sessions');
    var row = findRow_(sh, 1, token);
    if (row > 0) sh.deleteRow(row);
  } finally { lock.releaseLock(); }
  return { ok: true };
}

function deleteAccount_(req) {
  var nick = nickFromToken_(req.token);
  if (!nick) return { ok: false, error: 'Sesi berakhir. Silakan masuk lagi.', expired: true };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var names = ['Users', 'Data'];
    for (var i = 0; i < names.length; i++) {
      var sh = sheet_(names[i]);
      var row = findRow_(sh, 1, nick);
      if (row > 0) sh.deleteRow(row);
    }
    var ses = sheet_('Sessions'), last = ses.getLastRow();
    if (last >= 2) {
      var vals = ses.getRange(2, 1, last - 1, 2).getValues();
      for (var j = vals.length - 1; j >= 0; j--) {
        if (String(vals[j][1]) === nick) {
          CacheService.getScriptCache().remove('t:' + vals[j][0]);
          ses.deleteRow(j + 2);
        }
      }
    }
  } finally { lock.releaseLock(); }
  return { ok: true };
}
