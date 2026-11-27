'use strict';
const KEY = 'ghaith-v1';
const COLORS = [['#00f58c','#00a152'],['#ffab00','#ff3d00'],['#d500f9','#6200ea'],['#ff4fa3','#f50057'],['#00d4ff','#2962ff'],['#ffe100','#ff8f00']]
  .map(([a,b]) => `linear-gradient(145deg,${a},${b})`);
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const thumb = id => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

const defaults = () => ({
  pinHash: null, salt: uid(), limit: 30,
  cats: [
    {id:'quran', name:'القرآن', icon:'📖'},
    {id:'nasheed', name:'الأناشيد', icon:'🎵'},
    {id:'letters', name:'حروف وأرقام', icon:'🔤'},
    {id:'animals', name:'الحيوانات', icon:'🦁'}
  ],
  videos: [], usage: {}, log: [], fails: 0, lockUntil: 0
});

let db = defaults();
try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) db = Object.assign(db, s); } catch (e) {}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { toast('تعذر الحفظ. تأكد أنك لا تستعمل التصفح المتخفي.'); }
}

const thumbOf = v => v.local ? esc(v.thumb || 'icon-192.png') : thumb(v.id);

/* ---------- ملفات الفيديو المحفوظة على الجهاز (IndexedDB) ---------- */
function files(mode, action) {
  return new Promise((ok, fail) => {
    const open = indexedDB.open('ghaith-files', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const idb = open.result, tx = idb.transaction('files', mode), req = action(tx.objectStore('files'));
      tx.oncomplete = () => { idb.close(); ok(req.result); };
      tx.onerror = tx.onabort = () => { idb.close(); fail(tx.error); };
    };
  });
}
/* صورة مصغرة من الفيديو، وترفض الملفات التي لا يستطيع المتصفح تشغيلها */
function snapshot(file) {
  return new Promise((ok, fail) => {
    const el = document.createElement('video'), url = URL.createObjectURL(file);
    const end = (fn, val) => { clearTimeout(t); el.removeAttribute('src'); el.load(); URL.revokeObjectURL(url); fn(val); };
    const t = setTimeout(() => end(fail), 15000);
    el.muted = true; el.playsInline = true; el.preload = 'auto';
    el.onerror = () => end(fail);
    el.onloadeddata = () => {
      if (!el.videoWidth) return end(fail);
      el.onseeked = () => {
        const c = document.createElement('canvas'); c.width = 320; c.height = 180;
        c.getContext('2d').drawImage(el, 0, 0, 320, 180);
        end(ok, c.toDataURL('image/jpeg', .7));
      };
      el.currentTime = Math.min(3, (el.duration || 1) / 2) || 0.1;
    };
    el.src = url;
  });
}
async function addFiles(list, cat) {
  let done = 0;
  for (const file of list) {
    toast(`جارٍ حفظ: ${file.name}`);
    let img;
    try { img = await snapshot(file); } catch (e) { toast(`صيغة غير مدعومة: ${file.name}`); continue; }
    const id = 'file-' + uid();
    try { await files('readwrite', s => s.put(file, id)); }
    catch (e) { toast('تعذر الحفظ. ربما مساحة الجهاز غير كافية.'); break; }
    db.videos.push({id, cat, local:true, thumb:img, title:file.name.replace(/\.[^.]+$/, '')});
    save(); done++;
  }
  if (view.name === 'parent') render();
  if (done) toast(`تم حفظ ${done} فيديو. يعمل بدون إنترنت ✅`);
}

/* ---------- الوقت ---------- */
function today(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function usage() { return db.usage[today()] || (db.usage[today()] = {sec:0, extra:0}); }
function remaining() { const u = usage(); return Math.max(0, db.limit*60 + u.extra - u.sec); }

/* ---------- أدوات الواجهة ---------- */
let view = {name:'home'}, toastTimer;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 3500);
}
function go(name, extra = {}) { view = {name, ...extra}; render(); scrollTo(0, 0); }
function closeModal() { $('#modal').hidden = true; $('#modal').innerHTML = ''; }

function render() {
  document.body.className = !db.pinHash ? '' : view.name === 'parent' ? 'parent' : remaining() <= 0 ? 'night' : '';
  if (!db.pinHash) return setup();
  if (view.name === 'parent') return parent();
  if (remaining() <= 0) return sleep();
  if (view.name === 'cat') return category(view.id);
  home();
}

