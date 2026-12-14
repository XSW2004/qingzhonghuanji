(function () {
  'use strict';

  const Core = window.PriorityCore;
  const STORAGE_KEY = 'qingzhonghuanji:v1';
  const SYSTEM_LOCATIONS = Object.freeze(['任意', '书桌', '电话', '外出', '公司', '手机']);
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const FACTOR_META = [
    { key: 'deadline', label: '截止压力', short: '截止', hint: '离截止越近', color: '#d8f36b' },
    { key: 'importance', label: '重要程度', short: '重要', hint: '这件事的价值', color: '#8fd6c2' },
    { key: 'energyFit', label: '精力匹配', short: '精力', hint: '难度对精力', color: '#f0b45c' },
    { key: 'durationFit', label: '时间贴合', short: '时长', hint: '是否能从容完成', color: '#8ccfe3' },
    { key: 'locationFit', label: '场所匹配', short: '场所', hint: '现在是否方便', color: '#ee917e' },
    { key: 'neglect', label: '搁置程度', short: '搁置', hint: '已经拖了多久', color: '#b8a8df' },
    { key: 'urgent', label: '临时加急', short: '加急', hint: '主动插队', color: '#ff725e' },
  ];

  const MODE_META = {
    strict: { name: '严格过滤', copy: '只推荐时间和场所都合适的任务，其余仍留在清单里，标注「此刻不合适」。' },
    hybrid: { name: '混合规则', copy: '优先推荐时间够用的任务，场所不符的降权；所有待办都看得到。' },
    soft: { name: '软性排序', copy: '所有任务都参与排序，时间和场所冲突只降权，不会隐藏。' },
  };

  const ICONS = {
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>',
    edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 8.5l3 3"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13M10 11v5M14 11v5"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9l5 5 5-5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5l10 6.5-10 6.5z"/></svg>',
  };

  const FILTERS = {
    all: { label: '全部', test: () => true },
    today: { label: '今天截止', test: (task) => hoursUntil(task.deadline) > 0 && hoursUntil(task.deadline) <= 24 },
    overdue: { label: '已逾期', test: (task) => Boolean(task.deadline) && new Date(task.deadline).getTime() < Date.now() },
    urgent: { label: '加急', test: (task) => Boolean(task.urgent) },
    nodeadline: { label: '无截止', test: (task) => !task.deadline },
  };

  const els = {
    recommendation: $('#recommendation'),
    taskList: $('#task-list'),
    completedList: $('#completed-list'),
    completedDrawer: $('#completed-drawer'),
    drawerBackdrop: $('#drawer-backdrop'),
    weightList: $('#weight-list'),
    taskDialog: $('#task-dialog'),
    taskForm: $('#task-form'),
    confirmDialog: $('#confirm-dialog'),
    modeHelpDialog: $('#mode-help-dialog'),
    dataDialog: $('#data-dialog'),
    dataSummary: $('#data-summary'),
    dataHint: $('#data-hint'),
    importFile: $('#import-file'),
    toastRegion: $('#toast-region'),
    searchInput: $('#task-search'),
    clearSearch: $('#clear-search'),
    filterChips: $('#filter-chips'),
    timerBar: $('#timer-bar'),
    timerTitle: $('#timer-title'),
    timerClock: $('#timer-clock'),
    timerProgress: $('#timer-progress'),
    timerToggle: $('#timer-toggle'),
    timerEyebrow: $('#timer-eyebrow'),
  };

  let storageAvailable = true;
  let skippedTaskIds = new Set();
  let confirmHandler = null;
  let expandedTaskId = null;
  let searchQuery = '';
  let activeFilter = 'all';
  let timer = null;

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return `task-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function seedState() {
    const now = Date.now();
    const ago = (days) => new Date(now - days * 86400000).toISOString();
    const ahead = (hours) => new Date(now + hours * 3600000).toISOString();
    return {
      version: 1,
      tasks: [
        {
          id: makeId(), title: '整理项目周报', deadline: ahead(6), duration: 35,
          importance: 5, difficulty: 3, location: '书桌', energy: 3, urgent: true,
          notes: '先汇总本周进展，再补上下周计划。', createdAt: ago(2), updatedAt: ago(2), completedAt: null,
        },
        {
          id: makeId(), title: '回复客户邮件', deadline: ahead(22), duration: 20,
          importance: 4, difficulty: 2, location: '书桌', energy: 2, urgent: false,
          notes: '确认交付时间和修改范围。', createdAt: ago(1), updatedAt: ago(1), completedAt: null,
        },
        {
          id: makeId(), title: '预约体检', deadline: ahead(72), duration: 10,
          importance: 3, difficulty: 1, location: '电话', energy: 1, urgent: false,
          notes: '', createdAt: ago(4), updatedAt: ago(4), completedAt: null,
        },
        {
          id: makeId(), title: '整理报销单', deadline: '', duration: 25,
          importance: 2, difficulty: 2, location: '书桌', energy: 2, urgent: false,
          notes: '把发票按日期排好。', createdAt: ago(6), updatedAt: ago(6), completedAt: null,
        },
        {
          id: makeId(), title: '读 20 页《设计心理学》', deadline: '', duration: 30,
          importance: 3, difficulty: 2, location: '任意', energy: 4, urgent: false,
          notes: '', createdAt: ago(9), updatedAt: ago(9), completedAt: null,
        },
        {
          id: makeId(), title: '寄出合同', deadline: '', duration: 15,
          importance: 4, difficulty: 1, location: '外出', energy: 2, urgent: false,
          notes: '', createdAt: ago(3), updatedAt: ago(3), completedAt: ago(1),
        },
      ],
      locations: [...SYSTEM_LOCATIONS],
      context: { availableMinutes: 45, location: '书桌', energy: 3, mode: 'hybrid' },
      weights: { ...Core.DEFAULT_WEIGHTS },
      preset: 'balanced',
    };
  }

  function loadState() {
    const fallback = seedState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.tasks)) return fallback;
      const migratedLocations = Array.isArray(parsed.locations)
        ? parsed.locations
        : [
            ...fallback.locations,
            parsed.context?.location,
            ...parsed.tasks.map((task) => task.location),
          ];
      return {
        ...fallback,
        ...parsed,
        locations: normalizeLocationList(migratedLocations),
        context: { ...fallback.context, ...(parsed.context || {}) },
        weights: { ...fallback.weights, ...(parsed.weights || {}) },
      };
    } catch (error) {
      storageAvailable = false;
      return fallback;
    }
  }

  function normalizeLocationList(locations) {
    const seen = new Set();
    const result = ['任意'];
    seen.add('任意');
    (Array.isArray(locations) ? locations : []).forEach((raw) => {
      const value = String(raw || '').trim();
      const key = value.toLocaleLowerCase('zh-CN');
      if (!value || seen.has(key)) return;
      seen.add(key);
      result.push(value);
    });
    return result;
  }

  const state = loadState();

  function saveState() {
    if (!storageAvailable) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      storageAvailable = false;
      toast('浏览器阻止了本地存储，本次修改可能不会保留');
    }
  }

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function pad2(number) {
    return String(number).padStart(2, '0');
  }

  function formatMinutes(minutes) {
    const value = Math.max(1, Math.round(Number(minutes) || 0));
    if (value < 60) return `${value} 分钟`;
    const hours = Math.floor(value / 60);
    const rest = value % 60;
    return rest ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
  }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  }

  function formatDeadline(iso, withRelative = true) {
    if (!iso) return '没有截止时间';
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return '截止时间无效';
    const diffDays = Math.round((startOfDay(date) - startOfDay(new Date())) / 86400000);
    const time = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
    let day = `${date.getMonth() + 1} 月 ${date.getDate()} 日`;
    if (diffDays === 0) day = '今天';
    if (diffDays === 1) day = '明天';
    if (diffDays === -1) day = '昨天';
    if (!withRelative) return `${day} ${time}`;
    return `${day} ${time} 截止`;
  }

  function relativeDeadline(iso) {
    if (!iso) return '无截止';
    const hours = (new Date(iso).getTime() - Date.now()) / 3600000;
    if (hours < 0) {
      const overdue = Math.max(1, Math.round(Math.abs(hours)));
      return overdue < 24 ? `已逾期 ${overdue} 小时` : `已逾期 ${Math.ceil(overdue / 24)} 天`;
    }
    if (hours <= 24) return '今天截止';
    if (hours <= 72) return '3 天内截止';
    if (hours <= 168) return '本周截止';
    return formatDeadline(iso, false);
  }

  function toDatetimeLocal(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return '';
    const pad = (number) => String(number).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function formatCompletedAt(iso) {
    if (!iso) return '已完成';
    const date = new Date(iso);
    return `完成于 ${date.getMonth() + 1} 月 ${date.getDate()} 日 ${date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
  }

  function daysNeglected(task) {
    const created = new Date(task.createdAt || Date.now()).getTime();
    return Math.max(0, Math.floor((Date.now() - created) / 86400000));
  }

  function hoursUntil(iso) {
    if (!iso) return Infinity;
    const stamp = new Date(iso).getTime();
    if (!Number.isFinite(stamp)) return Infinity;
    return (stamp - Date.now()) / 3600000;
  }

  function isFiltering() {
    return activeFilter !== 'all' || Boolean(searchQuery);
  }

  function matchesSearch(task) {
    if (!searchQuery) return true;
    const haystack = `${task.title || ''} ${task.notes || ''} ${task.location || ''}`.toLocaleLowerCase('zh-CN');
    return haystack.includes(searchQuery);
  }

  function matchesFilter(task) {
    const filter = FILTERS[activeFilter] || FILTERS.all;
    return filter.test(task) && matchesSearch(task);
  }

  function visibleTasks() {
    return activeTasks().filter(matchesFilter);
  }

  function describeFilter() {
    const bits = [];
    if (activeFilter !== 'all') bits.push(`筛选「${FILTERS[activeFilter].label}」`);
    if (searchQuery) bits.push(`搜索「${searchQuery}」`);
    return bits.join(' · ');
  }

  function activeTasks() {
    return state.tasks.filter((task) => !task.completedAt);
  }

  function completedTasks() {
    return state.tasks.filter((task) => task.completedAt).sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt));
  }

  function findTask(id) {
    return state.tasks.find((task) => task.id === id);
  }

  function modeMeta() {
    return MODE_META[state.context.mode] || MODE_META.hybrid;
  }

  function toast(message, options = {}) {
    const node = document.createElement('div');
    node.className = 'toast';
    const text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = message;
    node.appendChild(text);
    if (options.actionLabel && typeof options.onAction === 'function') {
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'toast-action';
      action.textContent = options.actionLabel;
      action.addEventListener('click', () => {
        node.remove();
        options.onAction();
      });
      node.appendChild(action);
    }
    els.toastRegion.appendChild(node);
    while (els.toastRegion.children.length > 3) els.toastRegion.firstElementChild.remove();
    window.setTimeout(() => node.remove(), options.actionLabel ? 6500 : 3200);
    return node;
  }

  function buildReasons(result) {
    const task = result.task;
    const reasons = [];
    const hours = task.deadline ? (new Date(task.deadline).getTime() - Date.now()) / 3600000 : Infinity;
    if (hours < 0) reasons.push('已经逾期，优先处理');
    else if (hours <= 24) reasons.push('今天截止');
    else if (hours <= 72) reasons.push('3 天内截止');
    if (task.importance >= 5) reasons.push('重要程度最高');
    if (task.urgent) reasons.push('已标记加急');
    if (result.locationMatch && task.location !== '任意') reasons.push('适合当前场所');
    if (result.timeFits) reasons.push('能在可用时间内完成');
    if (daysNeglected(task) >= 7) reasons.push(`已经搁置 ${daysNeglected(task)} 天`);
    return reasons.slice(0, 4);
  }

  function contributionSentence(result) {
    const top = FACTOR_META
      .map((factor) => ({ ...factor, value: result.contributions[factor.key] || 0 }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 2);
    if (!top.length) return '综合当前条件给出的排序。';
    return `主要因为「${top[0].label}」和「${top[1].label}」在当前条件里贡献最大。`;
  }

  function renderNavigation() {
    const active = activeTasks().length;
    const completed = completedTasks().length;
    $('#active-count').textContent = active;
    $('#completed-count-top').textContent = completed;
    $('#completed-count-sidebar').textContent = completed;
    $('#sidebar-mode-name').textContent = modeMeta().name;
    $('#sidebar-mode-copy').textContent = modeMeta().copy;
    $('#today-line').textContent = active ? `${active} 件待办，先处理最合适的一件。` : '清单暂时空了，安心休息。';
    $('#topbar-summary').textContent = `${new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })} · ${active} 件待办 · 现在有 ${formatMinutes(state.context.availableMinutes)}`;
    $$('.mini-preset').forEach((button) => {
      button.style.color = button.dataset.preset === state.preset ? 'var(--green)' : '';
      button.style.borderColor = button.dataset.preset === state.preset ? 'var(--green)' : '';
    });
  }

  function rememberLocation(value) {
    const candidate = String(value || '').trim();
    if (!candidate) return false;
    const key = candidate.toLocaleLowerCase('zh-CN');
    if (state.locations.some((location) => location.toLocaleLowerCase('zh-CN') === key)) return false;
    state.locations.push(candidate);
    return true;
  }

  function removeLocation(value) {
    const key = String(value || '').trim().toLocaleLowerCase('zh-CN');
    if (!key || key === '任意') return false;
    const next = state.locations.filter((location) => location.toLocaleLowerCase('zh-CN') !== key);
    if (next.length === state.locations.length) return false;
    state.locations = next;
    return true;
  }

  function renderLocationManager() {
    const list = $('#location-manager-list');
    if (!list) return;
    list.innerHTML = state.locations.map((location) => {
      const isSystem = location === '任意';
      return `<div class="location-manager-item">
        <span>${escapeHTML(location)}${isSystem ? '<small class="system-label">固定选项</small>' : ''}</span>
        ${isSystem ? '' : `<button class="location-delete-button" type="button" data-location-delete="${escapeHTML(location)}" aria-label="删除场所 ${escapeHTML(location)}">删除</button>`}
      </div>`;
    }).join('');
  }

  function renderLocationOptions() {
    $('#location-options').innerHTML = state.locations
      .map((location) => `<option value="${escapeHTML(location)}"></option>`)
      .join('');
    $('#location-quick-list').innerHTML = state.locations.map((location) => `
      <button class="location-quick-item ${location.toLocaleLowerCase('zh-CN') === String(state.context.location).toLocaleLowerCase('zh-CN') ? 'is-active' : ''}" type="button" data-location-choice="${escapeHTML(location)}">${escapeHTML(location)}</button>
    `).join('');
    renderLocationManager();
  }

  function openLocationDialog() {
    renderLocationManager();
    const dialog = $('#location-dialog');
    if (!dialog.open) dialog.showModal();
    window.setTimeout(() => $('#new-location').focus(), 30);
  }

  function renderEnergy() {
    const labels = { 1: '低', 2: '偏低', 3: '中等', 4: '较高', 5: '充沛' };
    $('#energy-label').textContent = `${state.context.energy} · ${labels[state.context.energy]}`;
    $$('#energy-scale [data-energy]').forEach((button) => {
      button.setAttribute('aria-checked', String(Number(button.dataset.energy) === Number(state.context.energy)));
    });
  }

  function renderDurationInputs() {
    $('#available-hours').value = Math.floor(state.context.availableMinutes / 60);
    $('#available-minutes').value = state.context.availableMinutes % 60;
  }

  function renderDurationStatus() {
    $('#context-stamp').textContent = formatMinutes(state.context.availableMinutes);
    $$('.quick-durations [data-minutes]').forEach((button) => {
      button.classList.toggle('is-active', Number(button.dataset.minutes) === Number(state.context.availableMinutes));
    });
  }

  function renderContext() {
    renderDurationInputs();
    renderDurationStatus();
    $('#current-location').value = state.context.location;
    renderEnergy();
    renderLocationOptions();
  }

  function renderModes() {
    $$('#mode-stack [data-mode]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.mode === state.context.mode);
    });
  }

  function factorBand(result) {
    return FACTOR_META.map((factor) => {
      const width = Math.max(1, (result.contributions[factor.key] || 0) * 100);
      return `<span style="width:${width}%;--segment-color:${factor.color}" title="${factor.label}"></span>`;
    }).join('');
  }

  function renderTimePlan(plan) {
    if (!plan || !plan.items.length) return '';
    const remainingCopy = plan.remainingMinutes > 0
      ? '安排后还会剩下 ' + formatMinutes(plan.remainingMinutes) + '。'
      : '刚好用完这 ' + formatMinutes(plan.availableMinutes) + '。';
    const itemsHtml = plan.items.map(function (item) {
      const conflict = item.warnings.length ? ' · 有条件冲突' : '';
      const conflictClass = item.warnings.length ? ' has-conflict' : '';
      return '<li class="rec-plan-item ' + (item.order === 1 ? 'is-first' : '') + '" data-task-id="' + escapeHTML(item.task.id) + '">' +
        '<span class="plan-order">' + item.order + '</span>' +
        '<div class="plan-task"><b>' + escapeHTML(item.task.title) + '</b><small class="' + conflictClass + '">' + formatMinutes(item.task.duration) + conflict + '</small></div>' +
        '<span class="plan-score">' + item.score + '</span>' +
        '<button class="plan-edit" type="button" data-action="edit" aria-label="编辑 ' + escapeHTML(item.task.title) + '">' + ICONS.edit + '</button>' +
        '<button class="plan-complete" type="button" data-action="complete" aria-label="完成 ' + escapeHTML(item.task.title) + '">' + ICONS.check + '</button>' +
        '</li>';
    }).join('');
    return '<section class="rec-plan" aria-label="推荐完成顺序">' +
      '<div class="rec-plan-heading"><span>这段时间的完成顺序</span><b>' + plan.items.length + ' 件 · 共 ' + formatMinutes(plan.totalDuration) + '</b></div>' +
      '<ol class="rec-plan-list">' + itemsHtml + '</ol>' +
      '<p class="rec-plan-note">' + remainingCopy + '完成一件后，推荐顺序会重新计算。</p>' +
      '</section>';
  }

  function renderRecommendation(result, ranked, suppressedCount, plan) {
    if (!result) {
      const hasActive = activeTasks().length > 0;
      const heading = hasActive ? '这会儿没有合适的任务' : '清单已经空了';
      const copy = hasActive
        ? `当前有 ${formatMinutes(state.context.availableMinutes)}，场所是「${escapeHTML(state.context.location)}」。清单里的 ${activeTasks().length} 件待办都还在这里，可以改条件或补一件现在能做的事。`
        : '待办已经处理完。去做点不需要被清单管理的事吧。';
      els.recommendation.innerHTML = `
        <div class="recommendation-empty">
          <div>
            <div class="empty-orbit" aria-hidden="true">${hasActive ? '择' : '空'}</div>
            <h2>${heading}</h2>
            <p>${copy}</p>
            <div class="empty-actions">
              ${hasActive ? '<button class="button button-secondary" type="button" data-action="soft-mode">改用软性排序</button>' : ''}
              <button class="button button-primary" type="button" data-action="new-task">＋ 新建任务</button>
            </div>
          </div>
        </div>`;
      return;
    }

    const task = result.task;
    const reasons = buildReasons(result);
    const score = result.score;
    const blocked = Boolean(result.blocked);
    const overdue = task.deadline && new Date(task.deadline).getTime() < Date.now();
    const summary = blocked
      ? '此刻条件对不上，所以它排在后面，但不会从清单里消失；时间或场所一变，它会自己升上来。'
      : plan.items.length > 1
      ? `这 ${formatMinutes(plan.availableMinutes)} 足够完成 ${plan.items.length} 件。建议从第一件开始，按顺序推进。`
      : score >= 80
        ? '当前的时间、场所和优先级都很配合。现在开始，阻力最小。'
        : score >= 60
          ? '它是在当前条件下比较稳妥的选择。先推进一件，比继续挑选更有用。'
          : '当前条件下它仍是最值得先碰的一件。先做一个小开头，再决定是否继续。';

    els.recommendation.innerHTML = `
      <article class="recommendation-card" data-task-id="${escapeHTML(task.id)}">
        <div class="rec-layout">
          <div>
            <div class="rec-topline"><span class="rec-kicker${blocked ? ' is-blocked' : ''}">${blocked ? '此刻不合适，但仍是待办' : '现在最值得做'}</span><span class="rec-now">${escapeHTML(modeMeta().name)}</span></div>
            <h2 class="rec-title" data-testid="recommendation-title">${escapeHTML(task.title)}</h2>
            <div class="rec-meta">
              ${repeatBadge(task, 'rec-repeat')}
              <span>◷ ${formatMinutes(task.duration)}</span>
              <span class="${overdue ? 'is-alert' : ''}">${escapeHTML(relativeDeadline(task.deadline))}</span>
              <span>⌖ ${escapeHTML(task.location || '任意')}</span>
              <span>重要 ${task.importance}/5 · 难度 ${task.difficulty}/5</span>
            </div>
            <p class="rec-copy">${summary}</p>
            <div class="rec-reasons">${reasons.map((reason) => `<span class="reason-chip"><b>✓</b> ${escapeHTML(reason)}</span>`).join('')}</div>
            ${result.warnings.length ? `<div class="rec-warnings">${result.warnings.map((warning) => `<span class="rec-warning">△ ${escapeHTML(warning)}</span>`).join('')}</div>` : ''}
            <div class="rec-actions">
              <button class="button rec-start" type="button" data-action="start">▶ 开始做</button>
              <button class="button rec-complete" type="button" data-action="complete">${task.repeatEvery ? '完成这一次' : '完成这件事'}</button>
              <button class="button rec-swap" type="button" data-action="swap">换一件</button>
              <button class="button rec-edit" type="button" data-action="edit">编辑</button>
            </div>
          </div>
          <div class="score-column">
            <div class="score-ring" style="--score:${score}"><strong>${score}</strong><small>推荐分</small></div>
            <small>此刻适配度</small>
          </div>
        </div>
        ${renderTimePlan(plan)}
        <div class="rec-factor-band" aria-hidden="true">${factorBand(result)}</div>
        <div class="rec-factor-legend">
          <span>${contributionSentence(result)}</span>
          <button type="button" data-action="details" aria-expanded="false">看评分依据</button>
        </div>
        <div class="factor-breakdown">
          ${FACTOR_META.map((factor) => {
            const points = (result.contributions[factor.key] || 0) * 100;
            return `<div class="factor-cell"><div class="factor-cell-head"><span>${factor.short}</span><b>${points.toFixed(1)}</b></div><div class="factor-track"><i style="width:${Math.min(100, points * 3)}%;--segment-color:${factor.color}"></i></div></div>`;
          }).join('')}
        </div>
      </article>`;
  }

  function taskMeta(result) {
    const task = result.task;
    const bits = [
      `<span>${formatMinutes(task.duration)}</span>`,
      `<span>${escapeHTML(relativeDeadline(task.deadline))}</span>`,
      `<span>${escapeHTML(task.location || '任意')}</span>`,
      `<span>难度 <b>${task.difficulty}</b>/5</span>`,
      result.blocked ? '<span class="tag tag-blocked" title="现在不满足时间或场所条件，仍然留在清单里">此刻不合适</span>' : '',
    ];
    return bits.join('');
  }

  function repeatBadge(task, className = 'tag repeat') {
    const label = repeatLabel(task.repeatEvery);
    if (!label) return '';
    return `<span class="${className}" title="重复任务：${label}一次，完成后自动顺延">↻ ${label}</span>`;
  }

  function renderTaskCard(result) {
    const task = result.task;
    const expanded = expandedTaskId === task.id;
    const tags = [
      repeatBadge(task),
      task.urgent ? '<span class="tag urgent">加急</span>' : '',
      task.importance >= 5 ? '<span class="tag">重要</span>' : '',
    ].join('');
    const warnings = result.warnings.length
      ? `<div class="task-warnings">${result.warnings.map((warning) => `<span class="task-warning">${escapeHTML(warning)}</span>`).join('')}</div>`
      : '';
    const factorDetails = FACTOR_META
      .map((factor) => ({ ...factor, points: (result.contributions[factor.key] || 0) * 100 }))
      .sort((a, b) => b.points - a.points)
      .slice(0, 3)
      .map((factor) => `${factor.short} ${factor.points.toFixed(1)}`)
      .join(' · ');

    return `
      <article class="task-card ${expanded ? 'is-expanded' : ''}" data-task-id="${escapeHTML(task.id)}">
        <button class="task-check" type="button" data-action="complete" aria-label="完成 ${escapeHTML(task.title)}">${ICONS.check}</button>
        <div class="task-main">
          <div class="task-title-row"><h3 class="task-title">${escapeHTML(task.title)}</h3>${tags}</div>
          <div class="task-meta">${taskMeta(result)}</div>
          ${warnings}
        </div>
        <div class="task-side">
          <div class="task-score"><strong>${result.score}</strong><small>推荐分</small></div>
          <div class="task-actions">
            <button class="icon-button" type="button" data-action="start" aria-label="开始做 ${escapeHTML(task.title)}">${ICONS.play}</button>
            <button class="icon-button task-details-toggle" type="button" data-action="details" aria-label="查看评分依据" aria-expanded="${expanded}">${ICONS.chevron}</button>
            <button class="icon-button" type="button" data-action="edit" aria-label="编辑 ${escapeHTML(task.title)}">${ICONS.edit}</button>
            <button class="icon-button danger" type="button" data-action="delete" aria-label="删除 ${escapeHTML(task.title)}">${ICONS.trash}</button>
          </div>
        </div>
        <div class="task-details">
          <div class="task-details-grid">
            <div class="detail-item"><span>重要程度</span><b>${task.importance} / 5</b></div>
            <div class="detail-item"><span>任务难度</span><b>${task.difficulty} / 5</b></div>
            <div class="detail-item"><span>所需精力</span><b>${task.energy} / 5</b></div>
            <div class="detail-item"><span>所需场所</span><b>${escapeHTML(task.location || '任意')}</b></div>
          </div>
          <p class="detail-reason">${escapeHTML(contributionSentence(result))} 当前得分构成：${escapeHTML(factorDetails)}。${repeatLabel(task.repeatEvery) ? `重复：${escapeHTML(repeatLabel(task.repeatEvery))}一次${task.doneCount ? `，已完成 ${task.doneCount} 次` : ''}。` : ''}${task.notes ? `备注：${escapeHTML(task.notes)}` : ''}</p>
        </div>
      </article>`;
  }

  function renderTaskList(ranked, recommendation, plan) {
    const reservedIds = new Set((plan?.items || []).map((item) => item.task.id));
    if (recommendation) reservedIds.add(recommendation.task.id);
    const queue = ranked.filter((result) => !reservedIds.has(result.task.id));
    if (!queue.length) {
      const message = plan?.items.length > 1
        ? '这段时间已经排满，先按上面的顺序完成。'
        : ranked.length <= 1
          ? '现在没有更多候补任务。'
          : '切换一下权重或场景，会重新排列候补。';
      els.taskList.innerHTML = `<div class="list-empty">${message}</div>`;
      return;
    }
    els.taskList.innerHTML = queue.map(renderTaskCard).join('');
  }

  function renderCompleted() {
    const completed = completedTasks();
    if (!completed.length) {
      els.completedList.innerHTML = '<div class="drawer-empty">还没有完成记录。<br>完成的任务会安静地收在这里。</div>';
      return;
    }
    els.completedList.innerHTML = completed.map((task) => `
      <article class="completed-card" data-task-id="${escapeHTML(task.id)}">
        <div class="completed-card-head">
          <div><h3>${escapeHTML(task.title)}</h3><p>${escapeHTML(formatCompletedAt(task.completedAt))} · ${formatMinutes(task.duration)}</p></div>
        </div>
        <div class="completed-card-actions">
          <button type="button" data-action="restore">恢复</button>
          <button type="button" data-action="edit">编辑</button>
          <button type="button" class="danger" data-action="delete">永久删除</button>
        </div>
      </article>`).join('');
  }

  function renderFilterEmpty() {
    els.recommendation.innerHTML = `
      <div class="recommendation-empty">
        <div>
          <div class="empty-orbit" aria-hidden="true">滤</div>
          <h2>没有符合筛选的任务</h2>
          <p>当前条件：${escapeHTML(describeFilter())}。清单里还有 ${activeTasks().length} 件待办，换个条件就能看到。</p>
          <div class="empty-actions">
            <button class="button button-secondary" type="button" data-action="clear-filter">清除筛选</button>
            <button class="button button-primary" type="button" data-action="new-task">＋ 新建任务</button>
          </div>
        </div>
      </div>`;
    els.taskList.innerHTML = '';
    $('#queue-summary').textContent = '筛选后没有任务';
  }

  function renderPriorities() {
    const now = Date.now();
    const pool = visibleTasks();
    if (!pool.length && isFiltering()) {
      renderFilterEmpty();
      return;
    }
    const ranked = Core.rankTasks(pool, state.context, state.weights, now);
    const candidates = ranked.filter((result) => !skippedTaskIds.has(result.task.id));
    const plan = Core.buildTaskPlan(pool, state.context, state.weights, now, {
      excludedIds: Array.from(skippedTaskIds),
      limit: 4,
    });
    const recommendation = plan.items[0] || candidates[0] || null;
    const blockedCount = ranked.filter((result) => result.blocked).length;
    renderRecommendation(recommendation, ranked, blockedCount, plan);
    renderTaskList(ranked, recommendation, plan);

    const reservedIds = new Set(plan.items.map((item) => item.task.id));
    if (recommendation) reservedIds.add(recommendation.task.id);
    const queue = ranked.filter((result) => !reservedIds.has(result.task.id));
    const queueBlocked = queue.filter((result) => result.blocked).length;
    const prefix = isFiltering() ? '筛选后 · ' : '';
    if (!recommendation && ranked.length) $('#queue-summary').textContent = '已经略过当前所有候选';
    else if (queue.length) $('#queue-summary').textContent = `${prefix}还有 ${queue.length} 件待办${queueBlocked ? ` · ${queueBlocked} 件此刻不合适` : ''}`;
    else if (isFiltering()) $('#queue-summary').textContent = `筛选后共 ${pool.length} 件 · 已排满`;
    else if (plan.items.length > 1) $('#queue-summary').textContent = `这段时间排满 · 全部 ${pool.length} 件都在上面`;
    else $('#queue-summary').textContent = '暂时没有更多候补';
  }

  function renderAll() {
    renderNavigation();
    renderContext();
    renderModes();
    renderCompleted();
    renderPriorities();
  }

  const weightInputs = new Map();
  function initWeightControls() {
    els.weightList.innerHTML = FACTOR_META.map((factor) => `
      <label class="weight-row">
        <span class="weight-row-label"><b>${factor.label}</b><small>${factor.hint}</small></span>
        <output for="weight-${factor.key}">0</output>
        <input id="weight-${factor.key}" type="range" min="0" max="50" step="1" value="${state.weights[factor.key]}" data-weight="${factor.key}" aria-label="${factor.label}权重">
      </label>`).join('');
    $$('[data-weight]', els.weightList).forEach((input) => {
      weightInputs.set(input.dataset.weight, input);
      input.addEventListener('input', () => {
        state.weights[input.dataset.weight] = Number(input.value);
        state.preset = 'custom';
        skippedTaskIds.clear();
        syncWeightUI();
        renderPriorities();
      });
    });
    syncWeightUI();
  }

  function syncWeightUI() {
    FACTOR_META.forEach((factor) => {
      const input = weightInputs.get(factor.key);
      if (!input) return;
      input.value = state.weights[factor.key];
      const output = input.closest('.weight-row').querySelector('output');
      output.textContent = state.weights[factor.key];
    });
    $$('[data-preset]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.preset === state.preset);
      if (button.classList.contains('mini-preset')) {
        button.style.color = button.dataset.preset === state.preset ? 'var(--green)' : '';
        button.style.borderColor = button.dataset.preset === state.preset ? 'var(--green)' : '';
      }
    });
  }

  function syncTaskRanges() {
    $('#task-importance-output').textContent = `${$('#task-importance').value} / 5`;
    $('#task-difficulty-output').textContent = `${$('#task-difficulty').value} / 5`;
    $('#task-energy-output').textContent = `${$('#task-energy').value} / 5`;
  }

  function readTaskDuration() {
    const hours = Number($('#task-hours').value) || 0;
    const minutes = Number($('#task-minutes').value) || 0;
    return Math.round(hours * 60 + minutes);
  }

  function writeTaskDuration(total) {
    const value = Math.max(0, Math.round(Number(total) || 0));
    $('#task-hours').value = Math.floor(value / 60);
    $('#task-minutes').value = value % 60;
    syncTaskDurationChips();
  }

  function syncTaskDurationChips() {
    const value = readTaskDuration();
    $$('#task-duration-chips [data-duration]').forEach((button) => {
      button.classList.toggle('is-active', Number(button.dataset.duration) === value);
    });
    const hint = $('#task-duration-output');
    if (hint) hint.textContent = value > 0 ? formatMinutes(value) : '还空着';
  }

  function repeatLabel(every) {
    const days = Number(every) || 0;
    if (days <= 0) return '';
    if (days === 1) return '每天';
    if (days === 7) return '每周';
    return `每 ${days} 天`;
  }

  function syncRepeatUI(every) {
    const days = Number(every) || 0;
    const isCustom = days >= 2 && days !== 7;
    $$('#task-repeat button').forEach((button) => {
      const key = button.dataset.repeat;
      const active = key === 'custom' ? isCustom : Number(key) === days;
      button.classList.toggle('is-active', active);
    });
    $('#repeat-custom').hidden = !isCustom;
    if (isCustom) $('#task-repeat-days').value = days;
    $('#repeat-hint').textContent = days ? `${repeatLabel(days)}一次` : '只做一次';
    syncRepeatPreview();
  }

  function currentRepeatEvery() {
    const active = $('#task-repeat button.is-active');
    if (!active) return 0;
    if (active.dataset.repeat === 'custom') {
      const typed = Number($('#task-repeat-days').value);
      return clamp(Number.isFinite(typed) && typed >= 2 ? Math.round(typed) : 3, 2, 60);
    }
    return Number(active.dataset.repeat) || 0;
  }

  function syncRepeatPreview() {
    const hint = $('#repeat-preview');
    if (!hint) return;
    const days = currentRepeatEvery();
    if (!days) {
      hint.hidden = true;
      hint.textContent = '';
      return;
    }
    hint.hidden = false;
    const tail = days === 1 ? '之后每天顺延一次' : `之后每 ${days} 天顺延一次`;
    const raw = $('#task-deadline').value;
    if (!raw) {
      hint.textContent = `还没填截止时间：会先放在今天 23:00，${tail}。`;
      return;
    }
    const stamp = new Date(raw);
    if (!Number.isFinite(stamp.getTime())) {
      hint.textContent = `截止时间格式不对，${tail}。`;
      return;
    }
    hint.textContent = `下一次：${formatDeadline(stamp.toISOString(), false)}，${tail}。`;
  }

  function nextRepeatDate(task) {
    const days = Number(task.repeatEvery) || 0;
    if (days < 1) return '';
    const step = days * 86400000;
    const now = Date.now();
    const base = task.deadline ? new Date(task.deadline).getTime() : now;
    let next = (Number.isFinite(base) ? base : now) + step;
    let guard = 0;
    while (next <= now && guard < 600) {
      next += step;
      guard += 1;
    }
    return new Date(next).toISOString();
  }

  function openTaskDialog(taskId = null) {
    const task = taskId ? findTask(taskId) : null;
    els.taskForm.reset();
    $('#task-id').value = task?.id || '';
    $('#task-dialog-eyebrow').textContent = task ? '编辑任务' : '新建任务';
    $('#task-dialog-title').textContent = task ? '把这件事重新校准' : '把这件事说清楚';
    $('#save-task').textContent = task ? '保存修改' : '保存任务';
    $('#task-form-error').textContent = '';
    $('#task-title').value = task?.title || '';
    $('#task-deadline').value = toDatetimeLocal(task?.deadline || '');
    writeTaskDuration(task?.duration || 30);
    $('#task-importance').value = task?.importance || 4;
    $('#task-difficulty').value = task?.difficulty || 3;
    $('#task-location').value = task?.location || '任意';
    $('#task-energy').value = task?.energy || 3;
    $('#task-urgent').checked = Boolean(task?.urgent);
    $('#task-notes').value = task?.notes || '';
    syncTaskRanges();
    syncTaskDurationChips();
    syncRepeatUI(task?.repeatEvery || 0);
    els.taskDialog.showModal();
    window.setTimeout(() => $('#task-title').focus(), 30);
  }

  function closeDialog(dialog) {
    if (dialog && dialog.open) dialog.close();
  }

  function submitTask(event) {
    event.preventDefault();
    const title = $('#task-title').value.trim();
    const duration = readTaskDuration();
    if (!title) {
      $('#task-form-error').textContent = '请先写一个任务名称。';
      $('#task-title').focus();
      return;
    }
    if (!Number.isFinite(duration) || duration < 1) {
      $('#task-form-error').textContent = '预计耗时至少要 1 分钟。';
      $('#task-minutes').focus();
      return;
    }
    const deadlineValue = $('#task-deadline').value;
    const id = $('#task-id').value;
    const existing = id ? findTask(id) : null;
    const now = new Date().toISOString();
    const payload = {
      title,
      deadline: deadlineValue ? new Date(deadlineValue).toISOString() : '',
      duration: clamp(Math.round(duration), 1, 720),
      importance: Number($('#task-importance').value),
      difficulty: Number($('#task-difficulty').value),
      location: $('#task-location').value.trim() || '任意',
      energy: Number($('#task-energy').value),
      urgent: $('#task-urgent').checked,
      notes: $('#task-notes').value.trim(),
      repeatEvery: currentRepeatEvery(),
      updatedAt: now,
    };
    if (payload.repeatEvery > 0 && !payload.deadline) {
      const anchor = new Date();
      anchor.setHours(23, 0, 0, 0);
      payload.deadline = anchor.toISOString();
    }
    let createdId = null;
    if (existing) {
      Object.assign(existing, payload);
    } else {
      const created = { ...payload, id: makeId(), createdAt: now, completedAt: null };
      state.tasks.unshift(created);
      createdId = created.id;
    }
    rememberLocation(payload.location);
    skippedTaskIds.clear();
    saveState();
    closeDialog(els.taskDialog);
    if (createdId) {
      searchQuery = '';
      activeFilter = 'all';
      syncSearchUI();
    }
    renderAll();
    if (existing) {
      toast('任务已更新');
      return;
    }
    const placed = document.querySelector(`#task-list [data-task-id="${createdId}"], .recommendation-card[data-task-id="${createdId}"], .rec-plan-item[data-task-id="${createdId}"]`);
    if (placed) {
      const blockedNode = placed.querySelector('.tag-blocked');
      toast(blockedNode ? '任务已加入清单，标注了「此刻不合适」' : '任务已加入清单，位置已标出');
      revealTask(createdId);
    } else {
      toast('任务已加入清单');
    }
  }

  function revealTask(taskId) {
    window.setTimeout(() => {
      const selector = `[data-task-id="${taskId}"]`;
      const inRecommendation = els.recommendation.querySelector(selector);
      const inQueue = els.taskList.querySelector(selector);
      const node = inRecommendation || inQueue || els.recommendation.querySelector('.recommendation-card');
      if (!node) return;
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      node.classList.add('is-flash');
      window.setTimeout(() => node.classList.remove('is-flash'), 2400);
    }, 80);
  }

  function openConfirm(options) {
    $('#confirm-eyebrow').textContent = options.eyebrow || '请确认';
    $('#confirm-title').textContent = options.title;
    $('#confirm-message').textContent = options.message;
    $('#confirm-task-name').textContent = options.taskName || '';
    $('#confirm-task-name').classList.toggle('is-hidden', !options.taskName);
    $('#confirm-icon').textContent = options.icon || '?';
    $('#confirm-icon').classList.toggle('is-danger', options.danger);
    const action = $('#confirm-action');
    action.textContent = options.confirmLabel || '确认';
    action.className = `button ${options.danger ? 'button-danger' : 'button-primary'}`;
    confirmHandler = options.onConfirm;
    els.confirmDialog.showModal();
    window.setTimeout(() => action.focus(), 30);
  }

  function requestComplete(taskId) {
    const task = findTask(taskId);
    if (!task) return;
    const repeatDays = Number(task.repeatEvery) || 0;
    if (repeatDays > 0) {
      const every = repeatLabel(repeatDays);
      openConfirm({
        eyebrow: `重复任务 · ${every}`,
        title: '这次做完了吗？',
        message: '确认后它会留在这份清单里，截止时间顺延到下一次，不会进入「已完成」。',
        taskName: `${task.title} · ${every}`,
        confirmLabel: '完成这一次',
        icon: '↻',
        onConfirm: () => completeTask(taskId),
      });
      return;
    }
    openConfirm({
      eyebrow: '完成确认',
      title: '这件事真的完成了吗？',
      message: '确认后，它会从待办中移入默认收起的「已完成」侧边栏。',
      taskName: task.title,
      confirmLabel: '确认完成',
      icon: '✓',
      onConfirm: () => completeTask(taskId),
    });
  }

  function completeTask(taskId) {
    const task = findTask(taskId);
    if (!task) return;
    const now = new Date().toISOString();
    const repeatDays = Number(task.repeatEvery) || 0;
    if (repeatDays > 0) {
      const snapshot = {
        deadline: task.deadline || '',
        lastDoneAt: task.lastDoneAt || '',
        doneCount: Number(task.doneCount) || 0,
        updatedAt: task.updatedAt || '',
      };
      task.deadline = nextRepeatDate(task);
      task.lastDoneAt = now;
      task.doneCount = snapshot.doneCount + 1;
      task.completedAt = null;
      task.updatedAt = now;
      skippedTaskIds.delete(taskId);
      expandedTaskId = expandedTaskId === taskId ? null : expandedTaskId;
      if (timer && timer.taskId === taskId) stopTimer(true);
      saveState();
      renderAll();
      toast(`完成一次 · 下次 ${formatDeadline(task.deadline, false)}`, {
        actionLabel: '撤销',
        onAction: () => {
          const target = findTask(taskId);
          if (!target) return;
          target.deadline = snapshot.deadline;
          target.lastDoneAt = snapshot.lastDoneAt;
          target.doneCount = snapshot.doneCount;
          target.updatedAt = snapshot.updatedAt || new Date().toISOString();
          saveState();
          renderAll();
          toast('已撤销这次完成');
        },
      });
      return;
    }
    const previousCompletedAt = task.completedAt || null;
    task.completedAt = new Date().toISOString();
    task.updatedAt = task.completedAt;
    skippedTaskIds.delete(taskId);
    expandedTaskId = expandedTaskId === taskId ? null : expandedTaskId;
    if (timer && timer.taskId === taskId) stopTimer(true);
    saveState();
    renderAll();
    toast(`已完成：${task.title}`, {
      actionLabel: '撤销',
      onAction: () => {
        const target = findTask(taskId);
        if (!target) return;
        target.completedAt = previousCompletedAt;
        target.updatedAt = new Date().toISOString();
        saveState();
        renderAll();
        toast('已取消完成');
      },
    });
  }

  function requestDelete(taskId) {
    const task = findTask(taskId);
    if (!task) return;
    openConfirm({
      eyebrow: '删除任务',
      title: '要永久删除吗？',
      message: task.completedAt ? '删除后无法恢复。' : '它还没完成，删除后也不会进入已完成记录。',
      taskName: task.title,
      confirmLabel: '永久删除',
      icon: '!',
      danger: true,
      onConfirm: () => {
        const index = state.tasks.findIndex((item) => item.id === taskId);
        const snapshot = { ...task };
        state.tasks = state.tasks.filter((item) => item.id !== taskId);
        skippedTaskIds.delete(taskId);
        if (timer && timer.taskId === taskId) stopTimer(true);
        saveState();
        renderAll();
        toast('任务已删除', {
          actionLabel: '撤销',
          onAction: () => {
            if (findTask(snapshot.id)) return;
            const at = clamp(index, 0, state.tasks.length);
            state.tasks.splice(at, 0, snapshot);
            saveState();
            renderAll();
            toast('已找回这件任务');
          },
        });
      },
    });
  }

  function restoreTask(taskId) {
    const task = findTask(taskId);
    if (!task) return;
    task.completedAt = null;
    task.updatedAt = new Date().toISOString();
    saveState();
    renderAll();
    toast(`已恢复：${task.title}`);
  }

  const TIMER_TICK = 250;

  function formatClock(seconds) {
    const total = Math.max(0, Math.ceil(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const rest = total % 60;
    return hours ? `${hours}:${pad2(minutes)}:${pad2(rest)}` : `${pad2(minutes)}:${pad2(rest)}`;
  }

  function updateTimerUI() {
    if (!timer) return;
    els.timerClock.textContent = formatClock(timer.remaining);
    const progress = timer.totalSeconds > 0
      ? clamp(((timer.totalSeconds - timer.remaining) / timer.totalSeconds) * 100, 0, 100)
      : 0;
    els.timerProgress.style.width = `${progress}%`;
    if (!timer.paused && !timer.finished) {
      document.title = `${formatClock(timer.remaining)} · ${timer.title}`;
    }
  }

  function tickTimer() {
    if (!timer || timer.paused || timer.finished) return;
    timer.remaining = Math.max(0, timer.remaining - TIMER_TICK / 1000);
    if (timer.remaining <= 0) {
      finishCountdown();
      return;
    }
    updateTimerUI();
  }

  function beep() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.65);
      osc.addEventListener('ended', () => { if (ctx.close) ctx.close().catch(() => {}); });
    } catch (error) {
      /* 浏览器不允许播放声音时静默跳过 */
    }
  }

  function finishCountdown() {
    timer.finished = true;
    timer.paused = true;
    if (timer.intervalId) window.clearInterval(timer.intervalId);
    timer.intervalId = null;
    els.timerBar.classList.add('is-finished');
    els.timerEyebrow.textContent = '时间到';
    els.timerToggle.textContent = '已结束';
    els.timerToggle.disabled = true;
    els.timerClock.textContent = '00:00';
    els.timerProgress.style.width = '100%';
    document.title = `时间到 · ${timer.title}`;
    beep();
    toast('时间到了，要现在收尾吗？');
  }

  function startTimer(taskId) {
    const task = findTask(taskId);
    if (!task || task.completedAt) return;
    if (timer) stopTimer(true);
    const seconds = Math.max(60, Math.round(Number(task.duration) || 30) * 60);
    timer = {
      taskId,
      title: task.title,
      totalSeconds: seconds,
      remaining: seconds,
      paused: false,
      finished: false,
      intervalId: null,
      baseTitle: document.title,
    };
    els.timerBar.hidden = false;
    document.body.classList.add('is-timing');
    els.timerBar.classList.remove('is-paused', 'is-finished');
    els.timerTitle.textContent = task.title;
    els.timerEyebrow.textContent = '正在做';
    els.timerToggle.textContent = '暂停';
    els.timerToggle.disabled = false;
    updateTimerUI();
    timer.intervalId = window.setInterval(tickTimer, TIMER_TICK);
    toast(`开始计时：${formatMinutes(task.duration)}`);
  }

  function toggleTimer() {
    if (!timer || timer.finished) return;
    timer.paused = !timer.paused;
    els.timerToggle.textContent = timer.paused ? '继续' : '暂停';
    els.timerEyebrow.textContent = timer.paused ? '已暂停' : '正在做';
    els.timerBar.classList.toggle('is-paused', timer.paused);
    updateTimerUI();
  }

  function addTimerMinutes(minutes) {
    if (!timer) return;
    timer.totalSeconds += minutes * 60;
    timer.remaining += minutes * 60;
    if (timer.finished) {
      timer.finished = false;
      timer.paused = false;
      els.timerBar.classList.remove('is-finished');
      els.timerToggle.textContent = '暂停';
      els.timerToggle.disabled = false;
      els.timerEyebrow.textContent = '正在做';
      if (!timer.intervalId) timer.intervalId = window.setInterval(tickTimer, TIMER_TICK);
    }
    updateTimerUI();
    toast(`加了 ${minutes} 分钟`);
  }

  function stopTimer(silent = false) {
    if (!timer) return;
    if (timer.intervalId) window.clearInterval(timer.intervalId);
    if (timer.baseTitle) document.title = timer.baseTitle;
    els.timerBar.hidden = true;
    els.timerBar.classList.remove('is-paused', 'is-finished');
    document.body.classList.remove('is-timing');
    timer = null;
    if (!silent) toast('计时器已关闭');
  }

  function finishTimer() {
    if (!timer) return;
    const taskId = timer.taskId;
    stopTimer(true);
    requestComplete(taskId);
  }

  let installPrompt = null;

  function downloadShortcutFile() {
    const body = [
      '[InternetShortcut]',
      'URL=https://xsw2004.github.io/qingzhonghuanji/',
      'IconIndex=0',
      '',
    ].join('\r\n');
    const blob = new Blob([body], { type: 'application/internet-shortcut' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = '轻重缓急.url';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function handleInstall() {
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (installPrompt) {
      const prompt = installPrompt;
      installPrompt = null;
      try {
        const started = prompt.prompt();
        if (started && typeof started.catch === 'function') started.catch(() => {});
        if (prompt.userChoice && typeof prompt.userChoice.then === 'function') {
          prompt.userChoice.then((choice) => {
            if (choice?.outcome === 'accepted') toast('正在装到桌面，稍候会出现图标');
            else toast('没有安装，随时可以再点一次');
          }).catch(() => {});
        }
        return;
      } catch (error) {
        /* 浏览器不给装，就退回下载快捷方式 */
      }
    }
    if (isIOS) {
      toast('iPhone / iPad：点底部分享按钮，选「添加到主屏幕」');
      return;
    }
    downloadShortcutFile();
    toast('已下载快捷方式文件，拖到桌面就能用');
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  function dateStamp() {
    const date = new Date();
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function renderDataSummary() {
    if (!els.dataSummary) return;
    els.dataSummary.innerHTML = [
      `<span><b>${activeTasks().length}</b> 件待办</span>`,
      `<span><b>${completedTasks().length}</b> 件已完成</span>`,
      `<span><b>${state.locations.length}</b> 个场所</span>`,
      `<span>共 ${state.tasks.length} 条记录</span>`,
    ].join('');
  }

  function openDataDialog() {
    renderDataSummary();
    els.dataHint.textContent = '导入前会先显示文件里有多少任务，再让你确认。';
    if (!els.dataDialog.open) els.dataDialog.showModal();
  }

  function exportData() {
    const payload = {
      app: 'qingzhonghuanji',
      version: state.version || 1,
      exportedAt: new Date().toISOString(),
      tasks: state.tasks,
      locations: state.locations,
      context: state.context,
      weights: state.weights,
      preset: state.preset,
    };
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `轻重缓急-${dateStamp()}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast(`已导出 ${state.tasks.length} 条记录`);
      renderDataSummary();
    } catch (error) {
      toast('浏览器没能生成备份文件');
    }
  }

  function sanitizeTask(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title || '').trim().slice(0, 80);
    if (!title) return null;
    const number = (value, min, max, fallback) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? clamp(Math.round(parsed), min, max) : fallback;
    };
    const isoOrEmpty = (value) => {
      if (!value) return '';
      const stamp = new Date(value).getTime();
      return Number.isFinite(stamp) ? new Date(stamp).toISOString() : '';
    };
    const createdAt = isoOrEmpty(raw.createdAt) || new Date().toISOString();
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 80) : makeId(),
      title,
      deadline: isoOrEmpty(raw.deadline),
      duration: number(raw.duration, 1, 720, 30),
      importance: number(raw.importance, 1, 5, 3),
      difficulty: number(raw.difficulty, 1, 5, 3),
      energy: number(raw.energy, 1, 5, 3),
      location: String(raw.location || '任意').trim().slice(0, 30) || '任意',
      urgent: Boolean(raw.urgent),
      notes: String(raw.notes || '').slice(0, 300),
      repeatEvery: number(raw.repeatEvery, 0, 60, 0),
      lastDoneAt: isoOrEmpty(raw.lastDoneAt) || '',
      doneCount: number(raw.doneCount, 0, 9999, 0),
      createdAt,
      updatedAt: isoOrEmpty(raw.updatedAt) || createdAt,
      completedAt: isoOrEmpty(raw.completedAt) || null,
    };
  }

  function parseBackup(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (error) {
      throw new Error('这个文件不是有效的 JSON');
    }
    const list = Array.isArray(data) ? data : (Array.isArray(data?.tasks) ? data.tasks : null);
    if (!list) throw new Error('文件里没有找到任务列表');
    const tasks = list.map(sanitizeTask).filter(Boolean);
    if (!tasks.length) throw new Error('文件里没有可用的任务');
    return {
      tasks,
      locations: Array.isArray(data?.locations) ? data.locations : [],
      context: data?.context && typeof data.context === 'object' ? data.context : null,
      weights: data?.weights && typeof data.weights === 'object' ? data.weights : null,
      preset: typeof data?.preset === 'string' ? data.preset : null,
      exportedAt: typeof data?.exportedAt === 'string' ? data.exportedAt : '',
    };
  }

  function handleImportFile(file) {
    if (!file) return;
    els.importFile.value = '';
    if (file.size > 5 * 1024 * 1024) {
      toast('文件超过 5MB，这不像是本工具的备份');
      return;
    }
    const mode = $('input[name="import-mode"]:checked')?.value === 'merge' ? 'merge' : 'replace';
    file.text().then((text) => {
      let data;
      try {
        data = parseBackup(text);
      } catch (error) {
        toast(error.message || '这个文件读不了');
        return;
      }
      const done = data.tasks.filter((task) => task.completedAt).length;
      const active = data.tasks.length - done;
      const when = data.exportedAt
        ? new Date(data.exportedAt).toLocaleString('zh-CN', { hour12: false })
        : '时间未记录';
      openConfirm({
        eyebrow: mode === 'merge' ? '合并导入' : '替换导入',
        title: mode === 'merge' ? '把这些任务合并进来？' : '要用这份备份替换现在吗？',
        message: mode === 'merge'
          ? `文件里有 ${active} 件待办、${done} 件已完成（导出于 ${when}）。现有清单保留，同一条任务以文件为准。`
          : `文件里有 ${active} 件待办、${done} 件已完成（导出于 ${when}）。当前的 ${state.tasks.length} 条记录、权重和情境会被整体覆盖。`,
        taskName: file.name,
        confirmLabel: mode === 'merge' ? '合并导入' : '替换导入',
        icon: '⇩',
        danger: mode === 'replace',
        onConfirm: () => applyImport(data, mode),
      });
    }).catch(() => {
      toast('这个文件读不了');
    });
  }

  function applyImport(data, mode) {
    if (mode === 'replace') {
      state.tasks = data.tasks;
      if (data.context) {
        state.context = {
          ...state.context,
          ...data.context,
          availableMinutes: clamp(Math.round(Number(data.context.availableMinutes) || state.context.availableMinutes), 1, 720),
          energy: clamp(Math.round(Number(data.context.energy) || 3), 1, 5),
          mode: MODE_META[data.context.mode] ? data.context.mode : state.context.mode,
          location: String(data.context.location || '任意').trim().slice(0, 30) || '任意',
        };
      }
      if (data.weights) state.weights = { ...state.weights, ...data.weights };
      if (data.preset && (Core.PRESETS[data.preset] || data.preset === 'custom')) state.preset = data.preset;
      state.locations = normalizeLocationList([
        ...state.locations,
        ...data.locations,
        state.context.location,
        ...data.tasks.map((task) => task.location),
      ]);
    } else {
      const byId = new Map(state.tasks.map((task) => [task.id, task]));
      data.tasks.forEach((task) => {
        const existing = byId.get(task.id);
        if (existing) Object.assign(existing, task);
        else state.tasks.push(task);
      });
      data.locations.forEach((location) => rememberLocation(location));
      data.tasks.forEach((task) => rememberLocation(task.location));
    }
    skippedTaskIds.clear();
    searchQuery = '';
    activeFilter = 'all';
    syncSearchUI();
    if (timer && !findTask(timer.taskId)) stopTimer(true);
    saveState();
    renderAll();
    closeDialog(els.dataDialog);
    toast(mode === 'merge' ? `已合并 ${data.tasks.length} 条记录` : `已恢复 ${data.tasks.length} 条记录`);
  }

  function openCompletedDrawer() {
    renderCompleted();
    els.drawerBackdrop.hidden = false;
    els.completedDrawer.classList.add('is-open');
    els.completedDrawer.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    $('#close-completed').focus();
  }

  function closeCompletedDrawer() {
    els.completedDrawer.classList.remove('is-open');
    els.completedDrawer.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    window.setTimeout(() => { els.drawerBackdrop.hidden = true; }, 250);
  }

  function applyPreset(preset) {
    if (!Core.PRESETS[preset]) return;
    state.weights = { ...Core.PRESETS[preset] };
    state.preset = preset;
    skippedTaskIds.clear();
    syncWeightUI();
    renderPriorities();
    toast(`已切换到「${preset === 'balanced' ? '均衡' : preset === 'deadline' ? '截止优先' : preset === 'energy' ? '精力友好' : '快速清空'}」`);
  }

  function swapRecommendation() {
    const currentId = els.recommendation.querySelector('.recommendation-card')?.dataset.taskId;
    const ranked = Core.rankTasks(visibleTasks(), state.context, state.weights, Date.now());
    if (!currentId || ranked.length <= 1) {
      toast('现在没有另一件同样合适的任务可换');
      return;
    }
    skippedTaskIds.add(currentId);
    renderPriorities();
    toast('已换一个推荐');
  }

  function syncSearchUI() {
    if (els.searchInput.value !== searchQuery) els.searchInput.value = searchQuery;
    els.clearSearch.hidden = !searchQuery;
    $$('#filter-chips [data-filter]').forEach((button) => {
      const on = button.dataset.filter === activeFilter;
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-pressed', String(on));
    });
  }

  function clearFilters() {
    searchQuery = '';
    activeFilter = 'all';
    skippedTaskIds.clear();
    syncSearchUI();
    renderPriorities();
    toast('已清除筛选');
  }

  function chooseLocation(value) {
    state.context.location = String(value || '').trim() || '任意';
    skippedTaskIds.clear();
    saveState();
    renderContext();
    renderNavigation();
    renderPriorities();
  }

  function addLocationFromManager(event) {
    event.preventDefault();
    const input = $('#new-location');
    const value = input.value.trim();
    if (!value) {
      input.focus();
      return;
    }
    const added = rememberLocation(value);
    saveState();
    renderLocationOptions();
    input.value = '';
    input.focus();
    toast(added ? `已添加场所：${value}` : '这个场所已经在选项里');
  }

  function deleteSavedLocation(value) {
    if (!removeLocation(value)) return;
    saveState();
    renderLocationOptions();
    toast(`已删除场所选项：${value}`);
  }

  function bindEvents() {
    $('#new-task-top').addEventListener('click', () => openTaskDialog());
    $('#open-completed-top').addEventListener('click', openCompletedDrawer);
    $('#open-completed-sidebar').addEventListener('click', openCompletedDrawer);
    $('#close-completed').addEventListener('click', closeCompletedDrawer);
    els.drawerBackdrop.addEventListener('click', closeCompletedDrawer);

    $('#open-data').addEventListener('click', openDataDialog);
    $('#install-app').addEventListener('click', handleInstall);
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      installPrompt = event;
    });
    window.addEventListener('appinstalled', () => {
      installPrompt = null;
      toast('已装到桌面，之后双击图标就能打开');
    });
    registerServiceWorker();
    $('#import-data-sidebar').addEventListener('click', openDataDialog);
    $('#export-data-sidebar').addEventListener('click', exportData);
    $('#export-data').addEventListener('click', exportData);
    els.importFile.addEventListener('change', (event) => handleImportFile(event.target.files?.[0]));

    $('#timer-toggle').addEventListener('click', toggleTimer);
    $('#timer-add').addEventListener('click', () => addTimerMinutes(5));
    $('#timer-done').addEventListener('click', finishTimer);
    $('#timer-close').addEventListener('click', () => stopTimer());

    $$('#task-repeat button').forEach((button) => {
      button.addEventListener('click', () => {
        const key = button.dataset.repeat;
        if (key === 'custom') {
          const typed = Number($('#task-repeat-days').value);
          syncRepeatUI(Number.isFinite(typed) && typed >= 2 ? typed : 3);
          $('#task-repeat-days').focus();
          $('#task-repeat-days').select();
          return;
        }
        syncRepeatUI(Number(key));
      });
    });
    $('#task-repeat-days').addEventListener('input', () => {
      $$('#task-repeat button').forEach((button) => {
        button.classList.toggle('is-active', button.dataset.repeat === 'custom');
      });
      const typed = Number($('#task-repeat-days').value);
      if (Number.isFinite(typed) && typed >= 2) $('#repeat-hint').textContent = `每 ${Math.round(typed)} 天一次`;
      syncRepeatPreview();
    });
    $('#task-deadline').addEventListener('input', syncRepeatPreview);
    $('#task-deadline').addEventListener('change', syncRepeatPreview);

    els.searchInput.addEventListener('input', (event) => {
      searchQuery = event.target.value.trim().toLocaleLowerCase('zh-CN');
      els.clearSearch.hidden = !event.target.value;
      skippedTaskIds.clear();
      renderPriorities();
    });
    els.searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        searchQuery = '';
        els.searchInput.value = '';
        syncSearchUI();
        renderPriorities();
      }
    });
    els.clearSearch.addEventListener('click', () => {
      searchQuery = '';
      els.searchInput.value = '';
      syncSearchUI();
      renderPriorities();
      els.searchInput.focus();
    });
    els.filterChips.addEventListener('click', (event) => {
      const button = event.target.closest('[data-filter]');
      if (!button) return;
      activeFilter = FILTERS[button.dataset.filter] ? button.dataset.filter : 'all';
      skippedTaskIds.clear();
      syncSearchUI();
      renderPriorities();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && els.completedDrawer.classList.contains('is-open')) closeCompletedDrawer();
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      const dialogOpen = $$('dialog[open]').length > 0;
      if (event.key === '/' && !typing && !dialogOpen) {
        event.preventDefault();
        els.searchInput.focus();
      }
    });

    const durationInput = $('#available-duration');
    durationInput.addEventListener('input', () => {
      const hours = Math.max(0, Math.round(Number($('#available-hours').value)));
      const minutes = Math.max(0, Math.round(Number($('#available-minutes').value)));
      state.context.availableMinutes = clamp(hours * 60 + minutes, 1, 720);
      skippedTaskIds.clear();
      saveState();
      renderDurationStatus();
      renderNavigation();
      renderPriorities();
    });
    durationInput.addEventListener('focusout', (event) => {
      if (!durationInput.contains(event.relatedTarget)) renderDurationInputs();
    });
    $$('.quick-durations [data-minutes]').forEach((button) => {
      button.addEventListener('click', () => {
        state.context.availableMinutes = Number(button.dataset.minutes);
        skippedTaskIds.clear();
        saveState();
        renderContext();
        renderNavigation();
        renderPriorities();
      });
    });
    $('#current-location').addEventListener('input', (event) => {
      state.context.location = event.target.value.trim() || '任意';
      skippedTaskIds.clear();
      saveState();
      renderPriorities();
    });
    $('#current-location').addEventListener('change', (event) => {
      const value = event.target.value.trim() || '任意';
      const added = rememberLocation(value);
      state.context.location = value;
      skippedTaskIds.clear();
      saveState();
      renderLocationOptions();
      renderNavigation();
      renderPriorities();
      if (added) toast(`已记住场所：${value}`);
    });
    $('#location-quick-list').addEventListener('click', (event) => {
      const button = event.target.closest('[data-location-choice]');
      if (button) chooseLocation(button.dataset.locationChoice);
    });
    $('#manage-locations').addEventListener('click', openLocationDialog);
    $('#location-form').addEventListener('submit', addLocationFromManager);
    $('#location-manager-list').addEventListener('click', (event) => {
      const button = event.target.closest('[data-location-delete]');
      if (button) deleteSavedLocation(button.dataset.locationDelete);
    });
    $('#energy-scale').addEventListener('click', (event) => {
      const button = event.target.closest('[data-energy]');
      if (!button) return;
      state.context.energy = Number(button.dataset.energy);
      skippedTaskIds.clear();
      saveState();
      renderEnergy();
      renderPriorities();
    });

    $('#mode-stack').addEventListener('click', (event) => {
      const button = event.target.closest('[data-mode]');
      if (!button) return;
      state.context.mode = button.dataset.mode;
      skippedTaskIds.clear();
      saveState();
      renderModes();
      renderNavigation();
      renderPriorities();
      toast(`已切换为${modeMeta().name}`);
    });
    $('#open-mode-help').addEventListener('click', () => els.modeHelpDialog.showModal());

    $$('.preset-tabs [data-preset], .mini-preset[data-preset]').forEach((button) => {
      button.addEventListener('click', () => applyPreset(button.dataset.preset));
    });
    $('#reset-weights').addEventListener('click', () => applyPreset('balanced'));

    $('#task-importance').addEventListener('input', syncTaskRanges);
    $('#task-difficulty').addEventListener('input', syncTaskRanges);
    $('#task-energy').addEventListener('input', syncTaskRanges);
    $('#task-hours').addEventListener('input', syncTaskDurationChips);
    $('#task-minutes').addEventListener('input', syncTaskDurationChips);
    $('#task-duration-chips').addEventListener('click', (event) => {
      const button = event.target.closest('[data-duration]');
      if (!button) return;
      writeTaskDuration(Number(button.dataset.duration));
    });
    els.taskForm.addEventListener('submit', submitTask);

    $$('[data-close-dialog]').forEach((button) => {
      button.addEventListener('click', () => closeDialog(document.getElementById(button.dataset.closeDialog)));
    });
    [els.taskDialog, els.confirmDialog, els.modeHelpDialog, els.dataDialog, $('#location-dialog')].forEach((dialog) => {
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) closeDialog(dialog);
      });
    });
    $('#confirm-cancel').addEventListener('click', () => {
      confirmHandler = null;
      closeDialog(els.confirmDialog);
    });
    $('#confirm-action').addEventListener('click', () => {
      const handler = confirmHandler;
      confirmHandler = null;
      closeDialog(els.confirmDialog);
      if (handler) handler();
    });
    els.confirmDialog.addEventListener('close', () => { confirmHandler = null; });

    els.recommendation.addEventListener('click', (event) => {
      const action = event.target.closest('[data-action]')?.dataset.action;
      if (!action) return;
      const card = event.target.closest('[data-task-id]');
      const taskId = card?.dataset.taskId;
      if (action === 'start' && taskId) startTimer(taskId);
      if (action === 'complete' && taskId) requestComplete(taskId);
      if (action === 'edit' && taskId) openTaskDialog(taskId);
      if (action === 'swap') swapRecommendation();
      if (action === 'clear-filter') clearFilters();
      if (action === 'new-task') openTaskDialog();
      if (action === 'soft-mode') {
        state.context.mode = 'soft';
        saveState();
        renderModes();
        renderNavigation();
        renderPriorities();
      }
      if (action === 'details') {
        const breakdown = els.recommendation.querySelector('.factor-breakdown');
        const toggle = event.target.closest('[data-action="details"]');
        if (breakdown && toggle) {
          const open = breakdown.classList.toggle('is-open');
          toggle.setAttribute('aria-expanded', String(open));
          toggle.textContent = open ? '收起评分依据' : '看评分依据';
        }
      }
    });

    els.taskList.addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      const card = event.target.closest('[data-task-id]');
      if (!button || !card) return;
      const taskId = card.dataset.taskId;
      if (button.dataset.action === 'start') startTimer(taskId);
      if (button.dataset.action === 'complete') requestComplete(taskId);
      if (button.dataset.action === 'edit') openTaskDialog(taskId);
      if (button.dataset.action === 'delete') requestDelete(taskId);
      if (button.dataset.action === 'details') {
        expandedTaskId = expandedTaskId === taskId ? null : taskId;
        renderPriorities();
      }
    });

    els.completedList.addEventListener('click', (event) => {
      const button = event.target.closest('[data-action]');
      const card = event.target.closest('[data-task-id]');
      if (!button || !card) return;
      const taskId = card.dataset.taskId;
      if (button.dataset.action === 'restore') restoreTask(taskId);
      if (button.dataset.action === 'edit') openTaskDialog(taskId);
      if (button.dataset.action === 'delete') requestDelete(taskId);
    });

    $('#decide-now').addEventListener('click', () => {
      skippedTaskIds.clear();
      renderPriorities();
      els.recommendation.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast('已按当前条件重新排序');
    });
  }

  initWeightControls();
  syncSearchUI();
  renderAll();
  bindEvents();
  if (!storageAvailable) toast('浏览器阻止了本地存储，本次修改不会在刷新后保留');
})();
