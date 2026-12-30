import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const scriptSrc = fs.readFileSync(path.join(__dirname, 'js', 'script.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(__dirname, 'css', 'style.css'), 'utf8');

function createElement(id, tagName = 'div') {
    const classes = new Set();
    const listeners = new Map();
    const attrs = new Map();
    const el = {
        id,
        tagName: tagName.toUpperCase(),
        value: '',
        textContent: '',
        innerHTML: '',
        title: '',
        disabled: false,
        dataset: {},
        style: {},
        files: [],
        width: 0,
        height: 0,
        classList: {
            add: (...cls) => cls.forEach(c => classes.add(c)),
            remove: (...cls) => cls.forEach(c => classes.delete(c)),
            contains: (c) => classes.has(c)
        },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => attrs.get(k),
        addEventListener: (ev, fn) => {
            if (!listeners.has(ev)) listeners.set(ev, []);
            listeners.get(ev).push(fn);
        },
        dispatchEvent: (evObj) => {
            for (const fn of listeners.get(evObj.type) || []) fn.call(el, evObj);
        },
        click: () => {
            for (const fn of listeners.get('click') || []) fn.call(el, { type: 'click' });
        },
        appendChild: () => {},
        remove: () => {}
    };
    return el;
}

function createHarness(nextLogoDimensions) {
    const byId = new Map();
    const ids = [
        'qr-data', 'fg-color', 'fg-color-hex', 'bg-color', 'bg-color-hex',
        'qr-logo', 'clear-logo', 'logo-preview', 'logo-preview-img', 'logo-filename',
        'qr-size', 'qr-size-value', 'url-shorten', 'generate-btn', 'download-btn',
        'qr-canvas', 'preview-placeholder', 'preview-area', 'preview-info',
        'info-type', 'info-content', 'info-dimensions', 'toast-container',
        'otp-type', 'otp-issuer', 'otp-account', 'otp-secret', 'otp-digits',
        'otp-period', 'otp-counter', 'hotp-counter-group', 'gen-secret', 'apply-otp',
        'gps-lat', 'gps-lng', 'gps-label', 'apply-gps', 'get-current-location',
        'atco-code', 'atco-vehicle', 'atco-destination', 'atco-lat', 'atco-lng',
        'atco-timestamp', 'apply-atco'
    ];
    for (const id of ids) byId.set(id, createElement(id));

    byId.get('fg-color').value = '#6C5CE7';
    byId.get('bg-color').value = '#FFFFFF';
    byId.get('qr-size').value = '300';
    byId.get('otp-type').value = 'totp';
    byId.get('otp-digits').value = '6';
    byId.get('otp-period').value = '30';
    byId.get('qr-canvas').classList.add('hidden');
    byId.get('logo-preview').classList.add('hidden');

    const tabBtns = ['basic', 'otp', 'gps', 'atcontime'].map(tab => {
        const b = createElement(`tab-btn-${tab}`, 'button');
        b.dataset.tab = tab;
        return b;
    });
    const tabPanes = ['basic', 'otp', 'gps', 'atcontime'].map(tab => {
        const p = createElement(`tab-${tab}`, 'div');
        byId.set(`tab-${tab}`, p);
        return p;
    });

    const ctxCalls = [];
    const ctx = {
        fillStyle: '',
        save: () => ctxCalls.push({ op: 'save' }),
        restore: () => ctxCalls.push({ op: 'restore' }),
        beginPath: () => ctxCalls.push({ op: 'beginPath' }),
        arc: (...args) => ctxCalls.push({ op: 'arc', args }),
        clip: () => ctxCalls.push({ op: 'clip' }),
        fill: () => ctxCalls.push({ op: 'fill', fillStyle: ctx.fillStyle }),
        fillRect: (x, y, w, h) => ctxCalls.push({ op: 'fillRect', args: [x, y, w, h], fillStyle: ctx.fillStyle }),
        drawImage: (img, x, y, w, h) => ctxCalls.push({ op: 'drawImage', args: [x, y, w, h], img })
    };
    const canvas = byId.get('qr-canvas');
    canvas.getContext = () => ctx;
    canvas.toDataURL = () => 'data:image/png;base64,MOCK';

    const anchors = [];
    const document = {
        querySelector: (sel) => {
            if (sel.startsWith('#')) return byId.get(sel.slice(1)) || null;
            const m = sel.match(/^\.tab-btn\[data-tab="([^"]+)"\]$/);
            if (m) return tabBtns.find(b => b.dataset.tab === m[1]) || null;
            return null;
        },
        querySelectorAll: (sel) => {
            if (sel === '.tab-btn') return tabBtns;
            if (sel === '.tab-pane') return tabPanes;
            return [];
        },
        getElementById: (id) => byId.get(id) || null,
        createElement: (tag) => {
            const el = createElement(`created-${tag}`, tag);
            if (tag === 'a') anchors.push(el);
            return el;
        }
    };

    class MockFileReader {
        readAsDataURL(file) {
            if (this.onload) this.onload({ target: { result: `data:image/png;base64,${file.name}` } });
        }
    }
    class MockImage {
        set src(val) {
            this._src = val;
            const dims = nextLogoDimensions();
            this.naturalWidth = dims.width;
            this.naturalHeight = dims.height;
            this.width = dims.width;
            this.height = dims.height;
            if (this.onload) this.onload();
        }
        get src() { return this._src; }
    }

    function mockQrcode() {
        const count = 29; // 290px canvas at size=300 (cellSize=10)
        return {
            addData: () => {},
            make: () => {},
            getModuleCount: () => count,
            isDark: (r, c) => (r + c) % 2 === 0
        };
    }

    const context = vm.createContext({
        document,
        FileReader: MockFileReader,
        Image: MockImage,
        qrcode: mockQrcode,
        navigator: {},
        setTimeout: (fn) => { fn(); return 0; },
        console: { log: () => {}, error: console.error }
    });
    vm.runInContext(scriptSrc, context);

    return { byId, ctxCalls, anchors };
}

function uploadAndGenerate(dims, qrSizeVal = '300') {
    const h = createHarness(() => dims);
    const logoInput = h.byId.get('qr-logo');
    logoInput.files = [{ name: 'logo.png' }];
    logoInput.dispatchEvent({ type: 'change' });
    h.byId.get('qr-data').value = 'https://example.com';
    h.byId.get('qr-size').value = qrSizeVal;
    h.byId.get('generate-btn').click();
    return h;
}

// 1. Wide logo (200x50, 4:1): proportional scaling, no circular clip/arc
{
    const h = uploadAndGenerate({ width: 200, height: 50 });
    assert.equal(h.ctxCalls.some(c => c.op === 'arc'), false, 'ctx.arc must not be called');
    assert.equal(h.ctxCalls.some(c => c.op === 'clip'), false, 'ctx.clip must not be called');

    const drawCalls = h.ctxCalls.filter(c => c.op === 'drawImage');
    assert.equal(drawCalls.length, 1);
    const [x, y, w, hPx] = drawCalls[0].args;
    assert.deepEqual([w, hPx], [72, 18]);
    assert.equal(x, 109);
    assert.equal(y, 136);

    const lastFillRect = h.ctxCalls.filter(c => c.op === 'fillRect').at(-1);
    assert.equal(lastFillRect.fillStyle, '#FFFFFF');
    assert.deepEqual(lastFillRect.args, [105, 132, 80, 26]);
}

// 2. Tall logo (50x200, 1:4): proportional scaling, centered
{
    const h = uploadAndGenerate({ width: 50, height: 200 });
    assert.equal(h.ctxCalls.some(c => c.op === 'arc'), false);
    assert.equal(h.ctxCalls.some(c => c.op === 'clip'), false);

    const drawCalls = h.ctxCalls.filter(c => c.op === 'drawImage');
    assert.equal(drawCalls.length, 1);
    const [x, y, w, hPx] = drawCalls[0].args;
    assert.deepEqual([w, hPx], [18, 72]);
    assert.equal(x, 136);
    assert.equal(y, 109);
}

// 3. Square logo (128x128, 1:1): fits 72x72, centered, no circular border/clip
{
    const h = uploadAndGenerate({ width: 128, height: 128 });
    assert.equal(h.ctxCalls.some(c => c.op === 'arc'), false);
    assert.equal(h.ctxCalls.some(c => c.op === 'clip'), false);

    const [x, y, w, hPx] = h.ctxCalls.filter(c => c.op === 'drawImage')[0].args;
    assert.deepEqual([x, y, w, hPx], [109, 109, 72, 72]);
}

// 4. Zero-dimension fallback (e.g. SVG without intrinsic dimensions)
{
    const h = uploadAndGenerate({ width: 0, height: 0 });
    const [x, y, w, hPx] = h.ctxCalls.filter(c => c.op === 'drawImage')[0].args;
    assert.deepEqual([x, y, w, hPx], [109, 109, 72, 72]);
}

// 5. Regression checks: QR without logo, OTP, GPS, ATCOntime, Download PNG
{
    const h = createHarness(() => ({ width: 100, height: 100 }));
    h.byId.get('otp-issuer').value = 'Web3';
    h.byId.get('otp-account').value = 'alice@example.com';
    h.byId.get('otp-secret').value = 'JBSWY3DPEHPK3PXP';
    h.byId.get('apply-otp').click();
    assert.match(h.byId.get('qr-data').value, /^otpauth:\/\/totp\/Web3:alice%40example\.com\?secret=JBSWY3DPEHPK3PXP/);

    h.byId.get('gps-lat').value = '10.8231';
    h.byId.get('gps-lng').value = '106.6297';
    h.byId.get('gps-label').value = 'HCMC';
    h.byId.get('apply-gps').click();
    assert.equal(h.byId.get('qr-data').value, 'geo:10.8231,106.6297?q=HCMC');

    h.byId.get('atco-code').value = '12345';
    h.byId.get('atco-vehicle').value = 'BUS-01';
    h.byId.get('apply-atco').click();
    assert.match(h.byId.get('qr-data').value, /^ATCO:12345\|VEHICLE:BUS-01/);

    h.byId.get('generate-btn').click();
    assert.equal(h.byId.get('download-btn').disabled, false);
    h.byId.get('download-btn').click();
    assert.equal(h.anchors.length, 1);
    assert.equal(h.anchors[0].download, 'qrcode.png');
}

// 6. CSS check: .logo-preview img has no border or border-radius and preserves aspect ratio
{
    const match = cssSrc.match(/\.logo-preview\s+img\s*\{([^}]*)\}/);
    assert.ok(match, '.logo-preview img rule must exist in style.css');
    const body = match[1];
    assert.equal(/\bborder(?:-radius)?\s*:/.test(body), false, '.logo-preview img must not set border or border-radius');
    assert.match(body, /object-fit:\s*contain/);
    assert.match(body, /width:\s*auto/);
    assert.match(body, /height:\s*auto/);
}

console.log('All logo aspect-ratio, borderless rendering, CSS, and regression tests passed!');
