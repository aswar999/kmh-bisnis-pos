/**
 * Perantara Tiket Bantuan PeKa, dengan GitHub Issues di repo PRIVATE sebagai penyimpanan.
 *
 * - Pelapor tidak perlu akun apa pun. Aplikasi mengirim ke skrip ini, skrip yang memanggil GitHub.
 * - Hanya pemilik repo (dan yang diberi akses) yang bisa membaca laporan di GitHub.
 * - Balasan tim ditulis sebagai komentar biasa di Issue GitHub, lalu muncul di aplikasi pelapor.
 * - Setiap pemasangan aplikasi hanya bisa melihat tiketnya sendiri.
 *
 * Script Properties (Project Settings > Script Properties):
 *   GITHUB_TOKEN : fine-grained token, hanya repo laporan, izin Issues: Read and write
 *   GITHUB_REPO  : aswar999/peka-laporan
 *   STAFF_NAME   : nama tim yang tampil di aplikasi (tidak wajib, bawaan "Tim PeKa")
 *   INCIDENT     : isi "true" untuk menutup sementara tiket baru saat ada gangguan besar
 *
 * Panduan pemasangan: README.md di folder ini.
 */

var LIMITS = { title: 255, descMin: 10, desc: 15000, reply: 5000, feedback: 2000, contact: 100 };
var RATE_PER_HOUR = 10; // tiket baru per pemasangan per jam
var CALLS_PER_MINUTE = 60; // semua permintaan per pemasangan per menit

var CATEGORIES = [
  { value: 'aplikasi_macet', label: 'Aplikasi macet atau tertutup', items: [] },
  { value: 'hitungan_salah', label: 'Hitungan atau laporan salah', items: [
    { id: 1, name: 'Kasir dan nota' }, { id: 2, name: 'Stok bahan' }, { id: 3, name: 'Laba Rugi dan Neraca' }, { id: 4, name: 'Arus kas dan dompet' },
  ] },
  { value: 'tampilan_talkback', label: 'Tampilan, keyboard, atau TalkBack', items: [] },
  { value: 'printer', label: 'Printer atau nota', items: [] },
  { value: 'saran', label: 'Saran atau permintaan fitur', items: [] },
  { value: 'lainnya', label: 'Lainnya', items: [] },
];
var PRIORITIES = [
  { value: 'low', label: 'Rendah' },
  { value: 'medium', label: 'Sedang' },
  { value: 'high', label: 'Tinggi, usaha terganggu' },
];
var OATH = 'Saya menyatakan laporan ini benar dan tidak berisi data pribadi orang lain.';

// ==================== Pintu masuk ====================

function doGet() {
  return out({ ok: true, data: { message: 'Perantara Tiket Bantuan PeKa aktif.' } });
}

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    return out({ ok: true, data: handle(req) });
  } catch (err) {
    if (err && err.isApi) return out({ ok: false, error: err.code, message: err.message, field: err.field });
    return out({ ok: false, error: 'server', message: 'Layanan bantuan sedang bermasalah. Coba lagi nanti.' });
  }
}

/** Dipisah dari doPost supaya bisa dites di luar Google. */
function handle(req) {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('GITHUB_TOKEN') || !props.getProperty('GITHUB_REPO')) {
    throw apiError('not_configured', 'Layanan bantuan belum selesai diatur oleh pengurus.');
  }
  var install = authenticate(req.install || {});
  rateLimit('calls_' + install.id, CALLS_PER_MINUTE, 60);

  switch (req.action) {
    case 'options':
      return { incident: isIncident(), categories: CATEGORIES, priorities: PRIORITIES, oath: OATH };
    case 'list':
      return listTickets(install);
    case 'create':
      return createTicket(install, req.ticket || {}, req.app || {});
    case 'get':
      return getTicket(install, Number(req.id));
    case 'reply':
      return replyTicket(install, Number(req.id), clip(req.message, LIMITS.reply).trim());
    case 'rate':
      return rateTicket(install, Number(req.id), Number(req.rating), clip(req.feedback, LIMITS.feedback).trim());
    default:
      throw apiError('bad_request', 'Permintaan tidak dikenal.');
  }
}

