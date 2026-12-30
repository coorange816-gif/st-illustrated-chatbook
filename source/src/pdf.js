import {
    PDFDocument,
    PDFHexString,
    PDFName,
    PDFNull,
    PDFNumber,
    rgb,
} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { summarizeFloor } from './extract.js';
import { imageCaptionText } from './render.js';
import {
    dataUrlToBytes,
    inlineText,
    localDateText,
    padNumber,
    truncateText,
} from './util.js';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 56;
const MARGIN_TOP = 62;
const MARGIN_BOTTOM = 55;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const CONTENT_H = PAGE_H - MARGIN_TOP - MARGIN_BOTTOM;
const TOC_ROW_H = 41.5;
const TOC_FIRST_TOP = PAGE_H - 124;
const TOC_CAPACITY = Math.floor((TOC_FIRST_TOP - 58) / TOC_ROW_H);

const NO_LINE_START = new Set(Array.from('，。！？；：、）》」』】〉〕］｝…—～·,.!?;:%)]}％'));
const NO_LINE_END = new Set(Array.from('（《「『【〈〔［｛([{'));

const COLORS = {
    paper: '#FCF9F2',
    cover: '#EFE5D3',
    ink: '#2D2620',
    muted: '#817164',
    accent: '#9F4933',
    accentDeep: '#833824',
    gold: '#B58A50',
    rule: '#D9CCB9',
    soft: '#F4EDDF',
    white: '#FFFDF8',
};

function color(value) {
    const hex = String(value).replace('#', '');
    return rgb(
        parseInt(hex.slice(0, 2), 16) / 255,
        parseInt(hex.slice(2, 4), 16) / 255,
        parseInt(hex.slice(4, 6), 16) / 255,
    );
}

function mixColor(hexA, hexB, weightA) {
    const a = hexA.replace('#', '');
    const b = hexB.replace('#', '');
    const channels = [0, 2, 4].map(offset => Math.round(
        parseInt(a.slice(offset, offset + 2), 16) * weightA +
        parseInt(b.slice(offset, offset + 2), 16) * (1 - weightA),
    ));
    return '#' + channels.map(value => Math.max(0, Math.min(255, value)).toString(16).padStart(2, '0')).join('');
}

function styleFor(compact) {
    if (compact) {
        return {
            paragraph: { size: 10.1, lineHeight: 17.2, after: 4.2 },
            heading1: { size: 12.6, lineHeight: 19.5, after: 4.0 },
            heading2: { size: 11.2, lineHeight: 17.6, after: 3.2 },
            quote: { size: 9.8, lineHeight: 16.8, after: 3.2 },
            list: { size: 10.1, lineHeight: 17.2, after: 1.8 },
            table: { size: 9.3, lineHeight: 15.5, after: 1.2 },
            caption: { size: 8.6, lineHeight: 14.0, after: 2.6 },
            code: { size: 8.2, lineHeight: 12.5, after: 2.8 },
            empty: { size: 9.3, lineHeight: 15.5, after: 2.8 },
            divider: 14,
            cardPad: 11,
            cardAfter: 8,
        };
    }
    return {
        paragraph: { size: 11.2, lineHeight: 19.6, after: 6.8 },
        heading1: { size: 16.0, lineHeight: 24.2, after: 7.0 },
        heading2: { size: 13.3, lineHeight: 21.2, after: 5.0 },
        quote: { size: 10.5, lineHeight: 18.2, after: 4.0 },
        list: { size: 11.2, lineHeight: 19.6, after: 2.4 },
        table: { size: 9.8, lineHeight: 17.0, after: 2.0 },
        caption: { size: 9.1, lineHeight: 15.1, after: 4.5 },
        code: { size: 8.7, lineHeight: 13.5, after: 5.0 },
        empty: { size: 10.0, lineHeight: 17.5, after: 5.0 },
        divider: 20,
        cardPad: 13,
        cardAfter: 12,
    };
}

