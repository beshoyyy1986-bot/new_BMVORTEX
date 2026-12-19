"""
BU Cloud Browser  v3  -  PyQt6 + WebEngine
متصفح سحابي من Browser Use: بروفايلات، دول، كوكيز، إيقاف فعلي، أقصى مدة ساعتين.

pip install PyQt6 PyQt6-WebEngine browser-use-sdk playwright requests
(مش محتاج playwright install - بنتصل بالمتصفح السحابي بس)
"""
import asyncio
import atexit
import json
import math
import os
import re
import signal
import sys
import threading
import time
from pathlib import Path
from urllib.parse import unquote, urlsplit, urlunsplit

import requests
from PyQt6.QtCore import (
    QEasingCurve, QEvent, QLockFile, QObject, QPointF, QPropertyAnimation,
    QPoint, QRectF, QSettings, Qt, QTimer, QUrl, QVariantAnimation, pyqtSignal,
)
from PyQt6.QtGui import (
    QColor, QDesktopServices, QKeySequence, QLinearGradient, QPainter, QPen,
    QRadialGradient, QShortcut,
)
from PyQt6.QtWebEngineWidgets import QWebEngineView
from PyQt6.QtWidgets import (
    QApplication, QCheckBox, QComboBox, QCompleter, QFrame, QGraphicsOpacityEffect,
    QHBoxLayout, QLabel, QLineEdit, QListWidget, QMenu, QMessageBox, QPlainTextEdit,
    QPushButton, QScrollArea, QSizePolicy, QStackedWidget, QTabBar, QVBoxLayout, QWidget,
)

from browser_use_sdk.v4 import AsyncBrowserUse

# ============================================================== إعدادات عامة
APP_DIR = Path.home() / ".bu_cloud_tool"
APP_DIR.mkdir(exist_ok=True)
PROFILES_FILE = APP_DIR / "profiles.json"
ACTIVE_FILE = APP_DIR / "active_sessions.json"
API_BASE = "https://api.browser-use.com/api/v4"
MAX_SESSION_MIN = 120          # أقصى مدة للجلسة: ساعتين
DRAWER_W = 340
EDGE = 3
HEADER_H = 32
STATUS_H = 22
ZMIN, ZMAX, ZSTEP = 0.25, 3.0, 0.1   # حدود وخطوة تكبير/تصغير شاشة المتصفح
SETTINGS = QSettings("BM", "BUCloudTool")
TOOLS_FILE = APP_DIR / "tools.json"
UI_MIN, UI_MAX, UI_STEP = 0.7, 2.0, 0.1   # حدود وخطوة تكبير/تصغير واجهة الأداة نفسها
UI_K = max(UI_MIN, min(UI_MAX, SETTINGS.value("ui_scale", 1.0, type=float)))
SEC_PROFILES, SEC_TOOLS, SEC_SETTINGS = 0, 1, 2
BIG = 16777215

ACCENT1, ACCENT2 = "#ff6a1a", "#ff9a3c"
MUTED = "#8a93a8"

# ================================================================= كل الدول
_RAW = """
ad أندورا
ae الإمارات
af أفغانستان
ag أنتيغوا وبربودا
ai أنغيلا
al ألبانيا
am أرمينيا
an جزر الأنتيل الهولندية
ao أنغولا
aq القارة القطبية الجنوبية
ar الأرجنتين
as ساموا الأمريكية
at النمسا
au أستراليا
aw أروبا
ax جزر أولاند
az أذربيجان
ba البوسنة والهرسك
bb بربادوس
bd بنغلاديش
be بلجيكا
bf بوركينا فاسو
bg بلغاريا
bh البحرين
bi بوروندي
bj بنين
bl سان بارتيلمي
bm برمودا
bn بروناي
bo بوليفيا
bq الجزر الكاريبية الهولندية
br البرازيل
bs الباهاما
bt بوتان
bv جزيرة بوفيه
bw بوتسوانا
by بيلاروسيا
bz بليز
ca كندا
cc جزر كوكوس
cd الكونغو الديمقراطية
cf أفريقيا الوسطى
cg الكونغو
ch سويسرا
ci ساحل العاج
ck جزر كوك
cl تشيلي
cm الكاميرون
cn الصين
co كولومبيا
cr كوستاريكا
cu كوبا
cv الرأس الأخضر
cw كوراساو
cx جزيرة كريسماس
cy قبرص
cz التشيك
de ألمانيا
dj جيبوتي
dk الدنمارك
dm دومينيكا
do الدومينيكان
dz الجزائر
ec الإكوادور
ee إستونيا
eg مصر
eh الصحراء الغربية
er إريتريا
es إسبانيا
et إثيوبيا
fi فنلندا
fj فيجي
fk جزر فوكلاند
fm ميكرونيزيا
fo جزر فارو
fr فرنسا
ga الغابون
gb بريطانيا
gd غرينادا
ge جورجيا
gf غويانا الفرنسية
gg غيرنزي
gh غانا
gi جبل طارق
gl غرينلاند
gm غامبيا
gn غينيا
gp غوادلوب
gq غينيا الاستوائية
gr اليونان
gs جورجيا الجنوبية وساندويتش الجنوبية
gt غواتيمالا
gu غوام
gw غينيا بيساو
gy غيانا
hk هونغ كونغ
hm جزيرة هيرد وماكدونالد
hn هندوراس
hr كرواتيا
ht هايتي
hu المجر
id إندونيسيا
ie أيرلندا
il إسرائيل
im جزيرة مان
in الهند
io إقليم المحيط الهندي البريطاني
iq العراق
ir إيران
is أيسلندا
it إيطاليا
je جيرسي
jm جامايكا
jo الأردن
jp اليابان
ke كينيا
kg قيرغيزستان
kh كمبوديا
ki كيريباتي
km جزر القمر
kn سانت كيتس ونيفيس
kp كوريا الشمالية
kr كوريا الجنوبية
kw الكويت
ky جزر كايمان
kz كازاخستان
la لاوس
lb لبنان
lc سانت لوسيا
li ليختنشتاين
lk سريلانكا
lr ليبيريا
ls ليسوتو
lt ليتوانيا
lu لوكسمبورغ
lv لاتفيا
ly ليبيا
ma المغرب
mc موناكو
md مولدوفا
me الجبل الأسود
mf سان مارتن (فرنسا)
mg مدغشقر
mh جزر مارشال
mk مقدونيا الشمالية
ml مالي
mm ميانمار
mn منغوليا
mo ماكاو
mp جزر ماريانا الشمالية
mq مارتينيك
mr موريتانيا
ms مونتسرات
mt مالطا
mu موريشيوس
mv المالديف
mw ملاوي
mx المكسيك
my ماليزيا
mz موزمبيق
na ناميبيا
nc كاليدونيا الجديدة
ne النيجر
nf جزيرة نورفولك
ng نيجيريا
ni نيكاراغوا
nl هولندا
no النرويج
np نيبال
nr ناورو
nu نيوي
nz نيوزيلندا
om عُمان
pa بنما
pe بيرو
pf بولينيزيا الفرنسية
pg بابوا غينيا الجديدة
ph الفلبين
pk باكستان
pl بولندا
pm سان بيير وميكلون
pn جزر بيتكيرن
pr بورتوريكو
ps فلسطين
pt البرتغال
pw بالاو
py باراغواي
qa قطر
re ريونيون
ro رومانيا
rs صربيا
ru روسيا
rw رواندا
sa السعودية
sb جزر سليمان
sc سيشل
sd السودان
se السويد
sg سنغافورة
sh سانت هيلينا
si سلوفينيا
sj سفالبارد ويان ماين
sk سلوفاكيا
sl سيراليون
sm سان مارينو
sn السنغال
so الصومال
sr سورينام
ss جنوب السودان
st ساو تومي وبرينسيبي
sv السلفادور
sx سينت مارتن
sy سوريا
sz إسواتيني
tc جزر تركس وكايكوس
td تشاد
tf الأقاليم الجنوبية الفرنسية
tg توغو
th تايلاند
tj طاجيكستان
tk توكيلاو
tl تيمور الشرقية
tm تركمانستان
tn تونس
to تونغا
tr تركيا
tt ترينيداد وتوباغو
tv توفالو
tw تايوان
tz تنزانيا
ua أوكرانيا
ug أوغندا
um جزر الولايات المتحدة النائية
us أمريكا
uy الأوروغواي
uz أوزبكستان
va الفاتيكان
vc سانت فنسنت والغرينادين
ve فنزويلا
vg جزر العذراء البريطانية
vi جزر العذراء الأمريكية
vn فيتنام
vu فانواتو
wf واليس وفوتونا
ws ساموا
xk كوسوفو
ye اليمن
yt مايوت
za جنوب أفريقيا
zm زامبيا
zw زيمبابوي
"""
COUNTRIES = dict(line.split(" ", 1) for line in _RAW.strip().splitlines())
_TOP = ["us", "gb", "de", "fr", "nl", "ca", "au", "ae", "sa", "eg", "tr", "in", "jp", "sg", "br"]
COUNTRY_ORDER = _TOP + sorted((c for c in COUNTRIES if c not in _TOP), key=lambda c: COUNTRIES[c])
CUSTOM = "__custom__"


def get_api_key() -> str:
    return (SETTINGS.value("api_key", "") or os.environ.get("BROWSER_USE_API_KEY", "")).strip()


# ================================================================ مساعدات عامة
_PX = re.compile(r"(?<![\w.])(\d+(?:\.\d+)?)px")


def scale_px(css, k=None):
    """يضرب كل قيم px في الـ stylesheet في معامل حجم الواجهة."""
    k = UI_K if k is None else k
    if not css or abs(k - 1.0) < 1e-6:
        return css

    def f(m):
        v = float(m.group(1))
        return m.group(0) if v == 0 else f"{max(1, round(v * k))}px"

    return _PX.sub(f, css)


def _under_view(w, root):
    p = w
    while p is not None and p is not root:
        if isinstance(p, QWebEngineView):
            return True
        p = p.parent()
    return isinstance(root, QWebEngineView)


def _scale_layout(lay, k):
    if lay is None:
        return
    o = lay.property("_m0")
    if o is None:
        m = lay.contentsMargins()
        o = f"{m.left()},{m.top()},{m.right()},{m.bottom()},{lay.spacing()}"
        lay.setProperty("_m0", o)
    l, t, r, b, s = [int(x) for x in str(o).split(",")]
    lay.setContentsMargins(round(l * k), round(t * k), round(r * k), round(b * k))
    if s >= 0:
        lay.setSpacing(round(s * k))
    for i in range(lay.count()):
        _scale_layout(lay.itemAt(i).layout(), k)


def apply_ui_scale(root, k, include_root=False):
    """تكبير/تصغير واجهة الأداة كلها: الخطوط، الأحجام الثابتة، الهوامش، المسافات.
    القيم الأصلية بتتحفظ أول مرة فمفيش تراكم لو الدالة اتنادت كذا مرة."""
    ws = ([root] if include_root else []) + [
        w for w in root.findChildren(QWidget) if not _under_view(w, root)]
    for w in ws:
        if w.property("_noscale"):
            continue
        if w.property("_mn") is None:
            w.setProperty("_mn", f"{w.minimumWidth()},{w.minimumHeight()},"
                                 f"{w.maximumWidth()},{w.maximumHeight()}")
            w.setProperty("_ss0", w.styleSheet())
        mnw, mnh, mxw, mxh = [int(x) for x in str(w.property("_mn")).split(",")]
        w.setMinimumSize(round(mnw * k), round(mnh * k))
        w.setMaximumSize(BIG if mxw >= BIG else round(mxw * k),
                         BIG if mxh >= BIG else round(mxh * k))
        if not w.property("_dynss"):
            w.setStyleSheet(scale_px(str(w.property("_ss0") or ""), k))
        _scale_layout(w.layout(), k)


def live_view_url(base, ui_off, fit):
    """يضيف ui=false (إلغاء التابات وشريط المتصفح) و fit=1 (ملاءمة مساحة العرض) للينك الشاشة."""
    if not base:
        return base
    sp = urlsplit(base)
    q = re.sub(r"(^|&)(ui|fit)=[^&]*", "", sp.query).lstrip("&")
    extra = (["ui=false"] if ui_off else []) + (["fit=1"] if fit else [])
    q = "&".join(x for x in [q] + extra if x)
    return urlunsplit((sp.scheme, sp.netloc, sp.path, q, sp.fragment))


# ---------------------------------------------------------------- لغة كل دولة
LOCALES = {
    "us": "en-US", "gb": "en-GB", "ca": "en-CA", "au": "en-AU", "nz": "en-NZ", "ie": "en-IE",
    "in": "en-IN", "sg": "en-SG", "za": "en-ZA", "ph": "en-PH", "ng": "en-NG", "ke": "en-KE",
    "de": "de-DE", "at": "de-AT", "ch": "de-CH", "fr": "fr-FR", "be": "fr-BE", "nl": "nl-NL",
    "es": "es-ES", "mx": "es-MX", "ar": "es-AR", "co": "es-CO", "cl": "es-CL", "pe": "es-PE",
    "ve": "es-VE", "it": "it-IT", "pt": "pt-PT", "br": "pt-BR", "pl": "pl-PL", "ro": "ro-RO",
    "ru": "ru-RU", "ua": "uk-UA", "tr": "tr-TR", "gr": "el-GR", "se": "sv-SE", "no": "nb-NO",
    "dk": "da-DK", "fi": "fi-FI", "cz": "cs-CZ", "hu": "hu-HU", "il": "he-IL",
    "sa": "ar-SA", "ae": "ar-AE", "eg": "ar-EG", "ma": "ar-MA", "dz": "ar-DZ", "tn": "ar-TN",
    "jo": "ar-JO", "kw": "ar-KW", "qa": "ar-QA", "iq": "ar-IQ", "lb": "ar-LB", "om": "ar-OM",
    "bh": "ar-BH", "ly": "ar-LY", "sd": "ar-SD", "ye": "ar-YE", "sy": "ar-SY",
    "jp": "ja-JP", "kr": "ko-KR", "cn": "zh-CN", "tw": "zh-TW", "hk": "zh-HK", "th": "th-TH",
    "vn": "vi-VN", "id": "id-ID", "my": "ms-MY", "pk": "ur-PK", "bd": "bn-BD",
}


def locale_for(cc):
    return LOCALES.get((cc or "").lower(), "en-US")


def languages_for(loc):
    base = loc.split("-")[0]
    return [loc, base] + ([] if base == "en" else ["en-US", "en"])


