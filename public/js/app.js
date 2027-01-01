// DTI ERP workspace controller: shell events, routing, data loading.

import { api, ApiError } from './api.js';
import {
  renderSkeleton,
  renderErrorState,
  renderOverview,
  renderProjects,
} from './render.js';
import {
  openProjectModal,
  openDeleteModal,
  closeModal,
  isModalOpen,
} from './modals.js';
import { toast } from './toast.js';
import {
  PAGE_SIZE,
  SORT_OPTIONS,
  FILTER_LABELS,
  computeSummary,
  matchesFilter,
  matchesSearch,
  sortProjects,
  longDate,
  initialsOf,
  formatINR,
} from './utils.js';

const drawerQuery = window.matchMedia('(max-width: 1279px)');

let refs = null;
let callbacks = {};
let state = createEmptyState(null);
let pendingPage = null;
let highlightTimer = null;
let shellBound = false;

function createEmptyState(user, loading = true) {
  return {
    user,
    projects: [],
    loading,
    loadError: '',
    view: 'overview',
    filter: 'all',
    search: '',
    sort: 'newest',
    page: 1,
    highlightId: null,
    sidebarOpen: false,
  };
}

/* ---------------------------------------------------------------------- */
/* Boot / teardown                                                         */
/* ---------------------------------------------------------------------- */

export function startApp(user, options = {}) {
  callbacks = options || {};
  state = createEmptyState(user, true);
  pendingPage = null;
  clearTimeout(highlightTimer);
  highlightTimer = null;

  collectRefs();
  bindShellEvents();

  refs.logoutBtn.disabled = false;
  refs.globalSearch.value = '';
  refs.sidebar.classList.remove('is-open');
  refs.sidebarScrim.classList.remove('is-open');
  refs.menuBtn.setAttribute('aria-expanded', 'false');
  syncSidebarInert();
  syncSearchUI();
  updateUserUI();
  setInsightPlaceholder();

  if (!isKnownHash(location.hash)) {
    history.replaceState(null, '', '#/overview');
  }

  applyRoute({ scroll: false });
  loadProjects({ initial: true });
}

export function stopApp() {
  clearTimeout(highlightTimer);
  highlightTimer = null;
  pendingPage = null;

  closeModal({ restoreFocus: false });

  if (refs) {
    state.sidebarOpen = false;
    refs.sidebar.classList.remove('is-open');
    refs.sidebarScrim.classList.remove('is-open');
    refs.menuBtn.setAttribute('aria-expanded', 'false');
    refs.globalSearch.value = '';
    refs.searchClear.hidden = true;
    refs.topbarSearch.classList.remove('has-value');
    refs.logoutBtn.disabled = false;
    refs.content.innerHTML = '';
    refs.content.removeAttribute('aria-busy');
    refs.globalSearch.blur();
  }

  refs = null;
  callbacks = {};
  state = createEmptyState(null, false);
}

function collectRefs() {
  const byId = (id) => document.getElementById(id);
  refs = {
    sidebar: byId('sidebar'),
    sidebarScrim: byId('sidebarScrim'),
    sidebarClose: byId('sidebarClose'),
    sidebarBrand: document.querySelector('.sidebar-brand'),
    topbarBrand: document.querySelector('.topbar-brand'),
    navList: document.querySelector('.nav-list'),
    navLinks: Array.from(document.querySelectorAll('.nav-item')),
    navCountAll: byId('navCountAll'),
    navCountDue: byId('navCountDue'),
    navCountPaid: byId('navCountPaid'),
    sidebarInsight: byId('sidebarInsight'),
    sidebarUserName: byId('sidebarUserName'),
    sidebarUserLogin: byId('sidebarUserLogin'),
    sidebarAvatar: byId('sidebarAvatar'),
    logoutBtn: byId('logoutBtn'),
    menuBtn: byId('menuBtn'),
    content: byId('content'),
    globalSearch: byId('globalSearch'),
    topbarSearch: document.querySelector('.topbar-search'),
    searchClear: byId('searchClear'),
    topbarDate: byId('topbarDate'),
    topbarUser: byId('topbarUser'),
  };
}

