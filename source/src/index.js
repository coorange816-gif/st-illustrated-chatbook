import {
    buildBookForScope,
    captureCurrentChat,
    getSillyTavernContext,
    rebuildCapturedBlocks,
} from './capture.js';
import {
    bookFileBase,
    bookToPlainText,
    buildEpubBytes,
    buildStandaloneHtml,
} from './ebook.js';
import { countFloorImages, summarizeFloor } from './extract.js';
import { createPdfBytes } from './pdf.js';
import { bookStats, renderFloorElement, renderTocItem } from './render.js';
import { tagLabel } from './tags.js';
import { OVERLAY_HTML } from './template.js';
import {
    debounce,
    deepClone,
    downloadBlob,
    inlineText,
    localDateStamp,
    LOG_PREFIX,
    normalizeText,
} from './util.js';

const PREFS_KEY = 'st-chatbook:prefs:v1';

const state = {
    open: false,
    loading: false,
    exporting: false,
    rebuilding: false,
    scope: 'all',
    includeHidden: false,
    hiddenTags: new Set(),
    sideTab: 'toc',
    theme: (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light',
    captured: null,
    capturedAllNonSystem: 0,
    book: null,
    originalBook: null,
    edited: false,
    editing: false,
    page: 0,
    pageCount: 1,
    floorStartPages: [],
    floorOffsets: [],
    metrics: null,
    activeTocIndex: -1,
    lastFocus: null,
    emptyAction: null,
    toPending: null,
    toastTimer: null,
    layoutTimer: null,
    wheelAccum: 0,
    lastWheelAt: 0,
    swipe: null,
    loadSeq: 0,
    sidebarOpen: false,
    initialized: false,
    lastRendered: {
        width: 0,
        height: 0,
        colW: 0,
        colH: 0,
        gap: 0,
        insetX: 0,
        insetY: 0,
    },
};

const IDS = [
    'overlay', 'shell', 'subtitle', 'scopeChat', 'scopeAll', 'editBtn', 'pdfBtn', 'moreBtn', 'moreMenu',
    'exportEpub', 'exportHtml', 'copyText', 'restore', 'close', 'body', 'side', 'sideScrim', 'tocCount',
    'toc', 'includeHidden', 'stage', 'paper', 'flow', 'empty', 'emptyTitle', 'emptyText', 'emptyAction',
    'loading', 'loadingTitle', 'loadingText', 'footNote', 'prev', 'pageInput', 'pageTotal', 'next',
    'footRight', 'toast', 'tocToggle', 'sideTabToc', 'sideTabTags', 'sideTitle', 'sideEyebrow', 'themeToggle',
    'tagPanel', 'tagList', 'tagSummary', 'tagClear', 'tagBadge',
];

const els = {};

const supportsPlaintextEditing = (() => {
    try {
        const probe = document.createElement('div');
        probe.contentEditable = 'plaintext-only';
        return probe.contentEditable === 'plaintext-only';
    } catch {
        return false;
    }
})();

function cacheElements() {
    for (const id of IDS) els[id] = document.getElementById('cb-' + id.replace(/[A-Z]/g, char => '-' + char.toLowerCase()));
    // IDs that already contain acronyms are easier to map explicitly.
    els.overlay = document.getElementById('cb-overlay');
    els.shell = document.getElementById('cb-shell');
    els.scopeChat = document.getElementById('cb-scope-chat');
    els.scopeAll = document.getElementById('cb-scope-all');
    els.pdfBtn = document.getElementById('cb-export-pdf');
    els.tocToggle = document.getElementById('cb-toc-toggle');
    els.sideScrim = document.getElementById('cb-side-scrim');
}

function loadPreferences() {
    try {
        const raw = localStorage.getItem(PREFS_KEY);
        if (!raw) return;
        const prefs = JSON.parse(raw);
        if (prefs.scope === 'chat' || prefs.scope === 'all') state.scope = prefs.scope;
        state.includeHidden = Boolean(prefs.includeHidden);
        if (prefs.theme === 'light' || prefs.theme === 'dark') state.theme = prefs.theme;
    } catch { /* private mode or unavailable storage */ }
}

function savePreferences() {
    try {
        localStorage.setItem(PREFS_KEY, JSON.stringify({ scope: state.scope, includeHidden: state.includeHidden, theme: state.theme }));
    } catch { /* ignore */ }
}

function applyTheme() {
    const dark = state.theme === 'dark';
    els.overlay.classList.toggle('cb-theme-dark', dark);
    if (els.themeToggle) {
        els.themeToggle.setAttribute('aria-pressed', String(dark));
        const label = dark ? '切换到日间模式' : '切换到夜间模式';
        els.themeToggle.setAttribute('aria-label', label);
        els.themeToggle.title = label;
    }
}

function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    savePreferences();
    applyTheme();
}

function updateScopeUi() {
    els.scopeChat.setAttribute('aria-pressed', String(state.scope === 'chat'));
    els.scopeAll.setAttribute('aria-pressed', String(state.scope === 'all'));
}

function isBusy() {
    return state.loading || state.exporting || state.rebuilding;
}

function syncActionAvailability() {
    const hasBook = Boolean(state.book?.floors?.length);
    const busy = isBusy();
    els.pdfBtn.disabled = !hasBook || busy;
    els.editBtn.disabled = !hasBook || busy;
    els.exportEpub.disabled = !hasBook || busy;
    els.exportHtml.disabled = !hasBook || busy;
    els.copyText.disabled = !hasBook || busy;
    els.restore.disabled = !state.edited || busy;
    els.scopeChat.disabled = busy;
    els.scopeAll.disabled = busy;
    els.includeHidden.disabled = busy;
    syncTagControlAvailability();
    updatePagerButtons(hasBook && !busy);
}

function updatePagerButtons(enabled = true) {
    const hasPages = enabled && Boolean(state.book?.floors?.length) && !state.loading;
    els.prev.disabled = !hasPages || state.page <= 0;
    els.next.disabled = !hasPages || state.page >= state.pageCount - 1;
    els.pageInput.disabled = !hasPages;
}