function header(title, back) {
  return `<header>
    ${back ? '<button class="round" id="back" aria-label="رجوع">🏠</button>' : ''}
    <h1>${title}</h1>
    <span class="deco-star">⭐</span>
  </header>
  <div class="timebar" aria-label="الوقت المتبقي"><i id="time"></i></div>`;
}
const LOCK = '<div class="doors"><button class="lock" id="lock" aria-label="للوالدين">🔒</button></div>';
function paintTime() {
  const el = $('#time'); if (!el) return;
  el.style.width = Math.min(100, remaining() / (db.limit*60 + usage().extra) * 100) + '%';
}
/* قفل الوالدين: ضغطة مطولة ثم الرمز */
function hold(b, action) {
  if (!b) return;
  let t;
  const stop = () => { clearTimeout(t); b.classList.remove('holding'); };
  b.onpointerdown = () => { b.classList.add('holding'); t = setTimeout(() => { stop(); action(); }, 1500); };
  b.onpointerup = b.onpointerleave = b.onpointercancel = stop;
  b.oncontextmenu = e => e.preventDefault();
}
/* زر 🚪 في كل الصفحات: ضغطة مطولة ثم البصمة (يظهر في نسخة APK فقط) */
function exitWithFinger() {
  if (current && yt && yt.pauseVideo) yt.pauseVideo();
  save(); location.href = 'bio-exit';
}
function exitButton(id, parentEl) {
  const b = document.createElement('button');
  b.id = id; b.textContent = '🚪'; b.setAttribute('aria-label', 'خروج الوالدين بالبصمة');
  parentEl.append(b); hold(b, exitWithFinger);
}
exitButton('bye', document.body);
exitButton('pBye', $('#bar'));

function bindLock() {
  hold($('#lock'), () => askPin(() => go('parent', {tab:'videos'})));
}

function home() {
  $('#screen').innerHTML = header('عالم غيث 🌟') + `<div class="grid">${db.cats.map((c, i) =>
    `<button class="cat" data-id="${esc(c.id)}" style="background:${COLORS[i % COLORS.length]}"><span>${esc(c.icon)}</span>${esc(c.name)}</button>`).join('')}</div>` + LOCK;
  $('#screen').querySelectorAll('.cat').forEach(b => b.onclick = () => go('cat', {id:b.dataset.id}));
  bindLock(); paintTime();
}
function category(id) {
  const c = db.cats.find(x => x.id === id); if (!c) return go('home');
  const list = db.videos.filter(v => v.cat === id && (v.local || navigator.onLine));
  $('#screen').innerHTML = header(`${esc(c.icon)} ${esc(c.name)}`, true) + (list.length
    ? `<div class="grid videos">${list.map(v => `<button class="video" data-id="${v.id}"><img src="${thumbOf(v)}" alt=""><b>${esc(v.title)}</b></button>`).join('')}</div>`
    : `<div class="center"><div class="emoji">🎈</div><h2>لا توجد فيديوهات هنا بعد</h2></div>`) + LOCK;
  $('#back').onclick = () => go('home');
  $('#screen').querySelectorAll('.video').forEach(b => b.onclick = () => play(b.dataset.id));
  bindLock(); paintTime();
}
function sleep() {
  $('#screen').innerHTML = `<div class="center"><div class="emoji">🌙</div><h1>انتهى وقت المشاهدة يا غيث</h1><h2>هيا نلعب ونرتاح 🧸</h2></div>` + LOCK;
  bindLock();
}

