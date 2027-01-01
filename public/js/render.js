// Pure view templates for the DTI ERP workspace.

import { icon } from './icons.js';
import {
  PAGE_SIZE,
  FILTER_LABELS,
  SORT_OPTIONS,
  formatINR,
  escapeHTML,
  initialsOf,
  projectCode,
  avatarTone,
  greeting,
  computeSummary,
  matchesFilter,
  matchesSearch,
  sortProjects,
  statusPill,
} from './utils.js';

function plural(count, singular, pluralForm = `${singular}s`) {
  return count === 1 ? singular : pluralForm;
}

function renderPageHead({ eyebrow, title, subtitle }) {
  return `
    <header class="page-head">
      <div>
        <p class="page-eyebrow">${eyebrow}</p>
        <h1 class="page-title">${title}</h1>
        <p class="page-sub">${subtitle}</p>
      </div>
      <div class="page-head-actions">
        <button class="btn btn-primary" type="button" data-action="add-project">
          ${icon('plus')}<span>Add Project</span>
        </button>
      </div>
    </header>`;
}

/* ------------------------------ Loading / error ------------------------- */

export function renderSkeleton() {
  const cards = Array.from({ length: 4 }, () => `
    <div class="sk-card">
      <div class="skeleton" style="width:38px;height:38px;border-radius:11px"></div>
      <div class="skeleton" style="width:72%;height:26px;margin-top:20px;border-radius:8px"></div>
      <div class="skeleton sk-line" style="width:84%;margin-top:17px"></div>
    </div>`).join('');

  const rows = Array.from({ length: 4 }, () => `
    <div class="sk-table-row">
      <div class="skeleton" style="width:36px;height:36px;border-radius:10px;flex:none"></div>
      <div class="skeleton sk-line" style="flex:1;max-width:250px"></div>
      <div class="skeleton sk-line" style="width:86px"></div>
      <div class="skeleton sk-line" style="width:64px"></div>
    </div>`).join('');

  return `
    <div class="page-head">
      <div>
        <div class="skeleton sk-line" style="width:116px;height:10px"></div>
        <div class="skeleton" style="width:300px;max-width:70vw;height:32px;margin-top:13px;border-radius:9px"></div>
        <div class="skeleton sk-line" style="width:370px;max-width:85vw;margin-top:13px"></div>
      </div>
      <div class="skeleton" style="width:132px;height:44px;border-radius:12px"></div>
    </div>
    <div class="stats-grid">${cards}</div>
    <div class="sk-panel">
      <div class="skeleton" style="width:176px;height:18px"></div>
      <div class="skeleton sk-line" style="width:260px;max-width:80%;margin-top:10px"></div>
      <div style="margin-top:20px">${rows}</div>
    </div>`;
}

export function renderErrorState(message) {
  return `
    <div class="error-state">
      <div class="error-mark" aria-hidden="true">${icon('alertTriangle')}</div>
      <h2>We couldn't load your workspace</h2>
      <p>${escapeHTML(message || 'Please check your connection and try again.')}</p>
      <button class="btn btn-primary" type="button" data-action="retry">${icon('refresh')}<span>Try again</span></button>
    </div>`;
}

/* --------------------------------- Stats -------------------------------- */

