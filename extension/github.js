/* github.js — helpers shared by the service worker.
   Kept free of chrome.* and DOM APIs so it can be unit-checked with plain node. */
'use strict';

var ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeAttr(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
    return ESCAPES[ch];
  });
}

/** UTF-8 safe base64 for the GitHub contents API. */
function toBase64Utf8(input) {
  var bytes = new TextEncoder().encode(String(input == null ? '' : input));
  var chunk = 0x8000;
  var binary = '';
  for (var i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function headEntries(title, description) {
  var safeTitle = escapeAttr(title);
  return [
    {
      html: '<meta name="viewport" content="width=device-width, initial-scale=1">',
      present: /<meta[^>]+name=["']?viewport/i
    },
    {
      html: '<meta property="og:title" content="' + safeTitle + '">',
      present: /<meta[^>]+property=["']?og:title/i
    },
    {
      html: '<meta property="og:description" content="' + escapeAttr(description) + '">',
      present: /<meta[^>]+property=["']?og:description/i
    },
    {
      html: '<meta property="og:type" content="website">',
      present: /<meta[^>]+property=["']?og:type/i
    },
    { html: '<title>' + safeTitle + '</title>', present: /<title[\s>]/i }
  ];
}

var FRAGMENT_RESET =
  '<style>html,body{margin:0;padding:0;min-height:100%}' +
  'body{font-family:system-ui,-apple-system,"Segoe UI",Rubik,Arial,sans-serif;color:#111;background:#fff;line-height:1.5}' +
  '*,*::before,*::after{box-sizing:border-box}</style>';

/**
 * Turns whatever the user pasted into a standalone, shareable page.
 * A bare fragment (<div>…) is wrapped in a document; a full document only
 * gets the missing metadata so the Google Chat link card has a title.
 */
function normalizeHtml(input, options) {
  var opts = options || {};
  var raw = String(input == null ? '' : input).trim();
  if (!raw) throw new Error('לא הודבק קוד HTML.');

  var title = String(opts.title || '').trim() || 'Chat HTML';
  var description = String(opts.description || '').trim() || 'דף אינטראקטיבי שנשלח מ-Google Chat';
  var entries = headEntries(title, description);
  var isDocument = /<!doctype\s+html/i.test(raw) || /<html[\s>]/i.test(raw);

  if (!isDocument) {
    return [
      '<!doctype html>',
      '<html lang="he">',
      '<head>',
      '<meta charset="utf-8">',
      entries.map(function (entry) { return entry.html; }).join('\n'),
      FRAGMENT_RESET,
      '</head>',
      '<body dir="auto">',
      raw,
      '</body>',
      '</html>',
      ''
    ].join('\n');
  }

  var additions = [];
  if (!/<meta[^>]+charset/i.test(raw)) additions.push('<meta charset="utf-8">');
  entries.forEach(function (entry) {
    if (!entry.present.test(raw)) additions.push(entry.html);
  });
  if (!additions.length) return raw;

  var block = additions.join('\n');
  if (/<head[^>]*>/i.test(raw)) {
    return raw.replace(/<head[^>]*>/i, function (match) { return match + '\n' + block; });
  }
  if (/<html[^>]*>/i.test(raw)) {
    return raw.replace(/<html[^>]*>/i, function (match) {
      return match + '\n<head>\n' + block + '\n</head>';
    });
  }
  return '<head>\n' + block + '\n</head>\n' + raw;
}

function slugify(value, fallback) {
  var slug = String(value || '')
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return slug || fallback || 'chat';
}

/** Unique, readable file name: the page never changes once shared. */
function createPageId(title, now) {
  var date = now instanceof Date ? now : new Date();
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var stamp =
    date.getUTCFullYear() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    '-' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds());
  var random = Math.random().toString(36).slice(2, 7);
  return slugify(title, 'chat') + '-' + stamp + '-' + random;
}

function createPagePath(dir, id) {
  var prefix = String(dir || '')
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/{2,}/g, '/');
  return prefix ? prefix + '/' + id + '.html' : id + '.html';
}

/** Where the repo is served from once GitHub Pages is on. */
function pagesBaseUrl(config) {
  var base = String((config && config.baseUrl) || '').trim();
  if (base) return base.replace(/\/+$/, '');
  var owner = String((config && config.owner) || '').toLowerCase();
  var repo = String((config && config.repo) || '');
  if (!owner) return '';
  if (repo.toLowerCase() === owner + '.github.io') return 'https://' + owner + '.github.io';
  return 'https://' + owner + '.github.io/' + repo;
}

function pagePublicUrl(config, path) {
  var encoded = String(path)
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  return pagesBaseUrl(config) + '/' + encoded;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    toBase64Utf8: toBase64Utf8,
    normalizeHtml: normalizeHtml,
    slugify: slugify,
    createPageId: createPageId,
    createPagePath: createPagePath,
    pagesBaseUrl: pagesBaseUrl,
    pagePublicUrl: pagePublicUrl
  };
}