// ==================== Identitas pemasangan ====================

/**
 * Pemasangan baru: hash kunci rahasianya disimpan (percaya pada pemakaian pertama).
 * Berikutnya kunci wajib cocok, sehingga tiket orang lain tidak bisa dibuka.
 */
function authenticate(inst) {
  var id = clip(inst.id, 64);
  var secret = String(inst.secret || '');
  if (!/^[0-9a-f-]{20,64}$/i.test(id) || !/^[0-9a-f]{64}$/i.test(secret)) {
    throw apiError('unauthorized', 'Identitas aplikasi tidak lengkap.');
  }
  var props = PropertiesService.getScriptProperties();
  var key = 'inst_' + id;
  var hash = sha256(secret);
  var stored = props.getProperty(key);
  if (!stored) {
    props.setProperty(key, hash);
  } else if (stored !== hash) {
    throw apiError('unauthorized', 'Kunci aplikasi tidak cocok.');
  }
  return { id: id };
}

function ticketNumbers(installId) {
  var raw = PropertiesService.getScriptProperties().getProperty('tickets_' + installId);
  return raw ? JSON.parse(raw) : [];
}

function assertOwner(install, number) {
  if (!number || ticketNumbers(install.id).indexOf(number) < 0) {
    throw apiError('not_found', 'Tiket tidak ditemukan.');
  }
}

// ==================== Tiket ====================

