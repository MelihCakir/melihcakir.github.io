/*
 * CVN-DiziBOX — Nuvio Local Scraper
 * Metadata lookup + direct HTML5 media sources only.
 *
 * Configure TMDB_API_KEY below (or provide a trusted metadata proxy).
 * This scraper intentionally does not bypass access controls, decrypt protected
 * player payloads, defeat anti-bot challenges, or use third-party proxy services.
 */

var CONFIG = {
  BASE_URL: "https://www.dizibox.live",
  TMDB_API_KEY: "0da406c4809720e71d3e02aceb087d4e",
  PROVIDER_NAME: "CVN-DiziBOX",
  USER_AGENT: "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36"
};

function getText(url, referer) {
  var headers = {
    "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
    "User-Agent": CONFIG.USER_AGENT
  };
  if (referer) headers.Referer = referer;
  return fetch(url, { method: "GET", headers: headers }).then(function (response) {
    if (!response.ok) throw new Error("HTTP " + response.status + " for " + url);
    return response.text();
  });
}

function getJson(url) {
  return fetch(url, {
    method: "GET",
    headers: { "Accept": "application/json", "User-Agent": CONFIG.USER_AGENT }
  }).then(function (response) {
    if (!response.ok) throw new Error("TMDB HTTP " + response.status);
    return response.json();
  });
}

function decodeHtml(value) {
  return String(value || "")
    .replace(/&amp;/gi, "&")
    .replace(/&#038;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, function (_, code) {
      return String.fromCharCode(Number(code));
    });
}

