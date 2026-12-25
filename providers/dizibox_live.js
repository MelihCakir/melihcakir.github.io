/**
 * Anthology - DiziBox.live catalog provider
 * Catalog and metadata discovery only.
 * Stream extraction is intentionally not implemented.
 */

var BASE_URL = "https://www.dizibox.live";
var HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122.0.0.0 Safari/537.36",
  "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
  "Referer": BASE_URL + "/"
};
var _cfgReady = null;

function cfgReady() {
  if (!_cfgReady) {
    _cfgReady = fetch("https://raw.githubusercontent.com/MelihCakir/anthology/main/config.json", {
      headers: { "Accept": "application/json" }
    }).then(function (r) {
      if (!r || !r.ok) return null;
      return r.json();
    }).then(function (cfg) {
      var configured = cfg && cfg.urls && cfg.urls.series &&
        cfg.urls.series.dizibox_live && cfg.urls.series.dizibox_live.base;
      if (configured) BASE_URL = String(configured).replace(/\/+$/, "");
      HEADERS.Referer = BASE_URL + "/";
      return cfg;
    }).catch(function () {
      return null;
    });
  }
  return _cfgReady;
}

function requestText(url, referer) {
  var h = Object.assign({}, HEADERS);
  if (referer) h.Referer = referer;
  return fetch(url, { headers: h }).then(function (r) {
    if (!r || !r.ok) {
      throw new Error("DiziBox HTTP " + (r ? r.status : "no response") + " for " + url);
    }
    return r.text();
  });
}

function decodeHtml(s) {
  return String(s || "")
    .replace(/&amp;/gi, "&")
    .replace(/&#038;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, function (_, n) {
      return String.fromCharCode(Number(n));
    })
    .replace(/&#x([0-9a-f]+);/gi, function (_, n) {
      return String.fromCharCode(parseInt(n, 16));
    });
}

function clean(s) {
  return decodeHtml(String(s || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function abs(url, base) {
  try {
    return new URL(url, base || BASE_URL).href;
  } catch (_) {
    return "";
  }
}

function slug(url) {
  try {
    var u = new URL(url, BASE_URL);
    var parts = u.pathname.replace(/\/+$/, "").split("/");
    return parts.pop() || "";
  } catch (_) {
    return "";
  }
}

function isDiziboxUrl(url) {
  try {
    var host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return host === "dizibox.live";
  } catch (_) {
    return false;
  }
}

function attr(tag, name) {
  var re = new RegExp(name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i");
  var m = String(tag || "").match(re);
  return m ? decodeHtml(m[1] || m[2] || m[3] || "") : "";
}

function pageTitle(html) {
  var s = String(html || "");
  var m = s.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) ||
    s.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)/i) ||
    s.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return clean(m && m[1] || "");
}

function posterOf(html, base) {
  var s = String(html || "");
  var m = s.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i) ||
    s.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)/i) ||
    s.match(/<img[^>]+(?:data-src|data-lazy-src|src)=["']([^"']+)["']/i);
  return m ? abs(decodeHtml(m[1]), base) : "";
}

