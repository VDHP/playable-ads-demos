// Scratch packager for Cocos Creator web-mobile builds -> playable-ad deliverables.
//   1. patches src/settings.json so the Cocos splash screen is skipped
//   2. emits a single self-contained HTML file (embedded virtual FS + fetch/XHR shim)
//   3. emits a zip of the patched folder (index.html at the zip root)
// Usage: node pack.js <build/web-mobile dir> <out dir> <basename>
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const BINARY_EXT = new Set(['.bin', '.png', '.jpg', '.jpeg', '.webp', '.mp3', '.ogg', '.wav']);

function walk (dir, base = dir, out = []) {
    for (const name of fs.readdirSync(dir)) {
        const p = path.join(dir, name);
        const st = fs.statSync(p);
        if (st.isDirectory()) { walk(p, base, out); } else { out.push(path.relative(base, p).split(path.sep).join('/')); }
    }
    return out;
}

function safeInline (code) {
    return code.replace(/<\/script/gi, '<\\/script');
}

// ---------------------------------------------------------------- splash patch
function patchSplash (buildDir) {
    const settingsPath = path.join(buildDir, 'src', 'settings.json');
    if (!fs.existsSync(settingsPath)) { return false; }
    const json = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    if (!json.splashScreen) { return false; }
    json.splashScreen.totalTime = 0;
    fs.writeFileSync(settingsPath, JSON.stringify(json));
    return true;
}