function setSideTab(tab) {
    const next = tab === 'tags' ? 'tags' : 'toc';
    state.sideTab = next;
    const isTags = next === 'tags';
    els.sideTabToc.classList.toggle('is-active', !isTags);
    els.sideTabTags.classList.toggle('is-active', isTags);
    els.sideTabToc.setAttribute('aria-selected', String(!isTags));
    els.sideTabTags.setAttribute('aria-selected', String(isTags));
    els.toc.hidden = isTags;
    els.tagPanel.hidden = !isTags;
    els.sideTitle.textContent = isTags ? '隐藏标签' : '楼层目录';
    els.sideEyebrow.textContent = isTags ? 'TAGS' : 'CONTENTS';
}

function syncTagControlAvailability() {
    if (!els.tagList) return;
    const disabled = isBusy() || !state.captured;
    for (const chip of els.tagList.querySelectorAll('.cb-tag-chip')) chip.disabled = disabled;
    if (els.tagClear) els.tagClear.disabled = disabled || state.hiddenTags.size === 0;
}

function renderTagPanel() {
    if (!els.tagList) return;
    const counts = state.captured?.tags || {};
    const tags = Object.keys(counts).sort((a, b) => {
        const diff = (counts[b] || 0) - (counts[a] || 0);
        return diff || tagLabel(a).localeCompare(tagLabel(b), 'zh-Hans-CN');
    });
    els.tagList.replaceChildren();
    els.tagClear.hidden = state.hiddenTags.size === 0;
    els.tagSummary.textContent = state.hiddenTags.size
        ? `已选 ${state.hiddenTags.size} 类 · 书页与导出会隐藏它们包裹的内容`
        : '点选要隐藏的标签；书页与导出会立即按选择重排';
    els.tagBadge.hidden = tags.length === 0;
    els.tagBadge.textContent = state.hiddenTags.size ? `${state.hiddenTags.size}/${tags.length}` : String(tags.length);
    els.tagBadge.title = `发现 ${tags.length} 类标签，已选 ${state.hiddenTags.size} 类`;
    if (!tags.length) {
        const empty = document.createElement('div');
        empty.className = 'cb-tag-empty';
        empty.textContent = '没有发现可隐藏的标签。书页会按原文里的可见文字与图片排版。';
        els.tagList.appendChild(empty);
        syncTagControlAvailability();
        return;
    }
    const fragment = document.createDocumentFragment();
    for (const tag of tags) {
        const selected = state.hiddenTags.has(tag);
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'cb-tag-chip' + (selected ? ' is-selected' : '');
        chip.dataset.cbTag = tag;
        chip.setAttribute('aria-pressed', String(selected));
        chip.title = selected ? '点击恢复这个标签包裹的内容' : '点击隐藏这个标签包裹的内容';
        const name = document.createElement('span');
        name.className = 'cb-tag-chip-name';
        name.textContent = tagLabel(tag);
        const count = document.createElement('span');
        count.className = 'cb-tag-chip-count';
        count.textContent = `${counts[tag] || 0} 楼`;
        chip.append(name, count);
        fragment.appendChild(chip);
    }
    els.tagList.appendChild(fragment);
    syncTagControlAvailability();
}

async function applyHiddenTagChange(nextTags) {
    if (!state.captured || isBusy()) return;
    const seq = state.loadSeq;
    const hadEdits = state.edited;
    state.hiddenTags = new Set(nextTags);
    if (state.editing) setEditing(false, { silent: true });
    closeMoreMenu();
    clearToast();
    state.rebuilding = true;
    syncActionAvailability();
    try {
        await rebuildCapturedBlocks(state.captured, {
            hiddenTags: state.hiddenTags,
            onProgress: progress => {
                if (progress.phase === 'images') setProgressText(`正在整理插图 ${progress.done} / ${progress.total}…`);
            },
        });
        if (!state.open || seq !== state.loadSeq) return;
        await rebuildFromCaptured();
        if (!state.open || seq !== state.loadSeq) return;
        updatePager();
        if (hadEdits) showToast('已更新隐藏标签，未导出的文字修改已还原。');
    } catch (error) {
        console.error(LOG_PREFIX, '应用隐藏标签失败：', error);
        showToast('应用隐藏标签失败：' + (error?.message || '未知错误'), 4200);
    } finally {
        if (seq === state.loadSeq) {
            state.rebuilding = false;
            if (state.open) {
                renderTagPanel();
                syncActionAvailability();
            }
        }
    }
}

async function toggleHiddenTag(tag) {
    if (isBusy() || !state.captured) return;
    const next = new Set(state.hiddenTags);
    if (next.has(tag)) next.delete(tag);
    else next.add(tag);
    await applyHiddenTagChange(next);
}

function setLoading(show, title, text) {
    if (title) els.loadingTitle.textContent = title;
    if (text) els.loadingText.textContent = text;
    els.loading.hidden = !show;
    if (show) {
        els.empty.hidden = true;
        els.paper.hidden = true;
    }
}

function setProgressText(text) {
    if (text) els.loadingText.textContent = text;
}

function showToast(message, duration = 2800) {
    if (!els.toast) return;
    clearTimeout(state.toastTimer);
    els.toast.textContent = message;
    els.toast.classList.add('is-visible');
    state.toastTimer = setTimeout(() => {
        els.toast?.classList.remove('is-visible');
    }, duration);
}

function clearToast() {
    clearTimeout(state.toastTimer);
    els.toast?.classList.remove('is-visible');
}

function closeMoreMenu() {
    if (!els.moreMenu) return;
    els.moreMenu.hidden = true;
    els.moreBtn.setAttribute('aria-expanded', 'false');
}

function openMoreMenu() {
    els.moreMenu.hidden = false;
    els.moreBtn.setAttribute('aria-expanded', 'true');
}

function closeSidebar() {
    state.sidebarOpen = false;
    els.side.classList.remove('is-open');
    els.sideScrim.hidden = true;
    els.tocToggle.setAttribute('aria-expanded', 'false');
}

