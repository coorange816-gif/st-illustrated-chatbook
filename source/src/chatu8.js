/**
 * 智绘姬 (st-chatu8) generated-image recovery.
 *
 * The chat message keeps the original <image>…</image> prompt block. 智绘姬 renders
 * the cached picture beside it later and stores the picture in the browser
 * IndexedDB "chatu8_gallery" (or optionally in the extension's server storage).
 * If that render has not happened yet (slow loading, cleaned cache, another
 * device/browser), the page only shows an empty <img> alias.  We therefore map
 * the prompt block itself to a stable hash and read the cache directly.  When no
 * cached picture is available the caller still gets an image placeholder at the
 * correct position; the prompt blocks are never leaked as visible code.
 */
import { inlineText } from './util.js';

const DB_NAME = 'chatu8_gallery';
const STORE_NAME = 'tupianhuancun';
const METADATA_KEY = 'tupianshuju';

export const CB_IMAGE_TOKEN_PREFIX = '\uE000CBZHI';
export const CB_IMAGE_TOKEN_SUFFIX = '\uE001';
export const CB_IMAGE_TOKEN_RE = /\uE000CBZHI(\d+)\uE001/g;
export const CB_IMAGE_TOKEN_RE_SOURCE = '\\uE000CBZHI(\\d+)\\uE001';

function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function zhiSettings() {
    try {
        return window.SillyTavern?.getContext?.()?.extensionSettings?.['st-chatu8'] || {};
    } catch {
        return {};
    }
}

function normalizeZhiPrompt(tag) {
    let substituted = String(tag || '');
    try {
        const ctx = window.SillyTavern?.getContext?.();
        if (typeof ctx?.substituteParams === 'function') substituted = ctx.substituteParams(substituted);
    } catch { /* use the raw prompt */ }
    return substituted
        .trim()
        .replaceAll('\r', '')
        .replaceAll('\n', '')
        .replaceAll('《', '<')
        .replaceAll('》', '>')
        .replaceAll('，', ',')
        .replaceAll('；', ';')
        .replaceAll('：', ':');
}

function md5Hex(text) {
    if (!text) return '';
    try {
        const cryptoJs = window.CryptoJS;
        return cryptoJs?.MD5 ? cryptoJs.MD5(text).toString() : '';
    } catch {
        return '';
    }
}

function cleanImageTitle(inner) {
    const decoded = String(inner || '')
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&amp;', '&');
    let head = decoded.split(/<imgthink\b/i)[0] || '';
    head = head
        .replace(/<[^>]*>/g, ' ')
        .replace(/`+/g, ' ')
        .replace(/[*_#>]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const bracketed = head.match(/【[^】]{1,40}】/);
    if (bracketed) return inlineText(bracketed[0]).slice(0, 42);
    // Blocks without a bracketed title often start with explanatory prose
    // (e.g. "每张图需要遵循…<imgthink>").  Using that as a caption would leak
    // prompt chatter into the book, so use a neutral caption instead.
    return '智绘姬插图';
}

/**
 * Replace every complete 智绘姬 <image>…</image> prompt block with an internal
 * position token.  Returns the text that can safely be passed through ST display
 * formatting, plus the image slots in their original order.
 */
export function extractChatu8ImageSlots(raw) {
    const text = String(raw ?? '');
    if (!/<image\b|&lt;image\b/i.test(text)) return { text, slots: [] };
    const settings = zhiSettings();
    const startTag = settings.startTag || 'image###';
    const endTag = settings.endTag || '###';
    const markerRe = new RegExp(escapeRegExp(startTag) + '([\\s\\S]*?)' + escapeRegExp(endTag));
    const slots = [];

    // Scan tags in order and pair a closing tag with the nearest open tag.  A
    // message may mention `<image>` inside its reasoning before the real block;
    // a naive non-greedy regex would swallow that prose and the real block
    // together.  Escaped `&lt;image&gt;…&lt;/image&gt;` blocks (produced by some
    // model outputs) are handled in a second pass with the same state machine.
    const runPass = (input, tagRe) => {
        const events = [...input.matchAll(tagRe)];
        let pending = null;
        const replacements = [];
        for (const event of events) {
            const token = event[0];
            const closing = /^<\//.test(token) || /^&lt;\//i.test(token);
            if (!closing) {
                pending = { start: event.index, contentStart: event.index + token.length };
                continue;
            }
            if (!pending) continue;
            const inner = input.slice(pending.contentStart, event.index);
            const marker = inner.match(markerRe);
            if (marker && marker[1].trim()) {
                replacements.push({
                    start: pending.start,
                    end: event.index + token.length,
                    inner,
                    rawPrompt: marker[1].trim(),
                });
            }
            pending = null;
        }
        let out = '';
        let cursor = 0;
        for (const replacement of replacements) {
            out += input.slice(cursor, replacement.start);
            const link = normalizeZhiPrompt(replacement.rawPrompt);
            const index = slots.length;
            slots.push({
                index,
                title: cleanImageTitle(replacement.inner),
                link,
                promptMd5: md5Hex(link),
                sourceSrc: '',
                sourceKind: '',
                image: null,
            });
            out += `\n${CB_IMAGE_TOKEN_PREFIX}${index}${CB_IMAGE_TOKEN_SUFFIX}\n`;
            cursor = replacement.end;
        }
        out += input.slice(cursor);
        return out;
    };

    let output = runPass(text, /<\/?image\b[^>]*>/gi);
    if (/&lt;image\b/i.test(output)) {
        output = runPass(output, /&lt;image\b[^&]*?&gt;|&lt;\/image\s*&gt;/gi);
    }
    return { text: output, slots };
}

function readDomZhiImages(messageId) {
    const map = new Map();
    try {
        const root = document.querySelector(`#chat > .mes[mesid="${messageId}"] .mes_text`);
        if (!root) return map;
        for (const button of root.querySelectorAll('.st-chatu8-image-button, .image-tag-button')) {
            const link = button.dataset?.link || button.dataset?.imageTag || button.getAttribute?.('data-link') || '';
            if (!link) continue;
            const requestId = button.dataset?.requestId || '';
            let span = null;
            if (requestId && window.CSS?.escape) {
                span = root.querySelector(`.st-chatu8-image-span[data-request-id="${window.CSS.escape(requestId)}"]`);
            }
            if (!span) {
                const next = button.nextElementSibling;
                if (next?.classList?.contains('st-chatu8-image-span')) span = next;
            }
            const img = span?.querySelector?.('img');
            const src = img?.currentSrc || img?.src || img?.getAttribute?.('src') || '';
            if (src && /^(?:data:image|blob:|https?:|file:)/i.test(src)) map.set(link, src);
        }
    } catch { /* DOM fallback is optional */ }
    return map;
}

