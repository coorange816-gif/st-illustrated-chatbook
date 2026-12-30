import { strToU8, zipSync } from 'fflate';
import { summarizeFloor } from './extract.js';
import {
    dataUrlToBytes,
    escapeHtml,
    inlineText,
    isHexColor,
    localDateText,
    padNumber,
    safeFilename,
} from './util.js';

export const HTML_STYLE = String.raw`
:root{color-scheme:light dark;--paper:#fbf8f1;--ink:#302821;--muted:#7d6e61;--line:#ddcfbb;--accent:#9f4933;--gold:#b58a50}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:#d8cdbb;color:var(--ink);font-family:"Noto Serif SC","Songti SC","STSong","SimSun",serif;line-height:1.85}
.book{max-width:860px;margin:0 auto;padding:28px 18px 80px}
.cover,.toc,.floor{background:var(--paper);border-radius:4px;box-shadow:0 18px 48px rgba(58,42,25,.2);margin:0 auto 28px;padding:58px 68px;position:relative}
.cover{min-height:88vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;background:linear-gradient(135deg,#f3eadb,#faf5eb 60%,#eee1cc);overflow:hidden}
.cover:before,.cover:after{content:"";position:absolute;top:0;bottom:0;width:8px;background:var(--accent)}
.cover:before{left:0}.cover:after{right:0}
.seal{width:86px;height:86px;border:1.5px solid var(--accent);border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:38px;color:var(--accent);box-shadow:0 0 0 6px rgba(181,138,80,.12);margin-bottom:52px}
.cover-kicker{font-family:system-ui,sans-serif;font-size:11px;letter-spacing:.32em;color:var(--muted);margin:0 0 20px}
.cover h1{font-size:46px;letter-spacing:.08em;margin:0 0 12px;font-weight:700}
.cover-tagline{color:var(--muted);font-size:14px;margin:0 0 28px}
.cover-line{width:72px;height:1px;background:var(--accent);margin:0 auto 26px}
.cover-book-title{font-size:25px;color:#7b3523;margin:0 0 9px}
.cover-sub{font-family:system-ui,sans-serif;color:var(--muted);font-size:13px;margin:0 0 72px}
.cover-stats{font-size:16px;margin:0 0 8px}
.cover-date{color:var(--muted);font-size:12px;margin:8px 0 0}
.cover-note{color:var(--muted);font-family:system-ui,sans-serif;font-size:11px;margin:8px 0 0}
.toc h2{font-size:32px;margin:0 0 8px;font-weight:700}
.toc-kicker{font-family:system-ui,sans-serif;font-size:10px;letter-spacing:.25em;color:var(--accent);margin:0 0 22px}
.toc-list{list-style:none;margin:0;padding:0}
.toc-list li{border-bottom:1px solid var(--line);padding:11px 0}
.toc-list a{display:grid;grid-template-columns:60px 1fr;gap:8px;text-decoration:none;color:inherit;align-items:start}
.toc-no{font-size:20px;color:var(--accent);font-weight:700;line-height:1.4}
.toc-name{display:block;font-size:16px;font-weight:700}
.toc-role{font-family:system-ui,sans-serif;font-size:10px;color:var(--accent);font-weight:500;margin-left:7px;white-space:nowrap}
.toc-excerpt{display:block;color:var(--muted);font-size:12.5px;line-height:1.65;margin-top:2px}
.floor{break-before:page;page-break-before:always}
.floor-head{display:flex;gap:16px;align-items:flex-start;border-bottom:1px solid var(--line);padding-bottom:13px;margin-bottom:22px}
.floor-no{font-size:34px;line-height:1.2;color:var(--accent);font-weight:700;flex:none}
.floor-eyebrow{font-family:system-ui,sans-serif;font-size:10px;letter-spacing:.08em;color:var(--accent);margin-bottom:3px}
.floor-role{display:inline-block}
.floor-hidden{display:inline-block;background:#efe1cc;color:#765b3e;border-radius:99px;padding:1px 8px;margin-left:6px;letter-spacing:0}
.floor-name{font-size:21px;margin:0;line-height:1.35}
.floor-body p{margin:0 0 .8em;white-space:pre-wrap;overflow-wrap:anywhere;text-align:justify}
.floor-body .text{font-size:16.5px}
.floor-body .heading{line-height:1.45;margin:1.1em 0 .55em;font-weight:700;break-after:avoid}
.floor-body .heading-l1,.floor-body .heading-l2{font-size:25px}
.floor-body .heading-l3,.floor-body .heading-l4{font-size:20px}
.floor-body .summary{font-size:14px;color:var(--muted);background:#f6efe2;border-radius:8px;padding:7px 11px;text-align:left}
.floor-body .quote{border-left:2px solid var(--accent);padding:2px 0 2px 17px;color:#6e5b4c;margin:1em 0;font-size:15px}
.floor-body .quote p{margin:0}
.floor-body .list-item{display:flex;gap:9px;align-items:flex-start;margin:0 0 .35em;margin-left:calc(var(--indent,0) * 18px)}
.floor-body .marker{color:var(--accent);flex:none;min-width:14px}
.floor-body .table-row{font-size:13px;background:#f7f1e6;border-bottom:1px solid var(--line);padding:6px 10px;margin:0 0 2px}
.floor-body .caption{text-align:center!important;color:var(--muted);font-size:12px;line-height:1.65;margin-top:-.35em}
.floor-body .image{margin:1.25em 0 1.35em;text-align:center;break-inside:avoid}
.floor-body .image img{display:block;max-width:100%;height:auto;max-height:78vh;margin:0 auto;border-radius:10px;box-shadow:0 7px 26px rgba(54,39,25,.2)}
.floor-body .image figcaption{text-align:center;color:var(--muted);font-size:12px;line-height:1.65;margin-top:8px}
.floor-body .card{margin:1.05em 0 1.2em;border:1px solid var(--cb-accent,#b79a72);border-left-width:3px;border-radius:12px;padding:15px 17px 12px;break-inside:avoid;font-size:14px;line-height:1.7}
.floor-body .card p,.floor-body .card .list-item{font-size:14px;line-height:1.7;margin-bottom:.35em;text-align:left}
.floor-body .card .heading{font-size:17px;margin:0 0 .45em;color:inherit}
.floor-body .card .image img{max-height:62vh}
.floor-body .card .image figcaption,.floor-body .card .caption{color:inherit;opacity:.72}
.floor-body .empty-note{color:var(--muted);font-style:italic;text-align:center;font-size:13px}
.floor-body .code{font-family:ui-monospace,"Cascadia Code","SFMono-Regular",Consolas,monospace;font-size:12px;white-space:pre-wrap;background:#f2ecdf;border-radius:8px;padding:12px 14px;overflow-wrap:anywhere}
.floor-body .divider{border:0;border-top:1px solid var(--line);width:40%;margin:22px auto}
.missing-image{border:1px dashed var(--line);border-radius:10px;padding:22px;text-align:center;color:var(--muted);font-size:13px}
@media(max-width:600px){.book{padding:10px 8px 40px}.cover,.toc,.floor{padding:34px 24px}.cover h1{font-size:35px}.cover-book-title{font-size:20px}.floor-no{font-size:27px}.floor-body .text{font-size:15.8px}}
@media screen and (prefers-color-scheme:dark){
:root{--paper:#1e1a16;--ink:#e8dccb;--muted:#aa9986;--line:#3d3329;--accent:#d58c66;--gold:#d2ae72}
body{background:#17130f;color:var(--ink)}
.cover{background:linear-gradient(135deg,#2c2219,#231c16 60%,#1a1512)}
.cover-book-title{color:#edbd99}
.floor-hidden{background:#3b2f24;color:#d6bda2}
.floor-body .summary{background:#2c241d;color:var(--muted)}
.floor-body .quote{color:#c9b79f}
.floor-body .table-row{background:#28221d}
.floor-body .code{background:#2b2520;color:#d9c9b3}
.floor-body .card{background-color:#29231e!important;color:#e6d7c3!important;border-color:#5b4638!important}
.floor-body .card .summary,.floor-body .card .table-row{background:rgba(255,255,255,.07);color:inherit}
.floor-body .card .quote{color:inherit}
.floor-body .image img{box-shadow:0 7px 26px rgba(0,0,0,.4)}
.missing-image{border-color:#5c4937}
.cover,.toc,.floor{box-shadow:0 18px 48px rgba(0,0,0,.45)}
}
@media print{body{background:#fff}.book{max-width:none;padding:0}.cover,.toc,.floor{box-shadow:none;margin:0;padding:0;min-height:auto}.cover{height:100vh}.toc{break-after:page}.floor{break-before:page}}
`;

