import {
    inlineText,
    isHexColor,
    normalizeText,
    parseCssColor,
    relativeLuminance,
    rgbaToHex,
    truncateText,
} from './util.js';

const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'META', 'LINK', 'BASE', 'TITLE',
    'OBJECT', 'EMBED', 'AUDIO', 'VIDEO', 'SOURCE', 'TRACK', 'MAP', 'AREA',
    'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'OPTGROUP', 'DIALOG',
]);

const INLINE_TAGS = new Set([
    'A', 'ABBR', 'B', 'BDI', 'BDO', 'BUTTON', 'CITE', 'CODE', 'DATA', 'DEL', 'DFN',
    'EM', 'FONT', 'I', 'INS', 'KBD', 'LABEL', 'MARK', 'Q', 'RP', 'RT', 'RUBY',
    'S', 'SAMP', 'SMALL', 'SPAN', 'STRIKE', 'STRONG', 'SUB', 'SUP', 'TIME', 'U',
    'VAR', 'WBR',
]);

const BLOCK_TAGS = new Set([
    'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'CENTER', 'DD', 'DETAILS', 'DIV',
    'DL', 'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2',
    'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'MENU', 'NAV', 'OL', 'P',
    'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL',
]);

const HTML_TAG_HINT = /<\/?(?:!doctype\s+html|html|head|body|style|div|section|article|main|header|footer|table|span|p|h[1-6]|figure|img|svg|canvas|button|ul|ol|li|details)\b/i;

function elementChildren(node) {
    return Array.from(node?.children ?? []);
}

function getWindowFor(node) {
    try {
        return node?.ownerDocument?.defaultView || (node?.nodeType === 9 ? node.defaultView : null) || null;
    } catch {
        return null;
    }
}

function computed(node) {
    const win = getWindowFor(node);
    if (!win || node.nodeType !== 1) return null;
    try {
        return win.getComputedStyle(node);
    } catch {
        return null;
    }
}

function getSizeHint(el) {
    const width = Number.parseFloat(el?.getAttribute?.('width') || '') || 0;
    const height = Number.parseFloat(el?.getAttribute?.('height') || '') || 0;
    let rectW = 0;
    let rectH = 0;
    try {
        const rect = el.getBoundingClientRect?.();
        rectW = rect?.width || 0;
        rectH = rect?.height || 0;
    } catch { /* ignore */ }
    return {
        width: el?.naturalWidth || width || rectW || 0,
        height: el?.naturalHeight || height || rectH || 0,
        displayedWidth: rectW || width || 0,
        displayedHeight: rectH || height || 0,
    };
}

function isTinyImage(el) {
    const size = getSizeHint(el);
    const biggest = Math.max(size.width, size.height, size.displayedWidth, size.displayedHeight);
    return biggest > 0 && biggest < 52;
}

function cleanAltText(alt) {
    const text = inlineText(alt);
    if (!text || text.length < 3 || text.length > 140) return '';
    if (/^(image|img|picture|photo|截图|图片|图像)(?:[ _-]?\d+)?$/i.test(text)) return '';
    if (/\.(png|jpe?g|webp|gif|avif|bmp|svg)(?:[?#].*)?$/i.test(text)) return '';
    if (/^(data:|blob:|https?:)/i.test(text)) return '';
    return text;
}

function cleanUrl(value, rootDocument = document) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    if (/^(data:|blob:)/i.test(raw)) return raw;
    try {
        return new URL(raw, rootDocument?.baseURI || window.location.href).href;
    } catch {
        return raw;
    }
}

function attrImageUrl(el, rootDocument) {
    const candidates = [
        el.currentSrc,
        el.getAttribute('data-src'),
        el.getAttribute('data-original'),
        el.getAttribute('data-lazy-src'),
        el.getAttribute('src'),
    ];
    for (const candidate of candidates) {
        const clean = cleanUrl(candidate, rootDocument);
        if (clean) return clean;
    }
    return '';
}

function imageBlockFromUrl(src, el, rootDocument) {
    const size = getSizeHint(el);
    return {
        type: 'image',
        src,
        width: size.width || size.width || 0,
        height: size.height || 0,
        alt: cleanAltText(el?.getAttribute?.('alt') || el?.getAttribute?.('title') || ''),
        caption: '',
        embedded: false,
    };
}

function parseColorFromBackground(value) {
    if (!value) return null;
    const matches = String(value).match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}/gi) || [];
    for (const match of matches) {
        const parsed = parseCssColor(match);
        if (parsed && parsed.a > 0.05) return parsed;
    }
    return null;
}