function renderStats(summary) {
  const { count, totalPaise, paidPaise, outstandingPaise, paidCount, dueCount, percent } = summary;

  let outstandingFoot;
  if (dueCount > 0) {
    outstandingFoot = `
      <span>${dueCount} ${plural(dueCount, 'project')} awaiting payment</span>
      <button type="button" class="stat-link" data-action="goto" data-href="#/projects/due">View due ${icon('arrowRight')}</button>`;
  } else if (count > 0) {
    outstandingFoot = `<span>Everything collected</span><span class="stat-settled">${icon('check')}All settled</span>`;
  } else {
    outstandingFoot = '<span>No outstanding balances</span>';
  }

  return `
    <section class="stats-grid" aria-label="Portfolio summary">
      <article class="stat-card">
        <div class="stat-head">
          <span class="stat-icon blue" aria-hidden="true">${icon('layers')}</span>
          <span class="stat-label">Total Projects</span>
        </div>
        <div class="stat-value" title="${count}">${count}</div>
        <div class="stat-foot">
          <span>${paidCount} paid in full</span>
          <i class="sep-dot" aria-hidden="true"></i>
          <span>${dueCount} with balance</span>
        </div>
      </article>

      <article class="stat-card">
        <div class="stat-head">
          <span class="stat-icon violet" aria-hidden="true">${icon('wallet')}</span>
          <span class="stat-label">Total Contract Value</span>
        </div>
        <div class="stat-value" title="${formatINR(totalPaise)}">${formatINR(totalPaise)}</div>
        <div class="stat-foot"><span>${count} ${plural(count, 'project')} on record</span></div>
      </article>

      <article class="stat-card">
        <div class="stat-head">
          <span class="stat-icon emerald" aria-hidden="true">${icon('trendingUp')}</span>
          <span class="stat-label">Total Collected</span>
        </div>
        <div class="stat-value" title="${formatINR(paidPaise)}">${formatINR(paidPaise)}</div>
        <div class="stat-foot">
          <span class="mini-bar" aria-hidden="true"><i style="width:${percent}%"></i></span>
          <span>${percent}% of total value</span>
        </div>
      </article>

      <article class="stat-card stat-card-dark">
        <span class="stat-orb" aria-hidden="true"></span>
        <div class="stat-head">
          <span class="stat-icon glass" aria-hidden="true">${icon('hourglass')}</span>
          <span class="stat-label">Outstanding Balance</span>
        </div>
        <div class="stat-value" title="${formatINR(outstandingPaise)}">${formatINR(outstandingPaise)}</div>
        <div class="stat-foot">${outstandingFoot}</div>
      </article>
    </section>`;
}

/* ------------------------------ Empty blocks ---------------------------- */

function renderEmptyProjects({ compact = false } = {}) {
  return `
    <div class="empty-state${compact ? ' compact' : ''}">
      <div class="empty-art" aria-hidden="true">${icon('inbox')}</div>
      <h3>No projects yet</h3>
      <p>Add your first project to start tracking contract value, payments received and outstanding balances.</p>
      <button type="button" class="btn btn-primary" data-action="add-project">
        ${icon('plus')}<span>Add your first project</span>
      </button>
    </div>`;
}

/* ------------------------------- Overview ------------------------------- */

function recentRow(project) {
  const title = escapeHTML(project.projectName);
  const balanceClass = project.balancePaise > 0 ? 'due-text' : 'settled-text';
  return `
    <tr>
      <td>
        <button type="button" class="project-open" data-action="edit" data-id="${project.id}" title="Edit ${title}">
          <span class="project-cell">
            <span class="avatar ${avatarTone(project.id)}" aria-hidden="true">${escapeHTML(initialsOf(project.projectName))}</span>
            <span class="project-cell-text">
              <strong>${title}</strong>
              <span>${escapeHTML(project.name)}</span>
            </span>
          </span>
        </button>
      </td>
      <td class="num money">${formatINR(project.fullPaymentPaise)}</td>
      <td class="num money">${formatINR(project.paidPaise)}</td>
      <td class="num money ${balanceClass}">${formatINR(project.balancePaise)}</td>
      <td>${statusPill(project.status)}</td>
    </tr>`;
}

function recentMobileItem(project) {
  const title = escapeHTML(project.projectName);
  const balanceClass = project.balancePaise > 0 ? 'due-text' : 'settled-text';
  return `
    <button type="button" class="recent-mobile-item" data-action="edit" data-id="${project.id}" title="Edit ${title}">
      <span class="avatar ${avatarTone(project.id)}" aria-hidden="true">${escapeHTML(initialsOf(project.projectName))}</span>
      <span class="rm-main">
        <strong>${title}</strong>
        <span>${escapeHTML(project.name)} · ${projectCode(project.id)}</span>
      </span>
      <span class="rm-right">
        <span class="rm-balance ${balanceClass}">${formatINR(project.balancePaise)}</span>
        ${statusPill(project.status)}
      </span>
    </button>`;
}

