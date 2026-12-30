/**
 * Tag detection and content filtering inspired by 酒馆书斋's tag chips.
 * Only tag-wrapped content is hidden; no markup is executed and no DOM
 * structure from the original renderer is required.
 */
export const CODE_BLOCK_TAG = '```代码块```';

const STANDARD_TAG_SKIP = new Set([
    'br', 'b', 'i', 'u', 'em', 'strong', 'p', 'div', 'span', 'hr', 'img', 'a',
    'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'tr', 'td',
    'th', 'thead', 'tbody', 'tfoot', 'blockquote', 'pre', 'code', 'section',
    'article', 'header', 'footer', 'main', 'aside', 'nav', 'figure', 'figcaption',
    'style', 'script', 'html', 'head', 'body', 'title', 'meta', 'link', 'base',
    'input', 'textarea', 'select', 'button', 'label', 'form', 'iframe', 'source',
    'video', 'audio', 'canvas', 'svg', 'path', 'template', 'noscript',
    'image', 'imgthink',
]);

const OPEN_TAG_RE = /<([a-zA-Z_\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff00-\uffef][a-zA-Z0-9_\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff00-\uffef\-.:]*)[^>]*>/g;
const CLOSE_TAG_RE = /<\/([a-zA-Z_\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff00-\uffef][a-zA-Z0-9_\u4e00-\u9fff\u3400-\u4dbf\u3000-\u303f\uff00-\uffef\-.:]*)\s*>/g;

function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countInto(counts, tag) {
    counts[tag] = (counts[tag] || 0) + 1;
}

/**
 * Count how many floors contain each custom tag.  A tag counts once per floor,
 * matching 酒馆书斋's chips, so counts stay useful rather than being dominated by
 * one huge block with hundreds of nested <option> tags.
 */
export function detectHideableTags(texts) {
    const counts = {};
    for (const raw of texts || []) {
        const source = String(raw ?? '');
        const withoutCode = source.replace(/```[\s\S]*?```/g, ' ');
        if (withoutCode !== source) countInto(counts, CODE_BLOCK_TAG);
        const seen = new Set();
        for (const match of withoutCode.matchAll(OPEN_TAG_RE)) {
            const tag = match[1].toLowerCase();
            if (!tag || tag.startsWith('!') || STANDARD_TAG_SKIP.has(tag) || seen.has(tag)) continue;
            seen.add(tag);
            countInto(counts, tag);
        }
        for (const match of withoutCode.matchAll(CLOSE_TAG_RE)) {
            const tag = match[1].toLowerCase();
            if (!tag || STANDARD_TAG_SKIP.has(tag) || seen.has(tag)) continue;
            seen.add(tag);
            countInto(counts, tag);
        }
    }
    return counts;
}

export function tagLabel(tag) {
    if (tag === CODE_BLOCK_TAG) return '代码块';
    return `<${tag}>`;
}

/**
 * Remove the tag and everything it wraps.  Paired, self-closing and unclosed
 * opening tags are all handled; a leftover closing tag is dropped as well.
 */
export function applyTagFilters(text, hiddenTags) {
    let result = String(text ?? '');
    if (!hiddenTags || !hiddenTags.size) return result;
    if (hiddenTags.has(CODE_BLOCK_TAG)) {
        result = result.replace(/```[\s\S]*?```/g, '');
    }
    for (const tag of hiddenTags) {
        if (tag === CODE_BLOCK_TAG) continue;
        const escaped = escapeRegExp(tag);
        try {
            result = result.replace(new RegExp(`<${escaped}(?:\\s[^>]*)?>[\\s\\S]*?</${escaped}\\s*>`, 'gi'), '');
            result = result.replace(new RegExp(`<${escaped}(?:\\s[^>]*)?/\\s*>`, 'gi'), '');
            result = result.replace(new RegExp(`<${escaped}(?:\\s[^>]*)?>[\\s\\S]*$`, 'gi'), '');
            result = result.replace(new RegExp(`</${escaped}\\s*>`, 'gi'), '');
        } catch { /* malformed tag name — skip it */ }
    }
    return result;
}