function bindShellEvents() {
  if (shellBound) return;
  shellBound = true;

  refs.menuBtn.addEventListener('click', () => {
    if (state.sidebarOpen) closeSidebar({ restoreFocus: true });
    else openSidebar();
  });
  refs.sidebarClose.addEventListener('click', () => closeSidebar({ restoreFocus: true }));
  refs.sidebarScrim.addEventListener('click', () => closeSidebar({ restoreFocus: true }));
  refs.logoutBtn.addEventListener('click', handleLogout);
  refs.navList.addEventListener('click', handleNavClick);
  refs.sidebarBrand.addEventListener('click', handleBrandClick);
  refs.topbarBrand.addEventListener('click', handleBrandClick);
  refs.content.addEventListener('click', handleContentClick);
  refs.content.addEventListener('change', handleSortChange);
  refs.globalSearch.addEventListener('input', handleSearchInput);
  refs.searchClear.addEventListener('click', handleSearchClear);

  window.addEventListener('hashchange', handleHashChange);
  document.addEventListener('keydown', handleGlobalKeydown);
  if (typeof drawerQuery.addEventListener === 'function') {
    drawerQuery.addEventListener('change', handleDrawerChange);
  }
}

/* ---------------------------------------------------------------------- */
/* Sidebar                                                                 */
/* ---------------------------------------------------------------------- */

function syncSidebarInert() {
  if (!refs) return;
  if (drawerQuery.matches && !state.sidebarOpen) refs.sidebar.setAttribute('inert', '');
  else refs.sidebar.removeAttribute('inert');
}

function openSidebar() {
  if (!refs) return;
  state.sidebarOpen = true;
  refs.sidebar.removeAttribute('inert');
  refs.sidebar.classList.add('is-open');
  refs.sidebarScrim.classList.add('is-open');
  refs.menuBtn.setAttribute('aria-expanded', 'true');
  window.setTimeout(() => {
    if (refs && state.sidebarOpen) refs.sidebarClose.focus({ preventScroll: true });
  }, 70);
}

function closeSidebar({ restoreFocus = false } = {}) {
  if (!refs) return;
  const wasOpen = state.sidebarOpen;
  state.sidebarOpen = false;
  refs.sidebar.classList.remove('is-open');
  refs.sidebarScrim.classList.remove('is-open');
  refs.menuBtn.setAttribute('aria-expanded', 'false');
  syncSidebarInert();
  if (restoreFocus && wasOpen) refs.menuBtn.focus({ preventScroll: true });
}

function handleDrawerChange() {
  if (!refs) return;
  if (state.sidebarOpen) closeSidebar();
  else syncSidebarInert();
}

function handleNavClick(event) {
  if (!refs) return;
  const link = event.target.closest('a.nav-item');
  if (!link) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

  clearSearchState();
  state.page = 1;
  pendingPage = null;
  closeSidebar();

  const href = link.getAttribute('href');
  if (location.hash === href) {
    event.preventDefault();
    applyRoute({ scroll: true });
  }
}

function handleBrandClick(event) {
  if (!refs) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  clearSearchState();
  state.page = 1;
  pendingPage = null;
  closeSidebar();
  if (location.hash === '#/overview') {
    event.preventDefault();
    applyRoute({ scroll: true });
  }
}

/* ---------------------------------------------------------------------- */
/* Routing                                                                 */
/* ---------------------------------------------------------------------- */

function parseRoute(hash) {
  const clean = String(hash || '').replace(/^#\/?/, '').split('?')[0].replace(/\/+$/, '');
  if (!clean || clean === 'overview') return { view: 'overview', filter: 'all' };
  const parts = clean.split('/');
  if (parts[0] === 'projects') {
    const sub = parts[1] || 'all';
    const filter = ['due', 'unpaid', 'partial', 'paid'].includes(sub) ? sub : 'all';
    return { view: 'projects', filter };
  }
  return { view: 'overview', filter: 'all' };
}

function isKnownHash(hash) {
  return /^#\/(overview|projects(\/(all|due|unpaid|partial|paid))?)$/.test(String(hash || ''));
}

function filterHash(filter) {
  return filter === 'all' ? '#/projects' : `#/projects/${filter}`;
}

function applyRoute({ scroll = true } = {}) {
  if (!refs) return;
  const route = parseRoute(location.hash);
  state.view = route.view;
  state.filter = route.filter;
  const targetPage = pendingPage;
  pendingPage = null;
  state.page = targetPage ?? 1;

  state.sidebarOpen = false;
  refs.sidebar.classList.remove('is-open');
  refs.sidebarScrim.classList.remove('is-open');
  refs.menuBtn.setAttribute('aria-expanded', 'false');
  syncSidebarInert();

  updateNav();
  if (state.user) {
    document.title = state.view === 'overview'
      ? 'Overview · DTI ERP'
      : `${FILTER_LABELS[state.filter] || 'Projects'} · DTI ERP`;
  }
  renderContent();

  if (scroll) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  }
}