function renderPaymentOverview(summary) {
  const { count, paidPaise, outstandingPaise, dueCount, percent } = summary;
  const trackColor = paidPaise > 0 ? '#f4c35f' : '#e9eef6';

  let note;
  if (count === 0) {
    note = `<div class="pay-note"><span class="pay-note-dot" aria-hidden="true"></span><span>Add your first project to see your collection progress here.</span></div>`;
  } else if (outstandingPaise === 0) {
    note = `<div class="pay-note good"><span class="pay-note-dot" aria-hidden="true"></span><span><strong>Fully collected.</strong> Every project is paid in full.</span></div>`;
  } else {
    note = `<div class="pay-note"><span class="pay-note-dot" aria-hidden="true"></span><span><strong>${formatINR(outstandingPaise)}</strong> is still to be collected across ${dueCount} ${plural(dueCount, 'project')}.</span></div>`;
  }

  return `
    <section class="panel pay-panel" aria-labelledby="payTitle">
      <div class="panel-head">
        <div>
          <h2 id="payTitle">Payment overview</h2>
          <p>How collections are tracking overall.</p>
        </div>
      </div>
      <div class="pay-body">
        <div class="donut" style="--pct:${percent};--track:${trackColor}" role="img" aria-label="${percent}% of total contract value collected">
          <div class="donut-center"><strong>${percent}%</strong><span>Collected</span></div>
        </div>
        <div class="pay-legend">
          <div class="legend-item">
            <span class="legend-dot collected" aria-hidden="true"></span>
            <div class="legend-text"><span>Collected</span><strong title="${formatINR(paidPaise)}">${formatINR(paidPaise)}</strong></div>
          </div>
          <div class="legend-item">
            <span class="legend-dot pending" aria-hidden="true"></span>
            <div class="legend-text"><span>Outstanding</span><strong title="${formatINR(outstandingPaise)}">${formatINR(outstandingPaise)}</strong></div>
          </div>
        </div>
      </div>
      ${note}
    </section>`;
}

function renderTopPending(projects, summary) {
  const dueProjects = sortProjects(projects.filter((p) => p.balancePaise > 0), 'balance-desc').slice(0, 3);
  let body;

  if (projects.length === 0) {
    body = `
      <div class="mini-empty">
        <span class="settled-icon" aria-hidden="true">${icon('inbox')}</span>
        <h3>Nothing pending yet</h3>
        <p>Once you add projects, the largest outstanding balances will show up here.</p>
      </div>`;
  } else if (dueProjects.length === 0) {
    body = `
      <div class="settled-state">
        <span class="settled-icon" aria-hidden="true">${icon('checkCircle')}</span>
        <h3>All payments collected</h3>
        <p>Every project is paid in full. There is nothing left to collect.</p>
      </div>`;
  } else {
    body = `<div class="pending-list">${dueProjects.map((project) => {
      const title = escapeHTML(project.projectName);
      const paidPercent = Math.max(0, Math.min(100, Math.round((project.paidPaise / project.fullPaymentPaise) * 100)));
      return `
        <button type="button" class="pending-item" data-action="edit" data-id="${project.id}" title="Edit ${title}">
          <span class="avatar ${avatarTone(project.id)}" aria-hidden="true">${escapeHTML(initialsOf(project.projectName))}</span>
          <span class="pending-main">
            <span class="pending-top"><strong>${title}</strong><b>${formatINR(project.balancePaise)}</b></span>
            <span class="pending-sub"><span>${escapeHTML(project.name)}</span><span>${paidPercent}% paid</span></span>
            <span class="pending-bar" aria-hidden="true"><i style="width:${paidPercent}%"></i></span>
          </span>
        </button>`;
    }).join('')}</div>`;
  }

  return `
    <section class="panel pending-panel" aria-labelledby="pendingTitle">
      <div class="panel-head">
        <div>
          <h2 id="pendingTitle">Top pending payments</h2>
          <p>Largest balances still to collect.</p>
        </div>
        ${summary.dueCount > 0 ? `<button type="button" class="text-link" data-action="goto" data-href="#/projects/due">View all ${icon('arrowRight')}</button>` : ''}
      </div>
      ${body}
    </section>`;
}