function escAttr(value) {
    return escapeHtml(inlineText(value));
}

function imageTag(src, alt, extra = '') {
    return `<img src="${escAttr(src)}" alt="${escAttr(alt)}"${extra ? ' ' + extra : ''}/>`;
}

function themeStyle(theme) {
    const bg = isHexColor(theme?.background) ? theme.background : '#faf6ee';
    const fg = isHexColor(theme?.foreground) ? theme.foreground : '#382c23';
    const accent = isHexColor(theme?.accent) ? theme.accent : '#9b7049';
    return `background-color:${bg};color:${fg};border-color:${accent};--cb-accent:${accent};`;
}

/**
 * Render a block list to semantic HTML/XHTML fragment.
 * imageResolver(src, block) -> URL/path, or null to render a "not embedded" notice.
 */
export function blocksToXhtml(blocks, options = {}) {
    const {
        imageResolver = src => src,
        allowRemote = true,
        dropImageWhenMissing = false,
        headingLevelOffset = 0,
    } = options;
    const out = [];
    for (const block of blocks || []) {
        if (!block) continue;
        const text = typeof block.text === 'string' ? block.text : '';
        switch (block.type) {
            case 'paragraph': {
                if (!text.trim()) break;
                out.push(`<p class="${block.summary ? 'text summary' : 'text'}">${escapeHtml(text)}</p>`);
                break;
            }
            case 'heading': {
                if (!text.trim()) break;
                const level = Math.min(6, Math.max(1, Number(block.level) || 2) + headingLevelOffset);
                out.push(`<h${level} class="heading heading-l${block.level || 2}">${escapeHtml(text)}</h${level}>`);
                break;
            }
            case 'quote': {
                if (!text.trim()) break;
                out.push(`<blockquote class="quote"><p>${escapeHtml(text)}</p></blockquote>`);
                break;
            }
            case 'listItem': {
                if (!text.trim()) break;
                const indent = Math.min(4, Math.max(0, Number(block.indent) || 0));
                out.push(`<div class="list-item" style="--indent:${indent}"><span class="marker" aria-hidden="true">${escapeHtml(block.marker || '•')}</span><p>${escapeHtml(text)}</p></div>`);
                break;
            }
            case 'tableRow': {
                if (!text.trim()) break;
                out.push(`<div class="table-row">${escapeHtml(text)}</div>`);
                break;
            }
            case 'caption': {
                if (!text.trim()) break;
                out.push(`<p class="caption">${escapeHtml(text)}</p>`);
                break;
            }
            case 'code': {
                if (!text.trim()) break;
                out.push(`<pre class="code"><code>${escapeHtml(text)}</code></pre>`);
                break;
            }
            case 'empty': {
                out.push(`<p class="empty-note">${escapeHtml(text || '此楼没有可显示的文字或图像。')}</p>`);
                break;
            }
            case 'divider': {
                out.push('<hr class="divider"/>');
                break;
            }
            case 'image': {
                const caption = block.caption || (block.alt && block.alt.length <= 140 ? block.alt : '');
                const alt = block.alt || block.caption || '聊天插图';
                if (block.embedded && block.src) {
                    const resolved = imageResolver(block.src, block);
                    if (resolved) {
                        out.push(`<figure class="image">${imageTag(resolved, alt)}${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}</figure>`);
                    } else {
                        out.push(`<p class="missing-image">（此图未能嵌入）${caption ? `<br/>${escapeHtml(caption)}` : ''}</p>`);
                    }
                } else if (allowRemote && !dropImageWhenMissing && block.src && /^https?:/i.test(block.src)) {
                    out.push(`<figure class="image">${imageTag(block.src, alt)}${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}</figure>`);
                } else {
                    const why = block.missing ? '智绘姬插图未加载（位置已保留）' : '此图未能离线嵌入';
                    out.push(`<div class="missing-image">${why}${caption ? `<br/>${escapeHtml(caption)}` : ''}</div>`);
                }
                break;
            }
            case 'card': {
                out.push(`<div class="card" style="${themeStyle(block.theme)}">${blocksToXhtml(block.blocks || [], options)}</div>`);
                break;
            }
            default: {
                if (text.trim()) out.push(`<p class="text">${escapeHtml(text)}</p>`);
            }
        }
    }
    return out.join('\n');
}