function themeFromElement(el, options = {}) {
    const cs = computed(el);
    const styleAttr = el?.getAttribute?.('style') || '';
    let background = null;
    let foreground = null;
    let accent = null;
    if (cs) {
        const bg = parseCssColor(cs.backgroundColor);
        const bgImage = parseColorFromBackground(cs.backgroundImage);
        background = bg && bg.a > 0.15 ? bg : bgImage;
        const fg = parseCssColor(cs.color);
        foreground = fg && fg.a > 0.2 ? fg : null;
        accent = parseCssColor(cs.borderTopColor) || parseCssColor(cs.borderLeftColor);
    } else {
        const inline = /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i.exec(styleAttr);
        if (inline) background = parseColorFromBackground(inline[1]);
        const inlineFg = /(?:^|;)\s*color\s*:\s*([^;]+)/i.exec(styleAttr);
        if (inlineFg) foreground = parseCssColor(inlineFg[1]);
        const inlineBorder = /(?:^|;)\s*border(?:-color)?\s*:\s*([^;]+)/i.exec(styleAttr);
        if (inlineBorder) {
            const color = parseColorFromBackground(inlineBorder[1]);
            if (color) accent = color;
        }
    }
    if (!background) background = { r: 250, g: 246, b: 238, a: 1 };
    if (!foreground) foreground = { r: 56, g: 44, b: 35, a: 1 };
    const dark = relativeLuminance(background) < 0.42;
    if (dark && relativeLuminance(foreground) < 0.45) foreground = { r: 244, g: 234, b: 213, a: 1 };
    if (!dark && relativeLuminance(foreground) > 0.82) foreground = { r: 56, g: 44, b: 35, a: 1 };
    if (!accent || accent.a < 0.25) {
        accent = dark ? { r: 202, g: 165, b: 105, a: 1 } : { r: 155, g: 112, b: 73, a: 1 };
    }
    return {
        background: rgbaToHex(background),
        foreground: rgbaToHex(foreground),
        accent: rgbaToHex(accent),
        dark,
        source: options.source || 'inline',
    };
}

function sanitizeTheme(value) {
    if (!value || typeof value !== 'object') return null;
    const safe = hex => (isHexColor(hex) ? hex : null);
    if (!safe(value.background) || !safe(value.foreground) || !safe(value.accent)) return null;
    return {
        background: value.background,
        foreground: value.foreground,
        accent: value.accent,
        dark: Boolean(value.dark),
        source: value.source || 'inline',
    };
}

function normalizeBlockTheme(block) {
    if (block.theme) block.theme = sanitizeTheme(block.theme) || {
        background: '#faf6ee', foreground: '#382c23', accent: '#9b7049', dark: false, source: 'inline',
    };
}

function getImageAliases(root) {
    return Array.from(root.querySelectorAll?.('img, iframe, canvas, svg') ?? []);
}

function isHiddenSelf(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hasAttribute('hidden')) return true;
    if (String(el.getAttribute('aria-hidden') || '').toLowerCase() === 'true') return true;
    const cs = computed(el);
    if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return true;
    return false;
}

function isClosedDetailsContent(el) {
    // Raw-message export expands <details> even when the chat widget renders it
    // collapsed.  Otherwise inner monologue/notes would be lost without the user
    // ever choosing the <details> chip.  The user can still hide the whole
    // <details>…</details> block explicitly.
    return false;
}

function looksLikeHtml(text) {
    const value = String(text || '').trim();
    if (value.length < 12 || value.length > 500000) return false;
    if (!HTML_TAG_HINT.test(value)) return false;
    return (value.match(/<\/?[a-z][^>]*>/gi) || []).length >= 3;
}

