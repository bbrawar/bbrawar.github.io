/* DOI → BibTeX converter.
   Fetches BibTeX from doi.org content negotiation (works for Crossref and DataCite/arXiv DOIs),
   falls back to the Crossref API, then cleans and normalises every entry. */
(function (root) {
  "use strict";

  /* ---------- Parsing ---------- */

  // Pull DOIs out of any text: bare DOIs, doi: prefixes and doi.org links. Duplicates removed.
  function extractDois(text) {
    var re = /10\.\d{4,9}\/[^\s"'<>,;]+/gi, seen = {}, out = [], m;
    text = (text || "").replace(/%2F/gi, "/");
    while ((m = re.exec(text))) {
      var doi = m[0].replace(/[.)\]}]+$/, "");
      try { doi = decodeURIComponent(doi); } catch (e) {}
      var k = doi.toLowerCase();
      if (!seen[k]) { seen[k] = true; out.push(doi); }
    }
    return out;
  }

  // Parse one BibTeX entry into { type, key, fields: [[name, value], ...] }. Returns null if it isn't BibTeX.
  function parseEntry(text) {
    text = (text || "").trim();
    var head = /^@\s*([a-zA-Z]+)\s*[{(]\s*([^,\s]*)\s*,/.exec(text);
    if (!head) return null;
    var i = head[0].length, n = text.length, fields = [];
    while (i < n) {
      while (i < n && /[\s,]/.test(text[i])) i++;
      var nm = /^([A-Za-z][\w:.+-]*)\s*=\s*/.exec(text.slice(i));
      if (!nm) break;
      i += nm[0].length;
      var value = "";
      if (text[i] === "{") {
        var depth = 0, start = i + 1;
        for (; i < n; i++) {
          if (text[i] === "\\") { i++; continue; }
          if (text[i] === "{") depth++;
          else if (text[i] === "}" && --depth === 0) break;
        }
        value = text.slice(start, i); i++;
      } else if (text[i] === '"') {
        var s = ++i;
        while (i < n && text[i] !== '"') { if (text[i] === "\\") i++; i++; }
        value = text.slice(s, i); i++;
      } else {
        var b = /^[^,}\s]+/.exec(text.slice(i));
        value = b ? b[0] : ""; i += value.length;
      }
      fields.push([nm[1].toLowerCase(), value]);
    }
    return fields.length ? { type: head[1].toLowerCase(), key: head[2], fields: fields } : null;
  }

  /* ---------- Cleaning ---------- */

  var ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—" };
  function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (all, e) {
      if (e[0] === "#") return String.fromCharCode(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : +e.slice(1));
      return ENTITIES.hasOwnProperty(e.toLowerCase()) ? ENTITIES[e.toLowerCase()] : all;
    });
  }

  function cleanValue(name, v) {
    v = decodeEntities(v)
      .replace(/<sub>(.*?)<\/sub>/gi, "$$_{$1}$$")      // M<sub>W</sub> -> M$_{W}$
      .replace(/<sup>(.*?)<\/sup>/gi, "$$^{$1}$$")
      .replace(/<mml:math[\s\S]*?<\/mml:math>/gi, function (m) { return m.replace(/<[^>]+>/g, ""); })
      .replace(/<[^>]+>/g, "")                          // drop remaining tags (<i>, <scp>, …)
      .replace(/\s+/g, " ")
      .trim();
    if (name !== "url" && name !== "doi") v = v.replace(/(^|[^\\])&/g, "$1\\&").replace(/(^|[^\\])%/g, "$1\\%");
    if (name === "pages") v = v.replace(/\s*[–—-]+\s*/g, "--");
    if (name === "author" || name === "editor") v = v.replace(/,\s{2,}/g, ", ");
    if (name === "doi") v = v.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
    return v;
  }

  var ORDER = ["title", "author", "editor", "journal", "booktitle", "series", "year", "month", "volume", "number",
               "pages", "articleno", "publisher", "address", "edition", "issn", "isbn", "doi", "url", "eprint",
               "archiveprefix", "primaryclass", "keywords", "note", "copyright"];
  var DROP = { copyright: 1, language: 1, abstract: 1 };
  var DISPLAY = { archiveprefix: "archivePrefix", primaryclass: "primaryClass" };

  function stripAccents(s) {
    return (s.normalize ? s.normalize("NFD") : s).replace(/[̀-ͯ]/g, "")
      .replace(/\\[`'^"~=.uvHtcdbk]\s*\{?([a-zA-Z])\}?/g, "$1");
  }

  // Readable, LaTeX-safe key: firstauthorYYYYfirstword, e.g. brawar2025imaging.
  function makeKey(entry, doi) {
    var get = function (n) { for (var j = 0; j < entry.fields.length; j++) if (entry.fields[j][0] === n) return entry.fields[j][1]; return ""; };
    var first = get("author").split(/\s+and\s+/i)[0] || "";
    var family = first.indexOf(",") > -1 ? first.split(",")[0] : first.trim().split(/\s+/).pop() || "";
    family = stripAccents(family).replace(/[{}\\]/g, "").replace(/[^A-Za-z]/g, "").toLowerCase();
    var year = (get("year").match(/\d{4}/) || [""])[0];
    var STOP = { a: 1, an: 1, the: 1, on: 1, of: 1, in: 1, for: 1, and: 1, to: 1, with: 1, using: 1, from: 1 };
    var words = stripAccents(get("title")).replace(/[{}\\$]/g, "").toLowerCase().match(/[a-z0-9]+/g) || [];
    var word = ""; for (var w = 0; w < words.length; w++) if (!STOP[words[w]]) { word = words[w]; break; }
    var key = family + year + word;
    return key || ("doi" + doi.replace(/[^A-Za-z0-9]+/g, "_"));
  }

  // Normalise one raw BibTeX string. usedKeys keeps citation keys unique across a batch.
  function normalize(raw, doi, usedKeys) {
    var e = parseEntry(raw);
    if (!e) return null;
    var map = {};
    e.fields.forEach(function (f) { if (!DROP[f[0]] && f[1].trim() !== "") map[f[0]] = cleanValue(f[0], f[1]); });
    if (!map.doi) map.doi = doi;
    addArxivFields(map, doi);
    if (!map.url) map.url = "https://doi.org/" + map.doi;
    var key = makeKey({ fields: Object.keys(map).map(function (k) { return [k, map[k]]; }) }, doi);
    usedKeys = usedKeys || {};
    if (usedKeys[key]) { var c = 98; while (usedKeys[key + String.fromCharCode(c)]) c++; key += String.fromCharCode(c); }
    usedKeys[key] = true;
    var names = Object.keys(map).sort(function (a, b) {
      var ia = ORDER.indexOf(a), ib = ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || (a < b ? -1 : 1);
    });
    var width = Math.max.apply(null, names.map(function (n) { return n.length; }));
    return "@" + e.type + "{" + key + ",\n" + names.map(function (n) {
      var bare = n === "month" && /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)$/i.test(map[n]);
      return "  " + (DISPLAY[n] || n) + new Array(width - n.length + 2).join(" ") + "= " + (bare ? map[n].toLowerCase() : "{" + map[n] + "}");
    }).join(",\n") + "\n}";
  }

  /* ---------- arXiv ---------- */

  // arXiv DOIs look like 10.48550/arXiv.2607.01045 (new IDs) or 10.48550/arXiv.hep-th/9901001 (old IDs).
  function arxivId(doi) {
    var m = /^10\.48550\/arxiv\.(.+)$/i.exec(doi || "");
    return m ? m[1].replace(/v\d+$/i, "").toLowerCase() : null;   // arXiv IDs are lowercase
  }

  // Add the fields biblatex/natbib use to cite preprints: eprint, archivePrefix, primaryClass.
  function addArxivFields(map, doi) {
    var id = arxivId(map.doi) || arxivId(doi);
    if (!id) return;
    map.eprint = id;
    map.archiveprefix = "arXiv";
    if (!map.primaryclass) {
      // DataCite lists categories in keywords, e.g. "Instrumentation and Methods for Astrophysics (astro-ph.IM)".
      var cat = /\(([a-z-]+(?:\.[A-Za-z-]+)?)\)/.exec(map.keywords || "");
      if (!cat && /^[a-z-]+\/\d{7}$/.test(id)) cat = [null, id.split("/")[0]];   // old-style IDs carry the archive
      if (cat) map.primaryclass = cat[1];
    }
    map.url = "https://arxiv.org/abs/" + id;
    map.doi = "10.48550/arXiv." + id;
    if (map.publisher === "arXiv") delete map.publisher;   // redundant with archivePrefix
  }

  /* ---------- Fetching ---------- */

  function getText(url, opts) {
    return fetch(url, opts).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    }).then(function (t) {
      if (!/^\s*@/.test(t)) throw new Error("Not BibTeX");   // e.g. an HTML landing page
      return t;
    });
  }

  function fetchBibtex(doi) {
    var path = doi.split("/").map(encodeURIComponent).join("/");
    return getText("https://doi.org/" + path, { headers: { Accept: "application/x-bibtex; charset=utf-8" } })
      .catch(function () {
        return getText("https://api.crossref.org/works/" + encodeURIComponent(doi) + "/transform/application/x-bibtex");
      });
  }

  var api = { arxivId: arxivId, extractDois: extractDois, parseEntry: parseEntry, normalize: normalize, makeKey: makeKey, fetchBibtex: fetchBibtex };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }
  root.doi2bib = api;

  /* ---------- Page wiring ---------- */
  var form = document.getElementById("doi-form");
  if (!form) return;
  var input = document.getElementById("doi"), out = document.getElementById("bibtex"),
      status = document.getElementById("doi-status"),
      copyBtn = document.getElementById("copy-bib"), dlBtn = document.getElementById("download-bib"),
      submitBtn = form.querySelector('button[type="submit"]');

  function setBusy(busy) { submitBtn.disabled = busy; form.setAttribute("aria-busy", String(busy)); }

  function run() {
    var dois = extractDois(input.value);
    if (!dois.length) {
      status.textContent = "No DOI found. A DOI looks like 10.1016/j.asr.2025.07.059.";
      input.focus();
      return;
    }
    setBusy(true); copyBtn.disabled = dlBtn.disabled = true;
    out.textContent = "";
    status.textContent = "Fetching " + dois.length + " entr" + (dois.length > 1 ? "ies" : "y") + "…";
    var used = {}, failed = [];
    Promise.all(dois.map(function (doi) {
      return fetchBibtex(doi).then(function (raw) { return { doi: doi, raw: raw }; }, function () { return { doi: doi, raw: null }; });
    })).then(function (results) {
      var texts = results.map(function (r) {           // normalise in input order so key suffixes are stable
        var bib = r.raw && normalize(r.raw, r.doi, used);
        if (!bib) { failed.push(r.doi); return "% Could not retrieve BibTeX for DOI: " + r.doi; }
        return bib;
      });
      out.textContent = texts.join("\n\n");
      var ok = dois.length - failed.length;
      status.textContent = ok + " of " + dois.length + " entr" + (dois.length > 1 ? "ies" : "y") + " retrieved" +
        (failed.length ? ". Check the DOI(s) marked with % — they may be mistyped or not registered." : ".");
      copyBtn.disabled = dlBtn.disabled = ok === 0;
    }).then(function () { setBusy(false); }, function () { setBusy(false); status.textContent = "Something went wrong. Please try again."; });
  }

  form.addEventListener("submit", function (e) { e.preventDefault(); run(); });
  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); }
  });
  copyBtn.addEventListener("click", function () {
    var text = out.textContent;
    if (root.siteCopy) root.siteCopy(text, "BibTeX copied");
    else if (navigator.clipboard) navigator.clipboard.writeText(text);
  });
  dlBtn.addEventListener("click", function () {
    var blob = new Blob([out.textContent + "\n"], { type: "application/x-bibtex" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "references.bib";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });

  var q = new URLSearchParams(location.search).get("doi");
  if (q) { input.value = q; run(); }
})(typeof window !== "undefined" ? window : this);
