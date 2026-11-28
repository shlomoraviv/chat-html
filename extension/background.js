/* background.js — publishes the pasted HTML to GitHub Pages.
   Runs as a classic MV3 service worker so github.js can be pulled in. */
'use strict';

importScripts('github.js');

var API_ROOT = 'https://api.github.com';
var REPO_FIELDS = ['owner', 'repo'];

var DEFAULTS = {
  token: '',
  owner: '',
  repo: '',
  branch: 'main',
  dir: 'chat',
  baseUrl: '',
  autoSend: true,
  ensurePages: true,
  defaultTitle: ''
};

/* Values baked into the build (config.json + secret.json) act as fallbacks,
   so the extension works out of the box. Anything saved in the options page wins. */
var fileConfigPromise = null;

function loadFileConfig() {
  if (fileConfigPromise) return fileConfigPromise;
  function read(name) {
    return fetch(chrome.runtime.getURL(name), { cache: 'no-store' })
      .then(function (response) {
        return response.ok ? response.json() : {};
      })
      .catch(function () {
        return {};
      });
  }
  fileConfigPromise = Promise.all([read('config.json'), read('secret.json')]).then(function (parts) {
    return Object.assign({}, parts[0], parts[1]);
  });
  return fileConfigPromise;
}

async function getConfig() {
  var stored = await chrome.storage.sync.get(DEFAULTS);
  var file = await loadFileConfig();
  var sources = {};

  function pick(key) {
    var fromStorage = String(stored[key] || '').trim();
    if (fromStorage) {
      sources[key] = 'storage';
      return fromStorage;
    }
    var fromFile = String(file[key] || '').trim();
    if (fromFile) sources[key] = 'file';
    return fromFile;
  }

  var config = {
    token: pick('token'),
    owner: pick('owner'),
    repo: pick('repo'),
    branch: pick('branch') || 'main',
    dir: pick('dir'),
    baseUrl: pick('baseUrl'),
    defaultTitle: pick('defaultTitle'),
    autoSend: stored.autoSend !== false && file.autoSend !== false,
    ensurePages: stored.ensurePages !== false && file.ensurePages !== false
  };
  Object.defineProperty(config, 'sources', { value: sources, enumerable: false });
  return config;
}

function configProblems(config) {
  var problems = [];
  if (!config.token) problems.push('חסר טוקן GitHub');
  REPO_FIELDS.forEach(function (field) {
    if (!config[field]) problems.push(field === 'repo' ? 'חסר שם מאגר' : 'חסר שם משתמש');
  });
  return problems;
}

function GitHubError(message, status, details) {
  this.name = 'GitHubError';
  this.message = message;
  this.status = status;
  this.details = details;
}
GitHubError.prototype = Object.create(Error.prototype);

function explainFailure(error) {
  var status = error && error.status;
  var message = (error && error.message) || 'שגיאה לא ידועה';
  if (status === 401) return 'הטוקן לא תקין או שפג תוקפו.';
  if (status === 403) return 'אין הרשאה (' + message + '). בדוק שלדטוקן יש Contents: Read and write.';
  if (status === 404) return 'לא נמצא (' + message + '). בדוק את שם המשתמש, המאגר והענף.';
  if (status === 409) return 'המאגר ריק. צור במאגר קומיט ראשון (למשל README) ונסה שוב.';
  if (status === 422) return 'הבקשה נדחתה (' + message + ').';
  return message;
}

function repoPath(config, extra) {
  return (
    '/repos/' +
    encodeURIComponent(config.owner) +
    '/' +
    encodeURIComponent(config.repo) +
    (extra || '')
  );
}

