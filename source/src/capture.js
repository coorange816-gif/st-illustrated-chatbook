import { extractBlocksFromRoot, finalizeBlocks, makeEmptyBlock } from './extract.js';
import { extractChatu8ImageSlots, resolveChatu8ImageSources } from './chatu8.js';
import { applyTagFilters, detectHideableTags } from './tags.js';
import { escapeHtml, inlineText, LOG_PREFIX } from './util.js';

const MAX_IMAGE_SIDE = 2000;
const IMAGE_FETCH_TIMEOUT_MS = 25000;

export function getSillyTavernContext() {
    try {
        return window.SillyTavern?.getContext?.() || null;
    } catch (error) {
        console.warn(LOG_PREFIX, '无法获取 SillyTavern 上下文', error);
        return null;
    }
}

export function getChatTitle(context) {
    const ctx = context || getSillyTavernContext() || {};
    try {
        if (ctx.groupId && Array.isArray(ctx.groups)) {
            const group = ctx.groups.find(item => String(item.id) === String(ctx.groupId));
            if (group?.name) return inlineText(group.name);
        }
    } catch { /* ignore */ }
    const character = ctx.characters?.[Number(ctx.characterId)];
    const candidates = [character?.name, ctx.name2];
    for (const candidate of candidates) {
        const name = inlineText(candidate || '');
        if (name && name !== 'SillyTavern System' && name !== 'Assistant') return name;
    }
    const chatId = getCurrentChatId(ctx);
    if (chatId) return inlineText(chatId.replace(/\.jsonl?$/i, '')) || '当前聊天';
    return '当前聊天';
}

export function getCurrentChatId(context) {
    const ctx = context || getSillyTavernContext() || {};
    try {
        if (typeof ctx.getCurrentChatId === 'function') return ctx.getCurrentChatId() || '';
        return ctx.chatId || '';
    } catch {
        return '';
    }
}

export function getScriptRole(message) {
    if (message?.role) return message.role;
    if (message?.is_system) return 'system';
    if (message?.is_user) return 'user';
    return 'assistant';
}

function getRawMessages() {
    const th = window.TavernHelper;
    if (typeof th?.getChatMessages === 'function' && typeof th?.getLastMessageId === 'function') {
        const lastId = th.getLastMessageId();
        if (lastId === null || lastId === undefined || Number(lastId) < 0) return [];
        return th.getChatMessages(`0-${lastId}`, { hide_state: 'all' }).map(message => ({
            message_id: Number(message.message_id),
            name: message.name || '',
            role: message.role || (message.is_user ? 'user' : 'assistant'),
            is_hidden: Boolean(message.is_hidden),
            message: String(message.message ?? ''),
        }));
    }
    const ctx = getSillyTavernContext();
    if (!ctx || !Array.isArray(ctx.chat)) return [];
    return ctx.chat.map((message, index) => ({
        message_id: index,
        name: message.name || '',
        role: message.is_system ? 'system' : (message.is_user ? 'user' : 'assistant'),
        is_hidden: Boolean(message.is_hidden),
        message: String(message.mes ?? message.message ?? ''),
    }));
}

let formattingModulePromise = null;

async function formatCapturedHtml(message, text) {
    // Use Showdown + DOMPurify directly instead of messageFormatting().  The
    // latter also runs the user's display regexes, which may cut reasoning
    // mentions or replace tags that the user explicitly chose to KEEP here.
    // Raw text → Markdown/HTML typography is all the book needs.
    try {
        if (!formattingModulePromise) {
            const runtimeUrl = new URL('/script.js', window.location.href).href;
            formattingModulePromise = import(/* esbuild-ignore */ runtimeUrl);
        }
        const module = await formattingModulePromise;
        const converter = module.converter;
        if (converter && typeof converter.makeHtml === 'function') {
            let html = converter.makeHtml(text);
            if (typeof window.DOMPurify?.sanitize === 'function') {
                html = window.DOMPurify.sanitize(html, {
                    MESSAGE_SANITIZE: true,
                    ADD_TAGS: ['custom-style'],
                });
            }
            return html;
        }
    } catch { /* try next */ }
    return escapeHtml(text).replace(/\r?\n/g, '<br>');
}

