/**
 * Anthology-style DiziBOX provider.
 * Public interface and module layout follow dizimom.js:
 * getStreams(), getCatalog(), getMeta(), cfgReady(), quality sorting,
 * config wrapper, CommonJS and globalThis exports.
 *
 * Only standard HTML5 <video>/<source> media URLs are returned.
 * No protected-player decoding, iframe payload extraction, or access-control bypass.
 */

var __getOwnPropNames = Object.getOwnPropertyNames;
var __commonJS = (cb, mod) => function __require() {
  try { return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports; }
  catch (e) { throw mod = 0, e; }
};
var __async = (__this, __arguments, generator) => new Promise((resolve, reject) => {
  var fulfilled = value => { try { step(generator.next(value)); } catch (e) { reject(e); } };
  var rejected = value => { try { step(generator.throw(value)); } catch (e) { reject(e); } };
  var step = x => x.done ? resolve(x.value) : Promise.resolve(x.value).then(fulfilled, rejected);
  step((generator = generator.apply(__this, __arguments)).next());
});

// src/shared/quality.js
var require_quality = __commonJS({
  "src/shared/quality.js"(exports2, module2) {
    function getQualityScore(s) {
      if (!s || !s.url) return 0;
      var q = ((s.quality || "") + " " + (s.title || "") + " " + (s.name || "")).toLowerCase();
      var score = 0;
      if (/\b(4k|2160p?|uhd)\b/.test(q)) score = 2160;
      else if (/\b(2k|1440p?|qhd)\b/.test(q)) score = 1440;
      else if (/\b(1080p?|fhd)\b/.test(q)) score = 1080;
      else if (/\b(720p?|hd)\b/.test(q)) score = 720;
      else if (/\b(540p?)\b/.test(q)) score = 540;
      else if (/\b(480p?|sd)\b/.test(q)) score = 480;
      else if (/\b(360p?)\b/.test(q)) score = 360;
      else if (/\b(240p?)\b/.test(q)) score = 240;
      if (s.url && /\.mp4(?:[?#]|$)/i.test(s.url) && score) score += 1;
      return score;
    }
    function sortStreamsByQuality(streams) {
      return Array.isArray(streams) ? streams.slice().sort((a, b) => getQualityScore(b) - getQualityScore(a)) : streams;
    }
    module2.exports = { getQualityScore, sortStreamsByQuality };
  }
});

// src/shared/config.js
var require_config = __commonJS({
  "src/shared/config.js"(exports2, module2) {
    var CONFIG_URL = "https://raw.githubusercontent.com/MelihCakir/anthology/main/config.json";
    var CONFIG_TTL_MS = 10 * 60 * 1000, _cfg = null, _cfgTime = 0;
    function loadConfig() {
      var now = Date.now();
      if (_cfg && now - _cfgTime < CONFIG_TTL_MS) return Promise.resolve(_cfg);
      return fetch(CONFIG_URL, { headers: { "Accept": "application/json" } })
        .then(res => { if (!res || !res.ok) throw new Error("config HTTP error"); return res.json(); })
        .then(data => { _cfg = data || {}; _cfgTime = now; return _cfg; })
        .catch(() => { _cfg = null; _cfgTime = now; return null; });
    }
    function val(pathStr) {
      if (!_cfg || !pathStr) return void 0;
      return String(pathStr).split(".").reduce((cur, key) => cur && cur[key], _cfg);
    }
    function wrapAll(obj, pre) {
      var out = {};
      Object.keys(obj).forEach(name => {
        var fn = obj[name];
        out[name] = function() {
          var self = this, args = arguments;
          return (pre ? pre() : Promise.resolve()).then(() => fn.apply(self, args));
        };
      });
      return out;
    }
    module2.exports = { loadConfig, val, wrapAll };
  }
});

// src/dizibox/index.js
var { sortStreamsByQuality } = require_quality();
var { loadConfig, val, wrapAll } = require_config();
var cheerio = require("cheerio-without-node-native");
var BASE_URL = "https://www.dizibox.live";
var TMDB_API_KEY = "PASTE_YOUR_TMDB_V3_API_KEY_HERE";
var HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
  "Referer": BASE_URL + "/"
};
var _cfgReady = null;
function cfgReady() {
  if (!_cfgReady) _cfgReady = loadConfig().then(function() {
    var configured = val("urls.series.dizibox.base");
    if (configured) BASE_URL = String(configured).replace(/\/+$/, "");
    HEADERS.Referer = BASE_URL + "/";
  });
  return _cfgReady;
}
function getText(url, referer) {
  var headers = Object.assign({}, HEADERS);
  if (referer) headers.Referer = referer;
  return fetch(url, { headers }).then(res => {
    if (!res || !res.ok) throw new Error("HTTP " + (res && res.status) + " for " + url);
    return res.text();
  });
}
function getJson(url) {
  return fetch(url, { headers: { Accept: "application/json" } }).then(res => {
    if (!res || !res.ok) throw new Error("TMDB HTTP " + (res && res.status));
    return res.json();
  });
}
function clean(value) {
  return String(value || "").replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&amp;/gi, "&").replace(/&#038;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'").replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ").trim();
}
function absoluteUrl(value, base) {
  var url = String(value || "").trim();
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  if (/^\/\//.test(url)) return "https:" + url;
  if (url.charAt(0) === "/") return BASE_URL + url;
  return String(base || BASE_URL).replace(/\/+$/, "") + "/" + url.replace(/^\/+/, "");
}
function norm(value) {
  return clean(value).toLowerCase().replace(/[ç]/g, "c").replace(/[ğ]/g, "g")
    .replace(/[ı]/g, "i").replace(/[ö]/g, "o").replace(/[ş]/g, "s")
    .replace(/[ü]/g, "u").replace(/[^a-z0-9]+/g, " ").trim();
}
function slugOf(url) { return String(url || "").replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop() || ""; }
function resolveTmdbInfo(id, mediaType) {
  return __async(this, null, function*() {
    try {
      var cleanId = String(id || "").split(":")[0], numericId = cleanId, title = "", origTitle = "";
      if (!TMDB_API_KEY || TMDB_API_KEY.indexOf("PASTE_") === 0) return { title: "", origTitle: "", numericId: cleanId };
      if (cleanId.indexOf("tt") === 0) {
        var found = yield getJson("https://api.themoviedb.org/3/find/" + encodeURIComponent(cleanId) +
          "?api_key=" + encodeURIComponent(TMDB_API_KEY) + "&external_source=imdb_id");
        var item = mediaType === "tv" || mediaType === "series" ? found.tv_results && found.tv_results[0] : found.movie_results && found.movie_results[0];
        if (item) { numericId = item.id; title = item.name || item.title || ""; origTitle = item.original_name || item.original_title || ""; }
      }
      if (!title || !origTitle) {
        var kind = mediaType === "movie" ? "movie" : "tv";
        var data = yield getJson("https://api.themoviedb.org/3/" + kind + "/" + encodeURIComponent(numericId) +
          "?api_key=" + encodeURIComponent(TMDB_API_KEY) + "&language=en-US");
        title = data.name || data.title || title;
        origTitle = data.original_name || data.original_title || origTitle;
      }
      return { title, origTitle, numericId };
    } catch (e) { return { title: "", origTitle: "", numericId: id }; }
  });
}
function pageTitle($, html) {
  return clean($("h1").first().text() || $('meta[property="og:title"]').attr("content") ||
    $("title").first().text() || ((String(html).match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || ""));
}
function posterOf($) {
  var src = $('meta[property="og:image"]').attr("content") ||
    $('meta[name="twitter:image"]').attr("content") ||
    $("article img").first().attr("data-src") || $("article img").first().attr("src") ||
    $(".poster img").first().attr("src") || $(".cat-img img").first().attr("data-src") ||
    $(".cat-img img").first().attr("src") || "";
  return src ? absoluteUrl(src, BASE_URL) : "";
}
function episodeNumber(value) {
  var text = norm(value).replace(/\./g, " ");
  var m = text.match(/(\d{1,2})\s*sezon\s*(\d{1,3})\s*bolum/i) ||
    text.match(/sezon\s*(\d{1,2})\s*bolum\s*(\d{1,3})/i);
  if (m) return { season: Number(m[1]), episode: Number(m[2]) };
  m = text.match(/s\s*(\d{1,2})\s*e\s*(\d{1,3})/i);
  return m ? { season: Number(m[1]), episode: Number(m[2]) } : null;
}
function collectEpisodes($, pageUrl) {
  var videos = [], seen = new Set();
  $("a[href]").each(function(i, el) {
    var a = $(el), href = absoluteUrl(a.attr("href"), pageUrl);
    var label = clean(a.attr("title") || a.text()), slug = slugOf(href);
    if (!/-sezon-.*-bolum-/i.test(href) && !episodeNumber(label + " " + href)) return;
    if (!slug || seen.has(slug)) return;
    var nums = episodeNumber(label + " " + href) || {};
    var sm = href.match(/-(\d+)-sezon-/i), em = href.match(/-(\d+)-bolum(?:-|\/|$)/i);
    var season = nums.season || (sm ? Number(sm[1]) : 1);
    var episode = nums.episode || (em ? Number(em[1]) : 1);
    seen.add(slug);
    videos.push({ id: "dizibox:ep:" + slug, title: label || season + ". Sezon " + episode + ". Bölüm", season, episode });
  });
  videos.sort((a, b) => a.season - b.season || a.episode - b.episode);
  return videos;
}
function findSeriesPage(title) {
  return getText(BASE_URL + "/?s=" + encodeURIComponent(title), BASE_URL + "/").then(function(html) {
    var $ = cheerio.load(html), wanted = norm(title), candidates = [];
    $("a[href]").each(function(i, el) {
      var a = $(el), href = absoluteUrl(a.attr("href"), BASE_URL), label = clean(a.attr("title") || a.text());
      if (!href || href.indexOf(BASE_URL) !== 0 || !label || /-sezon-.*-bolum-/i.test(href)) return;
      if (/\/(category|tag|author|page|wp-content|wp-admin)\//i.test(href)) return;
      var score = norm(label) === wanted ? 3 :
        (norm(label).indexOf(wanted) !== -1 || wanted.indexOf(norm(label)) !== -1 ? 1 : 0);
      if (score) candidates.push({ url: href, title: label, score });
    });
    candidates.sort((a, b) => b.score - a.score);
    if (!candidates.length) throw new Error("DiziBOX series page not found: " + title);
    return candidates[0];
  });
}
function directHtml5Sources(html, pageUrl, title) {
  var $ = cheerio.load(String(html || "")), streams = [];
  $("video, video source, source").each(function(i, el) {
    var node = $(el), src = node.attr("src") || node.attr("data-src");
    if (!src) return;
    var url = absoluteUrl(src, pageUrl);
    if (!/^https?:\/\//i.test(url) || !/\.(mp4|m3u8|m4v|webm)([?#]|$)/i.test(url)) return;
    if (streams.some(s => s.url === url)) return;
    var q = (url.match(/(2160|1440|1080|720|480|360)p?/i) || [])[1];
    streams.push({
      name: "⌜ DiziBOX ⌟", title: title + (q ? " - " + q + "p" : ""),
      url, quality: q ? q + "p" : "Auto", type: /m3u8/i.test(url) ? "hls" : "mp4",
      provider: "dizibox", headers: { Referer: pageUrl, "User-Agent": HEADERS["User-Agent"] }
    });
  });
  return streams;
}
function episodeUrlFromId(id) { return BASE_URL + "/" + String(id || "").replace(/^\/+|\/+$/g, "") + "/"; }

function getStreams(tmdbId, mediaType, seasonNum, episodeNum) {
  return __async(this, null, function*() {
    try {
      if (typeof tmdbId === "object" && tmdbId) {
        mediaType = tmdbId.type || mediaType; seasonNum = tmdbId.season || seasonNum;
        episodeNum = tmdbId.episode || episodeNum; tmdbId = tmdbId.id;
      }
      var raw = String(tmdbId || "");
      if (raw.indexOf(":") !== -1 && !raw.startsWith("dizibox:")) {
        var p = raw.split(":"); if (p.length >= 3) {
          seasonNum = parseInt(p[p.length - 2], 10) || seasonNum;
          episodeNum = parseInt(p[p.length - 1], 10) || episodeNum; raw = p[0];
        }
      }
      if (raw.startsWith("dizibox:ep:")) {
        var ep = episodeUrlFromId(raw.replace("dizibox:ep:", ""));
        var epHtml = yield getText(ep, BASE_URL + "/"), $ep = cheerio.load(epHtml);
        return directHtml5Sources(epHtml, ep, pageTitle($ep, epHtml) || raw);
      }
      if (mediaType && mediaType !== "tv" && mediaType !== "series") return [];
      if (!seasonNum || !episodeNum) return [];
      var info = yield resolveTmdbInfo(raw, "tv");
      var query = info.title || info.origTitle;
      if (!query) return [];
      var show = yield findSeriesPage(query);
      var showHtml = yield getText(show.url, BASE_URL + "/"), $show = cheerio.load(showHtml);
      var wanted = collectEpisodes($show, show.url).filter(v => v.season === Number(seasonNum) && v.episode === Number(episodeNum))[0];
      if (!wanted) return [];
      var url = episodeUrlFromId(wanted.id.replace("dizibox:ep:", ""));
      var html = yield getText(url, show.url), $ep2 = cheerio.load(html);
      return directHtml5Sources(html, url, pageTitle($ep2, html) || wanted.title);
    } catch (e) { console.error("[DiziBOX] getStreams:", e && e.message || e); return []; }
  });
}

function getCatalog(args) {
  return __async(this, null, function*() {
    try {
      var query = args && (args.search || args.query) || args && args.extra && args.extra.search || "";
      var urls = query ? [BASE_URL + "/?s=" + encodeURIComponent(query)] : [BASE_URL + "/diziler/", BASE_URL + "/"];
      var metas = [], seen = new Set();
      for (var url of urls) {
        try {
          var html = yield getText(url, BASE_URL + "/"), $ = cheerio.load(html);
          $("a[href]").each(function(i, el) {
            var a = $(el), href = absoluteUrl(a.attr("href"), BASE_URL);
            var title = clean(a.attr("title") || a.text()).replace(/\s*izle\s*$/i, "").trim();
            var slug = slugOf(href), normalized = norm(title);
            if (!slug || !title || title.length < 2 || seen.has(slug)) return;
            if (href.indexOf(BASE_URL) !== 0 || /-sezon-.*-bolum-/i.test(href)) return;
            if (/\/(category|tag|author|page|wp-content|wp-admin)\//i.test(href)) return;
            if (/^(diziler|iletisim|hakkimizda|gizlilik-politikasi|anasayfa)$/i.test(slug)) return;
            if (query && normalized.indexOf(norm(query)) === -1 && norm(query).indexOf(normalized) === -1) return;
            var card = a.closest("article, .item, .movie-item, .cat-container, .single-item, .poster, li");
            var img = card.find("img").first().attr("data-src") || card.find("img").first().attr("data-lazy-src") || card.find("img").first().attr("src") || "";
            var poster = img ? absoluteUrl(img, href) : "";
            var desc = clean(card.find(".description, .excerpt, .summary, .cat_ozet").first().text());
            seen.add(slug);
            metas.push({ id: "dizibox:show:" + slug, type: "tv", name: title, poster, background: poster,
              genres: ["Series", "DiziBOX"], description: desc || title + " - DiziBOX" });
          });
        } catch (e) { console.log("[DiziBOX] catalog page skipped:", url); }
      }
      return { metas };
    } catch (e) { return { metas: [] }; }
  });
}

function getMeta(args) {
  return __async(this, null, function*() {
    try {
      var rawId = typeof args === "string" ? args : args && args.id || "";
      if (!rawId) return { meta: null };
      if (rawId.startsWith("dizibox:ep:")) {
        var epUrl = episodeUrlFromId(rawId.replace("dizibox:ep:", ""));
        var epHtml = yield getText(epUrl, BASE_URL + "/"), $ep = cheerio.load(epHtml);
        var epTitle = pageTitle($ep, epHtml) || "DiziBOX Episode", epNums = episodeNumber(epTitle) || {};
        var epPoster = posterOf($ep);
        return { meta: { id: rawId, type: "tv", name: epTitle, poster: epPoster, background: epPoster,
          description: epTitle, genres: ["Series", "DiziBOX"],
          videos: [{ id: rawId, title: epTitle, season: epNums.season || 1, episode: epNums.episode || 1 }] } };
      }
      if (rawId.startsWith("dizibox:show:")) {
        var showUrl = episodeUrlFromId(rawId.replace("dizibox:show:", ""));
        var html = yield getText(showUrl, BASE_URL + "/"), $ = cheerio.load(html);
        var title = pageTitle($, html) || rawId.replace("dizibox:show:", "").replace(/-/g, " ");
        var poster = posterOf($);
        var desc = clean($('meta[name="description"]').attr("content") || $(".description, .excerpt, .summary").first().text()) || title + " - DiziBOX";
        return { meta: { id: rawId, type: "tv", name: title, poster, background: poster,
          description: desc, genres: ["Series", "DiziBOX"], videos: collectEpisodes($, showUrl) } };
      }
      return { meta: null };
    } catch (e) { console.error("[DiziBOX] getMeta:", e && e.message || e); return { meta: null }; }
  });
}

var _origGetStreams = getStreams;
getStreams = function() {
  return __async(this, arguments, function*() {
    var streams = yield _origGetStreams.apply(this, arguments);
    return sortStreamsByQuality(streams);
  });
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = wrapAll({ getStreams, getCatalog, getMeta }, cfgReady);
}
if (typeof globalThis !== "undefined") {
  globalThis.getStreams = getStreams;
  globalThis.getCatalog = getCatalog;
  globalThis.getMeta = getMeta;
}
if (typeof globalThis !== "undefined" && typeof module !== "undefined" && module.exports) {
  if (module.exports.getStreams) globalThis.getStreams = module.exports.getStreams;
  if (module.exports.getCatalog) globalThis.getCatalog = module.exports.getCatalog;
  if (module.exports.getMeta) globalThis.getMeta = module.exports.getMeta;
}