function openSidebar() {
    if (!window.matchMedia('(max-width: 930px)').matches) return;
    state.sidebarOpen = true;
    els.side.classList.add('is-open');
    els.sideScrim.hidden = false;
    els.tocToggle.setAttribute('aria-expanded', 'true');
}

function updateFooter() {
    if (!state.book) {
        els.footNote.textContent = '正在准备…';
        els.footRight.textContent = '上下滚动 · 目录可跳转';
        return;
    }
    const stats = bookStats(state.book);
    if (state.editing) {
        els.footNote.textContent = '编辑中 · 点击正文修改，导出会采用修改后的文字';
        els.footRight.textContent = '完成后点击「完成编辑」';
    } else {
        els.footNote.textContent = `共 ${stats.floors} 楼 · ${stats.images} 幅插图`;
        els.footRight.textContent = '上下滚动 · 目录可跳转';
    }
    const scopeText = state.book.scope === 'all' ? '{{user}} + {{chat}}' : '{{chat}}';
    els.subtitle.textContent = `${state.book.title || '当前聊天'} · ${scopeText} · ${stats.floors} 楼`;
}

function updateExportMenuLabels() {
    // Nothing to swap; the menu copy describes each format. Kept as a hook for future formats.
}

async function waitForFlowImages(timeoutMs = 5000) {
    const images = Array.from(els.flow.querySelectorAll('img'));
    if (!images.length) return;
    const waitAll = Promise.all(images.map(image => {
        if (image.decode) return image.decode().catch(() => {});
        if (image.complete) return Promise.resolve();
        return new Promise(resolve => {
            image.addEventListener('load', resolve, { once: true });
            image.addEventListener('error', resolve, { once: true });
        });
    }));
    await Promise.race([waitAll, new Promise(resolve => setTimeout(resolve, timeoutMs))]);
}

function computeMetrics() {
    const rect = els.stage.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return null;
    const compact = window.innerWidth <= 720;
    const width = Math.max(260, Math.min(compact ? rect.width - 12 : 880, rect.width - (compact ? 12 : 72)));
    const height = Math.max(340, Math.floor(rect.height));
    return {
        mode: 'scroll',
        width: Math.floor(width),
        height,
        stageW: Math.floor(rect.width),
        stageH: Math.floor(rect.height),
        step: Math.max(240, Math.round(rect.height * 0.86)),
    };
}

function applyMetrics(metrics) {
    els.paper.style.setProperty('--cb-paper-w', `${metrics.width}px`);
    els.paper.style.setProperty('--cb-paper-h', `${metrics.height}px`);
    // Scroll reading uses a normal vertical flow; clear old column/paging inline styles.
    els.flow.style.width = '';
    els.flow.style.height = '';
    els.flow.style.columnWidth = '';
    els.flow.style.columnGap = '';
    els.flow.style.left = '';
    els.flow.style.top = '';
    els.flow.style.transform = '';
    els.flow.style.transition = '';
}

function measureFlow(metrics) {
    const stage = els.stage;
    const stageRect = stage.getBoundingClientRect();
    const scrollTop = stage.scrollTop;
    const offsets = (state.book?.floors || []).map((_, index) => {
        const el = els.flow.children[index];
        if (!el) return 0;
        return Math.max(0, Math.round(el.getBoundingClientRect().top - stageRect.top + scrollTop));
    });
    const maxScroll = Math.max(0, stage.scrollHeight - stage.clientHeight);
    const count = Math.max(1, Math.floor(maxScroll / metrics.step) + 1);
    const starts = offsets.map(offset => Math.max(0, Math.min(count - 1,
        Math.round(Math.min(offset, maxScroll) / metrics.step))));
    return { count, starts, offsets, maxScroll };
}

function updatePager() {
    const hasBook = Boolean(state.book?.floors?.length);
    if (!hasBook) {
        els.pageTotal.textContent = '1';
        if (document.activeElement !== els.pageInput) els.pageInput.value = '1';
        updatePagerButtons(false);
        return;
    }
    els.pageTotal.textContent = String(state.pageCount);
    if (document.activeElement !== els.pageInput) els.pageInput.value = String(state.page + 1);
    updatePagerButtons(!isBusy());
    els.stage.setAttribute('aria-label', `第 ${state.page + 1} 页，共 ${state.pageCount} 页`);
}

function updateActiveToc(force = false) {
    const offsets = state.floorOffsets;
    let active = offsets.length ? 0 : -1;
    const scrollTop = els.stage.scrollTop + 16;
    for (let index = 0; index < offsets.length; index++) {
        if (offsets[index] <= scrollTop) active = index;
        else break;
    }
    if (!force && active === state.activeTocIndex) return;
    state.activeTocIndex = active;
    const items = els.toc.querySelectorAll('.cb-toc-item');
    for (const item of items) {
        const isActive = Number(item.dataset.cbTocIndex) === active;
        item.classList.toggle('is-active', isActive);
        item.setAttribute('aria-current', isActive ? 'page' : 'false');
    }
    if (active >= 0) {
        const item = els.toc.querySelector(`.cb-toc-item[data-cb-toc-index="${active}"]`);
        if (item) {
            const itemRect = item.getBoundingClientRect();
            const tocRect = els.toc.getBoundingClientRect();
            if (itemRect.top < tocRect.top + 8 || itemRect.bottom > tocRect.bottom - 8) {
                els.toc.scrollTop += (itemRect.top - tocRect.top) - els.toc.clientHeight / 2 + itemRect.height / 2;
            }
        }
    }
}

function syncScrollPosition() {
    if (!state.metrics || !state.book?.floors?.length) return;
    const page = Math.max(0, Math.min(state.pageCount - 1, Math.round(els.stage.scrollTop / state.metrics.step)));
    const changed = page !== state.page;
    state.page = page;
    if (changed) updatePager();
    updateActiveToc(false);
}