function handleHashChange() {
  if (!refs || !state.user) return;
  applyRoute({ scroll: true });
}

function navigateTo(hash, { clearSearch = false, page = null } = {}) {
  if (!refs) return;
  if (clearSearch) clearSearchState();
  pendingPage = page;
  if (location.hash === hash) applyRoute({ scroll: true });
  else location.hash = hash;
}

function updateNav() {
  if (!refs) return;
  const active = state.view === 'overview'
    ? 'overview'
    : state.filter === 'due'
      ? 'due'
      : state.filter === 'paid'
        ? 'paid'
        : 'all';

  for (const link of refs.navLinks) {
    const isActive = link.dataset.nav === active;
    link.classList.toggle('is-active', isActive);
    if (isActive) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

/* ---------------------------------------------------------------------- */
/* Search                                                                  */
/* ---------------------------------------------------------------------- */

function syncSearchUI() {
  if (!refs) return;
  const hasValue = refs.globalSearch.value.length > 0;
  refs.searchClear.hidden = !hasValue;
  refs.topbarSearch.classList.toggle('has-value', hasValue);
}

function clearSearchState() {
  state.search = '';
  if (refs) {
    refs.globalSearch.value = '';
    syncSearchUI();
  }
}

function handleSearchInput() {
  if (!refs) return;
  state.search = refs.globalSearch.value;
  syncSearchUI();
  state.page = 1;
  pendingPage = null;

  if (state.search.trim() !== '') {
    if (location.hash === '#/projects') {
      if (state.view === 'projects' && state.filter === 'all') renderContent();
      else applyRoute({ scroll: false });
    } else {
      location.hash = '#/projects';
    }
  } else {
    renderContent();
  }
}

function handleSearchClear() {
  if (!refs) return;
  clearSearchState();
  state.page = 1;
  pendingPage = null;
  renderContent();
  refs.globalSearch.focus({ preventScroll: true });
}

/* ---------------------------------------------------------------------- */
/* Header, insight & content rendering                                     */
/* ---------------------------------------------------------------------- */

function updateUserUI() {
  if (!refs || !state.user) return;
  const name = state.user.displayName || 'DTI Admin';
  const login = state.user.loginId || '';
  const initials = initialsOf(name) || 'DA';

  refs.sidebarUserName.textContent = name;
  refs.sidebarUserName.title = name;
  refs.sidebarUserLogin.textContent = login;
  refs.sidebarUserLogin.title = login;
  refs.sidebarAvatar.textContent = initials;
  refs.topbarUser.textContent = initials;
  refs.topbarUser.title = `Signed in as ${name}`;
  if (refs.topbarDate) refs.topbarDate.textContent = longDate(new Date());
}

function setInsightPlaceholder() {
  if (!refs) return;
  refs.sidebarInsight.innerHTML = `
    <div class="insight-head"><span>Collection health</span><span class="insight-pct">—</span></div>
    <div class="insight-bar" aria-hidden="true"><span style="width:0%"></span></div>
    <p class="insight-copy">Loading your latest balances…</p>`;
}

function setBadge(element, count) {
  if (!element) return;
  element.textContent = String(count);
  element.classList.toggle('is-zero', count === 0);
}

function updateChrome() {
  if (!refs) return;
  const summary = computeSummary(state.projects);

  setBadge(refs.navCountAll, summary.count);
  setBadge(refs.navCountDue, summary.dueCount);
  setBadge(refs.navCountPaid, summary.paidCount);

  const copy = summary.count
    ? `<strong>${formatINR(summary.paidPaise)}</strong> collected of ${formatINR(summary.totalPaise)}`
    : 'Add your first project to start tracking collections.';

  refs.sidebarInsight.innerHTML = `
    <div class="insight-head"><span>Collection health</span><span class="insight-pct">${summary.percent}%</span></div>
    <div class="insight-bar" aria-hidden="true"><span style="width:${summary.percent}%"></span></div>
    <p class="insight-copy">${copy}</p>`;
}

function renderContent() {
  if (!refs) return;
  refs.content.setAttribute('aria-busy', String(state.loading));

  if (state.loading) {
    refs.content.innerHTML = renderSkeleton();
    return;
  }
  if (state.loadError) {
    refs.content.innerHTML = renderErrorState(state.loadError);
    return;
  }
  if (state.view === 'overview') {
    refs.content.innerHTML = renderOverview({ user: state.user, projects: state.projects });
  } else {
    refs.content.innerHTML = renderProjects({
      projects: state.projects,
      filter: state.filter,
      search: state.search,
      sort: state.sort,
      page: state.page,
      highlightId: state.highlightId,
    });
  }
}

/* ---------------------------------------------------------------------- */
/* Data loading                                                            */
/* ---------------------------------------------------------------------- */

async function loadProjects({ initial = false } = {}) {
  if (!refs) return;
  if (initial) {
    state.loading = true;
    state.loadError = '';
    renderContent();
  }

  try {
    const data = await api.listProjects();
    if (!refs) return;
    state.projects = Array.isArray(data.projects) ? data.projects : [];
    state.loading = false;
    state.loadError = '';
    updateChrome();
    enforcePageBounds();
    updateNav();
    renderContent();
  } catch (error) {
    if (!refs) return;
    if (error instanceof ApiError && error.status === 401) {
      handleAuthLoss();
      return;
    }
    if (initial || state.projects.length === 0) {
      state.loading = false;
      state.loadError = (error && error.message) || 'Please check your connection and try again.';
      renderContent();
    } else {
      toast((error && error.message) || 'Could not refresh your projects.', 'error');
    }
  }
}

function filteredProjectsForState() {
  const query = state.search.trim();
  const list = state.projects.filter(
    (project) => matchesFilter(project, state.filter) && matchesSearch(project, query)
  );
  return sortProjects(list, state.sort);
}

function enforcePageBounds() {
  const total = filteredProjectsForState().length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (!Number.isInteger(state.page) || state.page < 1) state.page = 1;
  if (state.page > pages) state.page = pages;
}

function scheduleHighlightClear() {
  clearTimeout(highlightTimer);
  highlightTimer = window.setTimeout(() => {
    state.highlightId = null;
    if (!refs) return;
    refs.content.querySelectorAll('.row-highlight').forEach((el) => el.classList.remove('row-highlight'));
  }, 2400);
}

/* ---------------------------------------------------------------------- */
/* Content interactions                                                    */
/* ---------------------------------------------------------------------- */

function modalContext() {
  return {
    toast,
    onAuthLoss: handleAuthLoss,
    onSaved: handleProjectSaved,
    onDeleted: handleProjectDeleted,
    onExternalDelete: handleExternalDelete,
  };
}

function handleContentClick(event) {
  if (!refs) return;
  const trigger = event.target.closest('[data-action]');
  if (!trigger || !refs.content.contains(trigger)) return;

  const action = trigger.dataset.action;
  const project = trigger.dataset.id
    ? state.projects.find((item) => item.id === Number(trigger.dataset.id))
    : null;

  switch (action) {
    case 'add-project':
      openProjectModal(null, modalContext());
      break;
    case 'edit':
      if (project) openProjectModal(project, modalContext());
      break;
    case 'delete':
      if (project) openDeleteModal(project, modalContext());
      break;
    case 'goto':
      if (trigger.dataset.href) navigateTo(trigger.dataset.href, { clearSearch: true });
      break;
    case 'filter':
      if (trigger.dataset.filter) navigateTo(filterHash(trigger.dataset.filter), { clearSearch: true });
      break;
    case 'clear-search':
      clearSearchState();
      state.page = 1;
      renderContent();
      break;
    case 'reset-filters':
      state.page = 1;
      navigateTo('#/projects', { clearSearch: true });
      break;
    case 'page': {
      const nextPage = Number(trigger.dataset.page);
      if (Number.isInteger(nextPage) && nextPage >= 1) {
        state.page = nextPage;
        renderContent();
        scrollToLedger();
      }
      break;
    }
    case 'retry':
      loadProjects({ initial: true });
      break;
    default:
      break;
  }
}

function handleSortChange(event) {
  if (!refs || !event.target || event.target.id !== 'sortSelect') return;
  const value = event.target.value;
  if (!SORT_OPTIONS.some((option) => option.value === value)) return;
  state.sort = value;
  state.page = 1;
  pendingPage = null;
  renderContent();
  const select = document.getElementById('sortSelect');
  if (select) select.focus({ preventScroll: true });
}

function scrollToLedger() {
  const ledger = document.getElementById('ledgerCard');
  if (!ledger) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const top = ledger.getBoundingClientRect().top + window.scrollY - 92;
  window.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
}

/* ---------------------------------------------------------------------- */
/* Post-mutation refreshes                                                 */
/* ---------------------------------------------------------------------- */

async function handleProjectSaved(saved, isEdit) {
  if (!refs) return;
  let target = saved;

  try {
    const data = await api.listProjects();
    if (!refs) return;
    state.projects = Array.isArray(data.projects) ? data.projects : [];
    target = state.projects.find((project) => project.id === saved.id) || saved;
  } catch (error) {
    if (!refs) return;
    if (error instanceof ApiError && error.status === 401) {
      handleAuthLoss();
      return;
    }
    if (isEdit) {
      const index = state.projects.findIndex((project) => project.id === saved.id);
      if (index >= 0) state.projects[index] = saved;
    } else {
      state.projects = [saved, ...state.projects.filter((project) => project.id !== saved.id)];
    }
    toast('Project saved, but the list could not be refreshed.', 'info');
  }

  state.loading = false;
  state.loadError = '';

  const query = state.search.trim();
  const visibleHere = state.view === 'overview'
    || (matchesFilter(target, state.filter) && matchesSearch(target, query));

  if (visibleHere) {
    const shouldFlash = isEdit && state.view === 'projects';
    state.highlightId = shouldFlash ? target.id : null;
    if (shouldFlash) scheduleHighlightClear();
    updateChrome();
    enforcePageBounds();
    updateNav();
    renderContent();
  } else {
    goToProjectInAll(target.id);
  }
}

function goToProjectInAll(projectId) {
  if (!refs) return;
  clearSearchState();
  const sorted = sortProjects(state.projects, state.sort);
  const index = sorted.findIndex((project) => project.id === projectId);
  const page = index >= 0 ? Math.floor(index / PAGE_SIZE) + 1 : 1;

  state.loading = false;
  state.loadError = '';
  state.highlightId = projectId;
  scheduleHighlightClear();
  updateChrome();
  navigateTo('#/projects', { page });
}

async function handleProjectDeleted(project) {
  if (!refs) return;
  state.highlightId = null;

  try {
    const data = await api.listProjects();
    if (!refs) return;
    state.projects = Array.isArray(data.projects) ? data.projects : [];
  } catch (error) {
    if (!refs) return;
    if (error instanceof ApiError && error.status === 401) {
      handleAuthLoss();
      return;
    }
    state.projects = state.projects.filter((item) => item.id !== project.id);
    toast('Project deleted, but the list could not be refreshed.', 'info');
  }

  updateChrome();
  enforcePageBounds();
  updateNav();
  renderContent();
}

function handleExternalDelete() {
  if (!refs) return;
  state.highlightId = null;
  loadProjects({ initial: state.projects.length === 0 });
}

/* ---------------------------------------------------------------------- */
/* Auth events                                                             */
/* ---------------------------------------------------------------------- */

async function handleLogout() {
  if (!refs) return;
  const button = refs.logoutBtn;
  if (button.disabled) return;
  button.disabled = true;

  try {
    await api.logout();
  } catch (error) {
    if (refs) {
      button.disabled = false;
      toast((error && error.message) || 'Could not sign out. Please try again.', 'error');
    }
    return;
  }

  const notify = callbacks.onSignedOut;
  stopApp();
  if (notify) notify('signed-out');
}

function handleAuthLoss() {
  const notify = callbacks.onSignedOut;
  stopApp();
  if (notify) notify('expired');
}

/* ---------------------------------------------------------------------- */
/* Keyboard shortcuts                                                      */
/* ---------------------------------------------------------------------- */

function handleGlobalKeydown(event) {
  if (!refs || !state.user || isModalOpen()) return;

  if (event.key === 'Escape') {
    if (state.sidebarOpen) {
      closeSidebar({ restoreFocus: true });
      return;
    }
    if (document.activeElement === refs.globalSearch && refs.globalSearch.value) {
      event.preventDefault();
      handleSearchClear();
    }
    return;
  }

  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const active = document.activeElement;
    const tag = active && active.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (active && active.isContentEditable);
    if (!typing) {
      event.preventDefault();
      refs.globalSearch.focus();
      refs.globalSearch.select();
    }
  }
}