# ------------------------------------------------ JavaScript بيتحقن في المتصفح السحابي
IPINFO_JS = r"""async () => {
  const get = async (u) => {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 8000);
    try { const r = await fetch(u, {cache: 'no-store', signal: c.signal}); return await r.json(); }
    finally { clearTimeout(t); }
  };
  try { const j = await get('https://ipwho.is/');
    if (j && j.success !== false && j.ip) return {ip: j.ip, cc: String(j.country_code || '').toLowerCase(),
      tz: j.timezone && j.timezone.id, lat: j.latitude, lon: j.longitude, city: j.city}; } catch (e) {}
  try { const j = await get('https://ipapi.co/json/');
    if (j && j.ip) return {ip: j.ip, cc: String(j.country_code || '').toLowerCase(),
      tz: j.timezone, lat: j.latitude, lon: j.longitude, city: j.city}; } catch (e) {}
  try { const j = await get('https://api.ipify.org?format=json');
    if (j && j.ip) return {ip: j.ip, cc: '', tz: null}; } catch (e) {}
  return null;
}"""

DIAG_JS = r"""async () => {
  const o = {};
  o.tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  o.offset = new Date().getTimezoneOffset();
  o.lang = navigator.language; o.langs = Array.from(navigator.languages || []);
  try {
    const r = await fetch('https://ipwho.is/', {cache: 'no-store'}); const j = await r.json();
    o.ip = j.ip; o.country = j.country_code; o.ip_tz = j.timezone && j.timezone.id;
  } catch (e) { o.ip = null; }
  o.rtc = await new Promise((res) => {
    const c = [];
    try {
      const pc = new RTCPeerConnection({iceServers: [{urls: 'stun:stun.l.google.com:19302'}]});
      pc.createDataChannel('x');
      pc.onicecandidate = (e) => { if (!e.candidate) { res(c); return; } c.push(e.candidate.candidate); };
      pc.createOffer().then((d) => pc.setLocalDescription(d)).catch((e) => res(['error: ' + e]));
      setTimeout(() => res(c), 5000);
    } catch (e) { res(['error: ' + e]); }
  });
  return o;
}"""

SEL_JS = r"""() => {
  const a = document.activeElement;
  if (a && typeof a.selectionStart === 'number' && a.selectionEnd > a.selectionStart)
    return a.value.substring(a.selectionStart, a.selectionEnd);
  return String(window.getSelection() || '');
}"""

# الحماية: لغة المتصفح + WebRTC (استبدال IP الـ srflx بـ IP البروكسي، أو حظر كامل)
_GUARD_BODY = r"""
try {
  if (CFG.langs && CFG.langs.length) {
    const L = CFG.langs;
    Object.defineProperty(Navigator.prototype, 'language', {get() { return L[0]; }, configurable: true, enumerable: true});
    Object.defineProperty(Navigator.prototype, 'languages', {get() { return Object.freeze(L.slice()); }, configurable: true, enumerable: true});
  }
} catch (e) {}
const RTC = window.RTCPeerConnection;
if (!RTC || CFG.mode === 'off') return;
try {
  const Orig = RTC, proto = Orig.prototype;
  if (CFG.mode === 'block' || !CFG.ip) {
    const P = function RTCPeerConnection(cfg, ...rest) {
      cfg = Object.assign({}, cfg || {});
      cfg.iceTransportPolicy = 'relay';
      cfg.iceServers = (cfg.iceServers || []).filter((s) => [].concat(s.urls || s.url || []).some((u) => /^turns?:/i.test(u)));
      return new Orig(cfg, ...rest);
    };
    P.prototype = proto; Object.setPrototypeOf(P, Orig);
    try { Object.defineProperty(proto, 'constructor', {value: P, writable: true, configurable: true}); } catch (e) {}
    window.RTCPeerConnection = P;
    if (window.webkitRTCPeerConnection) window.webkitRTCPeerConnection = P;
    return;
  }
  const fix = (c) => {
    if (typeof c !== 'string') return c;
    const p = c.replace(/^a=/, '').split(' ');
    const ti = p.indexOf('typ'); if (ti < 0) return c;
    const typ = p[ti + 1], addr = p[4];
    if (typ === 'host') return null;
    if (addr && addr.indexOf(':') >= 0) return null;
    if (typ === 'srflx' || typ === 'prflx') {
      p[4] = CFG.ip;
      const ri = p.indexOf('raddr');
      if (ri >= 0) { p[ri + 1] = '0.0.0.0'; const pi = p.indexOf('rport'); if (pi >= 0) p[pi + 1] = '0'; }
    }
    return (c.startsWith('a=') ? 'a=' : '') + p.join(' ');
  };
  const wrapEv = (ev) => {
    if (!ev || !ev.candidate) return ev;
    const s = fix(ev.candidate.candidate);
    if (s === null) return null;
    if (s === ev.candidate.candidate) return ev;
    let nc;
    try { nc = new RTCIceCandidate({candidate: s, sdpMid: ev.candidate.sdpMid, sdpMLineIndex: ev.candidate.sdpMLineIndex, usernameFragment: ev.candidate.usernameFragment}); }
    catch (e) { return ev; }
    return new Proxy(ev, {get(t, k) { if (k === 'candidate') return nc; const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; }});
  };
  const map = new WeakMap();
  const add = proto.addEventListener, rem = proto.removeEventListener;
  proto.addEventListener = function (type, fn, opts) {
    if (type === 'icecandidate' && typeof fn === 'function') {
      const w = function (ev) { const e2 = wrapEv(ev); if (e2) return fn.call(this, e2); };
      map.set(fn, w); return add.call(this, type, w, opts);
    }
    return add.call(this, type, fn, opts);
  };
  proto.removeEventListener = function (type, fn, opts) {
    return rem.call(this, type, (type === 'icecandidate' && map.get(fn)) || fn, opts);
  };
  const d = Object.getOwnPropertyDescriptor(proto, 'onicecandidate');
  if (d && d.set) {
    const store = new WeakMap();
    Object.defineProperty(proto, 'onicecandidate', {configurable: true, enumerable: true,
      get() { return store.get(this) || null; },
      set(fn) { store.set(this, fn); d.set.call(this, typeof fn === 'function' ? function (ev) { const e2 = wrapEv(ev); if (e2) return fn.call(this, e2); } : fn); }});
  }
  const fixSdp = (sdp) => typeof sdp !== 'string' ? sdp :
    sdp.split(/\r?\n/).map((l) => l.startsWith('a=candidate:') ? fix(l) : l).filter((l) => l !== null).join('\r\n');
  for (const n of ['localDescription', 'currentLocalDescription', 'pendingLocalDescription']) {
    const dd = Object.getOwnPropertyDescriptor(proto, n);
    if (dd && dd.get) Object.defineProperty(proto, n, {configurable: true, enumerable: true,
      get() { const v = dd.get.call(this); if (!v) return v;
        try { return new RTCSessionDescription({type: v.type, sdp: fixSdp(v.sdp)}); } catch (e) { return v; } }});
  }
} catch (e) {}
"""


def build_guard_js(ip, mode, langs):
    cfg = json.dumps({"ip": ip, "mode": mode, "langs": langs}, ensure_ascii=False)
    return "(()=>{const CFG=" + cfg + ";" + _GUARD_BODY + "})();"


# ----------------------------------------------------------- أدوات JavaScript المثبتة
def clean_js(code):
    c = (code or "").strip()
    if c[:11].lower() == "javascript:":
        c = c[11:]
        if "%" in c and "\n" not in c:
            c = unquote(c)
    return c


def wrap_js(code):
    return "(async () => {\n" + clean_js(code) + "\n})()"


def auto_js(code):
    return ("(()=>{if(window.top!==window)return;const run=()=>{try{(async()=>{\n" + clean_js(code) +
            "\n})().catch(e=>console.error(e))}catch(e){console.error(e)}};"
            "if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run);"
            "else run();})();")


# ============================================================ تخزين وجلسات نشطة
_lock = threading.Lock()
_inflight = 0