function layoutNow({ resetPage = false, animate = false, force = false } = {}) {
    if (!state.book?.floors?.length || !state.open || (state.loading && !force)) return;
    if (els.paper.hidden) return;
    const metrics = computeMetrics();
    if (!metrics) return;
    const previousScroll = state.editing ? els.stage.scrollTop : 0;
    state.metrics = metrics;
    applyMetrics(metrics);
    // Reading the geometry forces a synchronous layout with the freshly assigned metrics.
    void els.flow.offsetHeight;
    const measured = measureFlow(metrics);
    state.pageCount = measured.count;
    state.floorStartPages = measured.starts;
    state.floorOffsets = measured.offsets;
    if (resetPage) {
        els.stage.scrollTop = 0;
        state.page = 0;
        state.activeTocIndex = -1;
    } else {
        const desired = state.editing ? previousScroll : state.page * metrics.step;
        els.stage.scrollTop = Math.min(measured.maxScroll, Math.max(0, desired));
        state.page = Math.max(0, Math.min(state.pageCount - 1, Math.round(els.stage.scrollTop / metrics.step)));
    }
    updatePager();
    updateActiveToc(resetPage);
    updateFooter();
}

function scrollStageTo(top, animate = true) {
    const max = Math.max(0, els.stage.scrollHeight - els.stage.clientHeight);
    const target = Math.max(0, Math.min(max, top));
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    try {
        els.stage.scrollTo({ top: target, behavior: animate && !reduce ? 'smooth' : 'auto' });
    } catch {
        els.stage.scrollTop = target;
    }
    return target;
}

function goToPage(index, { animate = true } = {}) {
    if (!state.book?.floors?.length || state.loading) return;
    const target = Math.max(0, Math.min(state.pageCount - 1, Math.round(index)));
    if (!state.metrics) return;
    scrollStageTo(target * state.metrics.step, animate);
    state.page = target;
    updatePager();
    updateActiveToc(false);
}

function goToFloor(index, { animate = true } = {}) {
    if (!state.book?.floors?.length || state.loading) return;
    const offset = state.floorOffsets[index];
    if (!Number.isFinite(offset)) return;
    const target = scrollStageTo(offset, animate);
    state.page = Math.max(0, Math.min(state.pageCount - 1, Math.round(target / state.metrics.step)));
    updatePager();
    updateActiveToc(true);
}

function turnPage(delta) {
    goToPage(state.page + delta, { animate: true });
}

function renderToc(book) {
    els.toc.replaceChildren();
    state.activeTocIndex = -1;
    if (!book.floors.length) {
        const empty = document.createElement('div');
        empty.className = 'cb-toc-empty';
        empty.textContent = '当前范围里还没有可收录的楼层。';
        els.toc.appendChild(empty);
        els.tocCount.textContent = '0 楼';
        return;
    }
    const fragment = document.createDocumentFragment();
    book.floors.forEach((floor, index) => fragment.appendChild(renderTocItem(floor, index, false)));
    els.toc.appendChild(fragment);
    els.toc.scrollTop = 0;
    els.tocCount.textContent = `共 ${book.floors.length} 楼`;
}

function refreshTocExcerpts() {
    if (!state.book) return;
    const items = els.toc.querySelectorAll('.cb-toc-item');
    for (const item of items) {
        const index = Number(item.dataset.cbTocIndex);
        const floor = state.book.floors[index];
        if (!floor) continue;
        const excerpt = item.querySelector('.cb-toc-excerpt');
        if (excerpt) excerpt.textContent = summarizeFloor(floor, 34);
        item.setAttribute('aria-label', `跳到第 ${floor.id} 楼：${floor.name}，${summarizeFloor(floor, 40)}`);
    }
}

function setEmptyAction(label, action) {
    state.emptyAction = action;
    if (label) {
        els.emptyAction.textContent = label;
        els.emptyAction.hidden = false;
    } else {
        els.emptyAction.hidden = true;
        els.emptyAction.textContent = '';
    }
}

function showEmptyState() {
    const book = state.book;
    els.paper.hidden = true;
    els.empty.hidden = false;
    state.pageCount = 1;
    state.page = 0;
    state.floorStartPages = [];
    updatePagerButtons(false);
    els.pageTotal.textContent = '1';
    if (document.activeElement !== els.pageInput) els.pageInput.value = '1';
    if (!state.captured) {
        els.emptyTitle.textContent = '这一册还没有内容';
        els.emptyText.textContent = '还没有读取到聊天内容。';
        setEmptyAction(null, null);
    } else if (!state.captured.messages.length) {
        els.emptyTitle.textContent = '这一册还没有内容';
        els.emptyText.textContent = '当前聊天里没有可收录的非系统消息。等消息渲染出来后，再重新打开这一册试试。';
        setEmptyAction(null, null);
    } else {
        const hasUser = state.captured.messages.some(message => message.role === 'user');
        const hasAssistant = state.captured.messages.some(message => message.role === 'assistant');
        if (state.scope === 'chat' && hasUser && !hasAssistant) {
            els.emptyTitle.textContent = '这里还没有 {{chat}} 的回复';
            els.emptyText.textContent = '当前范围只有用户消息。切到「全部对话」，就能把 {{user}} 和 {{chat}} 一起收录。';
            setEmptyAction('切换到全部对话', 'switch-all');
        } else {
            els.emptyTitle.textContent = '这一册还没有内容';
            els.emptyText.textContent = state.includeHidden
                ? '当前范围里没有可收录的楼层。可以换一个范围，或重新打开这一册。'
                : '当前范围里没有可收录的楼层。也许它们被隐藏了，可以勾选「包含隐藏楼层」再来看看。';
            setEmptyAction(null, null);
        }
    }
    els.footNote.textContent = '当前范围没有可收录的楼层';
    els.footRight.textContent = '—';
    updateActiveToc(true);
}

function updateEditingUi() {
    const editing = state.editing;
    els.shell.classList.toggle('cb-editing', editing);
    els.editBtn.setAttribute('aria-pressed', String(editing));
    const label = els.editBtn.querySelector('.cb-btn-label');
    if (label) label.textContent = editing ? '完成编辑' : '编辑文字';
    for (const el of els.flow.querySelectorAll('.cb-editable')) {
        if (editing) {
            el.setAttribute('contenteditable', supportsPlaintextEditing ? 'plaintext-only' : 'true');
            el.setAttribute('role', 'textbox');
            el.setAttribute('aria-label', '可编辑的正文文字');
        } else {
            el.removeAttribute('contenteditable');
            el.removeAttribute('role');
            el.removeAttribute('aria-label');
        }
    }
    updateFooter();
    syncActionAvailability();
}