function openGallery() {
    return new Promise(resolve => {
        let request;
        try {
            if (!window.indexedDB) return resolve(null);
            request = window.indexedDB.open(DB_NAME);
        } catch {
            return resolve(null);
        }
        let settled = false;
        const finish = db => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(db);
        };
        const timer = setTimeout(() => finish(null), 3500);
        request.onupgradeneeded = () => {
            try { request.transaction?.abort?.(); } catch { /* ignore */ }
            finish(null);
        };
        request.onblocked = () => finish(null);
        request.onerror = () => finish(null);
        request.onsuccess = () => {
            const db = request.result;
            try {
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.close();
                    finish(null);
                    return;
                }
            } catch {
                try { db.close(); } catch { /* ignore */ }
                finish(null);
                return;
            }
            finish(db);
        };
    });
}

function readRecord(db, key) {
    return new Promise(resolve => {
        let settled = false;
        const finish = value => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(value);
        };
        const timer = setTimeout(() => finish(null), 3500);
        try {
            const tx = db.transaction([STORE_NAME], 'readonly');
            const request = tx.objectStore(STORE_NAME).get(key);
            request.onsuccess = () => finish(request.result || null);
            request.onerror = () => finish(null);
            tx.onabort = () => finish(null);
            tx.onerror = () => finish(null);
        } catch {
            finish(null);
        }
    });
}

function detectImageMime(data, hint) {
    const format = String(hint || '').toLowerCase().replace(/^\./, '');
    if (format === 'jpg' || format === 'jpeg') return 'image/jpeg';
    if (format === 'webp') return 'image/webp';
    if (format === 'gif') return 'image/gif';
    if (format === 'png') return 'image/png';
    if (format === 'mp4') return 'video/mp4';
    try {
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data, 0, Math.min(16, data.byteLength));
        if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
        if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
        if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
        if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
    } catch { /* fall through */ }
    return 'image/png';
}

function blobToDataUrl(blob) {
    return new Promise(resolve => {
        try {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
            reader.onerror = () => resolve('');
            reader.readAsDataURL(blob);
        } catch {
            resolve('');
        }
    });
}