def load_json(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def save_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def active_add(sid):
    with _lock:
        d = load_json(ACTIVE_FILE, {})
        d[sid] = time.time()
        save_json(ACTIVE_FILE, d)


def active_remove(sid):
    with _lock:
        d = load_json(ACTIVE_FILE, {})
        d.pop(sid, None)
        save_json(ACTIVE_FILE, d)


def _inflight_add(n):
    global _inflight
    with _lock:
        _inflight += n


def rest_stop(sid, key=None, tries=3):
    """إيقاف فعلي عن طريق PATCH /browsers/{id} {"action":"stop"}"""
    key = key or get_api_key()
    last = "مفيش API Key"
    for _ in range(tries):
        try:
            r = requests.patch(
                f"{API_BASE}/browsers/{sid}",
                headers={"X-Browser-Use-API-Key": key, "Content-Type": "application/json"},
                json={"action": "stop"}, timeout=12)
            if r.status_code < 300 or r.status_code in (404, 409, 410):
                return True, ""
            last = f"HTTP {r.status_code}: {r.text[:160]}"
        except Exception as e:  # noqa
            last = str(e)
        time.sleep(0.8)
    return False, last


def stop_all_sync(timeout=25):
    """يوقف كل الجلسات المسجلة بالتوازي (بيتنادى عند قفل الأداة)."""
    end = time.time() + 20
    while _inflight > 0 and time.time() < end:   # جلسة لسه بتتعمل؟ استناها تتسجل
        time.sleep(0.05)
    ids = list(load_json(ACTIVE_FILE, {}).keys())
    if not ids:
        return
    key = get_api_key()

    def work(s):
        ok, _ = rest_stop(s, key)
        if ok:
            active_remove(s)

    ths = [threading.Thread(target=work, args=(s,), daemon=True) for s in ids]
    for t in ths:
        t.start()
    stop_at = time.time() + timeout
    for t in ths:
        t.join(max(0.1, stop_at - time.time()))


# ==================================================================== كوكيز
def normalize_cookies(raw: str, url: str):
    """JSON (Cookie-Editor / EditThisCookie) أو سطر  a=1; b=2"""
    raw = (raw or "").strip()
    if not raw:
        return []
    out = []
    if raw[0] in "[{":
        data = json.loads(raw)
        if isinstance(data, dict):
            data = data.get("cookies", [data])
        smap = {"no_restriction": "None", "none": "None", "lax": "Lax",
                "strict": "Strict", "unspecified": "Lax"}
        for c in data:
            if not c.get("name"):
                continue
            ck = {"name": c["name"], "value": str(c.get("value", ""))}
            if c.get("domain"):
                ck["domain"] = c["domain"]
                ck["path"] = c.get("path", "/")
            else:
                ck["url"] = url
            exp = c.get("expires", c.get("expirationDate"))
            if isinstance(exp, (int, float)) and exp > 0:
                ck["expires"] = float(exp)
            if "httpOnly" in c:
                ck["httpOnly"] = bool(c["httpOnly"])
            if "secure" in c:
                ck["secure"] = bool(c["secure"])
            ss = str(c.get("sameSite", "")).lower()
            if ss in smap:
                ck["sameSite"] = smap[ss]
            out.append(ck)
    else:
        for part in raw.split(";"):
            if "=" in part:
                k, v = part.strip().split("=", 1)
                out.append({"name": k, "value": v, "url": url})
    return out


async def cdp_apply(cdp_url, url, cookies_raw, inject=True):
    """يتصل بالمتصفح السحابي، يحقن الكوكيز، ويفتح اللينك (قفل الاتصال لا يوقف الجلسة)."""
    from playwright.async_api import async_playwright
    async with async_playwright() as p:
        b = await p.chromium.connect_over_cdp(cdp_url)
        ctx = b.contexts[0] if b.contexts else await b.new_context()
        if inject and (cookies_raw or "").strip():
            if not url:
                raise ValueError("لازم لينك عشان الكوكيز تتربط بالدومين")
            await ctx.add_cookies(normalize_cookies(cookies_raw, url))
        if url:
            page = ctx.pages[0] if ctx.pages else await ctx.new_page()
            await page.goto(url, wait_until="domcontentloaded", timeout=60000)


# ======================================================== جسر asyncio <-> Qt
class Runner(QObject):
    call = pyqtSignal(object)

    def __init__(self):
        super().__init__()
        self.loop = asyncio.new_event_loop()
        threading.Thread(target=self.loop.run_forever, daemon=True).start()
        self.call.connect(self._invoke)
        self._client = None
        self._key = None
        self._links = {}      # cdp_url -> (playwright, browser)  اتصال دائم للصق
        self._guards = {}     # cdp_url -> إعدادات الحماية (بتتطبق تاني لو الاتصال رجع)

    def _invoke(self, fn):
        fn()

    async def client(self):
        key = get_api_key()
        if not key:
            raise RuntimeError("ضيف الـ API Key من الإعدادات")
        if self._client is None or key != self._key:
            self._client = AsyncBrowserUse(api_key=key)
            self._key = key
        return self._client

    def submit(self, coro, ok=None, err=None):
        fut = asyncio.run_coroutine_threadsafe(coro, self.loop)

        def done(f):
            try:
                res = f.result()
            except Exception as e:  # noqa
                self.call.emit(lambda e=e: err(e) if err else None)
                return
            self.call.emit(lambda: ok(res) if ok else None)

        fut.add_done_callback(done)
        return fut

    async def create_session(self, country, profile_id, url, cookies, guard=None, tools=None):
        c = await self.client()
        kw = dict(proxy_country_code=country, timeout=MAX_SESSION_MIN, allow_resizing=True)
        if profile_id:
            kw["profile_id"] = profile_id
        _inflight_add(1)
        try:
            b = await c.browsers.create(**kw)
            active_add(str(b.id))          # بيتسجل فورا عشان يتقفل لو الأداة اتقفلت
        finally:
            _inflight_add(-1)
        warns, note = [], ""
        try:                               # حماية التوقيت/اللغة/WebRTC + الأدوات التلقائية
            note = await self.setup(b.cdp_url, country, guard or {}, tools or [])
        except Exception as e:  # noqa
            warns.append(f"حماية التوقيت/WebRTC ما اتطبقتش: {e}")
        if url or (cookies or "").strip():
            try:
                await self.apply(b.cdp_url, url, cookies, True)
            except Exception as e:  # noqa  (الجلسة شغالة حتى لو الكوكيز فشلت)
                warns.append(f"الجلسة اتفتحت لكن الكوكيز/اللينك فشلوا: {e}")
        return {"id": str(b.id), "live_url": b.live_url, "cdp_url": b.cdp_url,
                "warn": "  |  ".join(warns) or None, "note": note}

    async def _link(self, cdp_url):
        l = self._links.get(cdp_url)
        if l and l[1].is_connected():
            return l[1]
        await self.drop_link(cdp_url)
        from playwright.async_api import async_playwright
        pw = await async_playwright().start()
        try:
            b = await pw.chromium.connect_over_cdp(cdp_url)
        except Exception:
            await pw.stop()
            raise
        self._links[cdp_url] = (pw, b)
        cfg = self._guards.get(cdp_url)
        if cfg and cfg.get("ready"):
            try:
                await self._guard_apply(b, cfg)
            except Exception:  # noqa
                pass
        return b

    async def drop_link(self, cdp_url):
        l = self._links.pop(cdp_url, None)
        if l:
            for fn in (l[1].close, l[0].stop):
                try:
                    await fn()
                except Exception:  # noqa
                    pass

    async def paste(self, cdp_url, text):
        """يلصق النص في العنصر المتفعّل داخل التاب الظاهر في المتصفح السحابي."""
        for attempt in (1, 2):
            try:
                b = await self._link(cdp_url)
                ctx = b.contexts[0] if b.contexts else await b.new_context()
                page = None
                for pg in reversed(ctx.pages):          # التاب الظاهر = visible
                    try:
                        if await pg.evaluate("document.visibilityState") == "visible":
                            page = pg
                            break
                    except Exception:  # noqa
                        pass
                if page is None and ctx.pages:
                    page = ctx.pages[-1]
                if page is None:
                    raise RuntimeError("مفيش صفحة مفتوحة")
                await page.keyboard.insert_text(text)
                return True
            except Exception:
                await self.drop_link(cdp_url)
                if attempt == 2:
                    raise

    # ------------------------------------------------ حماية الهوية + أدوات + كليك يمين
    async def _ctx(self, b):
        return b.contexts[0] if b.contexts else await b.new_context()

    async def apply(self, cdp_url, url, cookies_raw, inject=True):
        """يحقن الكوكيز ويفتح اللينك عن طريق الاتصال الدائم (عشان الحماية تفضل شغالة)."""
        b = await self._link(cdp_url)
        ctx = await self._ctx(b)
        if inject and (cookies_raw or "").strip():
            if not url:
                raise ValueError("لازم لينك عشان الكوكيز تتربط بالدومين")
            await ctx.add_cookies(normalize_cookies(cookies_raw, url))
        if url:
            page = ctx.pages[0] if ctx.pages else await ctx.new_page()
            await page.goto(url, wait_until="domcontentloaded", timeout=60000)

    async def setup(self, cdp_url, country, opts, tools):
        auto = [auto_js(t["code"]) for t in tools
                if t.get("auto") and t.get("kind", "js") == "js" and (t.get("code") or "").strip()]
        cfg = {"country": country, "tz": bool(opts.get("tz", True)),
               "webrtc": opts.get("webrtc", "replace"), "auto": auto,
               "ready": False, "ip": None, "tz_id": None, "cc": ""}
        if not (cfg["tz"] or cfg["webrtc"] != "off" or auto):
            return ""
        self._guards[cdp_url] = cfg
        b = await self._link(cdp_url)
        if cfg["tz"] or cfg["webrtc"] == "replace":
            await self._resolve_ip(b, cfg)
        await self._guard_apply(b, cfg)
        cfg["ready"] = True
        bits = []
        if cfg.get("tz_id"):
            bits.append(f"التوقيت {cfg['tz_id']}")
        if cfg.get("ip"):
            bits.append(f"IP {cfg['ip']}")
        if cfg.get("cc") and cfg["cc"] != (country or "").lower():
            bits.append(f"⚠ الـ IP طالع من {cfg['cc'].upper()} مش {country.upper()}")
        return "  ·  ".join(bits)

    async def _resolve_ip(self, b, cfg):
        """بيسأل من جوه المتصفح السحابي نفسه: الـ IP الخارج منه وتوقيته (مش من جهازك)."""
        ctx = await self._ctx(b)
        pg = await ctx.new_page()
        try:
            await pg.goto("about:blank")
            info = await pg.evaluate(IPINFO_JS)
        finally:
            try:
                await pg.close()
            except Exception:  # noqa
                pass
        if not info:
            raise RuntimeError("معرفتش أجيب الـ IP الخارج من الجلسة")
        cfg.update(ip=info.get("ip"), tz_id=info.get("tz"), cc=info.get("cc") or "",
                   lat=info.get("lat"), lon=info.get("lon"))

    async def _guard_apply(self, b, cfg):
        ctx = await self._ctx(b)
        cfg["locale"] = locale_for(cfg.get("cc") or cfg["country"])
        langs = languages_for(cfg["locale"]) if cfg["tz"] else None
        mode, ip = cfg["webrtc"], cfg.get("ip")
        if mode == "replace" and (not ip or ":" in ip):
            mode = "block"                 # مفيش IPv4 نعتمد عليه: الأَمن نقفل WebRTC
        scripts = []
        if mode != "off" or langs:
            scripts.append(build_guard_js(ip, mode, langs))
        scripts += cfg["auto"]
        for s in scripts:
            await ctx.add_init_script(script=s)

        async def on_page(pg):
            await self._guard_page(ctx, pg, cfg)

        ctx.on("page", lambda pg: asyncio.ensure_future(on_page(pg)))
        for pg in list(ctx.pages):
            await self._guard_page(ctx, pg, cfg)

    async def _guard_page(self, ctx, pg, cfg):
        """توقيت + لغة + موقع جغرافي على مستوى كل تاب (CDP Emulation)."""
        if not (cfg["tz"] and cfg.get("tz_id")):
            return
        try:
            s = await ctx.new_cdp_session(pg)
        except Exception:  # noqa
            return
        cfg.setdefault("_s", []).append(s)         # لازم الجلسة تفضل عايشة عشان الـ override يفضل

        async def send(m, p):
            try:
                await s.send(m, p)
            except Exception:  # noqa
                pass

        await send("Emulation.setTimezoneOverride", {"timezoneId": cfg["tz_id"]})
        await send("Emulation.setLocaleOverride", {"locale": cfg["locale"]})
        if cfg.get("lat") is not None and cfg.get("lon") is not None:
            await send("Emulation.setGeolocationOverride",
                       {"latitude": float(cfg["lat"]), "longitude": float(cfg["lon"]), "accuracy": 50})

    async def ensure(self, cdp_url):
        await self._link(cdp_url)          # لو الاتصال وقع بيرجع ويطبّق الحماية تاني

    async def forget(self, cdp_url):
        self._guards.pop(cdp_url, None)
        await self.drop_link(cdp_url)

    async def _vis_page(self, cdp_url):
        for attempt in (1, 2):
            try:
                b = await self._link(cdp_url)
                ctx = await self._ctx(b)
                page = None
                for pg in reversed(ctx.pages):
                    try:
                        if await pg.evaluate("document.visibilityState") == "visible":
                            page = pg
                            break
                    except Exception:  # noqa
                        pass
                if page is None and ctx.pages:
                    page = ctx.pages[-1]
                if page is None:
                    raise RuntimeError("مفيش صفحة مفتوحة")
                return page
            except Exception:
                await self.drop_link(cdp_url)
                if attempt == 2:
                    raise

    async def run_tool(self, cdp_url, tool):
        if tool.get("kind") == "url":
            u = (tool.get("code") or "").strip()
            if not u:
                raise ValueError("اللينك فاضي")
            if not re.match(r"^\w+://", u):
                u = "https://" + u
            b = await self._link(cdp_url)
            pg = await (await self._ctx(b)).new_page()
            await pg.goto(u, wait_until="domcontentloaded", timeout=60000)
            await pg.bring_to_front()
            return "اتفتح في تاب جديد"
        page = await self._vis_page(cdp_url)
        res = await page.evaluate(wrap_js(tool.get("code", "")))
        if res is None:
            return ""
        return res if isinstance(res, str) else json.dumps(res, ensure_ascii=False)

    async def ctx_action(self, cdp_url, action):
        page = await self._vis_page(cdp_url)
        if action == "copy":
            return await page.evaluate(SEL_JS)
        if action == "url":
            return page.url
        if action == "selectall":
            await page.keyboard.press("Control+A")
        elif action == "back":
            await page.go_back()
        elif action == "forward":
            await page.go_forward()
        elif action == "reload":
            await page.reload()
        elif action == "newtab":
            pg = await page.context.new_page()
            await pg.bring_to_front()
        return ""

    async def diagnose(self, cdp_url):
        b = await self._link(cdp_url)
        pg = await (await self._ctx(b)).new_page()
        try:
            await pg.goto("about:blank")
            await asyncio.sleep(0.6)       # نسيبه ياخد الـ overrides
            return await pg.evaluate(DIAG_JS)
        finally:
            try:
                await pg.close()
            except Exception:  # noqa
                pass

    async def stop_session(self, bid):
        loop = asyncio.get_running_loop()
        ok, err = await loop.run_in_executor(None, rest_stop, bid)
        if not ok:
            try:
                c = await self.client()
                await c.browsers.stop(bid)
                ok = True
            except Exception as e:  # noqa
                err = f"{err} | {e}"
        if not ok:
            raise RuntimeError(err)
        active_remove(bid)
        return True

    async def create_profile(self, name):
        c = await self.client()
        p = await c.profiles.create(name=name)
        return str(p.id)

    async def delete_profile(self, pid):
        c = await self.client()
        await c.profiles.delete(pid)
        return True


runner = Runner()


# ================================================================ ودجتس مخصصة
def fade_in(w, ms=260):
    fx = QGraphicsOpacityEffect(w)
    w.setGraphicsEffect(fx)
    a = QPropertyAnimation(fx, b"opacity", w)
    a.setDuration(ms)
    a.setStartValue(0.0)
    a.setEndValue(1.0)
    a.setEasingCurve(QEasingCurve.Type.OutCubic)
    a.finished.connect(lambda: w.setGraphicsEffect(None))
    a.start()
    w._fade = a


class Hover(QPushButton):
    """زرار بأنيميشن هوفر (قيمة _h من 0 لـ 1)."""

    def __init__(self, *a):
        super().__init__(*a)
        self._h = 0.0
        self._ha = QVariantAnimation(self)
        self._ha.setDuration(170)
        self._ha.valueChanged.connect(self._hv)
        self.setCursor(Qt.CursorShape.PointingHandCursor)

    def _hv(self, v):
        self._h = float(v)
        self.update()

    def _hto(self, t):
        self._ha.stop()
        self._ha.setStartValue(float(self._h))
        self._ha.setEndValue(float(t))
        self._ha.start()

    def enterEvent(self, e):
        self._hto(1.0)
        super().enterEvent(e)

    def leaveEvent(self, e):
        self._hto(0.0)
        super().leaveEvent(e)


class FxButton(Hover):
    def __init__(self, text, kind="primary", h=40):
        super().__init__(text)
        self.kind = kind
        self.setMinimumHeight(h)

    def paintEvent(self, e):
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)
        r = QRectF(self.rect()).adjusted(1, 1, -1, -1)
        if self.isDown():
            r = r.adjusted(1, 1, -1, -1)
        h = self._h
        if not self.isEnabled():
            p.setOpacity(0.45)
        if self.kind == "ghost":
            p.setPen(QPen(QColor(255, 106, 26, int(70 + 185 * h)), 1.2))
            p.setBrush(QColor(255, 255, 255, int(10 + 16 * h)))
            txt = QColor("#d6dcec")
        else:
            c1, c2 = ((ACCENT1, ACCENT2) if self.kind == "primary" else ("#ff4d6d", "#ff8a4c"))
            g = QLinearGradient(r.topLeft(), r.topRight())
            g.setColorAt(0, QColor(c1).lighter(100 + int(16 * h)))
            g.setColorAt(1, QColor(c2).lighter(100 + int(16 * h)))
            p.setPen(Qt.PenStyle.NoPen)
            p.setBrush(g)
            txt = QColor("#ffffff")
        p.drawRoundedRect(r, 11 * UI_K, 11 * UI_K)
        f = self.font()
        f.setBold(True)
        p.setFont(f)
        p.setPen(txt)
        p.drawText(r, Qt.AlignmentFlag.AlignCenter, self.text())


class IconBtn(Hover):
    """gear / min / max / close"""

    def __init__(self, kind, w=40):
        super().__init__()
        self.kind = kind
        self.setFixedSize(w, HEADER_H)

    def paintEvent(self, e):
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)
        r, h, k = self.rect(), self._h, self.kind
        if k == "close":
            p.fillRect(r, QColor(255, 77, 109, int(235 * h)))
        else:
            p.fillRect(r, QColor(255, 255, 255, int(22 * h)))
        col = QColor("#ffffff") if (k == "close" and h > 0.5) else QColor("#b7c0d6")
        pen = QPen(col, 1.4)
        pen.setCapStyle(Qt.PenCapStyle.RoundCap)
        p.setPen(pen)
        p.setBrush(Qt.BrushStyle.NoBrush)
        p.translate(r.width() / 2, r.height() / 2)
        p.scale(UI_K, UI_K)
        c = QPointF(0, 0)
        if k == "min":
            p.drawLine(QPointF(c.x() - 5, c.y()), QPointF(c.x() + 5, c.y()))
        elif k == "max":
            if self.window().isMaximized():
                p.drawRect(QRectF(c.x() - 3, c.y() - 5, 8, 8))
                p.drawRect(QRectF(c.x() - 5, c.y() - 3, 8, 8))
            else:
                p.drawRect(QRectF(c.x() - 5, c.y() - 5, 10, 10))
        elif k == "close":
            p.drawLine(QPointF(c.x() - 5, c.y() - 5), QPointF(c.x() + 5, c.y() + 5))
            p.drawLine(QPointF(c.x() - 5, c.y() + 5), QPointF(c.x() + 5, c.y() - 5))
        elif k == "gear":
            p.translate(c)
            p.rotate(h * 60)
            tooth = QPen(QColor(ACCENT2) if h > 0.5 else QColor("#b7c0d6"), 2.4)
            tooth.setCapStyle(Qt.PenCapStyle.RoundCap)
            p.setPen(tooth)
            for i in range(8):
                p.save()
                p.rotate(i * 45)
                p.drawLine(QPointF(0, -7.8), QPointF(0, -10.2))
                p.restore()
            ring = QPen(QColor(ACCENT2) if h > 0.5 else QColor("#b7c0d6"), 1.8)
            p.setPen(ring)
            p.drawEllipse(QPointF(0, 0), 6.4, 6.4)
            p.drawEllipse(QPointF(0, 0), 2.3, 2.3)
            return