function isCommandLineCode(text) {
    const value = String(text || '').trim();
    if (!value) return false;
    if (/^\s*(?:\$ |> |#!\/|(?:import|export|const|let|var|function|class|def|return|public|private)\b|<\?php|SELECT\s+.+\s+FROM\b)/im.test(value)) return true;
    return false;
}

/**
 * Turn one rendered message DOM tree into a flat list of safe, semantic blocks.
 * Nothing here writes back to SillyTavern's DOM.
 */
export function extractBlocksFromRoot(root, options = {}) {
    const blocks = [];
    if (!root) return blocks;
    const baseDocument = root.ownerDocument || document;
    const state = { blocks, text: '', context: options.context || {} };
    walkChildren(root, state, {
        blockType: 'paragraph',
        inCard: false,
        listDepth: 0,
        allowCards: true,
        ...options.context,
    });
    flush(state);
    finalizeBlocks(state.blocks, true);
    return state.blocks;
}

function currentContextDefaults() {
    return { blockType: 'paragraph', inCard: false, listDepth: 0, allowCards: true, headingLevel: 0 };
}

function flush(state) {
    const text = normalizeText(state.text);
    state.text = '';
    if (!text) return;
    const context = state.context;
    const blockType = context.blockType || 'paragraph';
    const block = { type: blockType, text };
    if (blockType === 'heading') block.level = context.headingLevel || 2;
    if (blockType === 'detailsSummary') {
        block.type = 'paragraph';
        block.summary = true;
    }
    state.blocks.push(block);
}

function flushAndRestore(state, context) {
    flush(state);
    state.context = { ...state.context, ...context };
}

function walkChildren(parent, state, context, flushAtEnd = true) {
    const previous = state.context;
    state.context = { ...previous, ...context };
    const parentStyle = parent?.nodeType === 1 ? computed(parent) : null;
    const isFlexOrGrid = Boolean(parentStyle && /(?:flex|grid)/.test(parentStyle.display || ''));
    let elementIndex = 0;
    for (const node of Array.from(parent.childNodes || [])) {
        if (isFlexOrGrid && node.nodeType === 1 && elementIndex > 0) {
            // Flex/grid gaps visually separate adjacent inline items, but they are not
            // real whitespace text nodes. Keep the two values from being glued together.
            if (state.text && !/\s$/.test(state.text)) state.text += ' ';
        }
        walkNode(node, state);
        if (node.nodeType === 1) elementIndex++;
    }
    if (flushAtEnd) flush(state);
    state.context = previous;
}

function walkNode(node, state) {
    if (node.nodeType === 3) {
        const value = node.nodeValue || '';
        if (value) {
            if (node.parentElement && isClosedDetailsContent(node.parentElement)) return;
            state.text += value.replace(/\s+/g, ' ');
        }
        return;
    }
    if (node.nodeType !== 1) return;
    const el = node;
    const tag = el.tagName;
    if (SKIP_TAGS.has(tag)) return;
    if (isHiddenSelf(el)) return;
    if (isClosedDetailsContent(el)) return;
    if (el.classList?.contains('avatar') || el.closest?.('.avatar')) return;
    const isUiOnly = el.matches?.('.mes_buttons, .swipe_left, .swipe_right, .mes_edit, .mes_edit_buttons, .mesIDDisplay, .tokenCounterDisplay, .mes_media');
    if (isUiOnly) return;

    if (tag === 'BR') {
        flush(state);
        return;
    }

    if (tag === 'IMG') {
        flush(state);
        if (!isTinyImage(el)) {
            const src = attrImageUrl(el, baseDocumentFor(el));
            if (src) state.blocks.push(imageBlockFromUrl(src, el, baseDocumentFor(el)));
        }
        return;
    }

    if (tag === 'IFRAME') {
        flush(state);
        const widget = extractIframeBlock(el);
        if (widget) state.blocks.push(widget);
        return;
    }

    if (tag === 'CANVAS') {
        flush(state);
        if (!isTinyCanvas(el)) {
            try {
                const dataUrl = el.toDataURL('image/png');
                if (dataUrl && dataUrl.length > 200) {
                    state.blocks.push({
                        type: 'image', src: dataUrl, width: el.width || 0, height: el.height || 0,
                        alt: cleanAltText(el.getAttribute('aria-label') || ''), caption: '', embedded: false,
                    });
                }
            } catch { /* tainted canvas */ }
        }
        return;
    }

    if (tag === 'SVG') {
        flush(state);
        const rect = el.getBoundingClientRect?.();
        const biggest = Math.max(rect?.width || 0, rect?.height || 0, Number(el.getAttribute('width')) || 0, Number(el.getAttribute('height')) || 0);
        if (biggest >= 64) {
            try {
                const markup = new XMLSerializer().serializeToString(el);
                const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
                state.blocks.push({
                    type: 'image', src, width: rect?.width || Number(el.getAttribute('width')) || 0,
                    height: rect?.height || Number(el.getAttribute('height')) || 0, alt: '', caption: '', embedded: false,
                });
            } catch { /* ignore */ }
        }
        return;
    }

    if (tag === 'DETAILS') {
        flush(state);
        extractDetails(el, state);
        return;
    }

    if (tag === 'SUMMARY') {
        // A summary outside a details element is treated as emphasized paragraph.
        flush(state);
        const summaryBlocks = extractSubBlocks(el, { ...state.context, blockType: 'paragraph', allowCards: false });
        for (const block of summaryBlocks) {
            if (block.type === 'paragraph') block.summary = true;
            state.blocks.push(block);
        }
        return;
    }

    if (tag === 'LI') {
        flush(state);
        extractListItem(el, state);
        return;
    }

    if (tag === 'TR') {
        flush(state);
        extractTableRow(el, state);
        return;
    }

    if (tag === 'TABLE') {
        flush(state);
        if (canBeCard(el, state.context)) {
            const card = makeCardBlock(el, state.context);
            if (card) state.blocks.push(card);
        } else {
            walkChildren(el, state, { ...state.context, allowCards: false });
        }
        return;
    }

    if (tag === 'PRE') {
        flush(state);
        extractPre(el, state);
        return;
    }

    if (tag === 'HR') {
        flush(state);
        state.blocks.push({ type: 'divider' });
        return;
    }

    if (tag === 'BLOCKQUOTE') {
        flush(state);
        const quoted = extractSubBlocks(el, { ...state.context, allowCards: false });
        for (const block of quoted) {
            if (block.type === 'paragraph') block.type = 'quote';
            else if (block.type === 'listItem') block.type = 'quote';
            state.blocks.push(block);
        }
        return;
    }

    if (tag === 'FIGCAPTION') {
        flush(state);
        const captionBlocks = extractSubBlocks(el, { ...state.context, blockType: 'caption', allowCards: false });
        for (const block of captionBlocks) {
            if (block.type === 'caption') state.blocks.push(block);
            else if (block.type !== 'image') state.blocks.push(block);
        }
        return;
    }

    if (/^H[1-6]$/.test(tag)) {
        flush(state);
        const level = Number(tag.slice(1));
        walkChildren(el, state, { ...state.context, blockType: 'heading', headingLevel: Math.min(level, 4), allowCards: false });
        return;
    }

    if (INLINE_TAGS.has(tag)) {
        // Inline wrappers belong to the current paragraph and must never split it.
        walkChildren(el, state, {}, false);
        return;
    }

    if (BLOCK_TAGS.has(tag)) {
        flush(state);
        if (!state.context.inCard && canBeCard(el, state.context)) {
            const card = makeCardBlock(el, state.context);
            if (card) {
                state.blocks.push(card);
                return;
            }
        }
        walkChildren(el, state, { ...state.context, allowCards: true });
        flush(state);
        return;
    }

    // Unknown custom elements: keep their visible content, never their code.
    const customStyle = computed(el);
    const customIsBlock = Boolean(customStyle && customStyle.display && !customStyle.display.startsWith('inline') && customStyle.display !== 'contents');
    if (customIsBlock) flush(state);
    walkChildren(el, state, {}, false);
    if (customIsBlock) flush(state);
}

function baseDocumentFor(el) {
    return el.ownerDocument || document;
}

function isTinyCanvas(el) {
    const width = Number(el.width) || el.getBoundingClientRect?.().width || 0;
    const height = Number(el.height) || el.getBoundingClientRect?.().height || 0;
    return Math.max(width, height) > 0 && Math.max(width, height) < 52;
}

function extractSubBlocks(el, context) {
    const oldBlocks = [];
    const sub = { blocks: oldBlocks, text: '', context: { ...(context || {}) } };
    walkChildren(el, sub, { ...(context || {}) });
    finalizeBlocks(oldBlocks, true);
    return oldBlocks;
}

function extractDetails(el, state) {
    const summary = elementChildren(el).find(child => child.tagName === 'SUMMARY');
    if (summary) {
        const summaryBlocks = extractSubBlocks(summary, {
            ...state.context, blockType: 'paragraph', allowCards: false,
        });
        for (const block of summaryBlocks) {
            if (block.type === 'paragraph') block.summary = true;
            state.blocks.push(block);
        }
    }
    for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === 1 && child.tagName === 'SUMMARY') continue;
        walkNode(child, state);
    }
    flush(state);
}