async function recordToDataUrl(record, hintFormat) {
    if (!record) return '';
    const data = record.data;
    if (!data) return '';
    if (typeof data === 'string') return data.startsWith('data:') ? data : '';
    if (data instanceof Blob) return blobToDataUrl(data);
    try {
        if (data instanceof ArrayBuffer) return blobToDataUrl(new Blob([data], { type: detectImageMime(data, hintFormat) }));
        if (ArrayBuffer.isView(data)) {
            const bytes = data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
            return blobToDataUrl(new Blob([bytes], { type: detectImageMime(bytes, hintFormat) }));
        }
    } catch { /* ignore */ }
    return '';
}

function chooseChatu8Image(md5, extensionSettings, metadata) {
    if (!md5) return null;
    const storage = extensionSettings?.jiuguanStorage || {};
    const serverEntry = storage[md5];
    const dbEntry = metadata?.[md5];
    const serverImages = Array.isArray(serverEntry?.images) ? serverEntry.images : [];
    const dbImages = Array.isArray(dbEntry?.images) ? dbEntry.images : [];
    if (!serverImages.length && !dbImages.length) return null;
    // Mirror the merge/index rule used by 智绘姬's getMergedAndSortedImages().
    const merged = [
        ...serverImages.map(image => ({ ...image, __kind: 'server', __date: image.date || 0 })),
        ...dbImages.map(image => ({ ...image, __kind: 'db', __date: image.date || 0 })),
    ].sort((a, b) => a.__date - b.__date);
    let index = 0;
    if (serverImages.length && !dbImages.length) index = serverEntry?.index || 0;
    else if (dbImages.length && !serverImages.length) index = dbEntry?.index || 0;
    else if (serverImages.length && dbImages.length) {
        const serverStorage = extensionSettings?.jiuguanchucun === 'true';
        if (!serverStorage && typeof dbEntry?.index === 'number') index = dbEntry.index;
        else if (serverStorage && typeof serverEntry?.index === 'number') index = serverEntry.index;
        else index = typeof serverEntry?.index === 'number' ? serverEntry.index : (dbEntry?.index || 0);
    }
    index = Math.max(0, Math.min(merged.length - 1, Number(index) || 0));
    return merged[index] || null;
}

/**
 * Fill slot.sourceSrc from, in order: 智绘姬's IndexedDB cache, its optional
 * server-storage entry, or an image already rendered in the live chat DOM.
 */
export async function resolveChatu8ImageSources(slots, messageId, onProgress) {
    if (!Array.isArray(slots) || !slots.length) return;
    const ctx = window.SillyTavern?.getContext?.() || {};
    const extensionSettings = ctx.extensionSettings?.['st-chatu8'] || {};
    const domImages = readDomZhiImages(messageId);
    let db = null;
    let metadata = {};
    try {
        db = await openGallery();
        if (db) {
            const record = await readRecord(db, METADATA_KEY);
            if (record?.shuju) {
                try { metadata = JSON.parse(record.shuju) || {}; } catch { metadata = {}; }
            }
        }
        const cache = new Map();
        let done = 0;
        for (const slot of slots) {
            if (slot.image || slot.sourceSrc) { done++; continue; }
            let src = '';
            let kind = '';
            if (slot.promptMd5) {
                if (cache.has(slot.promptMd5)) {
                    const cached = cache.get(slot.promptMd5);
                    if (cached) { src = cached.src; kind = cached.kind; }
                } else {
                    const picked = chooseChatu8Image(slot.promptMd5, extensionSettings, metadata);
                    if (picked) {
                        if (picked.__kind === 'db') {
                            const record = await readRecord(db, picked.uuid);
                            if (record) {
                                src = await recordToDataUrl(record, picked.format);
                                if (src) kind = 'idb';
                            }
                        } else if (picked.__kind === 'server') {
                            if (typeof picked.path === 'string' && picked.path) {
                                src = picked.path;
                                kind = 'server';
                            } else if (typeof picked.dataUrl === 'string' && picked.dataUrl) {
                                src = picked.dataUrl;
                                kind = 'server';
                            } else if (picked.uuid) {
                                const record = await readRecord(db, picked.uuid);
                                if (record) {
                                    src = await recordToDataUrl(record, picked.format);
                                    if (src) kind = 'idb';
                                }
                            }
                        }
                    }
                    if (!src && domImages.has(slot.link)) {
                        src = domImages.get(slot.link);
                        kind = 'dom';
                    }
                    cache.set(slot.promptMd5, src ? { src, kind } : null);
                }
            }
            slot.sourceSrc = src || '';
            slot.sourceKind = kind || '';
            done++;
            onProgress?.({ done, total: slots.length });
            if (done % 3 === 0) await new Promise(resolve => setTimeout(resolve, 0));
        }
    } finally {
        try { db?.close?.(); } catch { /* ignore */ }
    }
}