export function coverMarkup(book, meta = {}) {
    const images = meta.imageCount ?? 0;
    const subtitle = book.scope === 'all' ? '{{user}} + {{chat}} · 全部对话' : '{{chat}} · 仅角色回复';
    return [
        '<header class="cover">',
        '<div class="seal" aria-hidden="true">阅</div>',
        '<p class="cover-kicker">SILLYTAVERN · 图文记录</p>',
        '<h1>图文楼层册</h1>',
        '<p class="cover-tagline">把这一场故事，装订成册</p>',
        '<div class="cover-line"></div>',
        `<p class="cover-book-title">《${escapeHtml(book.title || '当前聊天')}》</p>`,
        `<p class="cover-sub">${escapeHtml(subtitle)}</p>`,
        `<p class="cover-stats">${book.floors.length} 楼　·　${images} 幅插图</p>`,
        `<p class="cover-date">${escapeHtml(localDateText(new Date()))}</p>`,
        '<p class="cover-note">正则渲染后重排　·　可检索文字　·　无头像缩略图</p>',
        '</header>',
    ].join('\n');
}

export function tocMarkup(book, { forEpub = false, chapterHref = null } = {}) {
    const items = [];
    for (let i = 0; i < book.floors.length; i++) {
        const floor = book.floors[i];
        const href = forEpub ? chapterHref(floor, i) : `#floor-${floor.id}`;
        const roleTag = floor.role === 'user' ? '{{user}}' : '{{chat}}';
        items.push(`<li><a href="${escAttr(href)}"><span class="toc-no">#${escapeHtml(padNumber(floor.id))}</span><span class="toc-copy"><span class="toc-name">${escapeHtml(floor.name || '未命名')}<span class="toc-role">${roleTag}${floor.hidden ? ' · 隐藏' : ''}</span></span><span class="toc-excerpt">${escapeHtml(summarizeFloor(floor, 44))}</span></span></a></li>`);
    }
    return [
        '<nav class="toc" aria-label="楼层目录">',
        '<p class="toc-kicker">CONTENTS</p>',
        '<h2>目录</h2>',
        `<ol class="toc-list">${items.join('')}</ol>`,
        '</nav>',
    ].join('\n');
}