export function renderOverview({ user, projects }) {
  const summary = computeSummary(projects);
  const latest = sortProjects(projects, 'newest').slice(0, 5);
  const firstName = String((user && user.displayName) || 'Admin').trim().split(/\s+/).pop() || 'Admin';

  const recentBody = projects.length === 0
    ? renderEmptyProjects({ compact: true })
    : `
      <div class="table-wrap recent-table-wrap">
        <table class="data-table recent-table" aria-label="Recent projects">
          <thead>
            <tr>
              <th>Project / Name</th>
              <th class="num">Full payment</th>
              <th class="num">Paid</th>
              <th class="num">Balance</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>${latest.map(recentRow).join('')}</tbody>
        </table>
      </div>
      <div class="recent-mobile">${latest.map(recentMobileItem).join('')}</div>`;

  const recentPanel = `
    <section class="panel recent-panel" aria-labelledby="recentTitle">
      <div class="panel-head">
        <div>
          <h2 id="recentTitle">Recent projects</h2>
          <p>The latest additions to your project ledger.</p>
        </div>
        ${projects.length > 0 ? `<button type="button" class="text-link" data-action="goto" data-href="#/projects">View all ${icon('arrowRight')}</button>` : ''}
      </div>
      ${recentBody}
    </section>`;

  return `
    ${renderPageHead({
      eyebrow: 'Workspace overview',
      title: `${escapeHTML(greeting())}, ${escapeHTML(firstName)}`,
      subtitle: "Here's a clear picture of your projects, collections and outstanding balances.",
    })}
    ${renderStats(summary)}
    <div class="overview-grid">
      ${recentPanel}
      <div class="overview-side">
        ${renderPaymentOverview(summary)}
        ${renderTopPending(projects, summary)}
      </div>
    </div>`;
}

/* -------------------------------- Ledger -------------------------------- */

const HEADINGS = {
  all: ['All Projects', 'Every project, contract value and payment in one organised ledger.'],
  due: ['Payment Due', 'Projects that still have an outstanding balance to collect.'],
  unpaid: ['Unpaid Projects', 'Projects where no payment has been received yet.'],
  partial: ['Partially Paid Projects', 'Projects with some payment received and a balance still due.'],
  paid: ['Paid in Full', 'Fully collected projects with zero balance remaining.'],
};

function renderLedgerRow(project, highlightId) {
  const title = escapeHTML(project.projectName);
  const client = escapeHTML(project.name);
  const balanceClass = project.balancePaise > 0 ? 'due-text' : 'settled-text';
  return `
    <tr class="${project.id === highlightId ? 'row-highlight' : ''}" data-project-row="${project.id}">
      <td>
        <div class="project-cell">
          <span class="avatar ${avatarTone(project.id)}" aria-hidden="true">${escapeHTML(initialsOf(project.projectName))}</span>
          <div class="project-cell-text">
            <strong title="${title}">${title}</strong>
            <span>${projectCode(project.id)}${project.isSample ? '<em class="sample-tag">Sample</em>' : ''}</span>
          </div>
        </div>
      </td>
      <td><span class="client-cell" title="${client}">${client}</span></td>
      <td class="num money">${formatINR(project.fullPaymentPaise)}</td>
      <td class="num money">${formatINR(project.paidPaise)}</td>
      <td class="num money ${balanceClass}">${formatINR(project.balancePaise)}</td>
      <td>${statusPill(project.status)}</td>
      <td class="cell-actions">
        <button type="button" class="row-action" data-action="edit" data-id="${project.id}" aria-label="Edit ${title}" title="Edit project">${icon('edit')}</button>
        <button type="button" class="row-action danger" data-action="delete" data-id="${project.id}" aria-label="Delete ${title}" title="Delete project">${icon('trash')}</button>
      </td>
    </tr>`;
}