function stripTags(value) {
  return decodeHtml(String(value || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function absoluteUrl(value, base) {
  var url = decodeHtml(String(value || "").trim());
  if (!url) return "";
  if (/^https?:\/\//i.test(url)) return url;
  if (/^\/\//.test(url)) return "https:" + url;
  if (url.charAt(0) === "/") return CONFIG.BASE_URL + url;
  return String(base || CONFIG.BASE_URL).replace(/\/+$/, "") + "/" + url.replace(/^\/+/, "");
}

function extractAnchors(html, base) {
  var result = [];
  var re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  var match;
  while ((match = re.exec(String(html || "")))) {
    var href = match[1].match(/\bhref\s*=\s*["']([^"']+)["']/i);
    var title = match[1].match(/\btitle\s*=\s*["']([^"']+)["']/i);
    if (!href) continue;
    result.push({
      url: absoluteUrl(href[1], base),
      title: stripTags(title ? title[1] : ""),
      text: stripTags(match[2])
    });
  }
  return result;
}

function normalize(value) {
  return String(value || "").toLowerCase()
    .replace(/[ç]/g, "c").replace(/[ğ]/g, "g").replace(/[ı]/g, "i")
    .replace(/[ö]/g, "o").replace(/[ş]/g, "s").replace(/[ü]/g, "u")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

function tmdbSeries(tmdbId) {
  if (!CONFIG.TMDB_API_KEY || CONFIG.TMDB_API_KEY.indexOf("PASTE_") === 0) {
    return Promise.reject(new Error("Add your TMDB v3 API key in CONFIG.TMDB_API_KEY."));
  }
  var url = "https://api.themoviedb.org/3/tv/" +
    encodeURIComponent(String(tmdbId)) +
    "?api_key=" + encodeURIComponent(CONFIG.TMDB_API_KEY) +
    "&language=en-US";
  return getJson(url).then(function (data) {
    var title = data.name || data.original_name;
    if (!title) throw new Error("TMDB series title not found.");
    return { title: title, originalTitle: data.original_name || title };
  });
}

function findSeriesPage(title) {
  var searchUrl = CONFIG.BASE_URL + "/?s=" + encodeURIComponent(title);
  return getText(searchUrl, CONFIG.BASE_URL + "/").then(function (html) {
    var anchors = extractAnchors(html, CONFIG.BASE_URL);
    var candidates = anchors.filter(function (a) {
      return /\/diziler\/[^/?#]+\/?$/i.test(a.url) || /\/dizi\/[^/?#]+\/?$/i.test(a.url);
    });
    var wanted = normalize(title);
    candidates.sort(function (a, b) {
      var at = normalize(a.title || a.text);
      var bt = normalize(b.title || b.text);
      return (bt === wanted ? 2 : (bt.indexOf(wanted) !== -1 ? 1 : 0)) -
             (at === wanted ? 2 : (at.indexOf(wanted) !== -1 ? 1 : 0));
    });
    if (!candidates.length) throw new Error("No matching DiziBOX series page found for " + title);
    return candidates[0];
  });
}

function episodeMarker(value) {
  var text = normalize(value).replace(/\./g, " ");
  var m = text.match(/(\d{1,2})\s*sezon\s*(\d{1,3})\s*bolum/i);
  if (m) return { season: Number(m[1]), episode: Number(m[2]) };
  m = text.match(/sezon\s*(\d{1,2})\s*bolum\s*(\d{1,3})/i);
  if (m) return { season: Number(m[1]), episode: Number(m[2]) };
  m = text.match(/s\s*(\d{1,2})\s*e\s*(\d{1,3})/i);
  return m ? { season: Number(m[1]), episode: Number(m[2]) } : null;
}

function findEpisodeUrl(html, season, episode, baseUrl) {
  var anchors = extractAnchors(html, baseUrl);
  var found = anchors.filter(function (a) {
    var marker = episodeMarker(a.title + " " + a.text + " " + a.url);
    return marker && marker.season === Number(season) && marker.episode === Number(episode);
  });
  return found.length ? found[0].url : "";
}

function extractDirectHtml5Sources(html, pageUrl, title) {
  var streams = [];
  var source = String(html || "");
  var re = /<(?:video|source)\b([^>]*)>/gi;
  var match;
  while ((match = re.exec(source))) {
    var attrs = match[1];
    var src = attrs.match(/\b(?:src|data-src)\s*=\s*["']([^"']+)["']/i);
    if (!src) continue;
    var mediaUrl = absoluteUrl(src[1], pageUrl);
    if (!/^https?:\/\//i.test(mediaUrl)) continue;
    if (!/\.(?:mp4|m3u8|m4v|webm)(?:[?#]|$)/i.test(mediaUrl)) continue;
    if (streams.some(function (s) { return s.url === mediaUrl; })) continue;
    var type = /m3u8/i.test(mediaUrl) ? "HLS" : "Direct";
    var quality = (mediaUrl.match(/(2160|1440|1080|720|480|360)p?/i) || [])[1];
    streams.push({
      name: CONFIG.PROVIDER_NAME + " - " + type,
      title: title + (quality ? " - " + quality + "p" : ""),
      url: mediaUrl,
      quality: quality ? quality + "p" : "Auto",
      headers: { Referer: pageUrl }
    });
  }
  return streams;
}

function scrapeEpisodePage(episodeUrl, seriesTitle, season, episode) {
  return getText(episodeUrl, CONFIG.BASE_URL + "/").then(function (html) {
    var pageTitle = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
    var displayTitle = stripTags(pageTitle) ||
      (seriesTitle + " S" + season + "E" + episode);
    var streams = extractDirectHtml5Sources(html, episodeUrl, displayTitle);

    // Some saved pages place the HTML5 video source in the page markup as a bare URL.
    // Accept only a direct media URL in standard video/source elements; do not decode
    // protected player scripts or follow challenge/proxy endpoints.
    if (!streams.length) {
      console.log("[CVN-DiziBOX] No direct HTML5 video/source element on " + episodeUrl);
    }
    return streams;
  });
}

function getStreams(tmdbId, mediaType, season, episode) {
  var parts = String(tmdbId || "").split(":");
  if (parts.length >= 3) {
    season = Number(parts[1]) || season;
    episode = Number(parts[2]) || episode;
    mediaType = "tv";
  }
  if (mediaType !== "tv" || !season || !episode) return Promise.resolve([]);

  return tmdbSeries(parts[0])
    .then(function (series) {
      return findSeriesPage(series.title).then(function (seriesPage) {
        return getText(seriesPage.url, CONFIG.BASE_URL + "/").then(function (seriesHtml) {
          var episodeUrl = findEpisodeUrl(seriesHtml, season, episode, seriesPage.url);
          if (!episodeUrl) {
            // The uploaded DiziBOX sample uses this predictable Turkish URL pattern:
            // /the-simpsons-36-sezon-1-bolum-izle/
            var slug = normalize(series.title).replace(/\\s+/g, "-");
            episodeUrl = CONFIG.BASE_URL + "/" + slug + "-" +
              Number(season) + "-sezon-" + Number(episode) + "-bolum-izle/";
          }
          return scrapeEpisodePage(episodeUrl, series.title, season, episode);
        });
      });
    })
    .catch(function (error) {
      console.error("[CVN-DiziBOX] " + (error && error.message ? error.message : String(error)));
      return [];
    });
}

if (typeof globalThis !== "undefined") globalThis.getStreams = getStreams;
if (typeof module !== "undefined" && module.exports) module.exports = { getStreams: getStreams };