function setEditing(enabled, { silent = false } = {}) {
    const next = Boolean(enabled) && Boolean(state.book?.floors?.length) && !isBusy();
    if (state.editing === next) {
        if (!silent) updateEditingUi();
        return;
    }
    state.editing = next;
    updateEditingUi();
    if (!silent) {
        if (next) {
            showToast('点击任意正文即可修改；图片与楼层编号保持不变。');
        } else if (state.edited) {
            refreshTocExcerpts();
            showToast('编辑已保留，导出时会使用修改后的文字。');
        }
    }
}

function handleFlowInput(event) {
    if (!state.editing) return;
    const editable = event.target?.closest?.('.cb-editable');
    if (!editable || !editable._cbBlock) return;
    const field = editable._cbField || 'text';
    editable._cbBlock[field] = normalizeText(editable.innerText);
    state.edited = true;
    els.restore.disabled = false;
    refreshTocExcerpts();
    scheduleLayout();
}

function handleFlowPaste(event) {
    if (!state.editing) return;
    const editable = event.target?.closest?.('.cb-editable');
    if (!editable) return;
    const text = event.clipboardData?.getData('text/plain') ?? '';
    event.preventDefault();
    // insertText keeps undo working and inserts plain text only (no pasted markup or images).
    document.execCommand('insertText', false, text.replace(/\r\n?/g, '\n'));
}

function handleFlowKeydown(event) {
    if (!state.editing) return;
    if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setEditing(false);
    }
}

async function renderBookModel(book, { keepEditing = false } = {}) {
    state.book = book;
    state.page = 0;
    state.pageCount = 1;
    state.pageCount = 1;
    state.floorStartPages = [];
    state.activeTocIndex = -1;
    state.edited = false;
    const wasEditing = state.editing || keepEditing;
    state.editing = false;
    els.shell.classList.remove('cb-editing');
    closeMoreMenu();

    const stats = bookStats(book);
    if (!book.floors.length) {
        els.flow.replaceChildren();
        renderToc(book);
        showEmptyState();
        updateFooter();
        updateEditingUi();
        syncActionAvailability();
        return;
    }

    els.empty.hidden = true;
    els.paper.hidden = false;
    els.loading.hidden = true;
    const floorFragment = document.createDocumentFragment();
    book.floors.forEach((floor, index) => floorFragment.appendChild(renderFloorElement(floor, index)));
    els.flow.replaceChildren(floorFragment);
    renderToc(book);
    await waitForFlowImages();
    layoutNow({ resetPage: true, animate: false, force: true });
    updateFooter();
    state.editing = false;
    updateEditingUi();
    if (wasEditing) setEditing(true, { silent: true });
    syncActionAvailability();
}

async function rebuildFromCaptured() {
    const book = buildBookForScope(state.captured, state.scope);
    state.originalBook = deepClone(book);
    await renderBookModel(book);
}

function showErrorState(error) {
    state.book = null;
    state.originalBook = null;
    state.edited = false;
    state.editing = false;
    els.shell.classList.remove('cb-editing');
    els.flow.replaceChildren();
    els.toc.replaceChildren();
    els.paper.hidden = true;
    els.empty.hidden = false;
    els.tocCount.textContent = '0 楼';
    els.emptyTitle.textContent = '没能翻开这一册';
    els.emptyText.textContent = `读取聊天时出了点问题：${error?.message || '未知错误'}。可以关闭后重试。`;
    setEmptyAction(null, null);
    els.subtitle.textContent = '把这一场故事，装订成册';
    els.footNote.textContent = '读取失败';
    els.footRight.textContent = '—';
    updatePagerButtons(false);
}

async function loadCurrentChat() {
    const seq = ++state.loadSeq;
    state.loading = true;
    state.editing = false;
    state.edited = false;
    state.book = null;
    state.originalBook = null;
    state.captured = null;
    renderTagPanel();
    state.activeTocIndex = -1;
    state.emptyAction = null;
    clearToast();
    closeMoreMenu();
    closeSidebar();
    els.shell.classList.remove('cb-editing');
    setLoading(true, '正在装订这一册…', '读取当前聊天，识别标签与图文位置。');
    els.toc.replaceChildren();
    const tocLoading = document.createElement('div');
    tocLoading.className = 'cb-toc-empty';
    tocLoading.textContent = '正在读取目录…';
    els.toc.appendChild(tocLoading);
    els.tocCount.textContent = '…';
    els.subtitle.textContent = '把这一场故事，装订成册';
    els.footNote.textContent = '正在准备…';
    els.footRight.textContent = '上下滚动 · 目录可跳转';
    updatePagerButtons(false);
    syncActionAvailability();

    try {
        const captured = await captureCurrentChat({
            includeHidden: state.includeHidden,
            onProgress: progress => {
                if (seq !== state.loadSeq) return;
                if (progress.phase === 'extract') {
                    setProgressText(`正在读取楼层 ${progress.done} / ${progress.total}…`);
                } else if (progress.phase === 'chatu8') {
                    setProgressText(`正在查找智绘姬已生成的插图 ${progress.done} / ${progress.total}…`);
                } else if (progress.phase === 'images') {
                    setProgressText(`正在整理插图 ${progress.done} / ${progress.total}…`);
                } else {
                    setProgressText('楼层与插图都准备好了，正在排入书页。');
                }
            },
        });
        if (seq !== state.loadSeq) return;
        state.captured = captured;
        state.capturedAllNonSystem = captured.allFloorsCount;
        // Hidden floors may have removed some tag types. Keep only selections
        // that still exist, then rebuild the blocks with that selection. The
        // initial capture built with no hidden tags for progress feedback.
        const availableTags = new Set(Object.keys(captured.tags || {}));
        state.hiddenTags = new Set([...state.hiddenTags].filter(tag => availableTags.has(tag)));
        if (state.hiddenTags.size) {
            await rebuildCapturedBlocks(captured, { hiddenTags: state.hiddenTags });
            if (seq !== state.loadSeq) return;
        }
        await rebuildFromCaptured();
        if (seq !== state.loadSeq) return;
        renderTagPanel();
        state.loading = false;
        setLoading(false);
        els.loading.hidden = true;
        syncActionAvailability();
        updatePager();
    } catch (error) {
        if (seq !== state.loadSeq) return;
        console.error(LOG_PREFIX, '读取或渲染当前聊天失败：', error);
        state.loading = false;
        setLoading(false);
        els.loading.hidden = true;
        showErrorState(error);
        syncActionAvailability();
    }
}