// ---------------------------------------------------------------- single file
const SHIM = `
(function () {
  var VFS = window.__VFS__ || {};
  var VFS_B64 = window.__VFS_B64__ || {};
  function norm (u) {
    u = String(u);
    var i = u.indexOf('://');
    if (i >= 0) {
      u = u.slice(i + 3);
      var slash = u.indexOf('/');
      u = slash >= 0 ? u.slice(slash + 1) : '';
    }
    u = u.split('#')[0].split('?')[0];
    try { u = decodeURIComponent(u); } catch (e) {}
    while (u.slice(0, 2) === './') { u = u.slice(2); }
    while (u.charAt(0) === '/') { u = u.slice(1); }
    return u;
  }
  function lookup (u) {
    var p = norm(u);
    if (Object.prototype.hasOwnProperty.call(VFS, p)) { return { raw: VFS[p], b64: false }; }
    if (Object.prototype.hasOwnProperty.call(VFS_B64, p)) { return { raw: VFS_B64[p], b64: true }; }
    var keys = Object.keys(VFS).concat(Object.keys(VFS_B64));
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      if (p.length >= key.length && p.slice(p.length - key.length) === key) {
        return Object.prototype.hasOwnProperty.call(VFS, key)
          ? { raw: VFS[key], b64: false }
          : { raw: VFS_B64[key], b64: true };
      }
    }
    return null;
  }
  function toBytes (b64) {
    var bin = atob(b64), n = bin.length, arr = new Uint8Array(n);
    for (var i = 0; i < n; i++) { arr[i] = bin.charCodeAt(i); }
    return arr;
  }
  function materialize (hit) {
    if (!hit) { return null; }
    var bytes = hit.b64 ? toBytes(hit.raw) : new TextEncoder().encode(hit.raw);
    return { bytes: bytes, text: hit.b64 ? new TextDecoder().decode(bytes) : hit.raw };
  }
  function contentType (url) {
    var u = String(url).split('?')[0].toLowerCase();
    if (/\\.js$/.test(u)) { return 'text/javascript'; }
    if (/\\.json$/.test(u)) { return 'application/json'; }
    if (/\\.css$/.test(u)) { return 'text/css'; }
    return 'application/octet-stream';
  }
  function makeResponse (m, url) {
    var ct = contentType(url);
    return {
      ok: true, status: 200, statusText: 'OK', url: String(url), type: 'basic',
      headers: {
        get: function (name) {
          return String(name).toLowerCase() === 'content-type' ? ct : null;
        },
        has: function (name) { return String(name).toLowerCase() === 'content-type'; }
      },
      text: function () { return Promise.resolve(m.text); },
      json: function () { return Promise.resolve(JSON.parse(m.text)); },
      arrayBuffer: function () { return Promise.resolve(m.bytes.buffer.slice(0)); },
      blob: function () { return Promise.resolve(new Blob([m.bytes])); },
      clone: function () { return makeResponse(m, url); }
    };
  }
  var nativeFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var url = (input && input.url) ? input.url : String(input);
    var m = materialize(lookup(url));
    if (m) { return Promise.resolve(makeResponse(m, url)); }
    if (nativeFetch) { return nativeFetch(input, init); }
    return Promise.reject(new Error('offline: ' + url));
  };
  function FakeXHR () {
    this.readyState = 0; this.status = 0; this.statusText = '';
    this.responseType = ''; this.response = null; this.responseText = '';
    this.onload = this.onerror = this.onprogress = this.onloadend = this.onreadystatechange = this.ontimeout = null;
    this.withCredentials = false; this.timeout = 0;
  }
  FakeXHR.prototype.open = function (method, url) { this._url = url; this.readyState = 1; };
  FakeXHR.prototype.setRequestHeader = function () {};
  FakeXHR.prototype.getAllResponseHeaders = function () { return ''; };
  FakeXHR.prototype.getResponseHeader = function () { return null; };
  FakeXHR.prototype.overrideMimeType = function () {};
  FakeXHR.prototype.addEventListener = function (type, fn) { this['on' + type] = fn; };
  FakeXHR.prototype.removeEventListener = function () {};
  FakeXHR.prototype.abort = function () {};
  FakeXHR.prototype.send = function () {
    var self = this;
    var m = materialize(lookup(this._url));
    setTimeout(function () {
      if (!m) {
        self.status = 404; self.readyState = 4;
        if (self.onreadystatechange) { self.onreadystatechange(); }
        if (self.onerror) { self.onerror(new Error('404 ' + self._url)); }
        if (self.onloadend) { self.onloadend(); }
        return;
      }
      self.status = 200; self.statusText = 'OK'; self.readyState = 4;
      if (self.responseType === 'arraybuffer') { self.response = m.bytes.buffer.slice(0); }
      else if (self.responseType === 'blob') { self.response = new Blob([m.bytes]); }
      else if (self.responseType === 'json') { self.response = JSON.parse(m.text); }
      else { self.response = m.text; }
      self.responseText = m.text;
      if (self.onreadystatechange) { self.onreadystatechange(); }
      if (self.onload) { self.onload(); }
      if (self.onprogress) { self.onprogress({ loaded: m.bytes.length, total: m.bytes.length }); }
      if (self.onloadend) { self.onloadend(); }
    }, 0);
  };
  window.XMLHttpRequest = FakeXHR;
  // The engine injects <script src> tags for asset bundles, so script injection is
  // intercepted: the source is taken from the virtual FS and run inline instead.
  var nativeAppend = Node.prototype.appendChild;
  Node.prototype.appendChild = function (child) {
    if (child && child.tagName === 'SCRIPT' && child.src) {
      var hit = lookup(child.src);
      if (hit) {
        // keep the SAME element (the engine's onload handler removes it from its parent),
        // swap the network src for the embedded source, then dispatch 'load' ourselves:
        // Chrome does NOT fire load for inline scripts.
        var text = materialize(hit).text;
        child.removeAttribute('src');
        child.textContent = text;
        var res = nativeAppend.call(this, child);
        setTimeout(function () {
          try { child.dispatchEvent(new Event('load')); } catch (e) {}
        }, 0);
        return res;
      }
    }
    return nativeAppend.call(this, child);
  };
  // SystemJS in the exported engine bundle pins shouldFetch=false (script-tag loader)
  // and captured the native fetch, so both are re-pointed at the virtual FS.
  if (window.System) {
    window.System.fetch = function (url, opts) {
      var m = materialize(lookup(url));
      if (m) { return Promise.resolve(makeResponse(m, url)); }
      if (nativeFetch) { return nativeFetch(url, opts); }
      return Promise.reject(new Error('offline: ' + url));
    };
    if (typeof window.System.shouldFetch === 'function') {
      window.System.shouldFetch = function () { return true; };
    }
  }
})();
`;

function buildSingleFile (buildDir, outFile) {
    const files = walk(buildDir);
    const html = fs.readFileSync(path.join(buildDir, 'index.html'), 'utf8');
    const textMap = {};
    const b64Map = {};
    const inlinedManually = new Set(['index.html', 'src/polyfills.bundle.js', 'src/system.bundle.js', 'style.css', 'src/import-map.json']);

    for (const rel of files) {
        if (inlinedManually.has(rel)) { continue; }
        const buf = fs.readFileSync(path.join(buildDir, rel));
        if (BINARY_EXT.has(path.extname(rel).toLowerCase())) {
            b64Map[rel] = buf.toString('base64');
        } else {
            textMap[rel] = buf.toString('utf8');
        }
    }

    const polyfills = fs.readFileSync(path.join(buildDir, 'src/polyfills.bundle.js'), 'utf8');
    const system = fs.readFileSync(path.join(buildDir, 'src/system.bundle.js'), 'utf8');
    const style = fs.readFileSync(path.join(buildDir, 'style.css'), 'utf8');
    const importMap = fs.readFileSync(path.join(buildDir, 'src/import-map.json'), 'utf8');

    let out = html;
    // NOTE: every replacement below goes through a function, never a raw string —
    // the inlined bundles contain `$&`/`$'` sequences that String.replace would expand.
    out = out.replace(/<link[^>]*rel="stylesheet"[^>]*>/i, () => '<style>\n' + style + '\n</style>');
    out = out.replace(/<script[^>]*src="src\/polyfills\.bundle\.js"[^>]*>\s*<\/script>/i, () => '<script>\n' + safeInline(polyfills) + '\n</script>');
    out = out.replace(/<script[^>]*src="src\/system\.bundle\.js"[^>]*>\s*<\/script>/i, () => '<script>\n' + safeInline(system) + '\n</script>');
    out = out.replace(
        /<script[^>]*src="src\/import-map\.json"[^>]*>\s*<\/script>/i,
        () => '<script type="systemjs-importmap">\n' + importMap + '\n</script>'
    );

    const boot =
        '<script>\nwindow.__VFS__ = ' + safeInline(JSON.stringify(textMap)) + ';\n</script>\n' +
        '<script>\nwindow.__VFS_B64__ = ' + safeInline(JSON.stringify(b64Map)) + ';\n</script>\n' +
        '<script>' + SHIM + '</script>\n';

    out = out.replace(/(<script>\s*System\.import\()/, (m) => boot + m);
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, out);
    return out.length;
}

