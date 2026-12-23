// 缩略图优化：真缩略图 + 懒加载限并发(4) + 失败回退原图 + 预加载下一页
(function () {
  var IMG_RE = /\.(jpe?g|png|webp|gif|avif|bmp)(\?|$)/i;
  var queue = [], running = 0, MAX = 4, preloadToken = 0;
  function isAdminImg(src) {
    return src && src.indexOf('/file/') > -1 && src.indexOf('from=admin') > -1 && IMG_RE.test(src) && src.indexOf('width=') < 0;
  }
  function thumbOf(src) { return src + '&width=400&fallback=original'; }
  function pump() {
    while (running < MAX && queue.length) {
      var job = queue.shift(); if (job.cancelled) continue;
      running++;
      job.run(function () { running--; pump(); });
    }
  }
  function enqueue(run, low) { var j = { run: run, cancelled: false }; low ? queue.push(j) : queue.unshift(j); pump(); return j; }
  function loadImg(img) {
    var orig = img.getAttribute('src');
    if (!isAdminImg(orig) || img.dataset.thumbOpt) return;
    img.dataset.thumbOpt = '1';
    img.removeAttribute('src');
    var io = new IntersectionObserver(function (es) {
      if (!es[0].isIntersecting) return; io.disconnect();
      enqueue(function (done) {
        var tries = 0;
        function attempt(url) {
          img.onload = function () { done(); };
          img.onerror = function () {
            tries++;
            if (tries === 1) attempt(thumbOf(orig));
            else if (tries === 2) attempt(orig);
            else done();
          };
          img.src = url;
        }
        attempt(thumbOf(orig));
      });
    }, { rootMargin: '200px' });
    io.observe(img);
  }
  function scan(root) {
    (root.querySelectorAll ? root.querySelectorAll('img') : []).forEach(loadImg);
  }
  new MutationObserver(function (ms) {
    ms.forEach(function (m) {
      m.addedNodes.forEach(function (n) { if (n.nodeType === 1) { if (n.tagName === 'IMG') loadImg(n); scan(n); } });
      if (m.type === 'attributes' && m.target.tagName === 'IMG') loadImg(m.target);
    });
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  var lastKey = '';
  function preloadNext() {
    var u = new URL(location.href);
    var dir = u.searchParams.get('dir') || '';
    var page = parseInt(u.searchParams.get('page') || '1', 10);
    var key = dir + '|' + page;
    if (key === lastKey || !document.querySelector('img[src*="from=admin"],img[data-thumb-opt]')) return;
    lastKey = key;
    var token = ++preloadToken;
    var idle = window.requestIdleCallback || function (f) { setTimeout(f, 800); };
    idle(function () {
      if (token !== preloadToken) return;
      fetch('/api/manage/list?dir=' + encodeURIComponent(dir) + '&start=' + (page * 15) + '&count=15', { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          var files = (d && (d.files || d.data || [])) || [];
          files.slice(0, 15).forEach(function (f) {
            var name = f.name || f.id || f.fileName; if (!name || !IMG_RE.test(name)) return;
            var src = '/file/' + name.split('/').map(encodeURIComponent).join('/') + '?from=admin&width=400&fallback=original';
            enqueue(function (done) { var i = new Image(); i.onload = i.onerror = done; i.src = src; }, true);
          });
        }).catch(function () {});
    });
  }
  setInterval(preloadNext, 2000);
  scan(document);
})();