/* ---------- الرمز السري ---------- */
async function hash(pin) {
  const data = new TextEncoder().encode(db.salt + pin);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2,'0')).join('');
}
function keypad(title, onDone, cancel) {
  let pin = '';
  const m = $('#modal'); m.hidden = false;
  m.innerHTML = `<div class="box"><h2>${title}</h2><div class="dots"></div><div class="pad">
    ${[1,2,3,4,5,6,7,8,9].map(n => `<button data-n="${n}">${n}</button>`).join('')}
    <button data-n="del">⌫</button><button data-n="0">0</button>${cancel ? '<button data-n="x">✖</button>' : '<span></span>'}</div></div>`;
  m.querySelectorAll('[data-n]').forEach(b => b.onclick = () => {
    const n = b.dataset.n;
    if (n === 'x') return closeModal();
    if (n === 'del') pin = pin.slice(0, -1); else if (pin.length < 4) pin += n;
    m.querySelector('.dots').textContent = '●'.repeat(pin.length);
    if (pin.length === 4) { const p = pin; pin = ''; setTimeout(() => onDone(p), 150); }
  });
}
function askPin(ok) {
  const wait = Math.ceil((db.lockUntil - Date.now()) / 1000);
  if (wait > 0) return toast(`محاولات كثيرة. انتظر ${wait} ثانية.`);
  keypad('رمز الوالدين', async p => {
    if (await hash(p) === db.pinHash) { db.fails = 0; save(); closeModal(); return ok(); }
    db.fails++;
    if (db.fails >= 5) { db.fails = 0; db.lockUntil = Date.now() + 60000; closeModal(); toast('محاولات كثيرة. انتظر دقيقة.'); }
    else { toast('الرمز غير صحيح'); askPin(ok); }
    save();
  }, true);
}
function choosePin(done, cancel) {
  keypad('اختر رمزاً من 4 أرقام', first => keypad('أعد كتابة الرمز', async second => {
    if (first !== second) { toast('الرمزان غير متطابقين'); return choosePin(done, cancel); }
    db.pinHash = await hash(first); save(); closeModal(); done();
  }, cancel), cancel);
}
function setup() {
  $('#screen').innerHTML = `<div class="center"><div class="emoji">👨‍👦</div><h1>أهلاً بك في عالم غيث</h1>
    <p>ابدأ بإنشاء رمز سري للوالدين. لا تُظهره لغيث.</p><button class="primary" id="start">إنشاء الرمز</button></div>`;
  $('#start').onclick = () => choosePin(() => { go('parent', {tab:'videos'}); toast('تم. أضف الآن أول فيديو.'); }, true);
}

/* ---------- فيديوهات تعليمية مقترحة: لا تظهر لغيث إلا بعد معاينة الوالد وموافقته ---------- */
const SUGGESTED = [
  ['quran','OEq2zBCqVtI','سورة الفاتحة'],
  ['quran','U9nrk2yjQ_Q','سورة الناس'],
  ['quran','9K7mzFmqZnc','سورة الفلق'],
  ['quran','QDjPYSelVZA','سورة الإخلاص'],
  ['quran','egZOjxkXuec','سورة المسد'],
  ['quran','W9WPc5EDfEk','سورة النصر'],
  ['quran','CVztw073iCs','سورة الكوثر'],
  ['quran','M9Nb1CJFaFI','سورة قريش'],
  ['quran','SjB0ui8dw24','سورة العصر'],
  ['quran','ZqpSSEtrKw4','جزء عم كاملاً (طويل)'],
  ['nasheed','yoSTo_-d56o','نشيد غسل اليدين'],
  ['nasheed','qPwYFIPDEY4','أغنية غسل اليدين للأطفال'],
  ['nasheed','pg_ptJbHRJY','أغنية غسل اليدين'],
  ['nasheed','Hs5hmmVjm3A','هيا نغسل الأسنان'],
  ['nasheed','aJMEHQ9O0IA','تنظيف الأسنان خطوة بخطوة'],
  ['nasheed','RYs7C9PB1YQ','أغنية تنظيف الأسنان'],
  ['nasheed','mPOylfh-IHs','غسيل الأسنان للأطفال'],
  ['nasheed','7A-_ApFdLtI','أغنية آداب الطعام'],
  ['nasheed','kJsUJic6-ls','تعليم آداب الطعام'],
  ['nasheed','9LK9pX-QnbM','الله أكبر، بسم الله'],
  ['letters','z2nC43zH--U','أنشودة الحروف العربية'],
  ['letters','4fNhVVeB_sI','ألف أرنب يجري يلعب'],
  ['letters','e_3aI5ywTxc','أنشودة حروف الهجاء'],
  ['letters','ZB3cjFcc5yQ','الحروف من الألف إلى الياء'],
  ['letters','9MRYEYM571k','الحروف بالصوت والصورة'],
  ['letters','0G7zDymCMA8','أغنية الحروف للأطفال'],
  ['letters','Plaqbn2gq1Q','تعلم الحروف العربية'],
  ['letters','WRy2kp5K5NA','الألوان والعد من 1 إلى 10'],
  ['letters','QXWeRmDbmZE','الألوان مع الأرقام الملونة'],
  ['letters','bPFuIOTh4OU','تعليم الألوان والأرقام'],
  ['animals','eLE_E7Oy8D8','أسماء وأصوات الحيوانات'],
  ['animals','F_SP2uAsCaY','الحيوانات وأصواتها بالعربية'],
  ['animals','mWNIzc2vLTc','أسماء الحيوانات للصغار'],
  ['animals','w3zg4jux2zY','تعلم أسماء الحيوانات وأصواتها'],
  ['animals','fm38zKJRK7s','الحيوانات الأليفة'],
  ['animals','LhZORhVSdYc','تعليم أصوات الحيوانات'],
  ['animals','HtrTSWGkEgA','حيوانات الغابة وأصواتها'],
  ['animals','ZvfMMAljD3Q','حيوانات المزرعة'],
  ['animals','s6PhAvXhIJE','المزرعة: أسماء وأصوات'],
  ['animals','uDWJ73jKeVg','حيوانات البحر']
];

