export const LOG_PREFIX = '[图文楼层册]';

export function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[char]));
}

export function normalizeText(value) {
    return String(value ?? '')
        .replace(/\u00a0/g, ' ')
        .replace(/[\u200b-\u200d\ufeff]/g, '')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t\f\v]+/g, ' ')
        .replace(/ *\n */g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

export function inlineText(value) {
    return normalizeText(value).replace(/\s*\n+\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

export function truncateText(value, maxLength) {
    const chars = Array.from(inlineText(value));
    if (chars.length <= maxLength) return chars.join('');
    return chars.slice(0, Math.max(0, maxLength - 1)).join('') + '…';
}

export function safeFilename(value, fallback = '图文楼层册') {
    const cleaned = String(value ?? '')
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[. ]+$/g, '');
    return (cleaned || fallback).slice(0, 72);
}

export function padNumber(value, length = 2) {
    return String(value).padStart(length, '0');
}

export function localDateStamp(date = new Date()) {
    return `${date.getFullYear()}${padNumber(date.getMonth() + 1)}${padNumber(date.getDate())}-${padNumber(date.getHours())}${padNumber(date.getMinutes())}`;
}

export function localDateText(date = new Date()) {
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日 · 星期${weekdays[date.getDay()]}`;
}

export function deepClone(value) {
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
}

export function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

export function debounce(fn, delay) {
    let timer = null;
    return (...args) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), delay);
    };
}

export function dataUrlToBytes(dataUrl) {
    const match = /^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,(.*)$/s.exec(String(dataUrl || ''));
    if (!match) throw new Error('不支持的图片数据格式');
    const binary = atob(match[2].replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

export function bytesToDataUrl(bytes, mime = 'image/png') {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return `data:${mime};base64,${btoa(binary)}`;
}

export function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(url);
    }, 4000);
}

export function parseCssColor(input) {
    const text = String(input ?? '').trim().toLowerCase();
    if (!text || text === 'transparent' || text === 'none') return null;
    let match = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+)%?)?\s*\)$/.exec(text);
    if (match) {
        let alpha = match[4] === undefined ? 1 : Number(match[4]);
        if (text.includes(match[4] || '@@') && String(match[4] ?? '').includes('%')) alpha /= 100;
        return {
            r: Math.max(0, Math.min(255, Math.round(Number(match[1])))),
            g: Math.max(0, Math.min(255, Math.round(Number(match[2])))),
            b: Math.max(0, Math.min(255, Math.round(Number(match[3])))),
            a: Math.max(0, Math.min(1, alpha)),
        };
    }
    match = /^#([0-9a-f]{3,8})$/.exec(text);
    if (match) {
        let hex = match[1];
        if (hex.length === 3 || hex.length === 4) hex = hex.split('').map(c => c + c).join('');
        if (hex.length !== 6 && hex.length !== 8) return null;
        return {
            r: parseInt(hex.slice(0, 2), 16),
            g: parseInt(hex.slice(2, 4), 16),
            b: parseInt(hex.slice(4, 6), 16),
            a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
        };
    }
    return null;
}

export function rgbaToHex(color) {
    if (!color) return null;
    return '#' + [color.r, color.g, color.b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

export function relativeLuminance(color) {
    if (!color) return 0;
    const channel = value => {
        const v = value / 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

export function isHexColor(value) {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}