function tokenize(paragraph) {
    const chars = Array.from(paragraph);
    const tokens = [];
    let i = 0;
    while (i < chars.length) {
        const ch = chars[i];
        if (ch === ' ' || ch === '\t') {
            let spaces = '';
            while (i < chars.length && (chars[i] === ' ' || chars[i] === '\t')) spaces += chars[i++];
            tokens.push(spaces);
        } else if (/[A-Za-z0-9]/.test(ch)) {
            let word = '';
            while (i < chars.length && /[A-Za-z0-9_@#&+\-'’]/.test(chars[i])) word += chars[i++];
            tokens.push(word);
        } else {
            tokens.push(ch);
            i++;
        }
    }
    return tokens;
}

function splitByWidth(token, font, size, maxWidth) {
    const chars = Array.from(token);
    const parts = [];
    let current = '';
    for (const ch of chars) {
        if (current && font.widthOfTextAtSize(current + ch, size) > maxWidth) {
            parts.push(current);
            current = ch;
        } else {
            current += ch;
        }
    }
    if (current) parts.push(current);
    return parts.length ? parts : [''];
}

export function wrapPdfText(text, font, size, maxWidth) {
    const output = [];
    const paragraphs = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
    const width = textWidth => font.widthOfTextAtSize(textWidth, size);
    for (const raw of paragraphs) {
        const paragraph = raw.replace(/[ \t]+/g, ' ').trim();
        if (!paragraph) {
            output.push('');
            continue;
        }
        const tokens = tokenize(paragraph);
        let line = '';
        for (const token of tokens) {
            if (/^ +$/.test(token)) {
                if (line && !line.endsWith(' ')) line += ' ';
                continue;
            }
            const candidate = line + token;
            if (width(candidate) <= maxWidth) {
                line = candidate;
                continue;
            }
            if (line.trim() && token.length === 1 && NO_LINE_START.has(token)) {
                line = candidate;
                continue;
            }
            let carry = '';
            if (line) {
                const trimmed = line.replace(/\s+$/, '');
                const last = Array.from(trimmed).pop();
                if (last && NO_LINE_END.has(last)) {
                    carry = last;
                    line = trimmed.slice(0, -last.length);
                } else {
                    line = trimmed;
                }
                if (line.trim()) output.push(line);
                line = '';
            }
            line = carry + token;
            if (width(line) > maxWidth) {
                const parts = splitByWidth(line, font, size, maxWidth);
                for (let i = 0; i < parts.length - 1; i++) output.push(parts[i]);
                line = parts[parts.length - 1] || '';
            }
        }
        if (line.trim()) output.push(line.replace(/\s+$/, ''));
    }
    return output;
}

function imageCaptionForPdf(block) {
    const caption = imageCaptionText(block);
    return inlineText(caption || '');
}

function blockText(block) {
    return typeof block.text === 'string' ? block.text : '';
}

function truncateToWidth(text, font, size, maxWidth) {
    let value = inlineText(text);
    if (font.widthOfTextAtSize(value, size) <= maxWidth) return value;
    const ellipsis = '…';
    let low = 0;
    let high = Array.from(value).length;
    while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        const candidate = Array.from(value).slice(0, mid).join('') + ellipsis;
        if (font.widthOfTextAtSize(candidate, size) <= maxWidth) low = mid;
        else high = mid - 1;
    }
    return Array.from(value).slice(0, low).join('') + ellipsis;
}

function paintTheme(theme) {
    return {
        ink: color(theme?.foreground || COLORS.ink),
        muted: color(theme?.foreground || COLORS.ink),
        accent: color(theme?.accent || COLORS.gold),
        rule: color(theme?.accent || COLORS.rule),
    };
}

function pdfFontHasGlyph(font, codePoint) {
    try {
        const fontkitFont = font?.embedder?.font;
        if (typeof fontkitFont?.hasGlyphForCodePoint !== 'function') return true;
        return fontkitFont.hasGlyphForCodePoint(codePoint);
    } catch {
        return true;
    }
}

/**
 * Noto Serif SC is a text font: colour emoji and rare extension-B ideographs have
 * no outline in it. Drop those few code points for the PDF text layer instead of
 * printing tofu boxes; the reader/HTML/EPUB and editable copy keep them intact.
 */
function sanitizePdfString(value, font) {
    const input = String(value ?? '').replace(/\r\n?/g, '\n');
    let output = '';
    for (const char of Array.from(input)) {
        const codePoint = char.codePointAt(0);
        if (codePoint === 10 || codePoint === 9 || codePoint === 32) {
            output += char;
            continue;
        }
        if (codePoint === 0x200d || codePoint === 0xfe0e || codePoint === 0xfe0f) continue;
        if (codePoint >= 0x1f3fb && codePoint <= 0x1f3ff) continue;
        if (pdfFontHasGlyph(font, codePoint)) output += char;
    }
    return output.replace(/[ \t]+\n/g, '\n');
}

function sanitizeBookTextForPdf(book, font) {
    const clone = JSON.parse(JSON.stringify(book));
    clone.title = sanitizePdfString(clone.title, font) || '当前聊天';
    clone.userName = sanitizePdfString(clone.userName || '', font) || 'SillyTavern';
    clone.characterName = sanitizePdfString(clone.characterName || '', font);
    const cleanBlocks = blocks => {
        for (const block of blocks || []) {
            if (!block) continue;
            if (typeof block.text === 'string') block.text = sanitizePdfString(block.text, font);
            if (typeof block.caption === 'string') block.caption = sanitizePdfString(block.caption, font);
            if (typeof block.alt === 'string') block.alt = sanitizePdfString(block.alt, font);
            if (Array.isArray(block.blocks)) cleanBlocks(block.blocks);
        }
    };
    for (const floor of clone.floors || []) {
        floor.name = sanitizePdfString(floor.name || '', font) || (floor.role === 'user' ? '用户' : '角色');
        cleanBlocks(floor.blocks);
    }
    return clone;
}

class PdfBookLayout {
    constructor(doc, font, imageRegistry) {
        this.doc = doc;
        this.font = font;
        this.imageRegistry = imageRegistry;
        this.pages = [];
        this.page = null;
        this.y = 0;
        this.cardDepth = 0;
        this.palette = {
            ink: color(COLORS.ink),
            muted: color(COLORS.muted),
            accent: color(COLORS.accent),
            rule: color(COLORS.rule),
        };
        this.top = PAGE_H - MARGIN_TOP;
        this.bottom = MARGIN_BOTTOM;
    }

    addPage(background = COLORS.paper) {
        const page = this.doc.addPage([PAGE_W, PAGE_H]);
        page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: color(background) });
        this.pages.push(page);
        return page;
    }

    newPage(background = COLORS.paper) {
        this.page = this.addPage(background);
        this.y = this.top;
        return this.page;
    }

    ensure(height) {
        if (this.cardDepth > 0) return;
        if (!this.page || this.y - height < this.bottom) this.newPage();
    }

    wrap(text, size, width) {
        return wrapPdfText(text, this.font, size, Math.max(24, width));
    }

    drawTextFlow(text, opts) {
        const {
            x = MARGIN_X, width = CONTENT_W, size, lineHeight, after,
            color: textColor = this.palette.ink, indent = 0, align = 'left', keepWithNext = 0,
            noFirstLineBreak = false,
        } = opts;
        const lines = this.wrap(text, size, width - indent);
        if (!lines.length) return;
        const total = lines.length * lineHeight + after;
        // A block taller than one full page cannot be kept together; let it flow
        // from the current position and break between its lines. This also keeps
        // a long first paragraph together with its heading instead of orphaning it.
        if (!noFirstLineBreak && total + keepWithNext <= CONTENT_H) {
            this.ensure(total + keepWithNext);
        }
        let y = this.y;
        for (const line of lines) {
            if (this.cardDepth === 0 && y - lineHeight < this.bottom) {
                this.newPage();
                y = this.y;
            }
            y -= lineHeight;
            if (line) {
                const lineWidth = this.font.widthOfTextAtSize(line, size);
                let drawX = x + indent;
                if (align === 'center') drawX = x + (width - lineWidth) / 2;
                else if (align === 'right') drawX = x + width - lineWidth;
                this.page.drawText(line, { x: drawX, y, size, font: this.font, color: textColor });
            }
        }
        this.y = y - after;
    }

    measureInlineBlocks(blocks, width, compact) {
        const styles = styleFor(compact);
        let total = 0;
        for (const block of blocks || []) {
            total += this.measureBlock(block, width, compact, styles);
        }
        return total;
    }

    measureBlock(block, width, compact, styles = styleFor(compact)) {
        if (!block) return 0;
        const text = blockText(block);
        const nonEmpty = Boolean(text.trim());
        switch (block.type) {
            case 'paragraph': {
                if (!nonEmpty) return 0;
                return this.wrap(text, styles.paragraph.size, width).length * styles.paragraph.lineHeight + styles.paragraph.after;
            }
            case 'heading': {
                if (!nonEmpty) return 0;
                const s = (block.level || 2) <= 2 ? styles.heading1 : styles.heading2;
                return this.wrap(text, s.size, width).length * s.lineHeight + s.after;
            }
            case 'quote': {
                if (!nonEmpty) return 0;
                return this.wrap(text, styles.quote.size, width - 4).length * styles.quote.lineHeight + styles.quote.after;
            }
            case 'listItem': {
                if (!nonEmpty) return 0;
                const indent = 16 + Math.min(4, Math.max(0, block.indent || 0)) * 14;
                return this.wrap(text, styles.list.size, width - indent).length * styles.list.lineHeight + styles.list.after;
            }
            case 'tableRow': {
                if (!nonEmpty) return 0;
                return this.wrap(text, styles.table.size, width - 12).length * styles.table.lineHeight + styles.table.after;
            }
            case 'caption': {
                if (!nonEmpty) return 0;
                return this.wrap(text, styles.caption.size, width).length * styles.caption.lineHeight + styles.caption.after;
            }
            case 'code': {
                if (!nonEmpty) return 0;
                return this.wrap(text, styles.code.size, width - 16).length * styles.code.lineHeight + styles.code.after;
            }
            case 'empty': {
                if (!nonEmpty) return 0;
                return this.wrap(text, styles.empty.size, width - 20).length * styles.empty.lineHeight + styles.empty.after;
            }
            case 'divider':
                return styles.divider;
            case 'image': {
                const layout = this.imageLayout(block, width, compact);
                return layout.totalHeight;
            }
            case 'card': {
                const innerHeight = this.measureInlineBlocks(block.blocks || [], width - 2 * (styles.cardPad + 4), true);
                return innerHeight + 2 * styles.cardPad + styles.cardAfter;
            }
            default:
                return 0;
        }
    }

    drawBlocks(blocks, opts = {}) {
        const { x = MARGIN_X, width = CONTENT_W, palette = this.palette, compact = undefined } = opts;
        for (const block of blocks || []) {
            if (!block) continue;
            this.drawBlock(block, { x, width, palette, compact });
        }
    }

    drawBlock(block, opts) {
        const { x, width, palette } = opts;
        const compact = opts.compact ?? this.cardDepth > 0;
        const styles = styleFor(compact);
        const oldPalette = this.palette;
        this.palette = palette;
        const text = blockText(block);
        const nonEmpty = Boolean(text.trim());
        switch (block.type) {
            case 'paragraph': {
                if (!nonEmpty) break;
                this.drawTextFlow(text, {
                    x, width, size: styles.paragraph.size, lineHeight: styles.paragraph.lineHeight,
                    after: styles.paragraph.after, color: palette.ink, indent: block.summary ? 0 : 0,
                });
                break;
            }
            case 'heading': {
                if (!nonEmpty) break;
                const s = (block.level || 2) <= 2 ? styles.heading1 : styles.heading2;
                this.drawTextFlow(text, {
                    x, width, size: s.size, lineHeight: s.lineHeight, after: s.after,
                    color: palette.ink, keepWithNext: compact ? 0 : 24,
                });
                break;
            }
            case 'quote': {
                if (!nonEmpty) break;
                const beforePage = this.page;
                const topY = this.y;
                this.drawTextFlow(text, {
                    x: x + 16, width: width - 20, size: styles.quote.size,
                    lineHeight: styles.quote.lineHeight, after: styles.quote.after,
                    color: palette.muted, indent: 0,
                });
                if (beforePage === this.page) {
                    const bottomY = Math.min(topY, this.y + styles.quote.after);
                    this.page.drawRectangle({
                        x: x + 4, y: bottomY, width: 2, height: Math.max(1, topY - bottomY - 2),
                        color: palette.accent,
                    });
                }
                break;
            }
            case 'listItem': {
                if (!nonEmpty) break;
                const depth = Math.min(4, Math.max(0, block.indent || 0));
                const markerX = x + depth * 14;
                const textX = markerX + 16;
                const lines = this.wrap(text, styles.list.size, width - depth * 14 - 16);
                const total = lines.length * styles.list.lineHeight + styles.list.after;
                this.ensure(total);
                let y = this.y;
                for (let index = 0; index < lines.length; index++) {
                    if (!compact && y - styles.list.lineHeight < this.bottom) {
                        this.newPage();
                        y = this.y;
                    }
                    y -= styles.list.lineHeight;
                    if (index === 0) {
                        if ((block.marker || '•') === '•') {
                            this.page.drawCircle({
                                x: markerX + 5, y: y + styles.list.size * 0.32,
                                size: Math.max(1.25, styles.list.size * 0.135), color: palette.accent,
                            });
                        } else {
                            this.page.drawText(block.marker || '•', {
                                x: markerX, y, size: styles.list.size, font: this.font, color: palette.accent,
                            });
                        }
                    }
                    if (lines[index]) {
                        this.page.drawText(lines[index], {
                            x: textX, y, size: styles.list.size, font: this.font, color: palette.ink,
                        });
                    }
                }
                this.y = y - styles.list.after;
                break;
            }
            case 'tableRow': {
                if (!nonEmpty) break;
                const beforeY = this.y;
                this.drawTextFlow(text, {
                    x: x + 6, width: width - 12, size: styles.table.size,
                    lineHeight: styles.table.lineHeight, after: styles.table.after, color: palette.ink,
                });
                if (!compact && this.page) {
                    // A subtle rule helps key/value status rows read as rows rather than prose.
                    const baseline = Math.min(beforeY - styles.table.lineHeight + 4, this.y + 2);
                    if (baseline > this.bottom) {
                        this.page.drawLine({
                            start: { x: x + 6, y: baseline }, end: { x: x + width - 6, y: baseline },
                            thickness: 0.4, color: palette.rule, opacity: 0.55,
                        });
                    }
                }
                break;
            }
            case 'caption': {
                if (!nonEmpty) break;
                this.drawTextFlow(text, {
                    x, width, size: styles.caption.size, lineHeight: styles.caption.lineHeight,
                    after: styles.caption.after, color: palette.muted, align: 'center',
                });
                break;
            }
            case 'code': {
                if (!nonEmpty) break;
                this.drawTextFlow(text, {
                    x: x + 8, width: width - 16, size: styles.code.size,
                    lineHeight: styles.code.lineHeight, after: styles.code.after, color: palette.muted,
                });
                break;
            }
            case 'empty': {
                if (!nonEmpty) break;
                this.drawTextFlow(text, {
                    x, width: width - 20, size: styles.empty.size, lineHeight: styles.empty.lineHeight,
                    after: styles.empty.after, color: palette.muted, align: 'center',
                });
                break;
            }
            case 'divider': {
                this.ensure(styles.divider);
                this.y -= styles.divider / 2;
                this.page.drawLine({
                    start: { x: x + width * 0.34, y: this.y }, end: { x: x + width * 0.66, y: this.y },
                    thickness: 0.7, color: palette.rule,
                });
                this.y -= styles.divider / 2;
                break;
            }
            case 'image': {
                this.drawImageBlock(block, { x, width, palette, compact });
                break;
            }
            case 'card': {
                this.drawCardBlock(block, { x, width, palette, compact });
                break;
            }
            default:
                break;
        }
        this.palette = oldPalette;
    }

    imageLayout(block, width, compact) {
        const styles = styleFor(compact);
        const embedded = block.embedded ? this.imageRegistry.get(block.src) : null;
        const natW = block.width || embedded?.width || 0;
        const natH = block.height || embedded?.height || 0;
        const caption = imageCaptionForPdf(block);
        const captionLines = caption ? this.wrap(caption, styles.caption.size, width - 30) : [];
        const captionHeight = captionLines.length * styles.caption.lineHeight + (captionLines.length ? 7 : 0);
        if (!embedded || !natW || !natH) {
            const placeholderH = compact ? 46 : 66;
            const altLines = caption ? captionLines : [];
            return {
                embedded: false, width: 0, height: 0, captionLines,
                totalHeight: placeholderH + 8 + altLines.length * styles.caption.lineHeight + (altLines.length ? 6 : 0) + 8,
                captionHeight,
            };
        }
        const maxW = Math.max(80, width - 4);
        const maxH = CONTENT_H * (compact ? 0.45 : 0.55) * (natW / natH < 0.72 ? 1.16 : 1);
        const scale = Math.min(maxW / natW, maxH / natH);
        const drawW = natW * scale;
        const drawH = natH * scale;
        return {
            embedded: true, width: drawW, height: drawH, captionLines, captionHeight,
            totalHeight: drawH + 8 + captionHeight + 14,
        };
    }

    drawImageBlock(block, { x, width, palette, compact = this.cardDepth > 0 }) {
        const styles = styleFor(compact);
        const layout = this.imageLayout(block, width, compact);
        this.ensure(layout.totalHeight);
        if (layout.embedded) {
            const embedded = this.imageRegistry.get(block.src);
            const drawX = x + (width - layout.width) / 2;
            const imageY = this.y - layout.height;
            this.page.drawImage(embedded.image, { x: drawX, y: imageY, width: layout.width, height: layout.height });
            // A hairline frame keeps pale illustrations from dissolving into the paper.
            this.page.drawRectangle({
                x: drawX - 1.5, y: imageY - 1.5, width: layout.width + 3, height: layout.height + 3,
                borderColor: palette.rule, borderWidth: 0.55, borderOpacity: 0.7,
            });
            this.y = imageY - 10;
            this.drawCaptionLines(layout.captionLines, x, width, styles, palette);
            this.y -= 14;
        } else {
            const boxH = compact ? 46 : 66;
            const boxY = this.y - boxH;
            this.page.drawRectangle({
                x, y: boxY, width, height: boxH, color: color(COLORS.soft),
                borderColor: palette.rule, borderWidth: 0.6, borderDashArray: [3, 3],
            });
            const message = block.missing ? '智绘姬插图未加载（位置已保留）' : '这幅插图未能离线嵌入';
            const msgSize = compact ? 8.8 : 9.4;
            const msgWidth = this.font.widthOfTextAtSize(message, msgSize);
            this.page.drawText(message, {
                x: x + (width - msgWidth) / 2, y: boxY + boxH / 2 + 3,
                size: msgSize, font: this.font, color: palette.muted,
            });
            this.y = boxY - 8;
            if (layout.captionLines.length) {
                this.drawCaptionLines(layout.captionLines, x, width, styles, palette);
                this.y -= 8;
            }
        }
    }

    drawCaptionLines(lines, x, width, styles, palette) {
        for (const line of lines) {
            this.y -= styles.caption.lineHeight;
            if (line) {
                const w = this.font.widthOfTextAtSize(line, styles.caption.size);
                this.page.drawText(line, {
                    x: x + (width - w) / 2, y: this.y, size: styles.caption.size,
                    font: this.font, color: palette.muted,
                });
            }
        }
    }

    drawCardBlock(block, { x, width, palette, compact = this.cardDepth > 0 }) {
        const styles = styleFor(compact);
        const padX = styles.cardPad + 4;
        const padY = styles.cardPad;
        const innerWidth = width - padX * 2;
        const innerHeight = this.measureInlineBlocks(block.blocks || [], innerWidth, true);
        const cardHeight = innerHeight + padY * 2;
        const theme = block.theme || { background: '#faf6ee', foreground: '#382c23', accent: '#9b7049', dark: false };

        if (compact || cardHeight > CONTENT_H - 8) {
            // Oversized or nested cards flow naturally; text stays readable even when the panel cannot fit one page.
            this.drawBlocks(block.blocks || [], { x, width, palette: paintTheme(theme), compact: true });
            return;
        }

        this.ensure(cardHeight + styles.cardAfter);
        const boxTop = this.y - 2;
        const boxBottom = boxTop - cardHeight;
        this.page.drawRectangle({
            x, y: boxBottom, width, height: cardHeight,
            color: color(theme.background), borderColor: color(theme.accent),
            borderWidth: 0.75, borderOpacity: 0.7,
        });
        this.page.drawRectangle({
            x, y: boxBottom + 5, width: 2.4, height: Math.max(1, cardHeight - 10),
            color: color(theme.accent),
        });
        const innerPalette = paintTheme(theme);
        const previousPalette = this.palette;
        this.palette = innerPalette;
        this.cardDepth = 1;
        this.y = boxTop - padY;
        this.drawBlocks(block.blocks || [], { x: x + padX, width: innerWidth, palette: innerPalette });
        this.cardDepth = 0;
        this.palette = previousPalette;
        this.y = boxBottom - styles.cardAfter;
    }

    drawCover(meta) {
        const page = this.pages[0];
        const accent = color(COLORS.accent);
        const deep = color(COLORS.accentDeep);
        const ink = color(COLORS.ink);
        const muted = color(COLORS.muted);
        const gold = color(COLORS.gold);

        page.drawRectangle({ x: 0, y: 0, width: 13, height: PAGE_H, color: accent });
        page.drawRectangle({ x: 16, y: 0, width: 2, height: PAGE_H, color: gold, opacity: 0.75 });
        page.drawRectangle({ x: PAGE_W - 13, y: 0, width: 13, height: PAGE_H, color: accent });
        page.drawRectangle({ x: PAGE_W - 18, y: 0, width: 2, height: PAGE_H, color: gold, opacity: 0.75 });
        page.drawRectangle({
            x: 34, y: 33, width: PAGE_W - 68, height: PAGE_H - 66,
            borderColor: accent, borderWidth: 0.6, borderOpacity: 0.3,
        });

        // A small literary seal.
        const cx = PAGE_W / 2;
        const cy = PAGE_H - 168;
        page.drawCircle({ x: cx, y: cy, size: 39, borderColor: accent, borderWidth: 1.1 });
        page.drawCircle({ x: cx, y: cy, size: 32, borderColor: gold, borderWidth: 0.5, borderOpacity: 0.9 });
        const seal = '阅';
        const sealSize = 25;
        page.drawText(seal, {
            x: cx - this.font.widthOfTextAtSize(seal, sealSize) / 2, y: cy - 9,
            size: sealSize, font: this.font, color: deep,
        });

        const label = 'S I L L Y T A V E R N   ·   图 文 记 录';
        const labelSize = 8.2;
        page.drawText(label, {
            x: (PAGE_W - this.font.widthOfTextAtSize(label, labelSize)) / 2, y: PAGE_H - 244,
            size: labelSize, font: this.font, color: muted, opacity: 0.9,
        });

        const title = '图文楼层册';
        const titleSize = 43;
        page.drawText(title, {
            x: (PAGE_W - this.font.widthOfTextAtSize(title, titleSize)) / 2, y: PAGE_H - 325,
            size: titleSize, font: this.font, color: ink,
        });
        const tagline = '把这一场故事，装订成册';
        const tagSize = 11.3;
        page.drawText(tagline, {
            x: (PAGE_W - this.font.widthOfTextAtSize(tagline, tagSize)) / 2, y: PAGE_H - 358,
            size: tagSize, font: this.font, color: muted,
        });
        page.drawLine({
            start: { x: cx - 36, y: PAGE_H - 386 }, end: { x: cx + 36, y: PAGE_H - 386 },
            thickness: 1.1, color: accent, opacity: 0.85,
        });

        const bookTitle = truncateToWidth(`《${meta.title}》`, this.font, 21, PAGE_W - 160);
        page.drawText(bookTitle, {
            x: (PAGE_W - this.font.widthOfTextAtSize(bookTitle, 21)) / 2, y: PAGE_H - 438,
            size: 21, font: this.font, color: deep,
        });
        const subtitle = meta.scope === 'all' ? '{{user}} + {{chat}} · 全部对话' : '{{chat}} · 仅角色回复';
        const subtitleSize = 10;
        page.drawText(subtitle, {
            x: (PAGE_W - this.font.widthOfTextAtSize(subtitle, subtitleSize)) / 2, y: PAGE_H - 465,
            size: subtitleSize, font: this.font, color: muted,
        });

        const statsY = 189;
        const stats = `${meta.floorCount} 楼   ·   ${meta.imageCount} 幅插图`;
        const statsSize = 12.5;
        page.drawText(stats, {
            x: (PAGE_W - this.font.widthOfTextAtSize(stats, statsSize)) / 2, y: statsY,
            size: statsSize, font: this.font, color: ink,
        });
        page.drawLine({
            start: { x: cx - 24, y: 170 }, end: { x: cx + 24, y: 170 },
            thickness: 0.7, color: gold,
        });
        const metaLine = `${localDateText(meta.date)}`;
        const metaSize = 8.6;
        page.drawText(metaLine, {
            x: (PAGE_W - this.font.widthOfTextAtSize(metaLine, metaSize)) / 2, y: 143,
            size: metaSize, font: this.font, color: muted,
        });
        const note = '正则渲染后重排  ·  可检索文字  ·  无头像缩略图';
        const noteSize = 8.1;
        page.drawText(note, {
            x: (PAGE_W - this.font.widthOfTextAtSize(note, noteSize)) / 2, y: 122,
            size: noteSize, font: this.font, color: muted, opacity: 0.9,
        });
    }

    drawTocPage(pageIndex, rows, firstVisibleIndex, entries, floorStartPages) {
        const page = this.pages[pageIndex];
        const accent = color(COLORS.accent);
        const ink = color(COLORS.ink);
        const muted = color(COLORS.muted);
        const rule = color(COLORS.rule);
        const title = '目录';
        page.drawText(title, { x: MARGIN_X, y: PAGE_H - 88, size: 25, font: this.font, color: ink });
        const en = 'CONTENTS';
        page.drawText(en, {
            x: MARGIN_X + this.font.widthOfTextAtSize(title, 25) + 16, y: PAGE_H - 86,
            size: 8.4, font: this.font, color: accent, opacity: 0.95,
        });
        const pageLabel = `${pageIndex} / ${Math.max(1, this.tocPageCount)}`;
        page.drawText(pageLabel, {
            x: PAGE_W - MARGIN_X - this.font.widthOfTextAtSize(pageLabel, 8.4), y: PAGE_H - 85,
            size: 8.4, font: this.font, color: muted,
        });
        page.drawLine({ start: { x: MARGIN_X, y: PAGE_H - 105 }, end: { x: PAGE_W - MARGIN_X, y: PAGE_H - 105 }, thickness: 0.8, color: rule });
        const clickRects = [];
        for (let i = 0; i < rows; i++) {
            const entryIndex = firstVisibleIndex + i;
            const entry = entries[entryIndex];
            if (!entry) break;
            const rowTop = TOC_FIRST_TOP - i * TOC_ROW_H;
            const floorNumber = `#${padNumber(entry.floorId)}`;
            page.drawText(floorNumber, {
                x: MARGIN_X, y: rowTop - 24, size: 16.5, font: this.font, color: accent,
            });
            const nameX = MARGIN_X + 64;
            const pageLabelWidth = 44;
            const nameMaxWidth = CONTENT_W - 64 - pageLabelWidth - 4;
            const name = truncateToWidth(truncateText(entry.name, 24), this.font, 11.2, nameMaxWidth - 48);
            page.drawText(name, {
                x: nameX, y: rowTop - 15, size: 11.2, font: this.font, color: ink,
            });
            const roleTag = entry.role === 'user' ? '{{user}}' : '{{chat}}';
            page.drawText(roleTag + (entry.hidden ? ' · 隐藏' : ''), {
                x: nameX + this.font.widthOfTextAtSize(name, 11.2) + 7, y: rowTop - 14,
                size: 6.8, font: this.font, color: accent, opacity: 0.92,
            });
            const excerpt = truncateToWidth(entry.excerpt, this.font, 8.3, CONTENT_W - 64 - pageLabelWidth - 8);
            page.drawText(excerpt, {
                x: nameX, y: rowTop - 31, size: 8.3, font: this.font, color: muted,
            });
            const pageNumber = String(floorStartPages[entryIndex] + 1);
            page.drawText(pageNumber, {
                x: PAGE_W - MARGIN_X - this.font.widthOfTextAtSize(pageNumber, 11.8), y: rowTop - 24,
                size: 11.8, font: this.font, color: ink,
            });
            page.drawLine({
                start: { x: MARGIN_X, y: rowTop - TOC_ROW_H + 3 }, end: { x: PAGE_W - MARGIN_X, y: rowTop - TOC_ROW_H + 3 },
                thickness: 0.35, color: rule, opacity: 0.9,
            });
            clickRects.push({ x: MARGIN_X, y: rowTop - TOC_ROW_H + 5, width: CONTENT_W, height: TOC_ROW_H - 5, targetPage: floorStartPages[entryIndex] });
        }
        return clickRects;
    }

    drawFooter() {
        for (let i = 1; i < this.pages.length; i++) {
            const page = this.pages[i];
            const rule = color(COLORS.rule);
            page.drawLine({
                start: { x: MARGIN_X, y: 39 }, end: { x: PAGE_W - MARGIN_X, y: 39 },
                thickness: 0.4, color: rule, opacity: 0.8,
            });
            page.drawText('图文楼层册', {
                x: MARGIN_X, y: 27, size: 7.6, font: this.font, color: color(COLORS.muted), opacity: 0.85,
            });
            const label = `${i + 1} / ${this.pages.length}`;
            page.drawText(label, {
                x: PAGE_W - MARGIN_X - this.font.widthOfTextAtSize(label, 7.8), y: 27,
                size: 7.8, font: this.font, color: color(COLORS.muted), opacity: 0.9,
            });
        }
    }
}