/* ---------- لوحة الوالدين ---------- */
function videoId(text) {
  text = text.trim();
  if (/^[\w-]{11}$/.test(text)) return text;
  const found = text.match(/https?:\/\/\S+/);
  try {
    const u = new URL(found ? found[0] : 'https://' + text);
    const host = u.hostname.replace(/^(www|m|music)\./, '');
    let id = null;
    if (host === 'youtu.be') id = u.pathname.split('/')[1];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      id = u.searchParams.get('v') || (u.pathname.match(/^\/(shorts|embed|live)\/([\w-]+)/) || [])[2];
    }
    return /^[\w-]{11}$/.test(id || '') ? id : null;
  } catch (e) { return null; }
}
function frameSrc(id, params) {
  const q = new URLSearchParams({rel:0, playsinline:1, ...params});
  if (location.protocol.startsWith('http')) q.set('origin', location.origin);
  return `https://www.youtube-nocookie.com/embed/${id}?${q}`;
}
function makeFrame(src) {
  const f = document.createElement('iframe');
  /* بدون allow-popups و allow-top-navigation: لا يمكن الخروج من التطبيق من داخل المشغل */
  f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
  f.allow = 'autoplay; encrypted-media';
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.src = src; return f;
}

function parent() {
  const tab = view.tab || 'videos';
  const tabs = [['videos','الفيديوهات'],['sug','💡 مقترحة'],['cats','الأقسام'],['time','الوقت'],['log','السجل'],['more','إعدادات']];
  $('#screen').innerHTML = `<header><h1>لوحة الوالدين</h1><button class="primary" id="exit">رجوع</button></header>
    <button class="danger" id="quit" style="display:none;width:100%;margin-bottom:14px">🚪 الخروج من التطبيق</button>
    <nav class="tabs">${tabs.map(([k,n]) => `<button data-tab="${k}" class="${k===tab?'on':''}">${n}</button>`).join('')}</nav><div id="body"></div>`;
  $('#exit').onclick = () => go('home');
  $('#quit').onclick = () => { save(); location.href = 'exit-app'; };  /* يعمل في نسخة APK فقط */
  $('#screen').querySelectorAll('[data-tab]').forEach(b => b.onclick = () => go('parent', {tab:b.dataset.tab}));
  ({videos:tabVideos, sug:tabSuggested, cats:tabCats, time:tabTime, log:tabLog, more:tabMore})[tab]($('#body'));
}
const options = sel => db.cats.map(c => `<option value="${esc(c.id)}" ${c.id===sel?'selected':''}>${esc(c.icon)} ${esc(c.name)}</option>`).join('');