async function openChatbook() {
    if (state.open || state.loading || state.exporting) return;
    init();
    state.open = true;
    state.lastFocus = document.activeElement;
    state.hiddenTags = new Set();
    state.rebuilding = false;
    setSideTab('toc');
    renderTagPanel();
    loadPreferences();
    applyTheme();
    els.includeHidden.checked = state.includeHidden;
    updateScopeUi();
    if (typeof els.overlay.showModal === 'function') {
        if (!els.overlay.open) els.overlay.showModal();
    } else {
        els.overlay.setAttribute('open', '');
    }
    document.body.classList.add('cb-modal-open');
    closeMoreMenu();
    closeSidebar();
    await loadCurrentChat();
    requestAnimationFrame(() => {
        if (state.open) els.close.focus({ preventScroll: true });
    });
}

function closeChatbook({ silent = false } = {}) {
    if (!state.open) return;
    state.loadSeq++;
    state.open = false;
    state.loading = false;
    state.exporting = false;
    state.rebuilding = false;
    state.editing = false;
    state.book = null;
    state.originalBook = null;
    state.captured = null;
    state.hiddenTags.clear();
    state.edited = false;
    state.emptyAction = null;
    clearTimeout(state.layoutTimer);
    state.toastTimer && clearTimeout(state.toastTimer);
    closeMoreMenu();
    closeSidebar();
    els.shell.classList.remove('cb-editing');
    els.loading.hidden = true;
    els.flow.replaceChildren();
    els.toc.replaceChildren();
    els.toast.classList.remove('is-visible');
    if (typeof els.overlay.close === 'function' && els.overlay.open) els.overlay.close();
    else els.overlay.removeAttribute('open');
    document.body.classList.remove('cb-modal-open');
    if (els.pdfBtn) {
        els.pdfBtn.classList.remove('is-busy');
        els.pdfBtn.querySelector('.cb-btn-label').textContent = '导出 PDF';
    }
    syncActionAvailability();
    const focusTarget = state.lastFocus;
    state.lastFocus = null;
    if (!silent && focusTarget && typeof focusTarget.focus === 'function') {
        setTimeout(() => {
            try { focusTarget.focus({ preventScroll: true }); } catch { /* ignore */ }
        }, 0);
    }
}

async function switchScope(scope) {
    if (isBusy() || !state.captured || scope === state.scope) return;
    const hadEdits = state.edited;
    state.scope = scope;
    savePreferences();
    updateScopeUi();
    setEditing(false, { silent: true });
    await rebuildFromCaptured();
    updatePager();
    if (hadEdits) showToast('已切换导出范围，未导出的文字修改已还原。');
}

async function handleHiddenChange() {
    if (isBusy()) return;
    const hadEdits = state.edited;
    state.includeHidden = els.includeHidden.checked;
    savePreferences();
    await loadCurrentChat();
    els.includeHidden.checked = state.includeHidden;
    if (hadEdits) showToast('已重新读取楼层，未导出的文字修改已还原。');
}

async function restoreEdits() {
    if (!state.edited || isBusy() || !state.originalBook) return;
    const wasEditing = state.editing;
    const restored = deepClone(state.originalBook);
    await renderBookModel(restored, { keepEditing: wasEditing });
    showToast('已还原文字修改。');
}

function setPdfButtonBusy(busy) {
    els.pdfBtn.classList.toggle('is-busy', busy);
    const label = els.pdfBtn.querySelector('.cb-btn-label');
    if (label) label.textContent = busy ? '排版中…' : '导出 PDF';
    els.pdfBtn.setAttribute('aria-busy', String(busy));
}

function currentMeta() {
    const stats = bookStats(state.book);
    return { imageCount: stats.images };
}

async function exportPdf() {
    if (!state.book?.floors.length || isBusy()) return;
    const book = state.book;
    const meta = currentMeta();
    const baseName = bookFileBase(book);
    state.exporting = true;
    setPdfButtonBusy(true);
    syncActionAvailability();
    try {
        const { bytes, pageCount } = await createPdfBytes(book, meta);
        const blob = new Blob([bytes], { type: 'application/pdf' });
        const filename = `${baseName}_${localDateStamp()}.pdf`;
        downloadBlob(blob, filename);
        showToast(`PDF 已生成 · 共 ${pageCount} 页 · 目录可以点击跳转`, 3600);
    } catch (error) {
        console.error(LOG_PREFIX, 'PDF 导出失败：', error);
        showToast('PDF 导出失败：' + (error?.message || '未知错误'), 4200);
    } finally {
        state.exporting = false;
        setPdfButtonBusy(false);
        syncActionAvailability();
        updatePager();
    }
}

function exportEpub() {
    if (!state.book?.floors.length || isBusy()) return;
    try {
        closeMoreMenu();
        const bytes = buildEpubBytes(state.book, currentMeta());
        const blob = new Blob([bytes], { type: 'application/epub+zip' });
        downloadBlob(blob, `${bookFileBase(state.book)}_${localDateStamp()}.epub`);
        showToast('EPUB 电子书已生成，目录与插图都在书里。', 3200);
    } catch (error) {
        console.error(LOG_PREFIX, 'EPUB 导出失败：', error);
        showToast('EPUB 导出失败：' + (error?.message || '未知错误'), 4200);
    }
}