// ---------------------------------------------------------------- zip writer
const CRC_TABLE = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) { c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); }
        t[n] = c;
    }
    return t;
})();

function crc32 (buf) {
    let c = -1;
    for (let i = 0; i < buf.length; i++) { c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); }
    return (c ^ -1) >>> 0;
}

function writeZip (buildDir, outFile) {
    const files = walk(buildDir).sort();
    const chunks = [];
    const central = [];
    let offset = 0;

    for (const rel of files) {
        const data = fs.readFileSync(path.join(buildDir, rel));
        const nameBuf = Buffer.from(rel, 'utf8');
        const deflated = zlib.deflateRawSync(data, { level: 9 });
        const useDeflate = deflated.length < data.length;
        const body = useDeflate ? deflated : data;
        const crc = crc32(data);

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0, 6);
        local.writeUInt16LE(useDeflate ? 8 : 0, 8);
        local.writeUInt16LE(0, 10);
        local.writeUInt16LE(0, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(body.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBuf.length, 26);
        local.writeUInt16LE(0, 28);
        chunks.push(local, nameBuf, body);

        const cd = Buffer.alloc(46);
        cd.writeUInt32LE(0x02014b50, 0);
        cd.writeUInt16LE(20, 4);
        cd.writeUInt16LE(20, 6);
        cd.writeUInt16LE(0, 8);
        cd.writeUInt16LE(useDeflate ? 8 : 0, 10);
        cd.writeUInt16LE(0, 12);
        cd.writeUInt16LE(0, 14);
        cd.writeUInt32LE(crc, 16);
        cd.writeUInt32LE(body.length, 20);
        cd.writeUInt32LE(data.length, 24);
        cd.writeUInt16LE(nameBuf.length, 28);
        cd.writeUInt16LE(0, 30);
        cd.writeUInt16LE(0, 32);
        cd.writeUInt16LE(0, 34);
        cd.writeUInt16LE(0, 36);
        cd.writeUInt32LE(0, 38);
        cd.writeUInt32LE(offset, 42);
        central.push(cd, nameBuf);

        offset += local.length + nameBuf.length + body.length;
    }

    const centralBuf = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(0, 4);
    end.writeUInt16LE(0, 6);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(centralBuf.length, 12);
    end.writeUInt32LE(offset, 16);
    end.writeUInt16LE(0, 20);

    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, Buffer.concat([...chunks, centralBuf, end]));
    return fs.statSync(outFile).size;
}

function dirSize (dir) {
    return walk(dir).reduce((sum, rel) => sum + fs.statSync(path.join(dir, rel)).size, 0);
}

function main () {
    const [buildDir, outDir, baseName] = process.argv.slice(2);
    if (!buildDir || !outDir || !baseName) { throw new Error('usage: pack.js <buildDir> <outDir> <basename>'); }

    const splashed = patchSplash(buildDir);
    const htmlSize = buildSingleFile(buildDir, path.join(outDir, baseName + '-single.html'));
    const zipSize = writeZip(buildDir, path.join(outDir, baseName + '.zip'));
    const rawSize = dirSize(buildDir);

    console.log(JSON.stringify({
        name: baseName,
        splashPatched: splashed,
        folderBytes: rawSize,
        singleHtmlBytes: htmlSize,
        zipBytes: zipSize,
        singleHtmlMB: +(htmlSize / 1048576).toFixed(2),
        zipMB: +(zipSize / 1048576).toFixed(2),
        files: walk(buildDir).length,
    }, null, 2));
}

main();