function tabVideos(el) {
  el.innerHTML = `<div class="panel"><h2>إضافة فيديو</h2>
    <input id="url" dir="ltr" placeholder="ألصق رابط يوتيوب هنا" inputmode="url">
    <button id="check">معاينة</button><div id="pv" class="pv"></div></div>
    <div class="panel"><h2>📥 فيديو بدون إنترنت</h2>
    <small>اختر ملفات فيديو (MP4) محفوظة على هذا الجهاز ويحق لك استعمالها، مثل تصوير العائلة.</small>
    <select id="fcat" aria-label="القسم">${options()}</select><input type="file" id="files" accept="video/*" multiple></div>
    <div class="panel"><h2>الفيديوهات المعتمدة (${db.videos.length})</h2>${db.videos.map(v => `<div class="row">
      <img src="${thumbOf(v)}" alt=""><div class="grow"><small>${v.local ? '📥 بدون إنترنت' : '🌐 يوتيوب'}</small><input data-title="${v.id}" value="${esc(v.title)}" aria-label="اسم الفيديو"><select data-move="${v.id}">${options(v.cat)}</select></div>
      <button class="danger" data-del="${v.id}" aria-label="حذف">🗑️</button></div>`).join('') || '<small>لم تضف أي فيديو بعد.</small>'}</div>`;
  $('#check').onclick = () => {
    const id = videoId($('#url').value);
    if (!id) return toast('الرابط غير صحيح. انسخه من زر "مشاركة" في يوتيوب.');
    if (db.videos.some(v => v.id === id)) return toast('هذا الفيديو مضاف من قبل');
    if (!db.cats.length) return toast('أنشئ قسماً أولاً');
    showPreview($('#pv'), id);
  };
  $('#files').onchange = e => {
    if (!db.cats.length) return toast('أنشئ قسماً أولاً');
    const list = [...e.target.files], cat = $('#fcat').value; e.target.value = '';
    addFiles(list, cat);
  };
  el.querySelectorAll('[data-title]').forEach(i => i.onchange = () => {
    const v = db.videos.find(x => x.id === i.dataset.title);
    v.title = i.value.trim() || 'فيديو'; i.value = v.title; save(); toast('تم تعديل الاسم');
  });
  el.querySelectorAll('[data-move]').forEach(s => s.onchange = () => {
    db.videos.find(v => v.id === s.dataset.move).cat = s.value; save(); toast('تم النقل');
  });
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    if (!confirm('حذف هذا الفيديو؟')) return;
    files('readwrite', s => s.delete(b.dataset.del)).catch(() => {});
    db.videos = db.videos.filter(v => v.id !== b.dataset.del); save(); render();
  });
}
function showPreview(box, id, name = '', cat) {
  document.querySelectorAll('.pv').forEach(p => p.innerHTML = '');
  box.innerHTML = `<div class="panel" style="padding:0"><div id="pvf"></div>
    <small>شغّل الفيديو وتأكد أنه يعمل هنا وأن محتواه مناسب.</small>
    <input id="title" placeholder="اسم الفيديو" value="${esc(name)}"><select id="cat">${options(cat)}</select>
    <button class="primary" id="add">✅ أوافق، أضفه لغيث</button></div>`;
  const f = makeFrame(frameSrc(id, {})); f.className = 'preview'; $('#pvf').append(f);
  const title = $('#title');
  if (!name) fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id))
    .then(r => r.json()).then(d => { if (!title.value) title.value = d.title; }).catch(() => {});
  $('#add').onclick = () => {
    if (db.videos.some(v => v.id === id)) return;
    db.videos.push({id, title: title.value.trim() || 'فيديو', cat: $('#cat').value});
    save(); const y = scrollY; render(); scrollTo(0, y); toast('تمت الإضافة');
  };
}
function tabSuggested(el) {
  const list = SUGGESTED.filter(([, id]) => !db.videos.some(v => v.id === id));
  el.innerHTML = `<div class="panel"><small>روابط من بحث في يوتيوب، ولم تتم مشاهدتها للتأكد من محتواها. شاهد كل فيديو قبل الموافقة عليه.</small></div>` +
    (list.map(([cat, id, name], i) => `${!i || list[i-1][0] !== cat ? `<h2>${esc((db.cats.find(c => c.id === cat) || {}).name || 'أخرى')} (${list.filter(x => x[0] === cat).length})</h2>` : ''}<div class="panel"><div class="row"><img src="${thumb(id)}" alt="">
      <div class="grow">${esc(name)}</div>
      <button data-sug="${id}">معاينة</button></div><div class="pv"></div></div>`).join('') || '<div class="panel">أضفت كل الاقتراحات 👏</div>');
  el.querySelectorAll('[data-sug]').forEach(b => b.onclick = () => {
    const [cat, id, name] = SUGGESTED.find(x => x[1] === b.dataset.sug);
    if (!db.cats.length) return toast('أنشئ قسماً أولاً');
    showPreview(b.closest('.panel').querySelector('.pv'), id, name, cat);
  });
}
function tabCats(el) {
  el.innerHTML = `<div class="panel"><h2>الأقسام</h2><small>الرمز التعبيري هو صورة القسم التي يتعرف عليها غيث.</small>
    ${db.cats.map(c => `<div class="row" data-id="${esc(c.id)}"><input class="icon" value="${esc(c.icon)}" aria-label="الرمز">
      <input class="grow" value="${esc(c.name)}" aria-label="الاسم"><button class="danger" aria-label="حذف">🗑️</button></div>`).join('')}
    <button id="newCat">➕ قسم جديد</button></div>`;
  el.querySelectorAll('.row').forEach(r => {
    const c = db.cats.find(x => x.id === r.dataset.id), [icon, name] = r.querySelectorAll('input');
    icon.onchange = () => { c.icon = icon.value.trim() || '⭐'; save(); };
    name.onchange = () => { c.name = name.value.trim() || 'قسم'; save(); };
    r.querySelector('button').onclick = () => {
      if (db.videos.some(v => v.cat === c.id)) return toast('انقل أو احذف فيديوهات هذا القسم أولاً');
      if (!confirm('حذف القسم؟')) return;
      db.cats = db.cats.filter(x => x !== c); save(); render();
    };
  });
  $('#newCat').onclick = () => { db.cats.push({id:uid(), name:'قسم جديد', icon:'⭐'}); save(); render(); };
}
const mins = s => s < 60 ? `${s} ثانية` : `${Math.round(s/60)} دقيقة`;
function tabTime(el) {
  el.innerHTML = `<div class="panel"><h2>الحد اليومي</h2>
    <select id="limit">${[10,15,20,30,45,60,90].map(n => `<option value="${n}" ${n===db.limit?'selected':''}>${n} دقيقة</option>`).join('')}</select>
    <small>توصي منظمة الصحة العالمية بألا يتجاوز وقت الشاشة ساعة واحدة يومياً لعمر 3 سنوات، والأقل أفضل.</small></div>
    <div class="panel"><h2>اليوم</h2><div>شاهد: ${mins(usage().sec)} — المتبقي: ${mins(remaining())}</div>
    <button id="more">➕ 10 دقائق لهذا اليوم</button><button class="danger" id="end">إنهاء وقت اليوم الآن</button></div>`;
  $('#limit').onchange = e => { db.limit = +e.target.value; save(); render(); };
  $('#more').onclick = () => { const u = usage(); u.extra = Math.max(u.extra, u.sec - db.limit*60) + 600; save(); render(); };
  $('#end').onclick = () => { const u = usage(); u.sec = db.limit*60 + u.extra; save(); render(); };
}
function tabLog(el) {
  const days = Object.keys(db.usage).sort().reverse().filter(d => db.usage[d].sec > 0);
  el.innerHTML = days.map(d => `<div class="panel"><h2><bdi>${d}</bdi> — ${mins(db.usage[d].sec)}</h2>
    ${db.log.filter(l => today(new Date(l.at)) === d).reverse().map(l => `<div class="row"><div class="grow">${esc(l.title)}
    <br><small>${new Date(l.at).toLocaleTimeString('ar-DZ',{hour:'2-digit',minute:'2-digit'})} · ${mins(l.sec)}</small></div></div>`).join('')}</div>`).join('')
    || '<div class="panel">لا توجد مشاهدات بعد.</div>';
  if (days.length) {
    el.insertAdjacentHTML('beforeend', '<button class="danger" id="clear">مسح السجل</button>');
    $('#clear').onclick = () => {
      if (!confirm('مسح السجل؟ لن يتغير وقت اليوم.')) return;
      const t = usage(); db.usage = {[today()]: t}; db.log = []; save(); render();
    };
  }
}
function tabMore(el) {
  el.innerHTML = `<div class="panel"><h2>الرمز السري</h2><button id="pin">تغيير الرمز</button></div>
    <div class="panel"><h2>النسخ الاحتياطي</h2><small>يحفظ الأقسام وروابط يوتيوب في ملف. لا يشمل ملفات الفيديو المحفوظة على الجهاز.</small>
    <button id="exp">⬇️ حفظ نسخة</button><label>⬆️ استرجاع نسخة<input type="file" id="imp" accept=".json,application/json"></label></div>
    <div class="panel"><h2>مهم قبل تسليم الهاتف لغيث</h2><div>لا يستطيع أي موقع منع زر الشاشة الرئيسية. لذلك:<br>1. في إعدادات أندرويد ابحث عن «تثبيت» وفعّل «تثبيت التطبيق»، مع طلب رمز القفل عند الإلغاء.<br>2. افتح «عالم غيث»، ثم التطبيقات الأخيرة، واضغط أيقونته واختر «تثبيت».</div></div>`;
  $('#pin').onclick = () => choosePin(() => toast('تم تغيير الرمز'), true);
  $('#exp').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({cats:db.cats, videos:db.videos.filter(v => !v.local)}, null, 1)], {type:'application/json'}));
    a.download = 'ghaith-backup.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#imp').onchange = async e => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      const cats = d.cats.map(c => ({id:String(c.id), name:String(c.name), icon:String(c.icon)}));
      const videos = d.videos.filter(v => /^[\w-]{11}$/.test(v.id)).map(v => ({id:v.id, title:String(v.title), cat:String(v.cat)}));
      if (!confirm(`سيتم استبدال القائمة الحالية بـ ${videos.length} فيديو. متابعة؟`)) return;
      const local = db.videos.filter(v => v.local);
      for (const c of db.cats) if (local.some(v => v.cat === c.id) && !cats.some(x => x.id === c.id)) cats.push(c);
      db.cats = cats; db.videos = [...local, ...videos]; save(); render(); toast('تم الاسترجاع');
    } catch (err) { toast('ملف غير صالح'); }
  };
}