async function embedBookImages(doc, book) {
    const registry = new Map();
    const seen = new Set();
    const blocks = [];
    const visit = list => {
        for (const block of list || []) {
            if (block.type === 'image' && block.embedded && block.src) {
                if (!seen.has(block.src)) { seen.add(block.src); blocks.push(block); }
            } else if (block.type === 'card') visit(block.blocks);
        }
    };
    for (const floor of book.floors) visit(floor.blocks);
    for (const block of blocks) {
        try {
            const bytes = dataUrlToBytes(block.src);
            const isJpeg = /^data:image\/jpe?g;/i.test(block.src) || block.mime === 'image/jpeg';
            const image = isJpeg ? await doc.embedJpg(bytes) : await doc.embedPng(bytes);
            registry.set(block.src, { image, width: image.width, height: image.height });
        } catch (error) {
            console.warn('[图文楼层册] 无法把图片嵌入 PDF：', error);
        }
    }
    return registry;
}

async function embedPdfFont(doc) {
    doc.registerFontkit(fontkit);
    const fontUrl = new URL('./NotoSerifSC-Regular.ttf', import.meta.url).href;
    const response = await fetch(fontUrl);
    if (!response.ok) throw new Error(`字体加载失败（HTTP ${response.status}）`);
    const bytes = await response.arrayBuffer();
    return doc.embedFont(bytes, { subset: false });
}