function renderProjectCard(project, highlightId) {
  const title = escapeHTML(project.projectName);
  const client = escapeHTML(project.name);
  return `
    <article class="project-card${project.id === highlightId ? ' row-highlight' : ''}" data-project-card="${project.id}">
      <div class="pc-head">
        <span class="avatar ${avatarTone(project.id)}" aria-hidden="true">${escapeHTML(initialsOf(project.projectName))}</span>
        <div class="pc-title">
          <strong>${title}</strong>
          <span>${projectCode(project.id)}${project.isSample ? '<em class="sample-tag">Sample</em>' : ''}</span>
        </div>
        ${statusPill(project.status)}
      </div>
      <div class="pc-name"><span>Name</span><strong>${client}</strong></div>
      <div class="pc-money">
        <div><span>Full payment</span><strong title="${formatINR(project.fullPaymentPaise)}">${formatINR(project.fullPaymentPaise)}</strong></div>
        <div><span>Paid</span><strong class="paid" title="${formatINR(project.paidPaise)}">${formatINR(project.paidPaise)}</strong></div>
        <div><span>Balance</span><strong class="${project.balancePaise > 0 ? 'due' : 'settled'}" title="${formatINR(project.balancePaise)}">${formatINR(project.balancePaise)}</strong></div>
      </div>
      <div class="pc-actions">
        <button type="button" class="btn btn-soft btn-sm" data-action="edit" data-id="${project.id}">${icon('edit')}<span>Edit</span></button>
        <button type="button" class="btn btn-danger-soft btn-sm" data-action="delete" data-id="${project.id}">${icon('trash')}<span>Delete</span></button>
      </div>
    </article>`;
}

function pageNumbers(current, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index + 1);
  const wanted = new Set([1, pages, current, current - 1, current + 1]);
  if (current <= 3) [2, 3, 4].forEach((n) => wanted.add(n));
  if (current >= pages - 2) [pages - 3, pages - 2, pages - 1].forEach((n) => wanted.add(n));
  const sorted = [...wanted].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const out = [];
  let previous = 0;
  for (const n of sorted) {
    if (n - previous > 1) out.push('…');
    out.push(n);
    previous = n;
  }
  return out;
}

function renderPagination(current, pages) {
  const parts = pageNumbers(current, pages).map((item) => {
    if (item === '…') return '<span class="page-ellipsis" aria-hidden="true">…</span>';
    const active = item === current;
    return `<button type="button" class="page-btn${active ? ' is-active' : ''}" data-action="page" data-page="${item}" aria-label="Page ${item}"${active ? ' aria-current="page"' : ''}>${item}</button>`;
  }).join('');

  return `
    <nav class="pagination" aria-label="Project pages">
      <button type="button" class="page-btn" data-action="page" data-page="${current - 1}" aria-label="Previous page"${current <= 1 ? ' disabled' : ''}>${icon('chevronLeft')}</button>
      ${parts}
      <button type="button" class="page-btn" data-action="page" data-page="${current + 1}" aria-label="Next page"${current >= pages ? ' disabled' : ''}>${icon('chevronRight')}</button>
    </nav>`;
}