function createTicket(install, t, app) {
  if (isIncident()) throw apiError('incident', 'Sedang ada gangguan besar, tiket baru ditutup sementara.');
  var cat = find(CATEGORIES, 'value', t.category);
  var prio = find(PRIORITIES, 'value', t.priority) || PRIORITIES[1];
  var title = clip(t.title, LIMITS.title).trim();
  var desc = clip(t.description, LIMITS.desc).trim();
  if (!cat) throw apiError('validation', 'Pilih kategori masalah.', 'category');
  if (!title) throw apiError('validation', 'Judul wajib diisi.', 'title');
  if (desc.length < LIMITS.descMin) throw apiError('validation', 'Penjelasan paling sedikit 10 karakter.', 'description');
  if (t.oath !== true) throw apiError('validation', 'Centang pernyataan dulu.', 'oath');
  rateLimit('new_' + install.id, RATE_PER_HOUR, 3600);

  var item = cat.items.filter(function (x) { return x.id === Number(t.item_id); })[0];
  var meta = {
    title: title,
    description: desc,
    category: cat.value,
    category_label: cat.label,
    priority: prio.value,
    priority_label: prio.label,
    item_name: item ? item.name : '',
  };
  var d = t.diagnostics || {};
  var lines = [
    marker('meta', meta),
    '## Keterangan pelapor',
    quote(desc),
    '',
    '## Info tiket',
    '- Kategori: ' + cat.label + (item ? ' (' + item.name + ')' : ''),
    '- Prioritas: ' + prio.label,
    '- Kontak: ' + (clip(t.contact, LIMITS.contact).trim() || '-'),
    '- Pemasangan: `' + install.id.slice(0, 8) + '`',
    '',
    '## Info teknis',
    '- Versi aplikasi: ' + clip(d.app_version || app.version, 20) + ' (build ' + clip(d.build || app.build, 20) + ')',
    '- Perangkat: ' + clip(d.device || app.device, 100) + ', ' + clip(d.os || app.os, 40),
    '- Layar: ' + clip(d.screen, 60),
    '- Pembaca layar aktif: ' + (d.screen_reader ? 'ya' : 'tidak'),
  ];
  var errors = Array.isArray(d.errors) ? d.errors.slice(0, 5) : [];
  if (errors.length) {
    lines.push('', '## Error yang tercatat otomatis');
    errors.forEach(function (er, i) {
      lines.push('', '### ' + (i + 1) + '. ' + clip(er.message, 200).replace(/[\r\n]+/g, ' '));
      lines.push('Waktu: ' + clip(er.at, 40) + ', fatal: ' + (er.fatal ? 'ya' : 'tidak') + ', layar: ' + clip(er.screen, 60));
      if (er.stack) lines.push('```', clip(er.stack, 1500).replace(/```/g, "'''"), '```');
    });
  }
  var labels = ['laporan-pengguna'];
  if (cat.value === 'aplikasi_macet' || errors.some(function (er) { return er.fatal; })) labels.push('crash');

  var issue = github('post', '/issues', {
    title: '[' + cat.label + '] ' + title,
    body: lines.join('\n'),
    labels: labels,
  });

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var nums = ticketNumbers(install.id);
    nums.push(issue.number);
    PropertiesService.getScriptProperties().setProperty('tickets_' + install.id, JSON.stringify(nums.slice(-200)));
  } finally {
    lock.releaseLock();
  }
  return { id: issue.number, message: 'Tiket #' + issue.number + ' terkirim. Tim akan membalas di sini.' };
}

function listTickets(install) {
  var nums = ticketNumbers(install.id);
  if (!nums.length) return { incident: isIncident(), items: [] };
  // Tanpa saringan label: label bisa saja gagal terpasang, nomor Issue tetap jadi pegangan.
  var recent = github('get', '/issues?state=all&sort=updated&direction=desc&per_page=100');
  var byNumber = {};
  recent.forEach(function (is) { byNumber[is.number] = is; });
  var items = nums
    .slice()
    .reverse()
    .slice(0, 50)
    .map(function (n) { return byNumber[n] || safeGet('/issues/' + n); })
    .filter(Boolean)
    .map(summary);
  return { incident: isIncident(), items: items };
}

function getTicket(install, number) {
  assertOwner(install, number);
  var issue = github('get', '/issues/' + number);
  var comments = github('get', '/issues/' + number + '/comments?per_page=100');
  PropertiesService.getScriptProperties().setProperty('seen_' + number, String(issue.comments));

  var staffName = PropertiesService.getScriptProperties().getProperty('STAFF_NAME') || 'Tim PeKa';
  var replies = [];
  var rating = null;
  var ratingFeedback = '';
  comments.forEach(function (c) {
    var rate = readMarker(c.body, 'nilai');
    if (rate) {
      rating = rate.rating;
      ratingFeedback = rate.feedback || '';
      return;
    }
    var mine = readMarker(c.body, 'pelapor');
    replies.push({
      id: c.id,
      author: mine ? 'Anda' : staffName,
      is_staff: !mine,
      message: mine ? mine.message : stripMarkers(c.body),
      created_at: c.created_at,
    });
  });
  var meta = readMarker(issue.body, 'meta') || {};
  var s = summary(issue);
  s.description = meta.description || stripMarkers(issue.body || '');
  s.item_name = meta.item_name || '';
  s.rating = rating;
  s.rating_feedback = ratingFeedback;
  s.can_reply = issue.state === 'open';
  s.can_rate = issue.state === 'closed';
  s.replies = replies;
  s.has_new_reply = false;
  return s;
}

function replyTicket(install, number, message) {
  assertOwner(install, number);
  if (!message) throw apiError('validation', 'Balasan masih kosong.', 'message');
  var issue = github('get', '/issues/' + number);
  if (issue.state !== 'open') throw apiError('closed', 'Tiket sudah ditutup. Buat tiket baru bila masalahnya muncul lagi.');
  github('post', '/issues/' + number + '/comments', {
    body: marker('pelapor', { message: message }) + '\n**Balasan pelapor:**\n\n' + quote(message),
  });
  return { message: 'Balasan terkirim.' };
}

function rateTicket(install, number, rating, feedback) {
  assertOwner(install, number);
  if (!(rating >= 1 && rating <= 5)) throw apiError('validation', 'Pilih nilai 1 sampai 5.', 'rating');
  github('post', '/issues/' + number + '/comments', {
    body: marker('nilai', { rating: Math.round(rating), feedback: feedback }) +
      '\n**Penilaian pelapor: ' + Math.round(rating) + ' dari 5**' + (feedback ? '\n\n' + quote(feedback) : ''),
  });
  return { message: 'Terima kasih atas penilaiannya.' };
}

function summary(issue) {
  var meta = readMarker(issue.body, 'meta') || {};
  var seen = Number(PropertiesService.getScriptProperties().getProperty('seen_' + issue.number) || 0);
  var open = issue.state === 'open';
  return {
    id: issue.number,
    title: meta.title || issue.title,
    category: meta.category || 'lainnya',
    category_label: meta.category_label || 'Lainnya',
    priority: meta.priority || 'medium',
    priority_label: meta.priority_label || 'Sedang',
    status: open ? 'open' : 'closed',
    status_label: open ? 'Terbuka' : 'Selesai',
    has_new_reply: issue.comments > seen,
    created_at: issue.created_at,
    updated_at: issue.updated_at,
  };
}

// ==================== GitHub ====================

function github(method, path, body) {
  var props = PropertiesService.getScriptProperties();
  var res = UrlFetchApp.fetch('https://api.github.com/repos/' + props.getProperty('GITHUB_REPO') + path, {
    method: method,
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + props.getProperty('GITHUB_TOKEN'),
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    payload: body ? JSON.stringify(body) : undefined,
    muteHttpExceptions: true,
  });
  var code = res.getResponseCode();
  if (code === 404) throw apiError('not_found', 'Tiket tidak ditemukan.');
  if (code < 200 || code >= 300) throw apiError('upstream', 'Layanan bantuan sedang bermasalah (GitHub ' + code + '). Coba lagi nanti.');
  return JSON.parse(res.getContentText() || 'null');
}

function safeGet(path) {
  try {
    return github('get', path);
  } catch (e) {
    return null;
  }
}

// ==================== Penanda tersembunyi di Issue ====================

/** Data tersembunyi di komentar HTML, tidak terlihat saat Issue dibaca di GitHub. */
function marker(name, data) {
  var json = JSON.stringify(data).replace(/--/g, '\\u002d\\u002d').replace(/>/g, '\\u003e');
  return '<!-- peka:' + name + ' ' + json + ' -->';
}

function readMarker(text, name) {
  var m = String(text || '').match(new RegExp('<!-- peka:' + name + ' (\\{[\\s\\S]*?\\}) -->'));
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch (e) {
    return null;
  }
}

function stripMarkers(text) {
  return String(text || '').replace(/<!-- peka:[\s\S]*? -->\n?/g, '').trim();
}

// ==================== Utilitas ====================

function apiError(code, message, field) {
  return { isApi: true, code: code, message: message, field: field };
}

function rateLimit(key, max, seconds) {
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get(key) || 0);
  if (n >= max) throw apiError('rate_limited', 'Terlalu banyak permintaan. Coba lagi beberapa saat lagi.');
  cache.put(key, String(n + 1), seconds);
}

function isIncident() {
  return PropertiesService.getScriptProperties().getProperty('INCIDENT') === 'true';
}

function sha256(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); })
    .join('');
}

function find(list, key, value) {
  return list.filter(function (x) { return x[key] === value; })[0];
}

function clip(v, max) {
  return String(v === undefined || v === null ? '' : v).slice(0, max);
}

/** Teks pelapor dikutip dan mention dinetralkan. */
function quote(text) {
  return String(text)
    .replace(/@/g, '@​')
    .split('\n')
    .map(function (l) { return '> ' + l; })
    .join('\n');
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