/* ---------- المشغل ---------- */
let yt = null, current = null, entry = null, apiPromise = null, last = 0;
function loadApi() {
  if (window.YT && YT.Player) return Promise.resolve();
  return apiPromise || (apiPromise = new Promise((ok, fail) => {
    const s = document.createElement('script');
    const t = setTimeout(() => bad(), 12000);
    const bad = () => { clearTimeout(t); s.remove(); apiPromise = null; fail(); };
    window.onYouTubeIframeAPIReady = () => { clearTimeout(t); ok(); };
    s.src = 'https://www.youtube.com/iframe_api'; s.onerror = bad; document.head.append(s);
  }));
}
let blobUrl = null;
function dropMedia() {
  const el = $('#frame video');
  if (el) { el.onplaying = el.onpause = el.onended = el.onerror = null; el.pause(); el.removeAttribute('src'); el.load(); }
  $('#frame').replaceChildren();
  if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
}
async function playFile(session) {
  const broken = () => { if (current === session) { session.state = -1; cover('<div class="emoji">🙈</div>هذا الفيديو لا يعمل، اختر غيره'); } };
  let blob;
  try { blob = await files('readonly', s => s.get(session.id)); } catch (e) {}
  if (current !== session) return;
  if (!blob) return broken();
  const el = document.createElement('video');
  el.playsInline = true; el.disablePictureInPicture = true;
  el.onplaying = () => onState(1);
  el.onpause = () => { if (!el.ended) onState(2); };
  el.onended = () => onState(0);
  el.onerror = broken;
  el.src = blobUrl = URL.createObjectURL(blob);
  $('#frame').replaceChildren(el);
  yt = {playVideo: () => el.play().catch(() => onState(2)), pauseVideo: () => el.pause(), destroy: dropMedia};
  yt.playVideo();
}
function cover(html) { const c = $('#cover'); c.hidden = !html; c.innerHTML = html || ''; }

