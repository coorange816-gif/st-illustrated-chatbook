import { countFloorImages, summarizeFloor } from './extract.js';
import { escapeHtml, isHexColor, padNumber } from './util.js';

function setEditable(el, block, field = 'text') {
    el.classList.add('cb-editable');
    el._cbBlock = block;
    el._cbField = field;
    el.spellcheck = false;
    return el;
}

export function roleLabel(role) {
    return role === 'user' ? '{{user}} · 用户消息' : '{{chat}} · 角色回复';
}

export function cardStyle(block) {
    const theme = block?.theme || {};
    const bg = isHexColor(theme.background) ? theme.background : '#faf6ee';
    const fg = isHexColor(theme.foreground) ? theme.foreground : '#382c23';
    const accent = isHexColor(theme.accent) ? theme.accent : '#9b7049';
    return `--cb-card-bg:${bg};--cb-card-fg:${fg};--cb-card-accent:${accent};`;
}

export function imageCaptionText(block) {
    if (block?.caption) return block.caption;
    const alt = String(block?.alt || '').trim();
    return alt && alt.length <= 140 ? alt : '';
}

export function renderBlock(block, options = {}) {
    const fragment = document.createDocumentFragment();
    if (!block) return fragment;
    switch (block.type) {
        case 'paragraph': {
            const p = document.createElement('p');
            p.className = 'cb-block cb-text' + (block.summary ? ' cb-summary' : '');
            p.textContent = block.text || '';
            setEditable(p, block);
            fragment.appendChild(p);
            break;
        }
        case 'heading': {
            const h = document.createElement('h3');
            h.className = `cb-block cb-heading cb-heading-l${Math.min(4, Math.max(1, block.level || 2))}`;
            h.textContent = block.text || '';
            setEditable(h, block);
            fragment.appendChild(h);
            break;
        }
        case 'quote': {
            const quote = document.createElement('blockquote');
            quote.className = 'cb-block cb-quote';
            const p = document.createElement('p');
            p.className = 'cb-quote-text';
            p.textContent = block.text || '';
            setEditable(p, block);
            quote.appendChild(p);
            fragment.appendChild(quote);
            break;
        }
        case 'listItem': {
            const item = document.createElement('div');
            item.className = 'cb-block cb-list-item';
            item.style.setProperty('--cb-indent', String(Math.min(4, Math.max(0, block.indent || 0))));
            const marker = document.createElement('span');
            marker.className = 'cb-list-marker';
            marker.textContent = block.marker || '•';
            marker.setAttribute('aria-hidden', 'true');
            const p = document.createElement('p');
            p.className = 'cb-list-text';
            p.textContent = block.text || '';
            setEditable(p, block);
            item.append(marker, p);
            fragment.appendChild(item);
            break;
        }
        case 'tableRow': {
            const row = document.createElement('div');
            row.className = 'cb-block cb-table-row';
            row.textContent = block.text || '';
            setEditable(row, block);
            fragment.appendChild(row);
            break;
        }
        case 'caption': {
            const p = document.createElement('p');
            p.className = 'cb-block cb-caption';
            p.textContent = block.text || '';
            setEditable(p, block);
            fragment.appendChild(p);
            break;
        }
        case 'image': {
            if (!block.src) {
                const figure = document.createElement('figure');
                figure.className = 'cb-block cb-image cb-image-missing';
                if (block.source === 'chatu8') figure.dataset.cbImageSource = 'chatu8';
                const box = document.createElement('div');
                box.className = 'cb-image-placeholder';
                box.setAttribute('role', 'img');
                const titleText = imageCaptionText(block) || '智绘姬插图';
                box.setAttribute('aria-label', titleText + '（图像未加载）');
                const mark = document.createElement('span');
                mark.className = 'cb-image-placeholder-mark';
                mark.setAttribute('aria-hidden', 'true');
                mark.textContent = '▧';
                const title = document.createElement('strong');
                title.textContent = titleText;
                const note = document.createElement('span');
                note.className = 'cb-image-placeholder-note';
                note.textContent = '智绘姬插图未能加载；已保留它的位置，文字导出不受影响';
                box.append(mark, title, note);
                figure.appendChild(box);
                fragment.appendChild(figure);
                break;
            }
            const figure = document.createElement('figure');
            figure.className = 'cb-block cb-image';
            if (block.embedded === false) figure.dataset.remoteOnly = '1';
            const img = document.createElement('img');
            img.src = block.src;
            img.alt = block.alt || block.caption || '聊天插图';
            img.loading = 'eager';
            img.decoding = 'async';
            img.draggable = false;
            if (block.width > 0) img.width = block.width;
            if (block.height > 0) img.height = block.height;
            figure.appendChild(img);
            const captionText = imageCaptionText(block);
            if (captionText) {
                const caption = document.createElement('figcaption');
                caption.textContent = captionText;
                if (block.caption) setEditable(caption, block, 'caption');
                figure.appendChild(caption);
            }
            fragment.appendChild(figure);
            break;
        }
        case 'card': {
            const card = document.createElement('div');
            card.className = 'cb-block cb-card';
            card.dataset.tone = block.theme?.dark ? 'dark' : 'light';
            card.setAttribute('style', cardStyle(block));
            const inner = document.createElement('div');
            inner.className = 'cb-card-inner';
            renderBlocksInto(inner, block.blocks || [], options);
            card.appendChild(inner);
            fragment.appendChild(card);
            break;
        }
        case 'code': {
            const pre = document.createElement('pre');
            pre.className = 'cb-block cb-code';
            const code = document.createElement('code');
            code.textContent = block.text || '';
            setEditable(code, block);
            pre.appendChild(code);
            fragment.appendChild(pre);
            break;
        }
        case 'divider': {
            const hr = document.createElement('hr');
            hr.className = 'cb-block cb-divider';
            fragment.appendChild(hr);
            break;
        }
        case 'empty': {
            const p = document.createElement('p');
            p.className = 'cb-empty-note';
            p.textContent = block.text || '此楼没有可显示的文字或图像。';
            fragment.appendChild(p);
            break;
        }
        default: {
            if (typeof block.text === 'string' && block.text.trim()) {
                const p = document.createElement('p');
                p.className = 'cb-block cb-text';
                p.textContent = block.text;
                setEditable(p, block);
                fragment.appendChild(p);
            }
        }
    }
    return fragment;
}

