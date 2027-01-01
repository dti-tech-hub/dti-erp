// Formatting, validation and project helpers shared across the app.

export const PAGE_SIZE = 8;
export const MAX_AMOUNT_PAISE = 9_999_999_999_999;

const inrWhole = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const inrPaise = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(paise) {
  const value = (Number(paise) || 0) / 100;
  // Whole rupee amounts stay compact (₹45,000); any paise shows both decimals (₹45,000.50).
  const hasPaise = Math.round(Math.abs(value) * 100) % 100 !== 0;
  return (hasPaise ? inrPaise : inrWhole).format(value).replace(/\u00a0/g, ' ');
}

/** Convert an input string like "12,500.50" into integer paise. */
export function parseAmountToPaise(raw) {
  let text = String(raw ?? '').trim().replace(/,/g, '').replace(/^₹\s*/, '');
  if (text === '') return { ok: false, reason: 'empty', paise: 0 };
  if (!/^\d{1,10}(\.\d{0,2})?$/.test(text)) return { ok: false, reason: 'format', paise: 0 };
  const [whole, frac = ''] = text.split('.');
  const paise = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(paise) || paise > MAX_AMOUNT_PAISE) {
    return { ok: false, reason: 'range', paise: 0 };
  }
  return { ok: true, reason: '', paise };
}

/** Integer paise -> plain editable value (no currency symbol, no grouping). */
export function paiseToInput(paise) {
  const whole = Math.floor(paise / 100);
  const frac = paise % 100;
  if (!frac) return String(whole);
  return `${whole}.${String(frac).padStart(2, '0').replace(/0$/, '')}`;
}

/** Integer paise -> grouped editable value, e.g. 45,000 or 12,500.50. */
export function paiseToGroupedInput(paise) {
  const whole = Math.floor(paise / 100);
  const frac = paise % 100;
  const grouped = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(whole);
  if (!frac) return grouped;
  return `${grouped}.${String(frac).padStart(2, '0').replace(/0$/, '')}`;
}

export function escapeHTML(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function initialsOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

export function projectCode(id) {
  return `PRJ-${String(id).padStart(4, '0')}`;
}

export function avatarTone(id) {
  return `tone-${((Number(id) || 0) - 1 + 6) % 6}`;
}

export function formatDate(iso, { year = true } = {}) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    ...(year ? { year: 'numeric' } : {}),
  });
}

export function longDate(date = new Date()) {
  return date.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function computeSummary(projects) {
  let totalPaise = 0;
  let paidPaise = 0;
  let paidCount = 0;
  let dueCount = 0;
  let unpaidCount = 0;
  let partialCount = 0;

  for (const project of projects) {
    totalPaise += project.fullPaymentPaise;
    paidPaise += project.paidPaise;
    if (project.balancePaise === 0) paidCount += 1;
    else {
      dueCount += 1;
      if (project.paidPaise === 0) unpaidCount += 1;
      else partialCount += 1;
    }
  }

  const outstandingPaise = Math.max(0, totalPaise - paidPaise);
  // Floor the percentage so 100% is shown only when nothing is outstanding.
  let percent = totalPaise > 0 ? Math.floor((paidPaise / totalPaise) * 100) : 0;
  if (totalPaise > 0 && outstandingPaise === 0) percent = 100;
  if (outstandingPaise > 0) percent = Math.min(percent, 99);

  return {
    count: projects.length,
    totalPaise,
    paidPaise,
    outstandingPaise,
    paidCount,
    dueCount,
    unpaidCount,
    partialCount,
    percent: Math.max(0, Math.min(100, percent)),
  };
}

export function matchesSearch(project, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    project.projectName,
    project.name,
    projectCode(project.id),
    project.status,
  ].join(' ').toLowerCase();
  return q.split(/\s+/).every((term) => haystack.includes(term));
}

export function matchesFilter(project, filter) {
  switch (filter) {
    case 'due':
      return project.balancePaise > 0;
    case 'unpaid':
      return project.status === 'unpaid';
    case 'partial':
      return project.status === 'partial';
    case 'paid':
      return project.status === 'paid';
    default:
      return true;
  }
}

export function sortProjects(projects, sortKey) {
  const list = [...projects];
  switch (sortKey) {
    case 'oldest':
      return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
    case 'balance-desc':
      return list.sort((a, b) => b.balancePaise - a.balancePaise || b.id - a.id);
    case 'full-desc':
      return list.sort((a, b) => b.fullPaymentPaise - a.fullPaymentPaise || b.id - a.id);
    case 'name-asc':
      return list.sort((a, b) => a.projectName.localeCompare(b.projectName, 'en', { sensitivity: 'base' }));
    case 'newest':
    default:
      return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
  }
}

export const STATUS_META = {
  paid: { label: 'Paid', pill: 'paid' },
  partial: { label: 'Partial', pill: 'partial' },
  unpaid: { label: 'Unpaid', pill: 'unpaid' },
};

export const FILTER_LABELS = {
  all: 'All Projects',
  due: 'Payment Due',
  unpaid: 'Unpaid',
  partial: 'Partial',
  paid: 'Paid in Full',
};

export const SORT_OPTIONS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'balance-desc', label: 'Balance: high to low' },
  { value: 'full-desc', label: 'Full payment: high to low' },
  { value: 'name-asc', label: 'Project name: A–Z' },
];

export function statusPill(status) {
  const meta = STATUS_META[status] || STATUS_META.unpaid;
  return `<span class="status-pill ${meta.pill}"><i aria-hidden="true"></i>${meta.label}</span>`;
}

export function debounce(fn, wait = 180) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}