export function renderProjects({ projects, filter, search, sort, page, highlightId }) {
  const summary = computeSummary(projects);
  const query = String(search || '').trim();
  const safeFilter = HEADINGS[filter] ? filter : 'all';
  const [title, subtitle] = HEADINGS[safeFilter];

  const filtered = sortProjects(
    projects.filter((project) => matchesFilter(project, safeFilter) && matchesSearch(project, query)),
    sort
  );
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, Number(page) || 1), pages);
  const start = (safePage - 1) * PAGE_SIZE;
  const items = filtered.slice(start, start + PAGE_SIZE);

  const filterDefs = [
    ['all', 'All', projects.length],
    ['due', 'Payment due', summary.dueCount],
    ['unpaid', 'Unpaid', summary.unpaidCount],
    ['partial', 'Partial', summary.partialCount],
    ['paid', 'Paid', summary.paidCount],
  ];
  const chips = filterDefs.map(([value, label, count]) => {
    const active = safeFilter === value;
    return `<button type="button" class="filter-chip${active ? ' is-active' : ''}" data-action="filter" data-filter="${value}" aria-pressed="${active}">${label} <span>${count}</span></button>`;
  }).join('');

  const sortOptions = SORT_OPTIONS.map((option) => (
    `<option value="${option.value}"${option.value === sort ? ' selected' : ''}>${escapeHTML(option.label)}</option>`
  )).join('');

  const hasActiveFilter = safeFilter !== 'all' || Boolean(query);
  const countChip = hasActiveFilter ? `${total} of ${projects.length}` : `${projects.length}`;

  const searchNote = query
    ? `<span class="search-note">${icon('search')}<span>Search: <strong>“${escapeHTML(query)}”</strong></span><button type="button" data-action="clear-search" aria-label="Clear search">${icon('x')}</button></span>`
    : '';

  let body;
  if (projects.length === 0) {
    body = renderEmptyProjects();
  } else if (total === 0) {
    const emptyTitle = query ? 'No matching projects' : 'No projects in this view';
    let emptyCopy;
    if (query && safeFilter !== 'all') {
      emptyCopy = `We couldn't find a project matching “${escapeHTML(query)}” under ${escapeHTML(FILTER_LABELS[safeFilter] || 'this filter')}. Try a different search or clear the filters.`;
    } else if (query) {
      emptyCopy = `We couldn't find a project matching “${escapeHTML(query)}”. Check the spelling or try searching by project name, client name or project code.`;
    } else {
      emptyCopy = `No projects currently match “${escapeHTML(FILTER_LABELS[safeFilter] || 'this filter')}”. Try another payment status or view all projects.`;
    }
    const buttonLabel = query ? (safeFilter !== 'all' ? 'Clear search & filters' : 'Clear search') : 'View all projects';
    body = `
      <div class="empty-state">
        <div class="empty-art" aria-hidden="true">${icon('search')}</div>
        <h3>${emptyTitle}</h3>
        <p>${emptyCopy}</p>
        <button type="button" class="btn btn-secondary" data-action="reset-filters">${buttonLabel}</button>
      </div>`;
  } else {
    const rows = items.map((project) => renderLedgerRow(project, highlightId)).join('');
    const cards = items.map((project) => renderProjectCard(project, highlightId)).join('');
    const from = start + 1;
    const to = start + items.length;
    const pagination = pages > 1 ? renderPagination(safePage, pages) : '';
    const searchSuffix = query ? ` matching “${escapeHTML(query)}”` : '';
    body = `
      <div class="table-wrap">
        <table class="data-table ledger-table" aria-label="Project ledger">
          <thead>
            <tr>
              <th>Project</th>
              <th>Name</th>
              <th class="num">Full payment</th>
              <th class="num">Paid</th>
              <th class="num">Balance</th>
              <th>Status</th>
              <th class="cell-actions"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div class="mobile-cards">${cards}</div>
      <footer class="ledger-foot">
        <p>Showing <strong>${from}–${to}</strong> of <strong>${total}</strong> ${plural(total, 'project')}${searchSuffix}</p>
        ${pagination}
      </footer>`;
  }

  return `
    ${renderPageHead({
      eyebrow: 'Project ledger',
      title,
      subtitle,
    })}
    ${renderStats(summary)}
    <section class="panel ledger-panel" id="ledgerCard" aria-labelledby="ledgerTitle">
      <div class="ledger-head">
        <div>
          <h2 id="ledgerTitle">Project records <span class="count-chip">${countChip}</span></h2>
          <p>Search, filter and manage every project's payment details.</p>
        </div>
        <label class="sort-control">
          ${icon('sort')}
          <select id="sortSelect" aria-label="Sort projects">${sortOptions}</select>
          ${icon('chevronDown', 'select-chevron')}
        </label>
      </div>
      <div class="filter-row">
        <div class="filter-chips" role="group" aria-label="Filter projects by payment status">${chips}</div>
        ${searchNote}
      </div>
      ${body}
    </section>`;
}