function addLinkAnnotation(doc, page, rect, targetPage) {
    const context = doc.context;
    const action = context.obj({
        Type: 'Action',
        S: 'GoTo',
        D: [targetPage.ref, PDFName.of('XYZ'), PDFNumber.of(0), PDFNumber.of(PAGE_H), PDFNull],
    });
    const annotation = context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
        Border: [0, 0, 0],
        A: action,
    });
    page.node.addAnnot(context.register(annotation));
}

function addOutline(doc, pages, entries) {
    try {
        if (!entries.length) return;
        const context = doc.context;
        const outlinesRef = context.nextRef();
        const itemRefs = entries.map(() => context.nextRef());
        for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            const page = pages[entry.pageIndex];
            const item = context.obj({
                Title: PDFHexString.fromText(`第 ${entry.floorId} 楼 · ${entry.name}`),
                Parent: outlinesRef,
                Dest: [page.ref, PDFName.of('XYZ'), PDFNumber.of(0), PDFNumber.of(PAGE_H), PDFNull],
            });
            if (i > 0) item.set(PDFName.of('Prev'), itemRefs[i - 1]);
            if (i < entries.length - 1) item.set(PDFName.of('Next'), itemRefs[i + 1]);
            context.assign(itemRefs[i], item);
        }
        const outlines = context.obj({
            Type: 'Outlines',
            Count: entries.length,
            First: itemRefs[0],
            Last: itemRefs[entries.length - 1],
        });
        context.assign(outlinesRef, outlines);
        doc.catalog.set(PDFName.of('Outlines'), outlinesRef);
        doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
    } catch (error) {
        console.warn('[图文楼层册] PDF 书签生成失败（不影响正文与目录链接）：', error);
    }
}