function fullScreen() {
  const el = document.documentElement;
  if (document.fullscreenElement || !el.requestFullscreen) return Promise.resolve();
  return el.requestFullscreen({navigationUI:'hide'}).catch(() => {});
}
function landscape() {
  fullScreen().then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => {});
}

/* شريط الصور: يتنقل منه غيث بين الفيديوهات المعتمدة، ويبدأ بالقسم الذي دخله */
const rail = document.createElement('div'); rail.id = 'rail'; $('#bar').before(rail);
function drawRail(playing) {
  const first = view.name === 'cat' ? view.id : null;
  const rank = v => v.cat === first ? -1 : db.cats.findIndex(c => c.id === v.cat);
  const list = db.videos.filter(v => v.local || navigator.onLine).sort((a, b) => rank(a) - rank(b));
  const top = rail.scrollTop, left = rail.scrollLeft;
  rail.hidden = list.length < 2;
  rail.innerHTML = list.map(v => `<button data-id="${v.id}" class="${v.id === playing ? 'on' : ''}" aria-label="${esc(v.title)}"><img src="${thumbOf(v)}" alt=""></button>`).join('');
  rail.scrollTop = top; rail.scrollLeft = left;
  rail.querySelectorAll('button').forEach(b => b.onclick = () => { if (!current || current.id !== b.dataset.id) play(b.dataset.id); });
}