function exportHtml() {
    if (!state.book?.floors.length || isBusy()) return;
    try {
        closeMoreMenu();
        const html = buildStandaloneHtml(state.book, currentMeta());
        const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
        downloadBlob(blob, `${bookFileBase(state.book)}_${localDateStamp()}.html`);
        showToast('HTML 单页已生成，用浏览器打开即可阅读。', 3200);
    } catch (error) {
        console.error(LOG_PREFIX, 'HTML 导出失败：', error);
        showToast('HTML 导出失败：' + (error?.message || '未知错误'), 4200);
    }
}

async function copyPlainText() {
    if (!state.book?.floors.length || isBusy()) return;
    closeMoreMenu();
    const text = bookToPlainText(state.book);
    try {
        await navigator.clipboard.writeText(text);
        showToast('全部楼层已按编号复制为纯文字。', 2800);
    } catch {
        try {
            const area = document.createElement('textarea');
            area.value = text;
            area.setAttribute('readonly', '');
            area.style.position = 'fixed';
            area.style.opacity = '0';
            area.style.left = '-9999px';
            document.body.appendChild(area);
            area.select();
            const ok = document.execCommand('copy');
            area.remove();
            if (!ok) throw new Error('copy rejected');
            showToast('全部楼层已按编号复制为纯文字。', 2800);
        } catch (error) {
            showToast('复制失败，请在书页里选中文字后复制。', 3200);
            console.warn(LOG_PREFIX, '复制纯文字失败：', error);
        }
    }
}

function getFocusable() {
    return Array.from(els.shell.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"]), [contenteditable="true"], [contenteditable="plaintext-only"]',
    )).filter(element => {
        if (element.hidden || element.closest('[hidden]')) return false;
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    });
}

function onDocumentKeydown(event) {
    if (!state.open) return;
    if (event.target === els.pageInput && event.key === 'Escape') return;
    if (event.key === 'Escape') {
        if (!els.moreMenu.hidden) {
            closeMoreMenu();
            els.moreBtn.focus();
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (state.sidebarOpen) {
            closeSidebar();
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (state.editing) {
            event.preventDefault();
            event.stopPropagation();
            setEditing(false);
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        closeChatbook();
        return;
    }
    if (event.key === 'Tab') {
        const focusable = getFocusable();
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (!els.shell.contains(active)) {
            event.preventDefault();
            first.focus();
        } else if (event.shiftKey && active === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && active === last) {
            event.preventDefault();
            first.focus();
        }
        return;
    }
    const target = event.target;
    if (target && target.closest && target.closest('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]')) return;
    if (isBusy() || !state.book?.floors.length) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key) {
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp':
            event.preventDefault();
            event.stopPropagation();
            turnPage(-1);
            break;
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
            event.preventDefault();
            event.stopPropagation();
            turnPage(1);
            break;
        case 'Home':
            event.preventDefault();
            event.stopPropagation();
            goToPage(0);
            break;
        case 'End':
            event.preventDefault();
            event.stopPropagation();
            goToPage(state.pageCount - 1);
            break;
        default:
            break;
    }
}

function handlePageInput() {
    const value = parseInt(els.pageInput.value.replace(/[^\d]/g, ''), 10);
    els.pageInput.value = String(state.page + 1);
    if (!Number.isFinite(value) || !state.book?.floors.length) return;
    goToPage(value - 1, { animate: true });
}

function bindEvents() {
    els.close.addEventListener('click', () => closeChatbook());
    els.overlay.addEventListener('cancel', event => {
        event.preventDefault();
        if (!els.moreMenu.hidden) {
            closeMoreMenu();
        } else if (state.sidebarOpen) {
            closeSidebar();
        } else if (state.editing) {
            setEditing(false);
        } else {
            closeChatbook();
        }
    });
    els.overlay.addEventListener('pointerdown', event => {
        if (event.target === els.overlay) closeChatbook();
    });
    els.scopeChat.addEventListener('click', () => { void switchScope('chat'); });
    els.scopeAll.addEventListener('click', () => { void switchScope('all'); });
    els.includeHidden.addEventListener('change', () => { void handleHiddenChange(); });
    els.editBtn.addEventListener('click', () => setEditing(!state.editing));
    els.pdfBtn.addEventListener('click', () => { void exportPdf(); });
    els.themeToggle.addEventListener('click', toggleTheme);
    els.exportEpub.addEventListener('click', exportEpub);
    els.exportHtml.addEventListener('click', exportHtml);
    els.copyText.addEventListener('click', () => { void copyPlainText(); });
    els.restore.addEventListener('click', () => { closeMoreMenu(); void restoreEdits(); });
    els.moreBtn.addEventListener('click', event => {
        event.stopPropagation();
        if (els.moreMenu.hidden) openMoreMenu();
        else closeMoreMenu();
    });
    document.addEventListener('pointerdown', event => {
        if (!state.open || els.moreMenu.hidden) return;
        if (!event.target.closest('.cb-menu-wrap')) closeMoreMenu();
    }, true);
    els.prev.addEventListener('click', () => turnPage(-1));
    els.next.addEventListener('click', () => turnPage(1));
    els.pageInput.addEventListener('focus', () => els.pageInput.select());
    els.pageInput.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
            event.preventDefault();
            event.stopPropagation();
            handlePageInput();
            els.pageInput.blur();
        } else if (event.key === 'Escape') {
            els.pageInput.value = String(state.page + 1);
            els.pageInput.blur();
        }
    });
    els.pageInput.addEventListener('blur', () => {
        if (document.activeElement !== els.pageInput) els.pageInput.value = String(state.page + 1);
    });
    els.pageInput.addEventListener('input', () => {
        const raw = els.pageInput.value.replace(/[^\d]/g, '');
        if (raw !== els.pageInput.value) els.pageInput.value = raw;
    });
    els.tocToggle.addEventListener('click', () => {
        if (state.sidebarOpen) closeSidebar();
        else openSidebar();
    });
    els.sideTabToc.addEventListener('click', () => setSideTab('toc'));
    els.sideTabTags.addEventListener('click', () => setSideTab('tags'));
    els.tagList.addEventListener('click', event => {
        const chip = event.target.closest('.cb-tag-chip');
        if (!chip || chip.disabled) return;
        void toggleHiddenTag(chip.dataset.cbTag);
    });
    els.tagClear.addEventListener('click', () => {
        if (isBusy() || !state.hiddenTags.size) return;
        void applyHiddenTagChange(new Set());
    });
    els.sideScrim.addEventListener('click', closeSidebar);
    els.toc.addEventListener('click', event => {
        const item = event.target.closest('.cb-toc-item');
        if (!item) return;
        const index = Number(item.dataset.cbTocIndex);
        goToFloor(index, { animate: true });
        closeSidebar();
    });
    els.flow.addEventListener('input', handleFlowInput);
    els.flow.addEventListener('paste', handleFlowPaste);
    els.flow.addEventListener('keydown', handleFlowKeydown);
    els.emptyAction.addEventListener('click', () => {
        if (state.emptyAction === 'switch-all') void switchScope('all');
    });
    let scrollFrame = 0;
    els.stage.addEventListener('scroll', () => {
        if (scrollFrame) return;
        scrollFrame = requestAnimationFrame(() => {
            scrollFrame = 0;
            if (state.open) syncScrollPosition();
        });
    }, { passive: true });
    document.addEventListener('keydown', onDocumentKeydown, true);

    const observer = new ResizeObserver(debounce(() => {
        if (!state.open || state.loading || !state.book?.floors.length) return;
        const wasSidebarOpen = state.sidebarOpen;
        if (!window.matchMedia('(max-width: 930px)').matches && wasSidebarOpen) closeSidebar();
        layoutNow({ animate: false });
    }, 90));
    observer.observe(els.stage);
    observer.observe(els.flow);
}