async function extractMessage(message, text) {
    // Format the *filtered raw text* instead of reading .mes_text: the live node
    // may hide or replace the custom tags with an extension UI, and half-loaded
    // 智绘姬 images leave no visible node to capture.  A detached div keeps the
    // page's base URL (for relative images) while staying inert.
    const root = document.createElement('div');
    root.innerHTML = await formatCapturedHtml(message, text);
    return extractBlocksFromRoot(root);
}

function walkImages(blocks, visitor) {
    for (const block of blocks || []) {
        if (!block) continue;
        if (block.type === 'image') visitor(block);
        else if (block.type === 'card') walkImages(block.blocks, visitor);
    }
}

function mapLimit(items, limit, worker) {
    const results = new Array(items.length);
    let cursor = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (cursor < items.length) {
            const index = cursor++;
            results[index] = await worker(items[index], index);
        }
    });
    return Promise.all(runners).then(() => results);
}

export async function fetchImageBlob(src) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), IMAGE_FETCH_TIMEOUT_MS);
    const tryFetch = async url => {
        const isRemote = /^https?:/i.test(url) && !url.startsWith(window.location.origin + '/');
        const response = await fetch(url, {
            signal: controller.signal,
            cache: 'force-cache',
            credentials: isRemote ? 'omit' : 'same-origin',
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        if (!blob.size) throw new Error('空文件');
        return blob;
    };
    try {
        try {
            return await tryFetch(src);
        } catch (firstError) {
            if (/^https?:/i.test(src) && !src.startsWith(window.location.origin + '/')) {
                // SillyTavern's optional CORS proxy. It is disabled by default; a 404 simply falls through.
                try {
                    return await tryFetch('/proxy/' + src);
                } catch { /* preserve the original error */ }
            }
            throw firstError;
        }
    } finally {
        clearTimeout(timer);
    }
}

function loadImageElement(url) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('图像解码失败'));
        img.src = url;
    });
}

async function normalizeImage(src) {
    if (!src) return null;
    let objectUrl = '';
    try {
        const blob = await fetchImageBlob(src);
        let source = null;
        let width = 0;
        let height = 0;
        if (typeof createImageBitmap === 'function' && !/svg/i.test(blob.type || '')) {
            try {
                source = await createImageBitmap(blob);
                width = source.width;
                height = source.height;
            } catch { source = null; }
        }
        if (!source) {
            objectUrl = URL.createObjectURL(blob);
            source = await loadImageElement(objectUrl);
            width = source.naturalWidth || source.width || 0;
            height = source.naturalHeight || source.height || 0;
        }
        if (!width || !height) throw new Error('无法取得图像尺寸');
        const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height));
        const outW = Math.max(1, Math.round(width * scale));
        const outH = Math.max(1, Math.round(height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d', { alpha: true });
        if (!ctx) throw new Error('浏览器不支持 Canvas 2D');
        ctx.clearRect(0, 0, outW, outH);
        ctx.drawImage(source, 0, 0, outW, outH);

        let hasAlpha = false;
        try {
            const pixels = ctx.getImageData(0, 0, outW, outH).data;
            const step = Math.max(4, Math.floor(Math.sqrt((outW * outH) / 60000)));
            const stride = step * 4;
            for (let i = 3; i < pixels.length; i += stride) {
                if (pixels[i] < 250) { hasAlpha = true; break; }
            }
        } catch { hasAlpha = true; }

        let dataUrl = '';
        let mime = 'image/png';
        if (hasAlpha) {
            dataUrl = canvas.toDataURL('image/png');
            mime = 'image/png';
        } else {
            ctx.globalCompositeOperation = 'destination-over';
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, outW, outH);
            dataUrl = canvas.toDataURL('image/jpeg', 0.9);
            mime = 'image/jpeg';
        }
        if (!dataUrl || !dataUrl.startsWith('data:image/')) throw new Error('图像转码失败');
        if (source && typeof source.close === 'function') source.close();
        return { dataUrl, mime, width: outW, height: outH };
    } catch (error) {
        console.debug(LOG_PREFIX, '图像未能离线嵌入，保留原地址：', String(src).slice(0, 120), error?.message || error);
        return null;
    } finally {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
}