class MiniClose(Hover):
    def __init__(self):
        super().__init__()
        self.setFixedSize(20, 20)

    def paintEvent(self, e):
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)
        p.setPen(Qt.PenStyle.NoPen)
        p.setBrush(QColor(255, 77, 109, int(210 * self._h)))
        p.drawEllipse(QRectF(self.rect()).adjusted(1, 1, -1, -1))
        pen = QPen(QColor("#ffffff") if self._h > 0.4 else QColor("#8a93a8"), 1.3)
        pen.setCapStyle(Qt.PenCapStyle.RoundCap)
        p.setPen(pen)
        p.translate(self.width() / 2, self.height() / 2)
        p.scale(UI_K, UI_K)
        c = QPointF(0, 0)
        p.drawLine(QPointF(c.x() - 3.5, c.y() - 3.5), QPointF(c.x() + 3.5, c.y() + 3.5))
        p.drawLine(QPointF(c.x() - 3.5, c.y() + 3.5), QPointF(c.x() + 3.5, c.y() - 3.5))


class EdgeHandle(Hover):
    """السهم الجانبي اللي بيفتح/يقفل الدرج"""

    def __init__(self):
        super().__init__()
        self.setFixedWidth(12)
        self.setToolTip("إظهار / إخفاء اللوحة  (Ctrl+B)")
        self._ang = 0.0
        self._aa = QVariantAnimation(self)
        self._aa.setDuration(300)
        self._aa.setEasingCurve(QEasingCurve.Type.OutCubic)
        self._aa.valueChanged.connect(self._av)

    def _av(self, v):
        self._ang = float(v)
        self.update()

    def set_open(self, o):
        self._aa.stop()
        self._aa.setStartValue(float(self._ang))
        self._aa.setEndValue(0.0 if o else 180.0)
        self._aa.start()

    def paintEvent(self, e):
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)
        h = self._h
        p.fillRect(self.rect(), QColor(255, 255, 255, int(4 + 8 * h)))
        cx, cy = self.width() / 2, self.height() / 2
        k = UI_K
        g = QLinearGradient(0, cy - 22 * k, 0, cy + 22 * k)
        g.setColorAt(0, QColor(255, 106, 26, int(90 + 140 * h)))
        g.setColorAt(1, QColor(255, 154, 60, int(90 + 140 * h)))
        p.setPen(Qt.PenStyle.NoPen)
        p.setBrush(g)
        p.drawRoundedRect(QRectF(cx - 3.5 * k, cy - 22 * k, 7 * k, 44 * k), 3.5 * k, 3.5 * k)
        p.translate(cx, cy)
        p.rotate(self._ang)
        p.scale(k, k)
        pen = QPen(QColor("#ffffff"), 1.5)
        pen.setCapStyle(Qt.PenCapStyle.RoundCap)
        pen.setJoinStyle(Qt.PenJoinStyle.RoundJoin)
        p.setPen(pen)
        p.drawPolyline([QPointF(-1.2, -3.2), QPointF(1.2, 0), QPointF(-1.2, 3.2)])


class Segmented(QWidget):
    changed = pyqtSignal(int)

    def __init__(self, labels):
        super().__init__()
        self.labels, self.idx, self._x = labels, 0, 0.0
        self.setFixedHeight(34)
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.a = QVariantAnimation(self)
        self.a.setDuration(260)
        self.a.setEasingCurve(QEasingCurve.Type.OutCubic)
        self.a.valueChanged.connect(self._s)

    def _s(self, v):
        self._x = float(v)
        self.update()

    def set_index(self, i):
        if i == self.idx:
            return
        self.idx = i
        self.a.stop()
        self.a.setStartValue(float(self._x))
        self.a.setEndValue(float(i))
        self.a.start()

    def mousePressEvent(self, e):
        n = len(self.labels)
        i = n - 1 - int(e.position().x() // (self.width() / n))
        i = max(0, min(n - 1, i))
        if i != self.idx:
            self.set_index(i)
            self.changed.emit(i)

    def paintEvent(self, e):
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)
        w, h, n = self.width(), self.height(), len(self.labels)
        sw = w / n
        p.setPen(Qt.PenStyle.NoPen)
        p.setBrush(QColor(255, 255, 255, 12))
        k = UI_K
        p.drawRoundedRect(QRectF(0, 0, w, h), 13 * k, 13 * k)
        x = w - (self._x + 1) * sw
        ind = QRectF(x + 3 * k, 3 * k, sw - 6 * k, h - 6 * k)
        g = QLinearGradient(ind.topLeft(), ind.topRight())
        g.setColorAt(0, QColor(255, 106, 26, 200))
        g.setColorAt(1, QColor(255, 154, 60, 170))
        p.setBrush(g)
        p.drawRoundedRect(ind, 10 * k, 10 * k)
        f = self.font()
        f.setBold(True)
        p.setFont(f)
        for i, l in enumerate(self.labels):
            p.setPen(QColor("#ffffff") if abs(i - self._x) < 0.5 else QColor(MUTED))
            p.drawText(QRectF(w - (i + 1) * sw, 0, sw, h), Qt.AlignmentFlag.AlignCenter, l)


class ProgressLine(QWidget):
    def __init__(self):
        super().__init__()
        self.setFixedHeight(2)
        self.n, self.x = 0, 0.0
        self.a = QVariantAnimation(self)
        self.a.setStartValue(0.0)
        self.a.setEndValue(1.0)
        self.a.setDuration(1100)
        self.a.setLoopCount(-1)
        self.a.valueChanged.connect(self._s)

    def _s(self, v):
        self.x = float(v)
        self.update()

    def begin(self):
        self.n += 1
        if self.n == 1:
            self.a.start()

    def end(self):
        self.n = max(0, self.n - 1)
        if self.n == 0:
            self.a.stop()
            self.update()

    def paintEvent(self, e):
        p = QPainter(self)
        p.fillRect(self.rect(), QColor(255, 106, 26, 235 if self.n == 0 else 90))
        if self.n == 0:
            return
        w = self.width()
        seg = w * 0.32
        x = -seg + (w + seg) * self.x
        g = QLinearGradient(x, 0, x + seg, 0)
        g.setColorAt(0, QColor(255, 106, 26, 0))
        g.setColorAt(0.5, QColor(ACCENT1))
        g.setColorAt(0.8, QColor(ACCENT2))
        g.setColorAt(1, QColor(255, 154, 60, 0))
        p.fillRect(QRectF(x, 0, seg, 2), g)


class Pill(QLabel):
    """رسالة حالة بتظهر وتختفي بنعومة في الهيدر"""

    def __init__(self):
        super().__init__()
        self.setProperty("_dynss", True)
        self.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.setSizePolicy(QSizePolicy.Policy.Ignored, QSizePolicy.Policy.Preferred)
        self.fx = QGraphicsOpacityEffect(self)
        self.fx.setOpacity(0.0)
        self.setGraphicsEffect(self.fx)
        self.anim = QPropertyAnimation(self.fx, b"opacity", self)
        self.anim.setDuration(240)
        self.anim.finished.connect(self._fin)
        self.t = QTimer(self)
        self.t.setSingleShot(True)
        self.t.timeout.connect(self._hide)

    def flash(self, text, kind="info"):
        fg, bg = {"info": ("#d6dcec", "rgba(255,255,255,.08)"),
                  "ok": ("#2ee6a6", "rgba(46,230,166,.13)"),
                  "err": ("#ff7b93", "rgba(255,77,109,.15)")}[kind]
        self.setStyleSheet(scale_px(f"color:{fg};background:{bg};border-radius:8px;padding:1px 10px;font-weight:600;font-size:11px;"))
        self.setText(text)
        self.anim.stop()
        self.anim.setStartValue(float(self.fx.opacity()))
        self.anim.setEndValue(1.0)
        self.anim.start()
        self.t.start(5500)

    def _hide(self):
        self.anim.stop()
        self.anim.setStartValue(float(self.fx.opacity()))
        self.anim.setEndValue(0.0)
        self.anim.start()

    def _fin(self):
        if self.fx.opacity() <= 0.01:
            self.setText("")
            self.setStyleSheet("")


class Orb(QWidget):
    def __init__(self):
        super().__init__()
        self.setFixedSize(220, 220)
        self.t = 0.0
        self.a = QVariantAnimation(self)
        self.a.setStartValue(0.0)
        self.a.setEndValue(1.0)
        self.a.setDuration(3800)
        self.a.setLoopCount(-1)
        self.a.valueChanged.connect(self._s)
        self.a.start()

    def _s(self, v):
        self.t = float(v)
        self.update()

    def paintEvent(self, e):
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)
        p.scale(UI_K, UI_K)
        c = QPointF(110, 110)
        s = 1 + 0.05 * math.sin(self.t * 2 * math.pi)
        g = QRadialGradient(c, 105 * s)
        g.setColorAt(0, QColor(255, 106, 26, 150))
        g.setColorAt(0.55, QColor(255, 154, 60, 45))
        g.setColorAt(1, QColor(0, 0, 0, 0))
        p.setPen(Qt.PenStyle.NoPen)
        p.setBrush(g)
        p.drawEllipse(c, 105 * s, 105 * s)
        p.setBrush(Qt.BrushStyle.NoBrush)
        a2 = int(80 + 70 * math.sin(self.t * 2 * math.pi + 1))
        p.setPen(QPen(QColor(255, 106, 26, a2), 1.4))
        p.drawEllipse(c, 66 * s, 66 * s)
        p.setPen(QPen(QColor(255, 154, 60, 70), 1.0))
        p.drawEllipse(c, 82 * s, 82 * s)
        core = QLinearGradient(c.x() - 36, c.y() - 36, c.x() + 36, c.y() + 36)
        core.setColorAt(0, QColor(ACCENT1))
        core.setColorAt(1, QColor(ACCENT2))
        p.setPen(Qt.PenStyle.NoPen)
        p.setBrush(core)
        p.drawEllipse(c, 38, 38)
        f = self.font()
        f.setPointSize(24)
        f.setBold(True)
        p.setFont(f)
        p.setPen(QColor("#ffffff"))
        p.drawText(QRectF(c.x() - 38, c.y() - 38, 76, 76), Qt.AlignmentFlag.AlignCenter, "✦")


class EmptyState(QWidget):
    def __init__(self, on_open):
        super().__init__()
        self.setObjectName("page")
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        v = QVBoxLayout(self)
        v.setAlignment(Qt.AlignmentFlag.AlignCenter)
        v.setSpacing(12)
        v.addWidget(Orb(), 0, Qt.AlignmentFlag.AlignCenter)
        t = QLabel("جاهز للانطلاق")
        t.setStyleSheet("font-size:28px;font-weight:700;")
        t.setAlignment(Qt.AlignmentFlag.AlignCenter)
        s = QLabel("افتح لوحة البروفايلات من السهم الجانبي،\nاختار الدولة وشغّل جلسة سحابية جديدة")
        s.setStyleSheet(f"color:{MUTED};font-size:14px;")
        s.setAlignment(Qt.AlignmentFlag.AlignCenter)
        b = FxButton("افتح البروفايلات", h=44)
        b.setFixedWidth(220)
        b.clicked.connect(on_open)
        v.addWidget(t)
        v.addWidget(s)
        v.addSpacing(10)
        v.addWidget(b, 0, Qt.AlignmentFlag.AlignCenter)


# ===================================================== اختيار الدولة (كل الدول)
class CountryPicker(QWidget):
    def __init__(self):
        super().__init__()
        lay = QVBoxLayout(self)
        lay.setContentsMargins(0, 0, 0, 0)
        lay.setSpacing(8)
        self.combo = QComboBox()
        self.combo.setEditable(True)
        self.combo.setInsertPolicy(QComboBox.InsertPolicy.NoInsert)
        self.combo.setMaxVisibleItems(14)
        self.combo.addItem("✎  كود مخصص (اكتب الكود بنفسك)", CUSTOM)
        for code in COUNTRY_ORDER:
            self.combo.addItem(f"{COUNTRIES[code]}  ·  {code.upper()}", code)
        comp = QCompleter(self.combo.model(), self.combo)
        comp.setCaseSensitivity(Qt.CaseSensitivity.CaseInsensitive)
        comp.setFilterMode(Qt.MatchFlag.MatchContains)
        comp.setCompletionMode(QCompleter.CompletionMode.PopupCompletion)
        self.combo.setCompleter(comp)
        self.custom = QLineEdit()
        self.custom.setPlaceholderText("كود الدولة  مثال:  us  /  gb  /  ae")
        self.custom.setMaxLength(3)
        self.custom.setLayoutDirection(Qt.LayoutDirection.LeftToRight)
        self.custom.hide()
        lay.addWidget(self.combo)
        lay.addWidget(self.custom)
        self.combo.currentTextChanged.connect(self._sync)

    def _is_custom(self):
        return self.combo.findText(self.combo.currentText()) == 0

    def _sync(self, _=None):
        c = self._is_custom()
        self.custom.setVisible(c)

    def code(self):
        txt = self.combo.currentText()
        idx = self.combo.findText(txt)
        if idx > 0:
            return self.combo.itemData(idx)
        raw = self.custom.text() if idx == 0 else txt
        raw = raw.strip().lower()
        return raw if re.fullmatch(r"[a-z]{2,3}", raw) else None

    def set_code(self, code):
        idx = self.combo.findData(code)
        if idx > 0:
            self.combo.setCurrentIndex(idx)
        else:
            self.combo.setCurrentIndex(0)
            self.custom.setText(code or "")
        self._sync()


# ============================================================ زرار صغير (إيموجي/نص)
class GlyphBtn(Hover):
    def __init__(self, text, w=30, hover=None):
        super().__init__(text)
        self.hover_col = hover
        self.setFixedSize(w, HEADER_H)

    def paintEvent(self, e):
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)
        if not self.isEnabled():
            p.setOpacity(0.35)
        h = self._h
        p.setPen(Qt.PenStyle.NoPen)
        p.setBrush(QColor(255, 255, 255, int(28 * h)))
        k = UI_K
        p.drawRoundedRect(QRectF(self.rect()).adjusted(1, 5 * k, -1, -5 * k), 6 * k, 6 * k)
        txt = self.text()
        f = self.font()
        f.setPixelSize(max(1, round((15 if len(txt) <= 1 else 11) * k)))
        f.setBold(len(txt) > 1)
        p.setFont(f)
        p.setPen(QColor(self.hover_col or ACCENT2) if h > 0.5 else QColor("#aeb6ca"))
        p.drawText(self.rect(), Qt.AlignmentFlag.AlignCenter, txt)


