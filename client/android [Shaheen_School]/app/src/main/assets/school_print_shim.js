(function () {
  try {
    if (typeof window === 'undefined' || window.__schoolPrintInstalled) return;
    var Cap = window.Capacitor;
    if (!Cap) return;
    var native = false;
    try {
      if (typeof Cap.isNativePlatform === 'function') native = Cap.isNativePlatform();
      else if (typeof Cap.getPlatform === 'function') {
        var p = Cap.getPlatform();
        native = p === 'android' || p === 'ios';
      }
    } catch (e) { return; }
    if (!native) return;

    window.__schoolPrintInstalled = true;

    function plugin() {
      var P = Cap.Plugins && Cap.Plugins.SchoolPrint;
      if (P) return P;
      try {
        if (typeof Cap.registerPlugin === 'function') return Cap.registerPlugin('SchoolPrint');
      } catch (e2) {}
      return null;
    }

    function jobName(title) {
      return String(title || document.title || 'Shaheen School').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80);
    }

    function titleFromHtml(html) {
      var m = String(html || '').match(/<title[^>]*>([^<]*)<\/title>/i);
      return (m && m[1].trim()) || document.title || 'Shaheen School';
    }

    function sendHtml(html, title) {
      var P = plugin();
      if (!P) return Promise.reject(new Error('NO_NATIVE_PRINT'));
      var baseUrl = (window.location && window.location.origin ? window.location.origin : 'https://localhost') + '/';
      var name = jobName(title);
      if (P.beginHtml && P.appendHtml && P.printSession) {
        var id = 'p' + Date.now() + '-' + Math.random().toString(36).slice(2);
        var chunk = 180000;
        return P.beginHtml({ id: id }).then(function () {
          var i = 0;
          function next() {
            if (i >= html.length) {
              return P.printSession({ id: id, jobName: name, baseUrl: baseUrl });
            }
            var part = html.slice(i, i + chunk);
            i += chunk;
            return P.appendHtml({ id: id, chunk: part }).then(next);
          }
          return next();
        });
      }
      if (P.printHtml) return P.printHtml({ html: html, jobName: name, baseUrl: baseUrl });
      return Promise.reject(new Error('NO_NATIVE_PRINT'));
    }

    function printPage() {
      var P = plugin();
      var name = jobName(document.title);
      if (P && P.printWebView) {
        return P.printWebView({ jobName: name });
      }
      return sendHtml('<!DOCTYPE html>' + document.documentElement.outerHTML, name);
    }

    var origPrint = window.print.bind(window);
    window.__schoolOrigPrint = origPrint;
    window.print = function () {
      printPage().catch(function () {
        try { origPrint(); } catch (e3) {}
      });
    };

    var origOpen = window.open.bind(window);
    window.open = function (url, target, features) {
      var href = url == null ? '' : String(url);
      var blank = href === '' || href === 'about:blank';
      if (!blank) return origOpen(url, target, features);
      var html = '';
      var printed = false;
      function run() {
        if (printed || !String(html).trim()) return;
        printed = true;
        sendHtml(html, titleFromHtml(html)).catch(function () {
          try { origPrint(); } catch (e4) {}
        });
      }
      var doc = {
        write: function () { html += Array.prototype.join.call(arguments, ''); },
        writeln: function () { html += Array.prototype.join.call(arguments, '') + '\n'; },
        open: function () { html = ''; printed = false; },
        close: function () { setTimeout(run, 80); },
        body: {},
        head: {},
        documentElement: {},
        getElementById: function () { return null; },
        querySelector: function () { return null; },
        querySelectorAll: function () { return []; }
      };
      return {
        document: doc,
        focus: function () {},
        close: function () {},
        print: run,
        onload: null,
        stop: function () {},
        addEventListener: function () {},
        removeEventListener: function () {},
        opener: window
      };
    };
  } catch (err) {}
})();