function imageBlockFromSlot(slot) {
    const title = slot.title || '智绘姬插图';
    if (slot.image?.dataUrl) {
        return {
            type: 'image',
            src: slot.image.dataUrl,
            width: slot.image.width || 0,
            height: slot.image.height || 0,
            alt: title,
            caption: title,
            embedded: true,
            source: 'chatu8',
        };
    }
    return {
        type: 'image',
        src: '',
        width: 0,
        height: 0,
        alt: title,
        caption: title,
        embedded: false,
        missing: true,
        source: 'chatu8',
    };
}

function expandImageTokens(blocks, slots) {
    if (!Array.isArray(blocks)) return blocks;
    const output = [];
    for (const block of blocks) {
        if (!block) continue;
        if (block.type === 'card') {
            block.blocks = expandImageTokens(block.blocks || [], slots);
            output.push(block);
            continue;
        }
        const text = typeof block.text === 'string' ? block.text : '';
        if (!text.includes('\uE000CBZHI')) {
            output.push(block);
            continue;
        }
        const tokenRe = /\uE000CBZHI(\d+)\uE001/g;
        let lastIndex = 0;
        let match;
        while ((match = tokenRe.exec(text)) !== null) {
            const before = text.slice(lastIndex, match.index).trim();
            if (before) output.push({ ...block, text: before });
            const slot = slots[Number(match[1])];
            if (slot) output.push(imageBlockFromSlot(slot));
            lastIndex = match.index + match[0].length;
        }
        const tail = text.slice(lastIndex).trim();
        if (tail) output.push({ ...block, text: tail });
    }
    return output;
}

async function normalizeImageSources(sources, cache, onProgress) {
    const pending = [...new Set(sources)].filter(src => src && !cache.has(src));
    if (!pending.length) return;
    let done = 0;
    onProgress?.({ phase: 'images', done: 0, total: pending.length });
    await mapLimit(pending, 4, async src => {
        let value = null;
        try { value = await normalizeImage(src); } catch { value = null; }
        cache.set(src, value);
        done++;
        onProgress?.({ phase: 'images', done, total: pending.length });
    });
}

/**
 * Rebuild floor blocks from the captured raw text and the current hidden-tag
 * selection.  Image slots are expanded to real pictures or clear placeholders;
 * ordinary inline images are normalized once and remembered in captured.imageCache.
 */
export async function rebuildCapturedBlocks(captured, { hiddenTags = new Set(), onProgress = null } = {}) {
    const messages = captured?.messages || [];
    const cache = captured.imageCache || (captured.imageCache = new Map());
    onProgress?.({ phase: 'extract', done: 0, total: messages.length });
    const allBlocks = [];
    for (let index = 0; index < messages.length; index++) {
        const message = messages[index];
        let blocks = [];
        try {
            const filtered = applyTagFilters(message.text || '', hiddenTags);
            blocks = await extractMessage(message, filtered);
            blocks = expandImageTokens(blocks, message.slots || []);
            finalizeBlocks(blocks, true);
        } catch (error) {
            console.warn(LOG_PREFIX, `第 ${message.id} 楼解析失败：`, error);
            blocks = [];
        }
        if (!blocks.length) blocks.push(makeEmptyBlock());
        message.blocks = blocks;
        allBlocks.push(blocks);
        onProgress?.({ phase: 'extract', done: index + 1, total: messages.length });
        if (index % 4 === 3) await new Promise(resolve => setTimeout(resolve, 0));
    }

    const sources = [];
    for (const blocks of allBlocks) {
        walkImages(blocks, image => {
            if (image.source === 'chatu8' || !image.src) return;
            sources.push(image.src);
        });
    }
    await normalizeImageSources(sources, cache, onProgress);

    for (const blocks of allBlocks) {
        walkImages(blocks, image => {
            if (image.source === 'chatu8') return;
            const original = image.src;
            image.originalSrc = original;
            const normalized = cache.get(original);
            if (normalized) {
                image.src = normalized.dataUrl;
                image.mime = normalized.mime;
                image.width = normalized.width;
                image.height = normalized.height;
                image.embedded = true;
            } else {
                image.embedded = false;
            }
        });
    }
    return captured;
}