# ===================== شاشة المتصفح السحابي: Ctrl+عجلة / Ctrl +,-,0 للزوم و Ctrl+V للصق
class ZoomView(QWebEngineView):
    zoomStep = pyqtSignal(int)
    zoomReset = pyqtSignal()
    pasteRequested = pyqtSignal()
    resized = pyqtSignal()
    uiZoomStep = pyqtSignal(int)          # Alt + عجلة / Alt +,-  = تكبير واجهة الأداة كلها
    uiZoomReset = pyqtSignal()
    contextRequested = pyqtSignal(QPoint)  # كليك يمين جوه شاشة المتصفح السحابي

    def __init__(self):
        super().__init__()
        self._rc = 0.0
        self.installEventFilter(self)
        self.hook()

    def hook(self):
        """الودجت الداخلي بتاع الـ WebEngine هو اللي بيستلم الكيبورد والعجلة."""
        fp = self.focusProxy()
        if fp is not None:
            fp.installEventFilter(self)
        for c in self.findChildren(QWidget):
            c.installEventFilter(self)

    def event(self, e):
        if e.type() == QEvent.Type.ChildAdded:
            c = e.child()
            if c.isWidgetType():
                c.installEventFilter(self)
        return super().event(e)

    def resizeEvent(self, e):
        super().resizeEvent(e)
        self.resized.emit()

    def contextMenuEvent(self, e):
        e.accept()      # منيو Qt الافتراضي بدله منيو الأداة (بيتعرض من eventFilter)

    def eventFilter(self, obj, ev):
        t = ev.type()
        mods = ev.modifiers() if hasattr(ev, "modifiers") else Qt.KeyboardModifier.NoModifier
        ctrl = bool(mods & Qt.KeyboardModifier.ControlModifier)
        alt = bool(mods & Qt.KeyboardModifier.AltModifier) and not ctrl
        if t == QEvent.Type.MouseButtonRelease and ev.button() == Qt.MouseButton.RightButton:
            now = time.monotonic()
            if now - self._rc > 0.25:
                self._rc = now
                gp = ev.globalPosition().toPoint()
                QTimer.singleShot(0, lambda gp=gp: self.contextRequested.emit(gp))
            return False          # الحدث يكمل للمتصفح السحابي عادي
        if alt and t == QEvent.Type.Wheel:
            d = ev.angleDelta().y()
            if d:
                self.uiZoomStep.emit(1 if d > 0 else -1)
            return True
        if alt and t == QEvent.Type.KeyPress:
            k = ev.key()
            if k in (Qt.Key.Key_Plus, Qt.Key.Key_Equal):
                self.uiZoomStep.emit(1)
                return True
            if k in (Qt.Key.Key_Minus, Qt.Key.Key_Underscore):
                self.uiZoomStep.emit(-1)
                return True
            if k == Qt.Key.Key_0:
                self.uiZoomReset.emit()
                return True
        if ctrl and t == QEvent.Type.Wheel:
            d = ev.angleDelta().y()
            if d:
                self.zoomStep.emit(1 if d > 0 else -1)
            return True
        if ctrl and t == QEvent.Type.KeyPress:
            k = ev.key()
            if k == Qt.Key.Key_V:
                self.pasteRequested.emit()
                return True
            if k in (Qt.Key.Key_Plus, Qt.Key.Key_Equal):
                self.zoomStep.emit(1)
                return True
            if k in (Qt.Key.Key_Minus, Qt.Key.Key_Underscore):
                self.zoomStep.emit(-1)
                return True
            if k == Qt.Key.Key_0:
                self.zoomReset.emit()
                return True
        return False


# ================================================================== صفحة جلسة
class SessionPage(QWidget):
    def __init__(self, shell, info, title, url, cookies, code=""):
        super().__init__()
        self.setLayoutDirection(Qt.LayoutDirection.LeftToRight)
        self.shell, self.sid = shell, info["id"]
        self.name, self.code = title, code
        self.cdp_url, self.live_url, self.cookies_raw = info["cdp_url"], info["live_url"], cookies
        self.url_text = url
        self.started = time.time()
        self.stopping = False
        self._lvl = -1
        self._loading = False
        self.chip_text, self.chip_css = "⏱ --:--", ""
        self.zoom = max(ZMIN, min(ZMAX, SETTINGS.value("zoom", 1.0, type=float)))

        v = QVBoxLayout(self)
        v.setContentsMargins(0, 0, 0, 0)
        v.setSpacing(0)
        self.view = ZoomView()
        self.view.page().setBackgroundColor(QColor("#090b10"))
        self.view.loadStarted.connect(self._ls)
        self.view.loadFinished.connect(self._lf)
        self.view.zoomStep.connect(self.zoom_by)
        self.view.zoomReset.connect(lambda: self.set_zoom(1.0))
        self.view.pasteRequested.connect(self.paste)
        self.view.contextRequested.connect(self.show_menu)
        self.view.uiZoomStep.connect(shell.ui_zoom_by)
        self.view.uiZoomReset.connect(lambda: shell.set_ui_scale(1.0))
        self.view.resized.connect(lambda: self.shell.page_changed(self))
        self.view.setZoomFactor(self.zoom)
        self.view.setUrl(QUrl(self.view_url()))
        v.addWidget(self.view, 1)

        self.timer = QTimer(self)
        self.timer.timeout.connect(self.tick)
        self.timer.start(1000)
        self.tick()
        self.keep = QTimer(self)             # بيرجّع اتصال الحماية لو وقع
        self.keep.timeout.connect(lambda: runner.submit(runner.ensure(self.cdp_url)))
        self.keep.start(20000)

    def view_url(self):
        return live_view_url(self.live_url, SETTINGS.value("ui_false", False, type=bool),
                             SETTINGS.value("fit1", False, type=bool))

    def reload_live(self):
        self.view.setUrl(QUrl(self.view_url()))

    def show_menu(self, gp):
        m = QMenu(self)
        def act(text, fn):
            m.addAction(text).triggered.connect(fn)
        act("📋  نسخ", lambda: self._ctx("copy"))
        act("📥  لصق", self.paste)
        act("☑  تحديد الكل", lambda: self._ctx("selectall"))
        m.addSeparator()
        act("◀  رجوع", lambda: self._ctx("back"))
        act("▶  تقدم", lambda: self._ctx("forward"))
        act("⟳  تحديث الصفحة", lambda: self._ctx("reload"))
        m.addSeparator()
        act("🔗  نسخ لينك الصفحة", lambda: self._ctx("url"))
        act("＋  تاب جديد", lambda: self._ctx("newtab"))
        act("🌐  فتح الجلسة في المتصفح الخارجي", lambda: QDesktopServices.openUrl(QUrl(self.live_url)))
        m.exec(gp)

    def _ctx(self, action):
        pill = self.shell.pill

        def ok(r):
            if action in ("copy", "url"):
                if r:
                    QApplication.clipboard().setText(r)
                    pill.flash("✓ اتنسخ", "ok")
                else:
                    pill.flash("مفيش نص متحدد", "err")

        runner.submit(runner.ctx_action(self.cdp_url, action), ok=ok,
                      err=lambda e: pill.flash(f"خطأ: {(str(e).strip().splitlines() or [repr(e)])[0][:100]}", "err"))

    def _ls(self):
        if not self._loading:
            self._loading = True
            self.shell.progress.begin()

    def _lf(self, _):
        self.view.setZoomFactor(self.zoom)      # بعض التنقلات بترجّع الزوم 100%
        self.view.hook()
        if self._loading:
            self._loading = False
            self.shell.progress.end()

    # ------------------------------------------------------------ زوم / لصق
    def set_zoom(self, z):
        self.zoom = max(ZMIN, min(ZMAX, round(z, 2)))
        self.view.setZoomFactor(self.zoom)
        SETTINGS.setValue("zoom", self.zoom)
        self.shell.page_changed(self)

    def zoom_by(self, steps):
        self.set_zoom(self.zoom + steps * ZSTEP)

    def paste(self):
        txt = QApplication.clipboard().text()
        if not txt:
            self.shell.pill.flash("الكليب بورد فاضي", "err")
            return
        runner.submit(
            runner.paste(self.cdp_url, txt),
            ok=lambda _: self.shell.pill.flash("✓ تم اللصق", "ok"),
            err=lambda e: self.shell.pill.flash(f"فشل اللصق: {e}", "err"))

    def remaining(self):
        return int(MAX_SESSION_MIN * 60 - (time.time() - self.started))

    def tick(self):
        r = self.remaining()
        if r <= 0:
            self.stop()
            return
        self.chip_text = f"⏱ {r // 60:02d}:{r % 60:02d}"
        lvl = 0 if r > 900 else (1 if r > 300 else 2)
        if lvl != self._lvl:
            self._lvl = lvl
            fg, bg = [("#2ee6a6", "rgba(46,230,166,.12)"),
                      ("#ffc857", "rgba(255,200,87,.13)"),
                      ("#ff6b86", "rgba(255,77,109,.16)")][lvl]
            self.chip_css = f"color:{fg};background:{bg};border-radius:11px;font-weight:700;font-size:11px;"
        self.shell.page_changed(self)

    def go(self, inject=False):
        u = self.url_text.strip()
        if u and not re.match(r"^\w+://", u):
            u = "https://" + u
            self.url_text = u
            self.shell.url.setText(u)
        self.shell.progress.begin()
        runner.submit(
            runner.apply(self.cdp_url, u, self.cookies_raw, inject=bool(inject)),
            ok=lambda _: (self.shell.progress.end(), self.shell.pill.flash("✓ تم", "ok")),
            err=lambda e: (self.shell.progress.end(), self.shell.pill.flash(f"خطأ: {e}", "err")))

    def stop(self):
        if self.stopping:
            return
        self.stopping = True
        self.shell.sync_header()
        self.shell.pill.flash("جاري الإيقاف…", "info")
        self.shell.progress.begin()
        runner.submit(runner.stop_session(self.sid), ok=self._stopped, err=self._failed)

    def _stopped(self, _):
        self.shell.progress.end()
        self.timer.stop()
        self.keep.stop()
        runner.submit(runner.forget(self.cdp_url))
        self.shell.session_stopped(self)

    def _failed(self, e):
        self.shell.progress.end()
        self.stopping = False
        self.shell.sync_header()
        QMessageBox.warning(self.shell, "فشل الإيقاف", f"الجلسة لسه شغالة! جرب تاني.\n{e}")


# =================================================================== الهيدر
class Header(QWidget):
    def __init__(self, shell):
        super().__init__()
        self.shell = shell
        self.setFixedHeight(HEADER_H)
        self.setLayoutDirection(Qt.LayoutDirection.LeftToRight)

    def paintEvent(self, e):
        QPainter(self).fillRect(self.rect(), QColor("#16181d"))

    def mousePressEvent(self, e):
        if e.button() == Qt.MouseButton.LeftButton and self.shell.windowHandle():
            self.shell.windowHandle().startSystemMove()

    def mouseDoubleClickEvent(self, e):
        self.shell.toggle_max()


# ================================================================ النافذة الأساسية
QSS = """
* { font-family: "Segoe UI","Tajawal","Cairo","Noto Sans Arabic",sans-serif; font-size:12px; color:#e8ecf5; }
QWidget#shell { background:#0b0e15; border:1px solid #ff6a1a; }
QScrollArea { background:transparent; border:none; }
QWidget#vp, QWidget#pg { background:transparent; }
QLineEdit#urlbar { background:#0c0d10; border:1px solid #23262d; border-radius:12px; padding:2px 12px;
  color:#aeb4c2; font-size:11px; selection-background-color:#ff6a1a; }
QLineEdit#urlbar:hover { border-color:#3a3f4a; }
QLineEdit#urlbar:focus { border:1px solid #ff6a1a; color:#ffffff; background:#0c0d10; }
QWidget#status { background:#0b0d11; border-top:1px solid #1a1d24; }
QWidget#status QLabel { font-size:11px; color:#8a93a8; }
QWidget#page { background:#090b10; }
QStackedWidget { background:#090b10; }
QWidget#tbar { background:#0e1220; border-bottom:1px solid #1a2132; }
QWidget#dIn { background:#0d1119; border-left:1px solid #1b2233; }
QLabel { background:transparent; }
QLabel#h { font-size:11px; color:#8a93a8; font-weight:700; }
QLineEdit, QPlainTextEdit, QComboBox {
  background:#121724; border:1px solid #232b3d; border-radius:10px; padding:8px 12px;
  selection-background-color:#ff6a1a; }
QLineEdit:hover, QPlainTextEdit:hover, QComboBox:hover { border-color:#34405a; }
QLineEdit:focus, QPlainTextEdit:focus, QComboBox:focus { border:1px solid #ff6a1a; background:#141a2a; }
QPlainTextEdit { padding:8px; }
QComboBox { padding:7px 12px; }
QComboBox::drop-down { border:none; width:30px; }
QComboBox::down-arrow { image:none; width:0; height:0; margin-right:12px;
  border-left:4px solid transparent; border-right:4px solid transparent; border-top:5px solid #8a93a8; }
QComboBox QAbstractItemView { background:#121724; border:1px solid #2a3347; border-radius:8px; padding:4px;
  selection-background-color:rgba(255,106,26,.45); outline:0; }
QListWidget { background:transparent; border:none; outline:0; }
QListWidget::item { background:rgba(255,255,255,.035); border:1px solid transparent; border-radius:10px;
  padding:10px 12px; margin:2px 0; }
QListWidget::item:hover { background:rgba(255,255,255,.08); }
QListWidget::item:selected { color:#fff; border:1px solid rgba(255,106,26,.65);
  background:qlineargradient(x1:0,y1:0,x2:1,y2:0, stop:0 rgba(255,106,26,.32), stop:1 rgba(255,154,60,.14)); }
QScrollBar:vertical { background:transparent; width:8px; margin:2px; }
QScrollBar::handle:vertical { background:#2a3347; border-radius:4px; min-height:30px; }
QScrollBar::handle:vertical:hover { background:#3a4764; }
QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical { height:0; }
QCheckBox { spacing:8px; color:#8a93a8; }
QCheckBox::indicator { width:16px; height:16px; border-radius:5px; border:1px solid #34405a; background:#121724; }
QCheckBox::indicator:checked { background:#ff6a1a; border-color:#ff6a1a; }
QTabBar { background:transparent; }
QTabBar::tab { background:rgba(255,255,255,.045); color:#aab3c8; padding:2px 4px 2px 10px; margin:5px 2px;
  border-radius:10px; min-width:70px; border:1px solid transparent; font-size:11px; }
QTabBar::tab:hover { background:rgba(255,255,255,.09); }
QTabBar::tab:selected { color:#fff; border:1px solid rgba(255,106,26,.6);
  background:qlineargradient(x1:0,y1:0,x2:1,y2:0, stop:0 rgba(255,106,26,.38), stop:1 rgba(255,154,60,.22)); }
QMenu { background:#121724; border:1px solid #2a3347; border-radius:8px; padding:4px; }
QMenu::item { padding:6px 22px; border-radius:6px; }
QMenu::item:selected { background:rgba(255,106,26,.35); }
QMenu::item:disabled { color:#5c6479; }
QMenu::separator { height:1px; background:#232b3d; margin:4px 8px; }
QToolTip { background:#151a25; color:#e8ecf5; border:1px solid #2a3347; padding:5px 8px; border-radius:6px; }
QMessageBox, QDialog { background:#0f1320; }
QMessageBox QPushButton { background:#1a2133; border:1px solid #2a3347; border-radius:8px; padding:6px 18px; min-width:72px; }
QMessageBox QPushButton:hover { border-color:#ff6a1a; }
"""