export function floorMarkup(floor, options = {}) {
    const roleText = floor.role === 'user' ? '{{user}} · 用户消息' : '{{chat}} · 角色回复';
    return [
        `<section class="floor" id="floor-${floor.id}">`,
        '<header class="floor-head">',
        `<span class="floor-no">#${escapeHtml(padNumber(floor.id))}</span>`,
        '<div class="floor-meta">',
        `<div class="floor-eyebrow"><span class="floor-role">${escapeHtml(roleText)}</span>${floor.hidden ? '<span class="floor-hidden">隐藏楼层</span>' : ''}</div>`,
        `<h2 class="floor-name">${escapeHtml(floor.name || '未命名')}</h2>`,
        '</div>',
        '</header>',
        `<div class="floor-body">${blocksToXhtml(floor.blocks || [], options)}</div>`,
        '</section>',
    ].join('\n');
}

export function buildStandaloneHtml(book, meta = {}) {
    const body = [
        '<main class="book">',
        coverMarkup(book, meta),
        tocMarkup(book),
        ...book.floors.map(floor => floorMarkup(floor, { imageResolver: src => src, allowRemote: true })),
        '</main>',
    ].join('\n');
    return [
        '<!doctype html>',
        '<html lang="zh-CN">',
        '<head>',
        '<meta charset="utf-8">',
        '<meta name="color-scheme" content="light dark">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        `<title>图文楼层册 · ${escapeHtml(book.title || '当前聊天')}</title>`,
        `<style>${HTML_STYLE}</style>`,
        '</head>',
        `<body>${body}</body>`,
        '</html>',
    ].join('\n');
}