function mountExtensionMenu() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu) return false;
    if (document.getElementById('cb_wand_button')) return true;
    const item = document.createElement('div');
    item.id = 'cb_wand_button';
    item.className = 'list-group-item flex-container flexGap5 interactable';
    item.setAttribute('role', 'button');
    item.tabIndex = 0;
    item.title = '把当前聊天装订成可翻页、可导出的图文册';
    item.innerHTML = '<div class="fa-solid fa-book-open extensionsMenuExtensionButton" aria-hidden="true"></div><span>图文楼层册</span>';
    const activate = event => {
        if (event) {
            event.preventDefault();
        }
        void openChatbook();
    };
    item.addEventListener('click', activate);
    item.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') activate(event);
    });
    menu.appendChild(item);
    return true;
}

function scheduleMenuMount() {
    if (mountExtensionMenu()) return;
    let attempts = 0;
    const timer = setInterval(() => {
        attempts++;
        if (mountExtensionMenu() || attempts > 125) clearInterval(timer);
    }, 300);
}

function registerChatEvents() {
    const ctx = getSillyTavernContext();
    if (!ctx?.eventSource?.on) return;
    const types = ctx.eventTypes || {};
    const onChatChanged = () => {
        if (state.open) closeChatbook({ silent: true });
    };
    for (const name of ['CHAT_CHANGED', 'CHAT_LOADED']) {
        const event = types[name];
        if (event) {
            try { ctx.eventSource.on(event, onChatChanged); } catch { /* ignore */ }
        }
    }
}

function scheduleLayout() {
    clearTimeout(state.layoutTimer);
    state.layoutTimer = setTimeout(() => {
        if (!state.open || state.loading || !state.book?.floors.length) return;
        layoutNow({ animate: false });
    }, 120);
}

function init() {
    if (state.initialized) return;
    if (!document.getElementById('cb-overlay')) {
        document.body.insertAdjacentHTML('beforeend', OVERLAY_HTML);
        cacheElements();
        loadPreferences();
        applyTheme();
        els.includeHidden.checked = state.includeHidden;
        updateScopeUi();
        bindEvents();
        registerChatEvents();
        scheduleMenuMount();
        state.initialized = true;
    } else {
        cacheElements();
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
    init();
}

// A small, deliberately read-only debug/test surface for power users and automated checks.
window.illustratedChatbook = {
    open: openChatbook,
    close: closeChatbook,
    goToPage,
    next: () => turnPage(1),
    previous: () => turnPage(-1),
    getState: () => ({
        open: state.open,
        loading: state.loading,
        exporting: state.exporting,
        scope: state.scope,
        includeHidden: state.includeHidden,
        hiddenTags: [...state.hiddenTags],
        tagCounts: state.captured?.tags || {},
        rebuilding: state.rebuilding,
        theme: state.theme,
        editing: state.editing,
        edited: state.edited,
        page: state.page,
        pageCount: state.pageCount,
        floorStartPages: [...state.floorStartPages],
        floorOffsets: [...state.floorOffsets],
        scrollTop: els.stage?.scrollTop || 0,
        metrics: state.metrics ? { ...state.metrics } : null,
        floorIds: state.book?.floors?.map(floor => floor.id) || [],
        floorRoles: state.book?.floors?.map(floor => floor.role) || [],
        tocCount: els.toc?.querySelectorAll('.cb-toc-item').length || 0,
        book: state.book,
    }),
    capture: captureCurrentChat,
    pdfBytes: async () => {
        const result = await createPdfBytes(state.book, currentMeta());
        return { ...result };
    },
    epubBytes: () => buildEpubBytes(state.book, currentMeta()),
    html: () => buildStandaloneHtml(state.book, currentMeta()),
    plainText: () => bookToPlainText(state.book),
    rebuildBlocks: async hiddenTags => {
        if (!state.captured || state.loading || state.exporting) throw new Error('book is busy or empty');
        await rebuildCapturedBlocks(state.captured, { hiddenTags: new Set(hiddenTags || []) });
        state.hiddenTags = new Set(hiddenTags || []);
        await rebuildFromCaptured();
        renderTagPanel();
        updatePager();
        return window.illustratedChatbook.getState();
    },
    _state: state,
    _els: els,
};