export function renderBlocksInto(container, blocks, options = {}) {
    const fragment = document.createDocumentFragment();
    for (const block of blocks || []) fragment.appendChild(renderBlock(block, options));
    container.appendChild(fragment);
}

export function renderFloorElement(floor, index = 0) {
    const section = document.createElement('section');
    section.className = 'cb-floor';
    section.dataset.cbFloorIndex = String(index);
    section.dataset.floorId = String(floor.id);
    section.id = `cb-floor-${floor.id}`;
    section.setAttribute('aria-label', `第 ${floor.id} 楼，${floor.name}`);

    const header = document.createElement('header');
    header.className = 'cb-floor-head';

    const no = document.createElement('span');
    no.className = 'cb-floor-no';
    no.textContent = `#${padNumber(floor.id)}`;
    no.setAttribute('aria-hidden', 'true');

    const meta = document.createElement('div');
    meta.className = 'cb-floor-meta';
    const eyebrow = document.createElement('div');
    eyebrow.className = 'cb-floor-eyebrow';
    const chip = document.createElement('span');
    chip.className = 'cb-role-chip cb-role-' + floor.role;
    chip.textContent = floor.role === 'user' ? '{{user}} · 用户消息' : '{{chat}} · 角色回复';
    eyebrow.appendChild(chip);
    if (floor.hidden) {
        const hidden = document.createElement('span');
        hidden.className = 'cb-hidden-chip';
        hidden.textContent = '隐藏楼层';
        eyebrow.appendChild(hidden);
    }
    const name = document.createElement('h2');
    name.className = 'cb-floor-name';
    name.textContent = floor.name || (floor.role === 'user' ? '用户' : '角色');
    meta.append(eyebrow, name);
    header.append(no, meta);

    const body = document.createElement('div');
    body.className = 'cb-floor-body';
    renderBlocksInto(body, floor.blocks || [], { floorIndex: index });

    section.append(header, body);
    return section;
}

export function renderTocItem(floor, index, active = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cb-toc-item' + (active ? ' is-active' : '');
    button.dataset.cbTocIndex = String(index);
    button.setAttribute('aria-label', `跳到第 ${floor.id} 楼：${floor.name}，${summarizeFloor(floor, 40)}`);
    button.innerHTML = [
        `<span class="cb-toc-no" aria-hidden="true">#${escapeHtml(padNumber(floor.id))}</span>`,
        '<span class="cb-toc-copy">',
        `<span class="cb-toc-name">${escapeHtml(floor.name || '未命名')}<span class="cb-toc-role cb-toc-role-${escapeHtml(floor.role)}">${floor.role === 'user' ? '{{user}}' : '{{chat}}'}${floor.hidden ? ' · 隐藏' : ''}</span></span>`,
        `<span class="cb-toc-excerpt">${escapeHtml(summarizeFloor(floor, 34))}</span>`,
        '</span>',
        '<span class="cb-toc-arrow" aria-hidden="true">›</span>',
    ].join('');
    return button;
}

export function bookStats(book) {
    const images = (book.floors || []).reduce((total, floor) => total + countFloorImages(floor.blocks), 0);
    return { floors: (book.floors || []).length, images };
}
