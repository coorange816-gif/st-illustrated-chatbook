export const OVERLAY_HTML = `
<dialog id="cb-overlay" class="cb-overlay" aria-label="图文楼层册">
  <div class="cb-shell" id="cb-shell" role="dialog" aria-modal="true" aria-labelledby="cb-title" aria-describedby="cb-subtitle" tabindex="-1">
    <header class="cb-top">
      <div class="cb-brand">
        <div class="cb-brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.6C10 4.95 7 4.5 4 5.05v13c3-.55 6-.1 8 1.55 2-1.65 5-2.1 8-1.55v-13c-3-.55-6-1.1-8 1.55Z"/><path d="M12 6.6v13"/><path d="M7.1 8.6c.95-.02 1.8.12 2.6.43M7.1 11.7c.95-.02 1.8.12 2.6.43M14.3 9.03c.8-.31 1.65-.45 2.6-.43M14.3 12.13c.8-.31 1.65-.45 2.6-.43"/></svg>
        </div>
        <div class="cb-brand-copy">
          <h1 id="cb-title">图文楼层册</h1>
          <p id="cb-subtitle">把这一场故事，装订成册</p>
        </div>
      </div>

      <div class="cb-scope" role="group" aria-label="导出范围">
        <div class="cb-scope-group">
          <button type="button" class="cb-scope-btn" id="cb-scope-chat" data-cb-scope="chat" aria-pressed="false" title="只收录角色回复（{{chat}}）"><code>{{chat}}</code><small>仅角色回复</small></button>
          <button type="button" class="cb-scope-btn" id="cb-scope-all" data-cb-scope="all" aria-pressed="false" title="收录用户与角色的全部对话（{{user}} + {{chat}}）"><code>{{user}} + {{chat}}</code><small>全部对话</small></button>
        </div>
      </div>

      <div class="cb-actions">
        <button type="button" class="cb-btn cb-btn-icon cb-toc-toggle" id="cb-toc-toggle" aria-label="打开楼层目录" title="楼层目录">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 7h14M5 12h14M5 17h9"/><circle cx="3.3" cy="7" r=".8" fill="currentColor" stroke="none"/><circle cx="3.3" cy="12" r=".8" fill="currentColor" stroke="none"/><circle cx="3.3" cy="17" r=".8" fill="currentColor" stroke="none"/></svg>
        </button>
        <button type="button" class="cb-btn cb-btn-ghost" id="cb-edit-btn" aria-pressed="false" title="打开后可直接点击正文修改；导出使用修改后的文字">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4.2L19.4 8.8a2.3 2.3 0 0 0 0-3.25l-.95-.95a2.3 2.3 0 0 0-3.25 0L4 15.8V20Z"/><path d="m13.7 6.1 4.2 4.2"/></svg>
          <span class="cb-btn-label">编辑文字</span>
        </button>
        <button type="button" class="cb-btn cb-btn-primary" id="cb-export-pdf" title="导出带楼层目录、可选中文字的图文 PDF">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5v11.2M7.7 10.5 12 14.8l4.3-4.3"/><path d="M4.5 17.3v2.2c0 .55.45 1 1 1h13c.55 0 1-.45 1-1v-2.2"/></svg>
          <span class="cb-btn-label">导出 PDF</span>
        </button>
        <button type="button" class="cb-btn cb-btn-icon cb-theme-toggle" id="cb-theme-toggle" aria-label="切换到夜间模式" aria-pressed="false" title="切换到夜间模式">
          <svg class="cb-theme-icon cb-theme-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.2 15.2A8.4 8.4 0 0 1 8.8 3.8a8.5 8.5 0 1 0 11.4 11.4Z"/></svg>
          <svg class="cb-theme-icon cb-theme-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4.1"/><path d="M12 2.6v2.1M12 19.3v2.1M2.6 12h2.1M19.3 12h2.1M5.35 5.35l1.5 1.5M17.15 17.15l1.5 1.5M18.65 5.35l-1.5 1.5M6.85 17.15l-1.5 1.5"/></svg>
        </button>
        <div class="cb-menu-wrap">
          <button type="button" class="cb-btn cb-btn-icon" id="cb-more-btn" aria-label="更多导出选项" aria-haspopup="menu" aria-expanded="false" title="更多导出选项">
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.45"/><circle cx="12" cy="12" r="1.45"/><circle cx="19" cy="12" r="1.45"/></svg>
          </button>
          <div class="cb-menu" id="cb-more-menu" role="menu" hidden>
            <button type="button" class="cb-menu-item" id="cb-export-epub" role="menuitem">导出 EPUB 电子书<small>可重排文字，含插图与按楼层编号的目录</small></button>
            <button type="button" class="cb-menu-item" id="cb-export-html" role="menuitem">导出 HTML 单页<small>一个自包含的离线 HTML 文件，含已选图文与隐藏标签结果</small></button>
            <div class="cb-menu-sep" role="separator"></div>
            <button type="button" class="cb-menu-item" id="cb-copy-text" role="menuitem">复制全部纯文字<small>按楼层编号整理，适合贴进别的编辑器</small></button>
            <button type="button" class="cb-menu-item" id="cb-restore" role="menuitem">还原文字修改<small>丢弃未导出的编辑，回到刚打开时的内容</small></button>
          </div>
        </div>
        <button type="button" class="cb-btn cb-btn-icon" id="cb-close" aria-label="关闭图文楼层册" title="关闭（Esc）">×</button>
      </div>
    </header>

    <div class="cb-body" id="cb-body">
      <aside class="cb-side" id="cb-side" aria-label="楼层目录与隐藏标签">
        <div class="cb-side-head">
          <div>
            <span class="cb-eyebrow" id="cb-side-eyebrow">CONTENTS</span>
            <h2 id="cb-side-title">楼层目录</h2>
          </div>
          <span class="cb-toc-count" id="cb-toc-count">— 楼</span>
        </div>
        <div class="cb-side-tabs" role="tablist" aria-label="侧栏面板">
          <button type="button" class="cb-side-tab is-active" id="cb-side-tab-toc" role="tab" aria-selected="true" aria-controls="cb-toc">目录</button>
          <button type="button" class="cb-side-tab" id="cb-side-tab-tags" role="tab" aria-selected="false" aria-controls="cb-tag-panel">隐藏标签 <span class="cb-tab-badge" id="cb-tag-badge" hidden>0</span></button>
        </div>
        <div class="cb-toc" id="cb-toc" aria-label="按楼层编号的目录"></div>
        <div class="cb-tag-panel" id="cb-tag-panel" role="tabpanel" aria-labelledby="cb-side-tab-tags" hidden>
          <div class="cb-tag-toolbar">
            <span id="cb-tag-summary">点选要隐藏的标签</span>
            <button type="button" class="cb-tag-clear" id="cb-tag-clear" hidden>清空选择</button>
          </div>
          <div class="cb-tag-list" id="cb-tag-list"></div>
          <p class="cb-tag-hint">标签由当前聊天原文自动识别。点一下隐藏它包裹的内容，再点一次恢复；书页和导出都会立即采用这个选择。若标签包住了正文或图片（如 &lt;game&gt;），会一起隐藏。智绘姬图片位置由原图片提示块单独识别，不会当作普通文字显示。</p>
        </div>
        <div class="cb-side-foot">
          <label class="cb-check" for="cb-include-hidden"><input type="checkbox" id="cb-include-hidden"><span>包含隐藏楼层</span></label>
          <p class="cb-side-hint">保留原始楼层号，编号与酒馆里一致；头像、缩略图和消息按钮不会进入书页。</p>
        </div>
      </aside>
      <div class="cb-side-scrim" id="cb-side-scrim" hidden></div>

      <main class="cb-main">
        <div class="cb-stage" id="cb-stage">
          <div class="cb-paper" id="cb-paper" tabindex="-1" aria-label="图文书页">
            <div class="cb-flow" id="cb-flow" aria-live="off"></div>
          </div>

          <div class="cb-empty" id="cb-empty" hidden>
            <div class="cb-empty-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.6C10 4.95 7 4.5 4 5.05v13c3-.55 6-.1 8 1.55 2-1.65 5-2.1 8-1.55v-13c-3-.55-6-1.1-8 1.55Z"/><path d="M12 6.6v13"/></svg>
            </div>
            <h3 id="cb-empty-title">这一册还没有内容</h3>
            <p id="cb-empty-text"></p>
            <button type="button" class="cb-btn cb-btn-primary" id="cb-empty-action" hidden></button>
          </div>

          <div class="cb-loading" id="cb-loading" hidden>
            <div class="cb-spinner" aria-hidden="true"></div>
            <div class="cb-loading-title" id="cb-loading-title">正在整理这一册…</div>
            <div class="cb-loading-text" id="cb-loading-text">读取已应用正则的楼层与段内插图。</div>
          </div>
        </div>

        <footer class="cb-foot">
          <div class="cb-foot-left"><span class="cb-dot" aria-hidden="true"></span><span id="cb-foot-note">正在准备…</span></div>
          <div class="cb-pager" role="group" aria-label="翻页">
            <button type="button" class="cb-pager-btn" id="cb-prev" aria-label="上一页" title="上一页（←）" disabled><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m14.5 6.5-5.5 5.5 5.5 5.5"/></svg></button>
            <div class="cb-pageind">
              <input type="text" inputmode="numeric" pattern="[0-9]*" class="cb-page-input" id="cb-page-input" aria-label="当前页码" value="1" autocomplete="off" spellcheck="false">
              <span aria-hidden="true">/</span>
              <span class="cb-page-total" id="cb-page-total">1</span>
            </div>
            <button type="button" class="cb-pager-btn" id="cb-next" aria-label="下一页" title="下一页（→）" disabled><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 6.5 5.5 5.5-5.5 5.5"/></svg></button>
          </div>
          <div class="cb-foot-right" id="cb-foot-right">上下滚动 · 目录可跳转</div>
        </footer>
      </main>
    </div>

    <div class="cb-toast" id="cb-toast" role="status" aria-live="polite"></div>
  </div>
</dialog>
`;