function extractListItem(el, state) {
    const parent = el.parentElement;
    const depth = Number(state.context.listDepth || 0);
    let marker = '•';
    if (parent?.tagName === 'OL') {
        const siblings = elementChildren(parent).filter(child => child.tagName === 'LI');
        marker = `${Math.max(1, siblings.indexOf(el) + 1)}.`;
    }
    const childBlocks = extractSubBlocks(el, { ...state.context, listDepth: depth + 1, allowCards: false });
    let marked = false;
    for (const block of childBlocks) {
        if (!marked && (block.type === 'paragraph' || block.type === 'quote')) {
            block.type = 'listItem';
            block.marker = marker;
            block.indent = depth;
            marked = true;
        }
        state.blocks.push(block);
    }
}

function extractTableRow(el, state) {
    const cells = elementChildren(el).filter(child => child.tagName === 'TH' || child.tagName === 'TD');
    const values = cells.map(cell => {
        const parts = extractSubBlocks(cell, { ...state.context, allowCards: false });
        return inlineText(renderPlainText(parts));
    }).filter(Boolean);
    if (values.length) {
        state.blocks.push({ type: 'tableRow', text: values.join('  ·  '), cells: values });
    }
}

function extractPre(el, state) {
    const raw = String(el.textContent || '').replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n').trim();
    if (!raw) return;
    if (looksLikeHtml(raw)) {
        try {
            const doc = new DOMParser().parseFromString(raw, 'text/html');
            const parsedBlocks = extractBlocksFromRoot(doc.body, { context: { inCard: true, allowCards: false } });
            const theme = detectDocumentTheme(doc);
            state.blocks.push({
                type: 'card',
                blocks: parsedBlocks.length ? parsedBlocks : [{ type: 'paragraph', text: '（互动美化组件）' }],
                widget: true,
                origin: 'html-block',
                theme: sanitizeTheme(theme) || defaultCardTheme(),
            });
            return;
        } catch { /* fall through */ }
        // Markup that cannot be displayed as a component should never leak as raw code.
        return;
    }
    // Fenced code is source material for widgets, not story prose. Never print it into the book.
}