function xhtmlPage({ title, cssHref, body, bodyClass = '' }) {
    return [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<!DOCTYPE html>',
        '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN" lang="zh-CN">',
        '<head>',
        '<meta charset="utf-8"/>',
        '<meta name="color-scheme" content="light dark"/>',
        `<title>${escapeHtml(title)}</title>`,
        `<link rel="stylesheet" type="text/css" href="${escAttr(cssHref)}"/>`,
        '</head>',
        `<body${bodyClass ? ` class="${escAttr(bodyClass)}"` : ''}>${body}</body>`,
        '</html>',
    ].join('\n');
}

function uuid() {
    try {
        if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    } catch { /* fallback */ }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
        const random = Math.random() * 16 | 0;
        return (char === 'x' ? random : (random & 3 | 8)).toString(16);
    });
}

function mimeExtension(mime) {
    if (/jpeg|jpg/i.test(mime)) return 'jpg';
    if (/svg/i.test(mime)) return 'svg';
    if (/webp/i.test(mime)) return 'webp';
    if (/gif/i.test(mime)) return 'gif';
    return 'png';
}

function dataUrlMime(src) {
    const match = /^data:([^;,]+)/i.exec(src || '');
    return match ? match[1].toLowerCase() : 'image/png';
}

export function buildEpubBytes(book, meta = {}) {
    const images = new Map();
    let imageCounter = 0;
    const registerImage = (src, block) => {
        if (!src || !/^data:image\//i.test(src)) return null;
        if (images.has(src)) return '../' + images.get(src).href;
        imageCounter++;
        const mime = dataUrlMime(src);
        const ext = mimeExtension(mime);
        const filename = `img-${padNumber(imageCounter, 3)}.${ext}`;
        const href = `images/${filename}`;
        let bytes;
        try {
            bytes = dataUrlToBytes(src);
        } catch {
            return null;
        }
        images.set(src, { href, filename, bytes, mime });
        return '../' + href;
    };

    const floorFiles = [];
    for (let i = 0; i < book.floors.length; i++) {
        const floor = book.floors[i];
        const href = `text/floor-${padNumber(i, 3)}.xhtml`;
        const body = floorMarkup(floor, {
            imageResolver: registerImage,
            allowRemote: false,
            dropImageWhenMissing: true,
            headingLevelOffset: 0,
        });
        floorFiles.push({
            floor, index: i, href,
            filename: href.split('/').pop(),
            content: xhtmlPage({ title: `第 ${floor.id} 楼 · ${floor.name || ''}`, cssHref: '../style.css', body }),
        });
    }

    const coverFilename = 'cover.xhtml';
    const coverContent = xhtmlPage({
        title: '封面 · 图文楼层册',
        cssHref: '../style.css',
        bodyClass: 'cover-page',
        body: `<main class="book">${coverMarkup(book, meta)}</main>`,
    });
    const navItems = floorFiles.map(file => {
        const floor = file.floor;
        const roleTag = floor.role === 'user' ? '{{user}}' : '{{chat}}';
        return `<li><a href="${escAttr(file.href)}"><span class="toc-no">#${escapeHtml(padNumber(floor.id))}</span><span class="toc-copy"><span class="toc-name">${escapeHtml(floor.name || '未命名')}<span class="toc-role">${roleTag}${floor.hidden ? ' · 隐藏' : ''}</span></span><span class="toc-excerpt">${escapeHtml(summarizeFloor(floor, 44))}</span></span></a></li>`;
    }).join('\n');
    const navContent = xhtmlPage({
        title: '目录',
        cssHref: 'style.css',
        body: [
            '<main class="book">',
            '<nav class="toc" epub:type="toc" id="toc" aria-label="楼层目录">',
            '<p class="toc-kicker">CONTENTS</p>',
            '<h2>目录</h2>',
            `<ol class="toc-list">${navItems}</ol>`,
            '</nav>',
            '</main>',
        ].join('\n'),
    });

    const manifest = [
        '<item id="style" href="style.css" media-type="text/css"/>',
        '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
        `<item id="cover" href="text/${coverFilename}" media-type="application/xhtml+xml"/>`,
        ...floorFiles.map((file, index) => `<item id="floor-${index}" href="${escAttr(file.href)}" media-type="application/xhtml+xml"/>`),
        ...Array.from(images.values()).map((image, index) => `<item id="image-${index}" href="${escAttr(image.href)}" media-type="${image.mime}"/>`),
    ].join('\n');
    const spine = [
        '<itemref idref="cover"/>',
        '<itemref idref="nav"/>',
        ...floorFiles.map((_, index) => `<itemref idref="floor-${index}"/>`),
    ].join('\n');
    const modified = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    const creator = book.characterName || book.userName || book.title || 'SillyTavern';
    const opf = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="zh-CN">',
        '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">',
        `<dc:identifier id="book-id">urn:uuid:${uuid()}</dc:identifier>`,
        `<dc:title>图文楼层册 · ${escapeHtml(book.title || '当前聊天')}</dc:title>`,
        '<dc:language>zh-CN</dc:language>',
        `<dc:creator>${escapeHtml(creator)}</dc:creator>`,
        '<dc:description>SillyTavern 正则渲染后的图文聊天记录，按楼层编号编排。</dc:description>',
        `<meta property="dcterms:modified">${modified}</meta>`,
        '</metadata>',
        '<manifest>',
        manifest,
        '</manifest>',
        '<spine>',
        spine,
        '</spine>',
        '</package>',
    ].join('\n');
    const container = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">',
        '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>',
        '</container>',
    ].join('\n');

    const zipEntries = {};
    zipEntries.mimetype = [strToU8('application/epub+zip'), { level: 0 }];
    zipEntries['META-INF/container.xml'] = strToU8(container);
    zipEntries['OEBPS/content.opf'] = strToU8(opf);
    zipEntries['OEBPS/nav.xhtml'] = strToU8(navContent);
    zipEntries['OEBPS/style.css'] = strToU8(HTML_STYLE);
    zipEntries[`OEBPS/text/${coverFilename}`] = strToU8(coverContent);
    for (const file of floorFiles) zipEntries[`OEBPS/${file.href}`] = strToU8(file.content);
    for (const image of images.values()) zipEntries[`OEBPS/${image.href}`] = image.bytes;
    return zipSync(zipEntries, { level: 6 });
}

