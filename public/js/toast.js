// Non-blocking toast notifications.

import { icon } from './icons.js';

const ICONS = { success: 'checkCircle', error: 'alertTriangle', info: 'info' };
let region = null;

export function mountToasts(element) {
  region = element;
}

export function toast(message, type = 'success', { duration = 4200 } = {}) {
  if (!region) return;
  const kind = ICONS[type] ? type : 'info';

  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.innerHTML = `
    <span class="toast-ico" aria-hidden="true">${icon(ICONS[kind])}</span>
    <span class="toast-msg"></span>
    <button type="button" class="toast-close" aria-label="Dismiss notification">${icon('x')}</button>`;
  el.querySelector('.toast-msg').textContent = String(message || '');

  const remove = () => {
    if (!el.isConnected || el.classList.contains('is-leaving')) return;
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 240);
  };

  el.querySelector('.toast-close').addEventListener('click', remove);

  const visible = region.querySelectorAll('.toast:not(.is-leaving)');
  if (visible.length >= 3) visible[0].remove();

  region.appendChild(el);
  setTimeout(remove, duration);
}

export function clearToasts() {
  if (region) region.innerHTML = '';
}