const CARD_SELECTOR_SKIP = new Set(['P', 'SPAN', 'A', 'STRONG', 'EM', 'B', 'I', 'SMALL', 'CODE', 'LABEL', 'SUMMARY']);
const CARD_BLOCK_ALLOW = new Set(['DIV', 'SECTION', 'ARTICLE', 'ASIDE', 'HEADER', 'FOOTER', 'MAIN', 'FIGURE', 'TABLE', 'BLOCKQUOTE', 'UL', 'OL', 'FORM']);

function canBeCard(el, context) {
    if (!context || context.inCard || context.allowCards === false) return false;
    if (!CARD_BLOCK_ALLOW.has(el.tagName)) return false;
    const cs = computed(el);
    if (!cs) return false;
    if (cs.display === 'inline' || cs.display === 'contents') return false;
    if (el === el.ownerDocument?.body) return false;
    const bg = parseCssColor(cs.backgroundColor);
    const bgImage = parseColorFromBackground(cs.backgroundImage);
    const borderColor = parseCssColor(cs.borderTopColor);
    const borderWidth = Number.parseFloat(cs.borderTopWidth) || 0;
    const borderLeftWidth = Number.parseFloat(cs.borderLeftWidth) || 0;
    const hasPaint = Boolean(
        (bg && bg.a > 0.15) ||
        bgImage ||
        ((borderWidth > 0 || borderLeftWidth > 0) && borderColor && borderColor.a > 0.2) ||
        (cs.boxShadow && cs.boxShadow !== 'none' && cs.boxShadow.includes('rgb'))
    );
    if (!hasPaint) return false;
    const text = inlineText(el.innerText || el.textContent || '');
    const hasMedia = Boolean(el.querySelector?.('img, canvas, svg'));
    if (!text && !hasMedia) return false;
    if (text.length > 6000) return false;
    try {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.width < 80) return false;
        if (rect.height > 0 && rect.height < 16) return false;
    } catch { /* ignore */ }
    return true;
}