async function play(id) {
  if (remaining() <= 0) return render();
  const v = db.videos.find(x => x.id === id); if (!v) return;
  stopPlayer();
  const session = current = {id, title:v.title, state:-1};
  $('#player').hidden = false; $('#pToggle').textContent = '▶️';
  drawRail(id);
  cover('<div class="emoji">⏳</div>');
  landscape();
  if (v.local) return playFile(session);
  try { await loadApi(); }
  catch (e) { if (current === session) cover('<div class="emoji">📡</div>لا يوجد اتصال بالإنترنت'); return; }
  if (current !== session) return;
  const f = makeFrame(frameSrc(id, {enablejsapi:1, controls:0, disablekb:1, fs:0, autoplay:1}));
  $('#frame').replaceChildren(f);
  yt = new YT.Player(f, {events:{
    onReady: e => { if (current === session) { cover(''); e.target.playVideo(); } },
    onStateChange: e => { if (current === session) onState(e.data); },
    onError: () => { if (current === session) { session.state = -1; cover('<div class="emoji">🙈</div>هذا الفيديو لا يعمل، اختر غيره'); } }
  }});
}
function onState(s) {
  current.state = s;
  $('#pToggle').textContent = s === 1 ? '⏸️' : '▶️';
  if (s === 1) { cover(''); last = performance.now(); }
  /* نغطي المشغل عند التوقف والنهاية حتى لا تظهر اقتراحات يوتيوب */
  if (s === 2) cover('<button class="round big" id="resume">▶️</button>');
  if (s === 0) { cover('<div class="emoji">👏</div>أحسنت!'); flush(); dropMedia(); yt = null; }
  const r = $('#resume'); if (r) r.onclick = toggle;
}
function toggle() {
  if (!current) return;
  if (!yt || current.state === 0) return play(current.id);
  if (!yt.playVideo) return;
  current.state === 1 ? yt.pauseVideo() : yt.playVideo();
}
function flush() { entry = null; save(); }
function stopPlayer() {
  flush();
  if (yt && yt.destroy) { try { yt.destroy(); } catch (e) {} }
  try { screen.orientation.unlock(); } catch (e) {}
  yt = null; current = null; dropMedia(); $('#player').hidden = true;
}
function leavePlayer() { if (current) { stopPlayer(); render(); } }

$('#shield').onclick = toggle;
$('#pToggle').onclick = toggle;
$('#pAgain').onclick = () => current && play(current.id);
$('#pHome').onclick = leavePlayer;

/* يُحسب الوقت فقط أثناء تشغيل الفيديو */
setInterval(() => {
  if (!current || current.state !== 1) return;
  const now = performance.now(), d = Math.min(5, Math.round((now - last) / 1000));
  if (d < 1) return;
  last = now;
  usage().sec += d;
  if (!entry) {
    entry = {at:Date.now(), title:current.title, sec:0}; db.log.push(entry);
    const old = today(new Date(Date.now() - 30*864e5));
    db.log = db.log.filter(l => today(new Date(l.at)) >= old);
    for (const k in db.usage) if (k < old) delete db.usage[k];
  }
  entry.sec += d; save();
  if (remaining() <= 0) { stopPlayer(); go('home'); }
}, 1000);

/* زر الرجوع في أندرويد يعيد إلى الرئيسية ولا يغلق التطبيق */
let armed = false;
history.replaceState({root:1}, ''); history.pushState({guard:1}, '');
addEventListener('click', () => {
  if (!armed) { history.pushState({guard:1}, ''); armed = true; }
  /* في واجهة الطفل على الهاتف: العودة إلى ملء الشاشة مع كل لمسة */
  if (db.pinHash && view.name !== 'parent' && matchMedia('(pointer:coarse)').matches) fullScreen();
}, true);
addEventListener('popstate', () => {
  armed = false;
  closeModal();
  if (current) stopPlayer();
  go('home'); history.pushState({guard:1}, '');
});
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    if (yt && yt.pauseVideo) yt.pauseVideo();
    save();
  } else if (view.name === 'parent') {
    /* قفل تلقائي بعد دقيقتين خارج التطبيق (مهلة تكفي لنسخ رابط من يوتيوب) */
    if (Date.now() - hiddenAt > 120000) { closeModal(); go('home'); }
  } else if (!current) render();
});
function netChange() { if (db.pinHash && !current && view.name !== 'parent') render(); }
addEventListener('offline', netChange);
addEventListener('online', netChange);
/* تحديث الشاشة عند بداية يوم جديد */
let day = today();
setInterval(() => { if (today() !== day) { day = today(); if (!current && view.name !== 'parent') render(); } }, 30000);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
render();