/**
 * Capture all visible (or all non-system) floors of the current chat.
 * The source is the raw message text (with swipe already selected by
 * TavernHelper).  Formatting/regex is applied after tag filtering, and
 * 智绘姬 prompt blocks become real images from its cache or placeholders.
 */
export async function captureCurrentChat({ includeHidden = false, onProgress = null } = {}) {
    const context = getSillyTavernContext() || {};
    const title = getChatTitle(context);
    const userLabel = inlineText(context.name1 || '用户') || '用户';
    const characterLabel = inlineText(context.name2 || title) || title;
    const chatId = getCurrentChatId(context) || '';
    const raw = getRawMessages();
    const selected = raw.filter(message => {
        if (message.role === 'system') return false;
        if (!includeHidden && message.is_hidden) return false;
        if (message.role !== 'user' && message.role !== 'assistant') return false;
        return true;
    });
    onProgress?.({ phase: 'extract', done: 0, total: selected.length });
    const messages = [];
    let slotTotal = 0;
    for (let index = 0; index < selected.length; index++) {
        const message = selected[index];
        const parsed = extractChatu8ImageSlots(message.message);
        const record = {
            id: message.message_id,
            role: message.role,
            name: inlineText(message.name) || (message.role === 'user' ? userLabel : characterLabel),
            hidden: Boolean(message.is_hidden),
            text: parsed.text,
            slots: parsed.slots,
            blocks: [],
        };
        messages.push(record);
        slotTotal += parsed.slots.length;
        onProgress?.({ phase: 'extract', done: index + 1, total: selected.length });
        if (index % 4 === 3) await new Promise(resolve => setTimeout(resolve, 0));
    }

    // Recover generated pictures directly from 智绘姬's browser cache.  This
    // works even if the picture is not currently rendered (or failed to load).
    let processedSlots = 0;
    for (const message of messages) {
        if (!message.slots.length) continue;
        try {
            await resolveChatu8ImageSources(
                message.slots,
                message.id,
                progress => onProgress?.({
                    phase: 'chatu8', done: processedSlots + progress.done, total: slotTotal,
                }),
            );
        } catch (error) {
            console.warn(LOG_PREFIX, `第 ${message.id} 楼的智绘姬插图读取失败：`, error);
        }
        processedSlots += message.slots.length;
        await new Promise(resolve => setTimeout(resolve, 0));
    }

    const imageCache = new Map();
    const slotSources = [];
    for (const message of messages) {
        for (const slot of message.slots) if (slot.sourceSrc) slotSources.push(slot.sourceSrc);
    }
    await normalizeImageSources(slotSources, imageCache, onProgress);
    for (const message of messages) {
        for (const slot of message.slots) {
            if (slot.sourceSrc) slot.image = imageCache.get(slot.sourceSrc) || null;
        }
    }

    const captured = {
        title,
        chatId,
        capturedAt: Date.now(),
        userName: userLabel,
        characterName: characterLabel,
        includeHidden,
        allFloorsCount: raw.length,
        messages,
        imageCache,
        tags: detectHideableTags(messages.map(message => message.text)),
    };
    await rebuildCapturedBlocks(captured, { hiddenTags: new Set(), onProgress });
    onProgress?.({ phase: 'done', done: messages.length, total: messages.length });
    return captured;
}

export function buildBookForScope(captured, scope) {
    const allowed = new Set(scope === 'all' ? ['assistant', 'user'] : ['assistant']);
    const floors = captured.messages
        .filter(message => allowed.has(message.role))
        .map(message => JSON.parse(JSON.stringify({
            id: message.id,
            role: message.role,
            name: message.name,
            hidden: message.hidden,
            blocks: message.blocks,
        })));
    return {
        title: captured.title,
        chatId: captured.chatId,
        capturedAt: captured.capturedAt,
        userName: captured.userName,
        characterName: captured.characterName,
        scope,
        includeHidden: captured.includeHidden,
        allFloorsCount: captured.allFloorsCount,
        floors,
    };
}