function makeCardBlock(el, context) {
    const inner = extractSubBlocks(el, { ...context, inCard: true, allowCards: false });
    if (!inner.length) return null;
    const theme = themeFromElement(el);
    return {
        type: 'card',
        blocks: inner,
        widget: false,
        theme: sanitizeTheme(theme) || defaultCardTheme(),
    };
}

function defaultCardTheme() {
    return { background: '#faf6ee', foreground: '#382c23', accent: '#9b7049', dark: false, source: 'default' };
}

function detectDocumentTheme(doc) {
    if (!doc) return defaultCardTheme();
    const body = doc.body || doc.documentElement;
    if (!body) return defaultCardTheme();
    const win = doc.defaultView;
    let background = null;
    let foreground = null;
    let accent = null;
    if (win?.getComputedStyle) {
        try {
            const bodyStyle = win.getComputedStyle(body);
            const bg = parseCssColor(bodyStyle.backgroundColor);
            if (bg && bg.a > 0.15) background = bg;
            const fg = parseCssColor(bodyStyle.color);
            if (fg && fg.a > 0.2) foreground = fg;
            for (const el of [body, ...Array.from(body.querySelectorAll('*')).slice(0, 60)]) {
                const cs = win.getComputedStyle(el);
                if (!background) {
                    const bg2 = parseCssColor(cs.backgroundColor);
                    if (bg2 && bg2.a > 0.15) background = bg2;
                }
                const border = parseCssColor(cs.borderTopColor) || parseCssColor(cs.borderLeftColor);
                const bw = (Number.parseFloat(cs.borderTopWidth) || 0) + (Number.parseFloat(cs.borderLeftWidth) || 0);
                if (!accent && border && border.a > 0.3 && bw > 0) accent = border;
                if (background && accent) break;
            }
        } catch { /* ignore */ }
    }
    if (!background) {
        const walk = Array.from(body.querySelectorAll?.('[style]') || []).slice(0, 40);
        for (const el of walk) {
            const style = el.getAttribute('style') || '';
            if (!background) {
                const m = /(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i.exec(style);
                if (m) background = parseColorFromBackground(m[1]);
            }
            if (!accent) {
                const m = /(?:^|;)\s*border(?:-color)?\s*:\s*([^;]+)/i.exec(style);
                if (m) accent = parseColorFromBackground(m[1]);
            }
        }
    }
    if (!background) background = { r: 250, g: 246, b: 238, a: 1 };
    if (!foreground) foreground = relativeLuminance(background) < 0.42
        ? { r: 244, g: 234, b: 213, a: 1 } : { r: 56, g: 44, b: 35, a: 1 };
    if (!accent) accent = relativeLuminance(background) < 0.42
        ? { r: 202, g: 165, b: 105, a: 1 } : { r: 155, g: 112, b: 73, a: 1 };
    return {
        background: rgbaToHex(background), foreground: rgbaToHex(foreground), accent: rgbaToHex(accent),
        dark: relativeLuminance(background) < 0.42, source: 'document',
    };
}

function extractIframeBlock(el) {
    let doc = null;
    let theme = null;
    const srcdoc = el.getAttribute('srcdoc') || '';
    try {
        if (el.contentDocument && el.contentDocument.body) {
            doc = el.contentDocument;
        }
    } catch { /* cross-origin iframe */ }
    if (!doc) {
        if (srcdoc) {
            try {
                doc = new DOMParser().parseFromString(srcdoc, 'text/html');
            } catch { /* ignore */ }
        }
    }
    let childBlocks = [];
    if (doc?.body) {
        try {
            childBlocks = extractBlocksFromRoot(doc.body, { context: { inCard: true, allowCards: false } });
        } catch (error) {
            console.warn('[图文楼层册] 无法读取交互组件，已跳过其静态内容：', error);
            childBlocks = [];
        }
        theme = sanitizeTheme(detectDocumentTheme(doc)) || defaultCardTheme();
    }
    if (!childBlocks.length) {
        childBlocks = [{ type: 'paragraph', text: '（互动美化组件）' }];
    }
    if (!theme) theme = defaultCardTheme();
    if (!doc?.body) return null;
    return { type: 'card', blocks: childBlocks, widget: true, origin: 'iframe', theme };
}

export function finalizeBlocks(blocks, isRoot = false) {
    if (!Array.isArray(blocks)) return;
    for (let i = blocks.length - 1; i >= 0; i--) {
        const block = blocks[i];
        if (!block || typeof block !== 'object') {
            blocks.splice(i, 1);
            continue;
        }
        if (block.type === 'card') {
            finalizeBlocks(block.blocks, false);
            normalizeBlockTheme(block);
            if (!block.blocks.length) blocks.splice(i, 1);
            continue;
        }
        if (block.type === 'paragraph' || block.type === 'heading' || block.type === 'quote' || block.type === 'listItem' || block.type === 'tableRow' || block.type === 'caption' || block.type === 'code') {
            if (typeof block.text !== 'string') block.text = '';
            if (!block.text.trim()) {
                // Empty paragraphs are invisible; drop them.
                blocks.splice(i, 1);
            }
        }
    }
    // Attach a caption block to the image right before it (or recursively inside cards).
    for (let i = 0; i < blocks.length - 1; i++) {
        const current = blocks[i];
        const next = blocks[i + 1];
        if (current.type === 'image' && !current.caption && next.type === 'caption' && next.text) {
            current.caption = next.text;
            blocks.splice(i + 1, 1);
            i--;
        }
    }
}

export function flattenBlocksText(blocks, options = {}) {
    const parts = [];
    for (const block of blocks || []) {
        if (!block) continue;
        if (block.type === 'card') parts.push(flattenBlocksText(block.blocks, options));
        else if (block.type === 'image') {
            if (options.includeCaptions !== false) parts.push(block.caption || block.alt || '');
        } else if (block.type === 'divider') {
            // A divider has no textual meaning.
        } else if (typeof block.text === 'string') parts.push(block.text);
    }
    return parts.filter(Boolean).join(options.separator ?? ' ');
}

export function summarizeFloor(floor, maxLength = 36) {
    let text = flattenBlocksText(floor.blocks, { includeCaptions: true });
    text = inlineText(text);
    if (!text) {
        const hasImage = floor.blocks.some(block => block.type === 'image' || block.blocks?.some(child => child.type === 'image'));
        text = hasImage ? '一幅插图' : '（无可显示文字）';
    }
    return truncateText(text, maxLength);
}

export function countFloorImages(blocks) {
    let count = 0;
    for (const block of blocks || []) {
        if (block.type === 'image') count++;
        else if (block.type === 'card') count += countFloorImages(block.blocks);
    }
    return count;
}

function renderPlainText(blocks) {
    return flattenBlocksText(blocks, { includeCaptions: true, separator: ' ' });
}

export function makeEmptyBlock() {
    return { type: 'empty', text: '此楼经正则处理后没有可显示的文字或图像。' };
}

export async function extractBlocksFromElement(el) {
    const blocks = extractBlocksFromRoot(el);
    if (!blocks.length) blocks.push(makeEmptyBlock());
    return blocks;
}