export function bookToPlainText(book) {
    const lines = [];
    lines.push(`《图文楼层册 · ${book.title || '当前聊天'}》`);
    lines.push(`范围：${book.scope === 'all' ? '{{user}} + {{chat}} 全部对话' : '{{chat}} 仅角色回复'}　·　${book.floors.length} 楼`);
    lines.push('');
    const emit = (blocks, indent = '') => {
        for (const block of blocks || []) {
            if (!block) continue;
            if (block.type === 'card') {
                emit(block.blocks || [], indent + '  ');
            } else if (block.type === 'image') {
                const caption = block.caption || block.alt || '';
                lines.push(indent + `［插图${caption ? '：' + inlineText(caption) : ''}］`);
            } else if (block.type === 'divider') {
                lines.push(indent + '· · ·');
            } else if (block.type === 'heading') {
                lines.push(indent + `## ${inlineText(block.text || '')}`);
                lines.push('');
            } else if (block.type === 'listItem') {
                lines.push(indent + `${block.marker || '•'} ${block.text || ''}`);
            } else if (typeof block.text === 'string' && block.text.trim()) {
                lines.push(indent + block.text.trim());
                lines.push('');
            }
        }
    };
    for (const floor of book.floors) {
        const role = floor.role === 'user' ? '{{user}}' : '{{chat}}';
        lines.push(`第 ${floor.id} 楼 · ${floor.name || '未命名'} · ${role}${floor.hidden ? ' · 隐藏楼层' : ''}`);
        emit(floor.blocks || []);
        lines.push('');
    }
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function bookFileBase(book) {
    const scopeSuffix = book.scope === 'all' ? '全部对话' : '角色回复';
    return safeFilename(`图文楼层册_${book.title || '当前聊天'}_${scopeSuffix}`, '图文楼层册');
}