function githubFetch(config, method, path, body) {
  var headers = {
    Authorization: 'Bearer ' + config.token,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (body) headers['Content-Type'] = 'application/json';
  return fetch(API_ROOT + path, {
    method: method,
    headers: headers,
    body: body ? JSON.stringify(body) : undefined
  }).then(function (response) {
    return response.text().then(function (text) {
      var data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch (error) {
        data = { message: text.slice(0, 200) };
      }
      if (!response.ok) {
        throw new GitHubError((data && data.message) || 'שגיאה ' + response.status, response.status, data);
      }
      return data;
    });
  });
}

/** Makes sure Pages serves the branch root; reports a mismatch instead of guessing. */
async function ensurePages(config) {
  var info = null;
  try {
    info = await githubFetch(config, 'GET', repoPath(config, '/pages'));
  } catch (error) {
    if (error.status !== 404) throw error;
  }

  if (!info) {
    try {
      await githubFetch(config, 'POST', repoPath(config, '/pages'), {
        source: { branch: config.branch, path: '/' }
      });
      return { status: 'enabled' };
    } catch (error) {
      if (error.status !== 409) {
        if (error.status === 403) return { status: 'no-permission' };
        throw error;
      }
      info = await githubFetch(config, 'GET', repoPath(config, '/pages')).catch(function () {
        return null;
      });
      if (!info) return { status: 'unknown' };
    }
  }

  var source = info.source || {};
  var branch = source.branch || '';
  var path = source.path || '/';
  if ((branch && branch !== config.branch) || (path && path !== '/')) {
    return { status: 'mismatch', source: (branch || '?') + path };
  }
  return { status: 'ready', url: info.html_url || null };
}

/** Waits (briefly) for the Pages build that contains our commit. */
async function waitForBuild(config, sha, timeoutMs) {
  var deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      var build = await githubFetch(config, 'GET', repoPath(config, '/pages/builds/latest'));
      if (build && build.commit === sha && build.status === 'built') return true;
      if (build && build.status === 'errored') return false;
    } catch (error) {
      if (error.status === 404) return false;
    }
    await new Promise(function (resolve) { setTimeout(resolve, 4000); });
  }
  return false;
}

async function publish(payload) {
  var config = await getConfig();
  var problems = configProblems(config);
  if (problems.length) {
    return { ok: false, code: 'NOT_CONFIGURED', error: problems.join(', ') + ' — פתח את הגדרות התוסף.' };
  }

  var title = String(payload.title || config.defaultTitle || '').trim();
  var html = normalizeHtml(payload.html, { title: title });
  var id = createPageId(title || 'chat');
  var path = createPagePath(config.dir, id);

  var result = await githubFetch(
    config,
    'PUT',
    repoPath(config, '/contents/' + encodeURI(path)),
    {
      message: 'chat-html: ' + id,
      content: toBase64Utf8(html),
      branch: config.branch
    }
  );

  var sha = (result && result.commit && result.commit.sha) || null;
  var pages = { status: 'skipped' };
  if (config.ensurePages) {
    try {
      pages = await ensurePages(config);
    } catch (error) {
      pages = { status: 'failed', error: explainFailure(error) };
    }
  }

  var live = sha ? await waitForBuild(config, sha, 20000) : false;

  return {
    ok: true,
    url: pagePublicUrl(config, path),
    editUrl: (result && result.content && result.content.html_url) || null,
    path: path,
    pages: pages,
    live: live
  };
}

async function testConnection() {
  var config = await getConfig();
  var problems = configProblems(config);
  if (problems.length) return { ok: false, error: problems.join(', ') };

  var user = await githubFetch(config, 'GET', '/user');
  var repo = await githubFetch(config, 'GET', repoPath(config));
  var pages = null;
  try {
    pages = await githubFetch(config, 'GET', repoPath(config, '/pages'));
  } catch (error) {
    pages = null;
  }

  return {
    ok: true,
    login: user.login,
    repo: repo.full_name,
    private: repo.private === true,
    baseUrl: pagesBaseUrl(config),
    pages: pages
      ? {
          url: pages.html_url,
          status: pages.status,
          source: pages.source || null
        }
      : null
  };
}

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  var job;
  switch (message && message.type) {
    case 'publish':
      job = publish(message);
      break;
    case 'test':
      job = testConnection();
      break;
    case 'getConfig':
      job = getConfig().then(function (config) {
        return {
          ok: true,
          owner: config.owner,
          repo: config.repo,
          branch: config.branch,
          dir: config.dir,
          baseUrl: config.baseUrl,
          autoSend: config.autoSend,
          ensurePages: config.ensurePages,
          tokenSet: Boolean(config.token),
          tokenFromFile: config.sources.token === 'file',
          effectiveBaseUrl: pagesBaseUrl(config)
        };
      });
      break;
    case 'openOptions':
      job = chrome.runtime.openOptionsPage().then(function () {
        return { ok: true };
      });
      break;
    default:
      sendResponse({ ok: false, error: 'בקשה לא מוכרת: ' + (message && message.type) });
      return false;
  }

  job
    .then(function (response) {
      sendResponse(response);
    })
    .catch(function (error) {
      sendResponse({
        ok: false,
        code: error && error.status ? 'GITHUB_' + error.status : 'ERROR',
        error: explainFailure(error),
        detail: String((error && error.message) || error)
      });
    });

  return true;
});

chrome.action.onClicked.addListener(function () {
  chrome.runtime.openOptionsPage();
});

chrome.runtime.onInstalled.addListener(function (details) {
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});