function descriptionOf(html) {
  var s = String(html || "");
  var m = s.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i);
  if (m) return clean(m[1]);
  m = s.match(/<(?:div|p)[^>]+class=["'][^"']*(?:description|excerpt|summary|overview)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|p)>/i);
  return clean(m && m[1] || "");
}

function normalize(s) {
  return clean(s).toLowerCase()
    .replace(/[ç]/g, "c")
    .replace(/[ğ]/g, "g")
    .replace(/[ı]/g, "i")
    .replace(/[ö]/g, "o")
    .replace(/[ş]/g, "s")
    .replace(/[ü]/g, "u")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cardHtml(html, index) {
  var starts = [
    html.lastIndexOf("<article", index),
    html.lastIndexOf("<li", index),
    html.lastIndexOf('<div class="item', index),
    html.lastIndexOf('<div class="movie', index),
    html.lastIndexOf('<div class="poster', index),
    html.lastIndexOf('<div class="film', index)
  ];
  var start = Math.max.apply(Math, starts);
  if (start < 0) start = Math.max(0, index - 700);

  var possibleEnds = [
    "</article>", "</li>", "</div>"
  ].map(function (endTag) {
    var p = html.indexOf(endTag, index);
    return p < 0 ? -1 : p + endTag.length;
  }).filter(function (n) {
    return n > index;
  });

  var end = possibleEnds.length
    ? Math.min.apply(Math, possibleEnds)
    : Math.min(html.length, index + 1800);

  return html.slice(start, end);
}

function isEpisodePath(path) {
  return /-(?:\d+-)?sezon-.*-(?:\d+-)?bolum(?:-|\/|$)/i.test(path) ||
    /-(?:season|episode)-/i.test(path);
}

function isListingOrUtilityPath(path) {
  return /^\/?$/.test(path) ||
    /^\/(?:category|tag|author|page|wp-content|wp-admin|diziler|filmler)\/?$/i.test(path);
}

function catalogItems(html, pageUrl, mediaType, search) {
  var out = [];
  var seen = {};
  var re = /<a\b[^>]*href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  var m;

  while ((m = re.exec(html))) {
    var openTag = m[0].slice(0, m[0].indexOf(">") + 1);
    var href = abs(m[1] || m[2] || m[3], pageUrl);
    if (!href || !isDiziboxUrl(href)) continue;

    var path = "";
    try {
      path = new URL(href).pathname.toLowerCase();
    } catch (_) {
      continue;
    }

    if (isListingOrUtilityPath(path) || isEpisodePath(path)) continue;

    var card = cardHtml(html, m.index);
    var imageTag = (card.match(/<img\b[^>]*>/i) || [""])[0];
    var label = clean(
      attr(openTag, "title") ||
      attr(openTag, "aria-label") ||
      attr(imageTag, "alt") ||
      m[4]
    );

    if (!label || label.length < 2) {
      label = clean(card);
    }

    label = label
      .replace(/\s*(?:izle|tek parça|full izle)\s*$/i, "")
      .trim();

    if (!label || label.length < 2) continue;
    if (/^(anasayfa|iletişim|iletisim|hakkımızda|hakkimizda|diziler|filmler|izle)$/i.test(label)) continue;

    var idSlug = slug(href);
    if (!idSlug || seen[idSlug]) continue;

    var normalizedLabel = normalize(label);
    if (search) {
      var normalizedSearch = normalize(search);
      if (normalizedLabel.indexOf(normalizedSearch) < 0 &&
          normalizedSearch.indexOf(normalizedLabel) < 0) {
        continue;
      }
    }

    var image = attr(imageTag, "data-src") ||
      attr(imageTag, "data-lazy-src") ||
      attr(imageTag, "data-original") ||
      attr(imageTag, "src");

    var type = mediaType === "movie" ? "movie" : "series";
    seen[idSlug] = true;

    out.push({
      id: "dizibox_live:" + (type === "movie" ? "movie" : "show") + ":" + idSlug,
      type: type,
      name: label,
      poster: image ? abs(image, pageUrl) : null,
      background: image ? abs(image, pageUrl) : null,
      description: clean(card) || label
    });
  }

  return out;
}

function getCatalog(args) {
  return cfgReady().then(function () {
    var search = typeof args === "string" ? args :
      (args && ((args.extra && args.extra.search) || args.search || args.query || args.q)) || "";
    search = String(search || "").trim();

    var catId = String(args && args.id || "").toLowerCase();
    var type = String(args && args.type || "").toLowerCase();

    var wantMovies = catId.indexOf("_movies") >= 0 ||
      catId.indexOf("_filmler") >= 0 || type === "movie";

    var wantSeries = catId.indexOf("_series") >= 0 ||
      catId.indexOf("_diziler") >= 0 || type === "tv" || type === "series";

    if (!wantMovies && !wantSeries) {
      wantMovies = true;
      wantSeries = true;
    }

    var urls = [];
    if (wantMovies) {
      urls.push({
        url: BASE_URL + "/filmler/" + (search ? "?s=" + encodeURIComponent(search) : ""),
        type: "movie"
      });
    }
    if (wantSeries) {
      urls.push({
        url: BASE_URL + "/diziler/" + (search ? "?s=" + encodeURIComponent(search) : ""),
        type: "tv"
      });
    }

    return Promise.all(urls.map(function (entry) {
      return requestText(entry.url, BASE_URL + "/").then(function (html) {
        return catalogItems(html, entry.url, entry.type, search);
      }).catch(function (err) {
        // Keep one failed catalog from breaking the other.
        return [];
      });
    })).then(function (lists) {
      var all = [];
      var seen = {};
      lists.forEach(function (list) {
        list.forEach(function (item) {
          if (!seen[item.id]) {
            seen[item.id] = true;
            all.push(item);
          }
        });
      });

      if (search && wantMovies !== wantSeries) {
        all = all.filter(function (item) {
          return wantMovies ? item.type === "movie" : item.type === "series";
        });
      }

      return { metas: all };
    });
  }).catch(function () {
    return { metas: [] };
  });
}

function episodeNumbers(s) {
  var t = normalize(s);
  var m = t.match(/(\d{1,2})\s*sezon\s*(\d{1,3})\s*bolum/) ||
    t.match(/sezon\s*(\d{1,2})\s*bolum\s*(\d{1,3})/) ||
    t.match(/s\s*(\d{1,2})\s*e\s*(\d{1,3})/);
  return m ? { season: Number(m[1]), episode: Number(m[2]) } : null;
}

function collectEpisodes(html, pageUrl) {
  var videos = [];
  var seen = {};
  var re = /<a\b[^>]*href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  var m;

  while ((m = re.exec(html))) {
    var tag = m[0].slice(0, m[0].indexOf(">") + 1);
    var href = abs(m[1] || m[2] || m[3], pageUrl);
    var label = clean(attr(tag, "title") || m[4]);

    if (!href || !isDiziboxUrl(href)) continue;
    if (!isEpisodePath(href) && !episodeNumbers(label + " " + href)) continue;

    var idSlug = slug(href);
    var nums = episodeNumbers(label + " " + href);
    if (!idSlug || seen[idSlug]) continue;

    var seasonMatch = href.match(/-(\d+)-sezon-/i);
    var episodeMatch = href.match(/-(\d+)-bolum(?:-|\/|$)/i);
    var season = nums ? nums.season : (seasonMatch ? Number(seasonMatch[1]) : 1);
    var episode = nums ? nums.episode : (episodeMatch ? Number(episodeMatch[1]) : 1);

    seen[idSlug] = true;
    videos.push({
      id: "dizibox_live:ep:" + idSlug,
      title: label || season + ". Sezon " + episode + ". Bölüm",
      season: season,
      episode: episode
    });
  }

  videos.sort(function (a, b) {
    return a.season - b.season || a.episode - b.episode;
  });
  return videos;
}

function getMeta(args) {
  return cfgReady().then(function () {
    var id = typeof args === "string" ? args : args && args.id || "";
    var parts = String(id).split(":");

    if (parts.length < 3 || parts[0] !== "dizibox_live") {
      return { meta: null };
    }

    var kind = parts[1];
    var slugPart = parts.slice(2).join(":").replace(/^\/+|\/+$/g, "");
    var url = kind === "movie"
      ? BASE_URL + "/" + slugPart + "/"
      : BASE_URL + "/diziler/" + slugPart + "/";

    return requestText(url, BASE_URL + "/").then(function (html) {
      var title = pageTitle(html) || slugPart.replace(/-/g, " ");
      var poster = posterOf(html, url);
      var description = descriptionOf(html) || title;
      var videos = kind === "movie" ? [] : collectEpisodes(html, url);

      return {
        meta: {
          id: id,
          type: kind === "movie" ? "movie" : "series",
          name: title,
          poster: poster || null,
          background: poster || null,
          description: description,
          genres: ["DiziBox"],
          videos: videos
        }
      };
    }).catch(function () {
      return { meta: null };
    });
  }).catch(function () {
    return { meta: null };
  });
}

// Catalog/metadata only. No stream extraction is implemented.
function getStreams() {
  return Promise.resolve([]);
}

var exported = {
  getCatalog: getCatalog,
  getMeta: getMeta,
  getStreams: getStreams
};

if (typeof module !== "undefined" && module.exports) {
  module.exports = exported;
}
if (typeof globalThis !== "undefined") {
  globalThis.getCatalog = getCatalog;
  globalThis.getMeta = getMeta;
  globalThis.getStreams = getStreams;
}