def lbl(text):
    l = QLabel(text)
    l.setObjectName("h")
    return l


class Shell(QWidget):
    def __init__(self):
        super().__init__()
        self.setObjectName("shell")
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        self.setWindowTitle("BU Cloud Browser")
        self.setWindowFlags(Qt.WindowType.FramelessWindowHint | Qt.WindowType.Window)
        self.setMouseTracking(True)
        self.setMinimumSize(720, 460)
        self.resize(max(720, SETTINGS.value("win_w", 1280, type=int)),
                    max(460, SETTINGS.value("win_h", 780, type=int)))

        self.profiles = load_json(PROFILES_FILE, [])
        self.tools = load_json(TOOLS_FILE, [])
        self.pin_btns = []
        self.cur = -1
        self.pages = []
        self.drawer_open = True

        root = QVBoxLayout(self)
        root.setContentsMargins(EDGE, EDGE, EDGE, EDGE)
        root.setSpacing(0)

        # ---------- الهيدر الرفيع: [اسم الجلسة · الدولة] [اللينك] [أدوات] [نافذة]
        hdr = Header(self)
        hl = QHBoxLayout(hdr)
        hl.setContentsMargins(12, 0, 0, 0)
        hl.setSpacing(3)
        mark = QLabel("✦")
        mark.setStyleSheet(f"color:{ACCENT1};font-size:15px;")
        self.title_lbl = QLabel("BU Cloud")
        self.title_lbl.setStyleSheet(f"color:{ACCENT1};font-weight:800;font-size:12px;letter-spacing:1px;")
        for w in (mark, self.title_lbl):
            w.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents, True)
        self.tabbar = QTabBar()
        self.tabbar.setDrawBase(False)
        self.tabbar.setExpanding(False)
        self.tabbar.setElideMode(Qt.TextElideMode.ElideRight)
        self.tabbar.setCursor(Qt.CursorShape.PointingHandCursor)
        self.tabbar.currentChanged.connect(self.on_tab)
        self.tabbar.hide()

        self.url = QLineEdit()
        self.url.setObjectName("urlbar")
        self.url.setFixedHeight(22)
        self.url.setMinimumWidth(120)
        self.url.setPlaceholderText("اكتب اللينك واضغط Enter…")
        self.url.setLayoutDirection(Qt.LayoutDirection.LeftToRight)
        self.url.textEdited.connect(self._url_edited)
        self.url.returnPressed.connect(lambda: self._do(lambda p: p.go(False)))

        def gb(text, tip, w=30, hover=None):
            b = GlyphBtn(text, w, hover)
            b.setToolTip(tip)
            return b

        self.b_paste = gb("📋", "لصق من الكليب بورد داخل المتصفح  (Ctrl+V)")
        self.b_zout = gb("−", "تصغير شاشة المتصفح  (Ctrl + -  أو  Ctrl + عجلة)", 26)
        self.b_zoom = gb("100%", "رجوع لـ 100%  (Ctrl+0)", 44)
        self.b_zin = gb("+", "تكبير شاشة المتصفح  (Ctrl + +  أو  Ctrl + عجلة)", 26)
        self.b_ck = gb("🍪", "حقن الكوكيز + فتح اللينك")
        self.b_ext = gb("🔗", "فتح الجلسة في المتصفح الخارجي")
        self.chip = QLabel("⏱ --:--")
        self.chip.setProperty("_dynss", True)
        self.chip.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.chip.setFixedSize(84, 22)
        self.b_stop = gb("⏹", "إيقاف الجلسة", 30, "#ff4d6d")
        self.sess_btns = [self.b_paste, self.b_zout, self.b_zoom, self.b_zin, self.b_ck, self.b_ext, self.b_stop]
        self.b_paste.clicked.connect(lambda: self._do(lambda p: p.paste()))
        self.b_zout.clicked.connect(lambda: self._do(lambda p: p.zoom_by(-1)))
        self.b_zin.clicked.connect(lambda: self._do(lambda p: p.zoom_by(1)))
        self.b_zoom.clicked.connect(lambda: self._do(lambda p: p.set_zoom(1.0)))
        self.b_ck.clicked.connect(lambda: self._do(lambda p: p.go(True)))
        self.b_ext.clicked.connect(lambda: self._do(lambda p: QDesktopServices.openUrl(QUrl(p.live_url))))
        self.b_stop.clicked.connect(lambda: self._do(lambda p: p.stop()))

        gear = IconBtn("gear", 36)
        gear.setToolTip("الإعدادات")
        gear.clicked.connect(lambda: self.set_drawer(True, SEC_SETTINGS))
        b_min, b_max, b_close = IconBtn("min"), IconBtn("max"), IconBtn("close")
        b_min.clicked.connect(self.showMinimized)
        b_max.clicked.connect(self.toggle_max)
        b_close.clicked.connect(self.close)

        hl.addWidget(mark)
        hl.addWidget(self.title_lbl)
        hl.addSpacing(6)
        hl.addWidget(self.tabbar)
        hl.addSpacing(4)
        hl.addWidget(self.url, 1)
        hl.addSpacing(4)
        self.pins = QWidget()                      # الأدوات المثبتة (زي الإكستنشن)
        pl_ = QHBoxLayout(self.pins)
        pl_.setContentsMargins(0, 0, 0, 0)
        pl_.setSpacing(2)
        hl.addWidget(self.pins)
        self.b_tools = gb("🧩", "الأدوات المثبتة (JavaScript)", 30)
        self.b_tools.clicked.connect(self.tools_menu)
        hl.addWidget(self.b_tools)
        hl.addSpacing(2)
        for w in (self.b_paste, self.b_zout, self.b_zoom, self.b_zin, self.b_ck, self.b_ext):
            hl.addWidget(w)
        hl.addSpacing(2)
        hl.addWidget(self.chip)
        hl.addWidget(self.b_stop)
        hl.addSpacing(4)
        hl.addWidget(gear)
        hl.addWidget(b_min)
        hl.addWidget(b_max)
        hl.addWidget(b_close)
        root.addWidget(hdr)

        self.progress = ProgressLine()      # الخط البرتقالي تحت الهيدر
        root.addWidget(self.progress)

        # ---------- الجسم: [الجلسات][سهم][الدرج]
        body = QWidget()
        body.setLayoutDirection(Qt.LayoutDirection.LeftToRight)
        bl = QHBoxLayout(body)
        bl.setContentsMargins(0, 0, 0, 0)
        bl.setSpacing(0)
        self.stack = QStackedWidget()
        self.stack.addWidget(EmptyState(lambda: self.set_drawer(True, 0)))
        self.handle = EdgeHandle()
        self.handle.clicked.connect(lambda: self.set_drawer(not self.drawer_open))
        self.drawer = QWidget()
        self.drawer.setFixedWidth(int(DRAWER_W * UI_K))
        self.drawer.setProperty("_noscale", True)
        self.dIn = QWidget(self.drawer)
        self.dIn.setObjectName("dIn")
        self.dIn.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        self.dIn.setLayoutDirection(Qt.LayoutDirection.RightToLeft)
        self.drawer.resizeEvent = lambda e: self.dIn.setGeometry(0, 0, int(DRAWER_W * UI_K), self.drawer.height())
        self._build_drawer()
        bl.addWidget(self.stack, 1)
        bl.addWidget(self.handle)
        bl.addWidget(self.drawer)
        root.addWidget(body, 1)

        # ---------- شريط الحالة السفلي
        self.status = QWidget()
        self.status.setObjectName("status")
        self.status.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        self.status.setFixedHeight(STATUS_H)
        self.status.setLayoutDirection(Qt.LayoutDirection.LeftToRight)
        sl = QHBoxLayout(self.status)
        sl.setContentsMargins(10, 0, 10, 0)
        sl.setSpacing(10)
        self.st_left, self.st_right = QLabel(), QLabel()
        self.pill = Pill()
        sl.addWidget(self.st_left)
        sl.addWidget(self.pill, 1)
        sl.addWidget(self.st_right)
        root.addWidget(self.status)

        self.d_anim = QVariantAnimation(self)
        self.d_anim.setDuration(300)
        self.d_anim.setEasingCurve(QEasingCurve.Type.OutCubic)
        self.d_anim.valueChanged.connect(lambda v: self.drawer.setFixedWidth(int(v)))

        QShortcut(QKeySequence("Ctrl+B"), self).activated.connect(lambda: self.set_drawer(not self.drawer_open))
        for keys, fn in (("Ctrl+=", lambda p: p.zoom_by(1)), ("Ctrl++", lambda p: p.zoom_by(1)),
                         ("Ctrl+-", lambda p: p.zoom_by(-1)), ("Ctrl+0", lambda p: p.set_zoom(1.0))):
            QShortcut(QKeySequence(keys), self).activated.connect(lambda fn=fn: self._do(fn))

        for keys, fn in (("Alt+=", lambda: self.ui_zoom_by(1)), ("Alt++", lambda: self.ui_zoom_by(1)),
                         ("Alt+-", lambda: self.ui_zoom_by(-1)), ("Alt+0", lambda: self.set_ui_scale(1.0))):
            QShortcut(QKeySequence(keys), self).activated.connect(fn)

        self.refresh_list()
        self.rebuild_pinned()
        self.sync_header()
        apply_ui_scale(self, UI_K)
        if not get_api_key():
            QTimer.singleShot(400, lambda: (self.set_drawer(True, SEC_SETTINGS),
                                            self.pill.flash("ضيف الـ API Key الأول", "info")))
        else:
            threading.Thread(target=stop_all_sync, daemon=True).start()  # بقايا جلسات قديمة

    # -------------------------------------------- الهيدر / شريط الحالة حسب الجلسة الحالية
    def cur_page(self):
        i = self.tabbar.currentIndex()
        return self.pages[i] if 0 <= i < len(self.pages) else None

    def _do(self, fn):
        p = self.cur_page()
        if p:
            fn(p)

    def _url_edited(self, t):
        p = self.cur_page()
        if p:
            p.url_text = t

    def on_tab(self, i):
        self.stack.setCurrentIndex(i + 1 if 0 <= i < len(self.pages) else 0)
        p = self.cur_page()
        self.url.setText(p.url_text if p else "")
        self.sync_header()

    def sync_header(self):
        p = self.cur_page()
        for w in self.sess_btns:
            w.setEnabled(p is not None)
        self.b_stop.setEnabled(p is not None and not p.stopping)
        for b in self.pin_btns:
            b.setEnabled(p is not None)
        self.url.setEnabled(p is not None)
        self.tabbar.setVisible(self.tabbar.count() > 1)
        self.title_lbl.setText(f"{p.name} · {p.code.upper()}" if p else "BU Cloud")
        self.page_changed(p)

    def page_changed(self, page):
        """بيتنادى كل ثانية وعند الزوم/تغيير الحجم - بيحدّث الشريط لو دي الجلسة الحالية."""
        p = self.cur_page()
        if page is not None and page is not p:
            return
        if p is None:
            self.chip.setText("⏱ --:--")
            self.chip.setStyleSheet(scale_px("color:#8a93a8;background:rgba(255,255,255,.05);border-radius:11px;font-size:11px;"))
            self.b_zoom.setText("100%")
            self.st_left.setText("جاهز")
            self.st_right.setText("")
            return
        self.chip.setText(p.chip_text)
        self.chip.setStyleSheet(scale_px(p.chip_css))
        z = int(round(p.zoom * 100))
        self.b_zoom.setText(f"{z}%")
        c = p.code.upper()
        self.st_left.setText(f"●  {c}  ·  {COUNTRIES.get(p.code, '')}  ·  {p.name}")
        vw, vh = int(p.view.width() / p.zoom), int(p.view.height() / p.zoom)
        self.st_right.setText(f"{vw}×{vh}   ·   Zoom {z}%")

    # ---------------------------------------------------------- بناء الدرج
    def _build_drawer(self):
        v = QVBoxLayout(self.dIn)
        v.setContentsMargins(14, 12, 14, 12)
        v.setSpacing(10)
        self.seg = Segmented(["البروفايلات", "الأدوات", "الإعدادات"])
        self.seg.changed.connect(self.show_section)
        v.addWidget(self.seg)
        self.dpages = QStackedWidget()
        self.dpages.setStyleSheet("QStackedWidget{background:transparent;}")
        v.addWidget(self.dpages, 1)

        # ---- البروفايلات
        pp = QWidget()
        pl = QVBoxLayout(pp)
        pl.setContentsMargins(0, 0, 0, 0)
        pl.setSpacing(8)
        row = QHBoxLayout()
        self.new_name = QLineEdit()
        self.new_name.setPlaceholderText("اسم بروفايل جديد…")
        self.new_name.returnPressed.connect(self.new_profile)
        b_new = FxButton("＋", h=38)
        b_new.setFixedWidth(46)
        b_new.clicked.connect(self.new_profile)
        row.addWidget(self.new_name, 1)
        row.addWidget(b_new)
        pl.addLayout(row)
        self.listw = QListWidget()
        self.listw.setMinimumHeight(110)
        self.listw.currentRowChanged.connect(self.on_row)
        pl.addWidget(self.listw, 1)
        b_del = FxButton("حذف البروفايل المحدد", "ghost", 32)
        b_del.clicked.connect(self.delete_profile)
        pl.addWidget(b_del)
        pl.addWidget(lbl("الدولة  (ابحث بالاسم أو الكود)"))
        self.country = CountryPicker()
        pl.addWidget(self.country)
        pl.addWidget(lbl("اللينك"))
        self.f_url = QLineEdit()
        self.f_url.setPlaceholderText("https://…")
        self.f_url.setLayoutDirection(Qt.LayoutDirection.LeftToRight)
        pl.addWidget(self.f_url)
        pl.addWidget(lbl("الكوكيز  (JSON أو name=value; …)"))
        self.f_cookies = QPlainTextEdit()
        self.f_cookies.setFixedHeight(72)
        self.f_cookies.setLayoutDirection(Qt.LayoutDirection.LeftToRight)
        pl.addWidget(self.f_cookies)
        r2 = QHBoxLayout()
        b_save = FxButton("حفظ", "ghost", 44)
        b_save.setFixedWidth(86)
        b_save.clicked.connect(self.save_current)
        self.b_run = FxButton("▶  تشغيل الجلسة", h=44)
        self.b_run.clicked.connect(self.run_profile)
        r2.addWidget(b_save)
        r2.addWidget(self.b_run, 1)
        pl.addLayout(r2)
        self.dpages.addWidget(self._scroll(pp))

        # ---- الأدوات المثبتة
        self.dpages.addWidget(self._scroll(self._tools_page()))

        # ---- الإعدادات
        sp = QWidget()
        sl = QVBoxLayout(sp)
        sl.setContentsMargins(0, 0, 0, 0)
        sl.setSpacing(10)
        sl.addWidget(lbl("Browser Use API Key"))
        self.key_edit = QLineEdit(get_api_key())
        self.key_edit.setEchoMode(QLineEdit.EchoMode.Password)
        self.key_edit.setPlaceholderText("bu_…")
        self.key_edit.setLayoutDirection(Qt.LayoutDirection.LeftToRight)
        sl.addWidget(self.key_edit)
        show = QCheckBox("إظهار المفتاح")
        show.toggled.connect(lambda c: self.key_edit.setEchoMode(
            QLineEdit.EchoMode.Normal if c else QLineEdit.EchoMode.Password))
        sl.addWidget(show)
        b_key = FxButton("حفظ المفتاح", h=44)
        b_key.clicked.connect(self.save_key)
        sl.addWidget(b_key)
        self.key_state = QLabel()
        self.key_state.setProperty("_dynss", True)
        sl.addWidget(self.key_state)
        self._key_state()
        sl.addSpacing(4)
        sl.addWidget(lbl("حجم واجهة الأداة كلها"))
        ur = QHBoxLayout()
        b_um = FxButton("−", "ghost", 36)
        b_um.setFixedWidth(46)
        b_um.clicked.connect(lambda: self.ui_zoom_by(-1))
        self.ui_lbl = QLabel(f"{int(round(UI_K * 100))}%")
        self.ui_lbl.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.ui_lbl.setStyleSheet("font-weight:700;")
        b_up = FxButton("＋", "ghost", 36)
        b_up.setFixedWidth(46)
        b_up.clicked.connect(lambda: self.ui_zoom_by(1))
        b_ur = FxButton("100%", "ghost", 36)
        b_ur.setFixedWidth(62)
        b_ur.clicked.connect(lambda: self.set_ui_scale(1.0))
        ur.addWidget(b_um)
        ur.addWidget(self.ui_lbl, 1)
        ur.addWidget(b_up)
        ur.addWidget(b_ur)
        sl.addLayout(ur)
        hint = QLabel("اختصار: اضغط Alt واستخدم عجلة الماوس (أو + / - / 0)\n"
                      "زوم صفحة المتصفح السحابي لوحده بيفضل Ctrl")
        hint.setWordWrap(True)
        hint.setStyleSheet(f"color:{MUTED};")
        sl.addWidget(hint)

        sl.addSpacing(4)
        sl.addWidget(lbl("عرض الشاشة السحابية"))
        self.c_ui = QCheckBox("إلغاء التابات وشريط المتصفح   (ui=false)")
        self.c_ui.setChecked(SETTINGS.value("ui_false", False, type=bool))
        self.c_fit = QCheckBox("ملاءمة مساحة العرض   (fit=1)")
        self.c_fit.setChecked(SETTINGS.value("fit1", False, type=bool))
        self.c_ui.toggled.connect(self.live_opts_changed)
        self.c_fit.toggled.connect(self.live_opts_changed)
        sl.addWidget(self.c_ui)
        sl.addWidget(self.c_fit)

        sl.addSpacing(4)
        sl.addWidget(lbl("حماية الهوية  (للجلسات الجديدة)"))
        self.c_tz = QCheckBox("مطابقة التوقيت واللغة والموقع لدولة الـ IP")
        self.c_tz.setChecked(SETTINGS.value("guard_tz", True, type=bool))
        self.c_tz.toggled.connect(lambda c: SETTINGS.setValue("guard_tz", c))
        sl.addWidget(self.c_tz)
        self.rtc = QComboBox()
        self.rtc.addItem("WebRTC: استبدال الـ IP بـ IP البروكسي", "replace")
        self.rtc.addItem("WebRTC: حظر كامل", "block")
        self.rtc.addItem("WebRTC: بدون تدخل", "off")
        self.rtc.setCurrentIndex(max(0, self.rtc.findData(SETTINGS.value("webrtc_mode", "replace"))))
        self.rtc.currentIndexChanged.connect(lambda _: SETTINGS.setValue("webrtc_mode", self.rtc.currentData()))
        sl.addWidget(self.rtc)
        b_diag = FxButton("🔍  فحص الجلسة الحالية (توقيت / IP / WebRTC)", "ghost", 38)
        b_diag.clicked.connect(self.diagnose)
        sl.addWidget(b_diag)

        info = QLabel("• أقصى مدة للجلسة ساعتين وبتتقفل تلقائيا.\n"
                      "• قفل الأداة بيوقف كل الجلسات فورا.\n"
                      "• إيقاف الجلسة بيوقف احتساب الرصيد فعليا.")
        info.setWordWrap(True)
        info.setStyleSheet(f"color:{MUTED};line-height:160%;")
        sl.addSpacing(8)
        sl.addWidget(info)
        sl.addStretch(1)
        b_all = FxButton("⏹  إيقاف كل الجلسات الآن", "danger", 44)
        b_all.clicked.connect(self.stop_everything)
        sl.addWidget(b_all)
        self.dpages.addWidget(self._scroll(sp))

    @staticmethod
    def _scroll(w):
        sa = QScrollArea()
        sa.setWidgetResizable(True)
        sa.setFrameShape(QFrame.Shape.NoFrame)
        sa.setHorizontalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOff)
        sa.viewport().setObjectName("vp")
        w.setObjectName("pg")
        sa.setWidget(w)
        w.setAutoFillBackground(False)
        sa.viewport().setAutoFillBackground(False)
        return sa

    def _key_state(self):
        ok = bool(get_api_key())
        self.key_state.setText("✓  المفتاح محفوظ" if ok else "⚠  لسه مفيش مفتاح")
        self.key_state.setStyleSheet(scale_px(f"color:{'#2ee6a6' if ok else '#ffc857'};font-weight:600;"))

    # ------------------------------------------------------------ الدرج / تنقل
    def show_section(self, i):
        self.dpages.setCurrentIndex(i)
        fade_in(self.dpages.currentWidget())

    def set_drawer(self, open_, section=None):
        if section is not None and self.seg.idx != section:
            self.seg.set_index(section)
            self.show_section(section)
        self.drawer_open = open_
        self.handle.set_open(open_)
        self.d_anim.stop()
        self.d_anim.setStartValue(float(self.drawer.width()))
        self.d_anim.setEndValue(float(DRAWER_W * UI_K if open_ else 0))
        self.d_anim.start()

    def save_key(self):
        SETTINGS.setValue("api_key", self.key_edit.text().strip())
        self._key_state()
        self.pill.flash("✓ تم حفظ المفتاح", "ok")

    # --------------------------------------------------------------- بروفايلات
    def _title(self, p):
        return f"{p['name']}   ·   {str(p.get('country', 'us')).upper()}"

    def refresh_list(self, select=0):
        self.listw.blockSignals(True)
        self.listw.clear()
        for p in self.profiles:
            self.listw.addItem(self._title(p))
        self.listw.blockSignals(False)
        self.cur = -1
        if self.profiles:
            i = max(0, min(select, len(self.profiles) - 1))
            self.listw.setCurrentRow(i)
            self.on_row(i)

    def commit(self):
        if 0 <= self.cur < len(self.profiles):
            p = self.profiles[self.cur]
            p["country"] = self.country.code() or p.get("country", "us")
            p["url"] = self.f_url.text().strip()
            p["cookies"] = self.f_cookies.toPlainText().strip()
            item = self.listw.item(self.cur)
            if item:
                item.setText(self._title(p))

    def on_row(self, i):
        self.commit()
        self.cur = i
        if 0 <= i < len(self.profiles):
            p = self.profiles[i]
            self.country.set_code(p.get("country", "us"))
            self.f_url.setText(p.get("url", ""))
            self.f_cookies.setPlainText(p.get("cookies", ""))

    def save_current(self):
        self.commit()
        save_json(PROFILES_FILE, self.profiles)
        self.pill.flash("✓ تم الحفظ", "ok")

    def new_profile(self):
        name = self.new_name.text().strip()
        if not name:
            return
        self.new_name.clear()
        rec = {"name": name, "profile_id": "", "country": "us", "url": "", "cookies": ""}
        self.progress.begin()

        def done(pid):
            self.progress.end()
            rec["profile_id"] = pid
            self._add(rec)
            self.pill.flash("✓ تم إنشاء البروفايل", "ok")

        def fail(e):
            self.progress.end()
            self._add(rec)
            self.pill.flash(f"اتحفظ محلي بس: {e}", "err")

        runner.submit(runner.create_profile(name), ok=done, err=fail)

    def _add(self, rec):
        self.commit()
        self.profiles.append(rec)
        save_json(PROFILES_FILE, self.profiles)
        self.refresh_list(len(self.profiles) - 1)

    def delete_profile(self):
        if not (0 <= self.cur < len(self.profiles)):
            return
        p = self.profiles[self.cur]
        if QMessageBox.question(self, "حذف", f"حذف البروفايل «{p['name']}»؟") != QMessageBox.StandardButton.Yes:
            return
        if p.get("profile_id"):
            runner.submit(runner.delete_profile(p["profile_id"]),
                          err=lambda e: self.pill.flash(f"البروفايل السحابي ما اتحذفش: {e}", "err"))
        i = self.cur
        self.cur = -1
        self.profiles.pop(i)
        save_json(PROFILES_FILE, self.profiles)
        self.refresh_list(i - 1)

    # ------------------------------------------------------------------ تشغيل
    def run_profile(self):
        if not (0 <= self.cur < len(self.profiles)):
            self.pill.flash("اعمل بروفايل الأول", "err")
            return
        code = self.country.code()
        if not code:
            self.pill.flash("اختار دولة أو اكتب كود صحيح", "err")
            return
        if not get_api_key():
            self.set_drawer(True, SEC_SETTINGS)
            self.pill.flash("ضيف الـ API Key الأول", "err")
            return
        self.commit()
        save_json(PROFILES_FILE, self.profiles)
        p = self.profiles[self.cur]
        url = p["url"]
        if url and not re.match(r"^\w+://", url):
            url = "https://" + url
        self.b_run.setEnabled(False)
        self.b_run.setText("جاري التشغيل…")
        self.progress.begin()

        def finish():
            self.progress.end()
            self.b_run.setEnabled(True)
            self.b_run.setText("▶  تشغيل الجلسة")

        def ok(info):
            finish()
            page = SessionPage(self, info, p["name"], url, p["cookies"], code)
            self.pages.append(page)
            self.stack.addWidget(page)
            i = self.tabbar.addTab(f"●  {p['name']} · {code.upper()}")
            btn = MiniClose()
            apply_ui_scale(btn, UI_K, include_root=True)
            btn.clicked.connect(page.stop)
            self.tabbar.setTabButton(i, QTabBar.ButtonPosition.RightSide, btn)
            self.tabbar.setCurrentIndex(i)
            self.sync_header()
            self.set_drawer(False)          # نوسّع الشاشة
            self.pill.flash("✓ الجلسة شغالة" + (f"   ·   {info['note']}" if info.get("note") else ""), "ok")
            if info.get("warn"):
                self.pill.flash(info["warn"], "err")

        def fail(e):
            finish()
            QMessageBox.critical(self, "فشل التشغيل", str(e))

        self.tool_commit()
        runner.submit(runner.create_session(code, p.get("profile_id") or None, url, p["cookies"],
                                            guard=self.guard_opts(), tools=list(self.tools)),
                      ok=ok, err=fail)

    def session_stopped(self, page):
        if page in self.pages:
            i = self.pages.index(page)
            self.pages.pop(i)
            self.tabbar.removeTab(i)
        self.stack.removeWidget(page)
        page.view.setUrl(QUrl("about:blank"))
        page.deleteLater()
        self.on_tab(self.tabbar.currentIndex())
        self.pill.flash("✓ الجلسة اتوقفت فعليا والرصيد وقف", "ok")

    def stop_everything(self):
        for p in list(self.pages):
            p.stop()
        threading.Thread(target=stop_all_sync, daemon=True).start()
        self.pill.flash("بيتم إيقاف كل الجلسات…", "info")

    # ------------------------------------------------ حجم واجهة الأداة كلها
    def ui_zoom_by(self, steps):
        self.set_ui_scale(UI_K + steps * UI_STEP)

    def set_ui_scale(self, k):
        global UI_K
        k = max(UI_MIN, min(UI_MAX, round(k, 2)))
        if abs(k - UI_K) < 1e-6:
            return
        UI_K = k
        SETTINGS.setValue("ui_scale", k)
        QApplication.instance().setStyleSheet(scale_px(QSS, k))
        apply_ui_scale(self, k)
        if self.drawer_open and self.d_anim.state() != QVariantAnimation.State.Running:
            self.drawer.setFixedWidth(int(DRAWER_W * k))
        for w in self.findChildren(Hover):
            w.update()
        self.ui_lbl.setText(f"{int(round(k * 100))}%")
        self.page_changed(self.cur_page())
        self._key_state()
        self.pill.flash(f"حجم الواجهة {int(round(k * 100))}%", "info")

    def wheelEvent(self, e):
        if e.modifiers() & Qt.KeyboardModifier.AltModifier:
            d = e.angleDelta().y()
            if d:
                self.ui_zoom_by(1 if d > 0 else -1)
            e.accept()
            return
        super().wheelEvent(e)

    # ------------------------------------------------ أدوات JavaScript المثبتة
    def _tool_title(self, t):
        return f"{'📌 ' if t.get('pinned') else ''}{t.get('icon') or '•'}  {t.get('name') or 'أداة'}"

    def _tools_page(self):
        tp = QWidget()
        tl = QVBoxLayout(tp)
        tl.setContentsMargins(0, 0, 0, 0)
        tl.setSpacing(8)
        info = QLabel("اكتب أي كود JavaScript (أو لينك) وثبّته، فيظهر في الهيدر زي الإكستنشن. "
                      "الضغطة عليه بتنفذه جوه التاب الظاهر في المتصفح السحابي.")
        info.setWordWrap(True)
        info.setStyleSheet(f"color:{MUTED};line-height:150%;")
        tl.addWidget(info)
        self.tools_list = QListWidget()
        self.tools_list.setMinimumHeight(100)
        self.tools_list.currentRowChanged.connect(self.on_tool_row)
        tl.addWidget(self.tools_list, 1)
        r = QHBoxLayout()
        b_new = FxButton("＋  أداة جديدة", "ghost", 32)
        b_new.clicked.connect(self.tool_new)
        b_del = FxButton("حذف", "ghost", 32)
        b_del.clicked.connect(self.tool_delete)
        r.addWidget(b_new, 1)
        r.addWidget(b_del)
        tl.addLayout(r)
        tl.addWidget(lbl("الاسم  +  الأيقونة"))
        r2 = QHBoxLayout()
        self.t_name = QLineEdit()
        self.t_name.setPlaceholderText("اسم الأداة")
        self.t_icon = QLineEdit()
        self.t_icon.setPlaceholderText("🔥")
        self.t_icon.setMaxLength(2)
        self.t_icon.setFixedWidth(54)
        self.t_icon.setAlignment(Qt.AlignmentFlag.AlignCenter)
        r2.addWidget(self.t_name, 1)
        r2.addWidget(self.t_icon)
        tl.addLayout(r2)
        tl.addWidget(lbl("النوع"))
        self.t_kind = QComboBox()
        self.t_kind.addItem("JavaScript  (يتنفذ في الصفحة الحالية)", "js")
        self.t_kind.addItem("لينك  (يفتح في تاب جديد)", "url")
        tl.addWidget(self.t_kind)
        tl.addWidget(lbl("الكود / اللينك"))
        self.t_code = QPlainTextEdit()
        self.t_code.setFixedHeight(150)
        self.t_code.setLayoutDirection(Qt.LayoutDirection.LeftToRight)
        self.t_code.setStyleSheet("font-family:Consolas,'Cascadia Mono',monospace;")
        self.t_code.setPlaceholderText("// أي كود JS، تقدر تستخدم await و return\n"
                                       "// أو الصق bookmarklet (javascript:…) زي ما هو")
        tl.addWidget(self.t_code)
        self.t_pin = QCheckBox("📌  تثبيت في الهيدر")
        self.t_auto = QCheckBox("⚡  تشغيل تلقائي في كل صفحة (من الجلسة الجاية)")
        tl.addWidget(self.t_pin)
        tl.addWidget(self.t_auto)
        r3 = QHBoxLayout()
        b_save = FxButton("حفظ", "ghost", 44)
        b_save.setFixedWidth(86)
        b_save.clicked.connect(self.tool_save)
        b_run = FxButton("▶  تشغيل الآن", h=44)
        b_run.clicked.connect(self.tool_run_now)
        r3.addWidget(b_save)
        r3.addWidget(b_run, 1)
        tl.addLayout(r3)
        self.tcur = -1
        self.refresh_tools()
        return tp

    def refresh_tools(self, select=0):
        self.tools_list.blockSignals(True)
        self.tools_list.clear()
        for t in self.tools:
            self.tools_list.addItem(self._tool_title(t))
        self.tools_list.blockSignals(False)
        self.tcur = -1
        if self.tools:
            i = max(0, min(select, len(self.tools) - 1))
            self.tools_list.setCurrentRow(i)
            self.on_tool_row(i)
        else:
            for w in (self.t_name, self.t_icon):
                w.clear()
            self.t_code.clear()
            self.t_pin.setChecked(False)
            self.t_auto.setChecked(False)
        self.rebuild_pinned()

    def tool_commit(self):
        if 0 <= self.tcur < len(self.tools):
            t = self.tools[self.tcur]
            t.update(name=self.t_name.text().strip() or "أداة", icon=self.t_icon.text().strip(),
                     kind=self.t_kind.currentData() or "js", code=self.t_code.toPlainText(),
                     pinned=self.t_pin.isChecked(), auto=self.t_auto.isChecked())
            it = self.tools_list.item(self.tcur)
            if it:
                it.setText(self._tool_title(t))

    def on_tool_row(self, i):
        self.tool_commit()
        self.tcur = i
        if 0 <= i < len(self.tools):
            t = self.tools[i]
            self.t_name.setText(t.get("name", ""))
            self.t_icon.setText(t.get("icon", ""))
            self.t_kind.setCurrentIndex(max(0, self.t_kind.findData(t.get("kind", "js"))))
            self.t_code.setPlainText(t.get("code", ""))
            self.t_pin.setChecked(bool(t.get("pinned")))
            self.t_auto.setChecked(bool(t.get("auto")))

    def tool_new(self):
        self.tool_commit()
        self.tools.append({"name": "أداة جديدة", "icon": "🧩", "kind": "js", "code": "",
                           "pinned": True, "auto": False})
        save_json(TOOLS_FILE, self.tools)
        self.refresh_tools(len(self.tools) - 1)
        self.t_name.setFocus()
        self.t_name.selectAll()

    def tool_save(self):
        self.tool_commit()
        save_json(TOOLS_FILE, self.tools)
        self.rebuild_pinned()
        self.pill.flash("✓ اتحفظت الأداة", "ok")

    def tool_delete(self):
        if not (0 <= self.tcur < len(self.tools)):
            return
        t = self.tools[self.tcur]
        if QMessageBox.question(self, "حذف", f"حذف الأداة «{t.get('name')}»؟") != QMessageBox.StandardButton.Yes:
            return
        i = self.tcur
        self.tcur = -1
        self.tools.pop(i)
        save_json(TOOLS_FILE, self.tools)
        self.refresh_tools(i - 1)

    def tool_run_now(self):
        self.tool_commit()
        if 0 <= self.tcur < len(self.tools):
            save_json(TOOLS_FILE, self.tools)
            self.run_tool(self.tools[self.tcur])

    def rebuild_pinned(self):
        lay = self.pins.layout()
        while lay.count():
            w = lay.takeAt(0).widget()
            if w:
                w.setParent(None)
                w.deleteLater()
        self.pin_btns = []
        on = self.cur_page() is not None
        for t in self.tools:
            if not t.get("pinned"):
                continue
            icon = (t.get("icon") or "").strip()[:1] or (t.get("name") or "?").strip()[:1]
            b = GlyphBtn(icon, 28)
            b.setToolTip(t.get("name") or "أداة")
            b.clicked.connect(lambda _=False, t=t: self.run_tool(t))
            b.setEnabled(on)
            lay.addWidget(b)
            apply_ui_scale(b, UI_K, include_root=True)
            self.pin_btns.append(b)

    def tools_menu(self):
        m = QMenu(self)
        for t in self.tools:
            a = m.addAction(self._tool_title(t))
            a.triggered.connect(lambda _=False, t=t: self.run_tool(t))
        if not self.tools:
            m.addAction("مفيش أدوات لسه").setEnabled(False)
        m.addSeparator()
        m.addAction("⚙  إدارة الأدوات…").triggered.connect(lambda: self.set_drawer(True, SEC_TOOLS))
        m.exec(self.b_tools.mapToGlobal(self.b_tools.rect().bottomLeft()))

    def run_tool(self, t):
        p = self.cur_page()
        if not p:
            self.pill.flash("شغّل جلسة الأول", "err")
            return
        name = t.get("name") or "أداة"
        self.progress.begin()

        def ok(r):
            self.progress.end()
            self.pill.flash(f"✓ {name}" + (f"   →   {str(r)[:70]}" if r else ""), "ok")

        def err(e):
            self.progress.end()
            first = (str(e).strip().splitlines() or [repr(e)])[0][:110]
            self.pill.flash(f"✗ {name}: {first}", "err")

        runner.submit(runner.run_tool(p.cdp_url, t), ok=ok, err=err)

    # ------------------------------------------------ خيارات الشاشة والحماية
    def live_opts_changed(self, *_):
        SETTINGS.setValue("ui_false", self.c_ui.isChecked())
        SETTINGS.setValue("fit1", self.c_fit.isChecked())
        for p in self.pages:
            p.reload_live()
        if self.pages:
            self.pill.flash("✓ اتطبقت على الجلسات المفتوحة", "ok")

    def guard_opts(self):
        return {"tz": self.c_tz.isChecked(), "webrtc": self.rtc.currentData() or "replace"}

    def diagnose(self):
        p = self.cur_page()
        if not p:
            self.pill.flash("شغّل جلسة الأول", "err")
            return
        self.progress.begin()
        self.pill.flash("بيفحص الجلسة… (حوالي 6 ثواني)", "info")

        def ok(d):
            self.progress.end()
            ips = set()
            for cand in d.get("rtc") or []:        # العنوان الفعلي بس (الخانة الخامسة) مش raddr
                parts = cand.replace("candidate:", "").split(" ")
                if "typ" in parts and len(parts) > 4 and parts[4] not in ("0.0.0.0", ""):
                    ips.add(parts[4])
            ips = sorted(ips)
            ip, tz, ip_tz = d.get("ip"), d.get("tz"), d.get("ip_tz")
            off = -(d.get("offset") or 0) / 60
            rtc_ok = bool(ips) and all(x == ip for x in ips)
            lines = [
                f"IP الخارج:  {ip or '؟'}   ({d.get('country') or '؟'})",
                f"توقيت المتصفح:  {tz}   (UTC{off:+g})",
                f"توقيت الـ IP:  {ip_tz or '؟'}   " + ("✓ متطابق" if ip_tz and tz == ip_tz else "✗ مختلف"),
                f"اللغة:  {', '.join(d.get('langs') or [])}",
                "WebRTC:  " + (", ".join(ips) if ips else "مفيش IP ظاهر (مقفول)") +
                ("   ✓ نفس الـ IP" if rtc_ok else ("   ✗ فيه IP مختلف" if ips else "")),
            ]
            QMessageBox.information(self, "فحص الهوية", "\n".join(lines))

        def fail(e):
            self.progress.end()
            self.pill.flash(f"فشل الفحص: {(str(e).strip().splitlines() or [repr(e)])[0][:100]}", "err")

        runner.submit(runner.diagnose(p.cdp_url), ok=ok, err=fail)

    # ------------------------------------------------------- نافذة بدون إطار
    def toggle_max(self):
        self.showNormal() if self.isMaximized() else self.showMaximized()

    def changeEvent(self, ev):
        if ev.type() == QEvent.Type.WindowStateChange:
            m = 0 if self.isMaximized() else EDGE
            self.layout().setContentsMargins(m, m, m, m)
            self.setStyleSheet("QWidget#shell{border:none;}" if self.isMaximized() else "")
        super().changeEvent(ev)

    def _hit(self, pos):
        if self.isMaximized():
            return None, None
        m = EDGE + 1
        lf, rt = pos.x() <= m, pos.x() >= self.width() - m
        tp, bt = pos.y() <= m, pos.y() >= self.height() - m
        parts = []
        if lf:
            parts.append(Qt.Edge.LeftEdge)
        if rt:
            parts.append(Qt.Edge.RightEdge)
        if tp:
            parts.append(Qt.Edge.TopEdge)
        if bt:
            parts.append(Qt.Edge.BottomEdge)
        if not parts:
            return None, None
        edges = parts[0]
        for x in parts[1:]:
            edges |= x
        if (lf and tp) or (rt and bt):
            cur = Qt.CursorShape.SizeFDiagCursor
        elif (rt and tp) or (lf and bt):
            cur = Qt.CursorShape.SizeBDiagCursor
        elif lf or rt:
            cur = Qt.CursorShape.SizeHorCursor
        else:
            cur = Qt.CursorShape.SizeVerCursor
        return edges, cur

    def mouseMoveEvent(self, e):
        edges, cur = self._hit(e.position().toPoint())
        if cur:
            self.setCursor(cur)
        else:
            self.unsetCursor()

    def mousePressEvent(self, e):
        edges, _ = self._hit(e.position().toPoint())
        if edges and self.windowHandle():
            self.windowHandle().startSystemResize(edges)

    # --------------------------------- قفل الأداة = إيقاف كل الجلسات فورا
    def closeEvent(self, ev):
        if not self.isMaximized():
            SETTINGS.setValue("win_w", self.width())
            SETTINGS.setValue("win_h", self.height())
        self.hide()              # الشاشة تختفي فورا
        stop_all_sync()          # وإيقاف كل الجلسات بالتوازي قبل ما العملية تقفل
        ev.accept()


def main():
    app = QApplication(sys.argv)
    app.setApplicationName("BU Cloud Browser")
    app.setLayoutDirection(Qt.LayoutDirection.RightToLeft)
    app.setStyleSheet(scale_px(QSS))

    lock = QLockFile(str(APP_DIR / "app.lock"))
    if not lock.tryLock(200):
        QMessageBox.warning(None, "BU Cloud", "الأداة شغالة بالفعل.")
        return 0

    w = Shell()
    w.show()

    atexit.register(stop_all_sync)
    app.aboutToQuit.connect(stop_all_sync)
    signal.signal(signal.SIGINT, lambda *a: app.quit())
    tm = QTimer()
    tm.timeout.connect(lambda: None)
    tm.start(300)

    rc = app.exec()
    lock.unlock()
    return rc


if __name__ == "__main__":
    sys.exit(main())