export async function createPdfBytes(book, meta = {}) {
    if (!book?.floors?.length) throw new Error('没有可导出的楼层');
    const doc = await PDFDocument.create();
    const font = await embedPdfFont(doc);
    const safeBook = sanitizeBookTextForPdf(book, font);
    const imageRegistry = await embedBookImages(doc, safeBook);
    const layout = new PdfBookLayout(doc, font, imageRegistry);

    const entries = safeBook.floors.map((floor, index) => ({
        index,
        floorId: floor.id,
        name: floor.name || (floor.role === 'user' ? '用户' : '角色'),
        role: floor.role,
        hidden: Boolean(floor.hidden),
        excerpt: summarizeFloor(floor, 44),
    }));
    layout.tocPageCount = Math.max(1, Math.ceil(entries.length / TOC_CAPACITY));
    layout.entries = entries;

    layout.addPage(COLORS.cover);
    for (let i = 0; i < layout.tocPageCount; i++) layout.addPage(COLORS.paper);
    layout.page = null;
    layout.newPage(COLORS.paper);

    const floorStartPages = new Array(safeBook.floors.length).fill(0);
    for (let floorIndex = 0; floorIndex < safeBook.floors.length; floorIndex++) {
        const floor = safeBook.floors[floorIndex];
        if (layout.y < PAGE_H - MARGIN_TOP - 64) layout.newPage();
        else if (floorIndex > 0) layout.y -= 14;
        const pageIndexBefore = layout.pages.length - 1;
        layout.page.drawText(`#${padNumber(floor.id)}`, {
            x: MARGIN_X, y: layout.y - 25, size: 29, font, color: color(COLORS.accent),
        });
        const nameX = MARGIN_X + 78;
        const roleText = floor.role === 'user' ? '{{user}} · 用户消息' : '{{chat}} · 角色回复';
        layout.page.drawText(roleText + (floor.hidden ? '  ·  隐藏楼层' : ''), {
            x: nameX, y: layout.y - 10, size: 7.3, font, color: color(COLORS.accent),
        });
        const headerName = truncateToWidth(floor.name || '', font, 13.2, CONTENT_W - 80);
        layout.page.drawText(headerName, {
            x: nameX, y: layout.y - 29, size: 14.0, font, color: color(COLORS.ink),
        });
        layout.y -= 48;
        layout.page.drawLine({
            start: { x: MARGIN_X, y: layout.y }, end: { x: PAGE_W - MARGIN_X, y: layout.y },
            thickness: 0.65, color: color(COLORS.rule),
        });
        layout.y -= 17;
        floorStartPages[floorIndex] = pageIndexBefore;
        layout.drawBlocks(floor.blocks || [], { x: MARGIN_X, width: CONTENT_W });
        if (floorIndex < safeBook.floors.length - 1) layout.y -= 8;
    }

    const clickRectsByPage = [];
    for (let tocIndex = 0; tocIndex < layout.tocPageCount; tocIndex++) {
        const rows = pageIndex => {
            const start = pageIndex * TOC_CAPACITY;
            return Math.min(TOC_CAPACITY, entries.length - start);
        };
        const clickRects = layout.drawTocPage(1 + tocIndex, rows(tocIndex), tocIndex * TOC_CAPACITY, entries, floorStartPages);
        clickRectsByPage.push(clickRects);
    }
    layout.drawCover({
        title: safeBook.title || '当前聊天',
        scope: safeBook.scope,
        date: new Date(),
        floorCount: safeBook.floors.length,
        imageCount: Number(meta.imageCount) || 0,
    });
    layout.drawFooter();

    for (let tocIndex = 0; tocIndex < clickRectsByPage.length; tocIndex++) {
        const page = layout.pages[1 + tocIndex];
        for (const rect of clickRectsByPage[tocIndex]) {
            if (Number.isFinite(rect.targetPage) && layout.pages[rect.targetPage]) {
                addLinkAnnotation(doc, page, rect, layout.pages[rect.targetPage]);
            }
        }
    }

    const outlineEntries = entries.map(entry => ({
        floorId: entry.floorId,
        name: entry.name,
        pageIndex: floorStartPages[entry.index],
    }));
    addOutline(doc, layout.pages, outlineEntries);

    doc.setTitle(`图文楼层册 · ${book.title || '当前聊天'}`);
    doc.setAuthor(book.userName || book.characterName || 'SillyTavern');
    doc.setSubject('SillyTavern 正则渲染后的图文聊天记录，按楼层编号编排');
    doc.setCreator('图文楼层册 · SillyTavern 扩展');
    doc.setProducer('图文楼层册 (pdf-lib)');
    if (typeof doc.setLanguage === 'function') doc.setLanguage('zh-CN');
    const now = new Date();
    doc.setCreationDate(now);
    doc.setModificationDate(now);

    const bytes = await doc.save();
    return { bytes, pageCount: layout.pages.length };
}
