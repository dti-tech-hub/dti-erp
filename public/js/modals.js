// Project form dialog + delete confirmation dialog.

import { api, ApiError } from './api.js';
import { icon } from './icons.js';
import {
  formatINR,
  escapeHTML,
  parseAmountToPaise,
  paiseToGroupedInput,
  projectCode,
} from './utils.js';

const modalRoot = document.getElementById('modalRoot');
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let activeModal = null;
let modalBusy = false;
let lastFocusedEl = null;
let els = null;

export function isModalOpen() {
  return Boolean(modalRoot && modalRoot.querySelector('.modal'));
}

export function requestCloseModal() {
  if (!activeModal || modalBusy) return;
  closeModal();
}

export function closeModal({ restoreFocus = true } = {}) {
  if (!modalRoot) return;
  const hadModal = Boolean(modalRoot.querySelector('.modal'));
  modalRoot.innerHTML = '';
  document.body.classList.remove('modal-open');
  activeModal = null;
  modalBusy = false;
  els = null;
  if (hadModal && restoreFocus && lastFocusedEl && document.contains(lastFocusedEl)) {
    try {
      lastFocusedEl.focus({ preventScroll: true });
    } catch {
      // Element is no longer focusable; nothing else to do.
    }
  }
  lastFocusedEl = null;
}

function showLayer(html) {
  lastFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  document.body.classList.add('modal-open');
  modalRoot.innerHTML = html;
  const overlay = modalRoot.querySelector('.modal-overlay');
  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) requestCloseModal();
  });
  overlay.addEventListener('click', (event) => {
    const closer = event.target.closest('[data-modal-close]');
    if (closer && overlay.contains(closer)) requestCloseModal();
  });
  return overlay;
}

function setBusy(busy) {
  modalBusy = busy;
  if (!modalRoot) return;
  modalRoot.querySelectorAll('[data-modal-close]').forEach((button) => {
    button.disabled = busy;
  });
}

function setButtonLoading(button, loading, loadingLabel) {
  if (!button) return;
  const label = button.querySelector('.btn-label');
  if (loading) {
    if (label) {
      button.dataset.idleLabel = label.textContent;
      label.textContent = loadingLabel;
    }
    button.classList.add('is-loading');
    button.disabled = true;
  } else {
    if (label && button.dataset.idleLabel) {
      label.textContent = button.dataset.idleLabel;
      delete button.dataset.idleLabel;
    }
    button.classList.remove('is-loading');
    button.disabled = false;
  }
}

document.addEventListener('keydown', (event) => {
  if (!isModalOpen()) return;

  if (event.key === 'Escape') {
    event.preventDefault();
    requestCloseModal();
    return;
  }

  if (event.key !== 'Tab') return;
  const modal = modalRoot.querySelector('.modal');
  if (!modal) return;
  const focusable = Array.from(modal.querySelectorAll(FOCUSABLE)).filter((node) => node.getClientRects().length > 0);
  if (!focusable.length) {
    event.preventDefault();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const current = document.activeElement;

  if (event.shiftKey) {
    if (current === first || !modal.contains(current)) {
      event.preventDefault();
      last.focus();
    }
  } else if (current === last || !modal.contains(current)) {
    event.preventDefault();
    first.focus();
  }
});

/* ---------------------------------------------------------------------- */
/* Add / Edit project                                                      */
/* ---------------------------------------------------------------------- */

function setFieldError(key, message) {
  if (!els) return;
  const wrap = els.fields[key];
  if (!wrap) return;
  const errorEl = wrap.querySelector('.field-error');
  const input = wrap.querySelector('input');
  if (errorEl) errorEl.textContent = message || '';
  wrap.classList.toggle('has-error', Boolean(message));
  if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
}

function setFieldErrors(errors) {
  if (!els) return;
  Object.keys(els.fields).forEach((key) => {
    setFieldError(key, errors && errors[key] ? errors[key] : '');
  });
}

function showFormAlert(message) {
  if (!els) return;
  els.alert.textContent = message;
  els.alert.hidden = false;
}

function hideFormAlert() {
  if (!els) return;
  els.alert.hidden = true;
  els.alert.textContent = '';
}

function readProjectForm() {
  const errors = {};

  const projectName = els.projectName.value.trim().replace(/\s+/g, ' ');
  if (!projectName) errors.projectName = 'Project name is required.';
  else if (projectName.length > 80) errors.projectName = 'Project name must be 80 characters or fewer.';

  const name = els.name.value.trim().replace(/\s+/g, ' ');
  if (!name) errors.name = 'Name is required.';
  else if (name.length > 80) errors.name = 'Name must be 80 characters or fewer.';

  const fullParsed = parseAmountToPaise(els.full.value);
  let fullPaymentPaise = 0;
  if (!fullParsed.ok) {
    if (fullParsed.reason === 'empty') errors.fullPaymentPaise = 'Full payment is required.';
    else if (fullParsed.reason === 'range') errors.fullPaymentPaise = 'Full payment amount is too large.';
    else errors.fullPaymentPaise = 'Enter a valid amount (up to 2 decimals).';
  } else if (fullParsed.paise <= 0) {
    errors.fullPaymentPaise = 'Full payment must be greater than 0.';
  } else {
    fullPaymentPaise = fullParsed.paise;
  }

  const paidParsed = parseAmountToPaise(els.paid.value);
  let paidPaise = 0;
  if (!paidParsed.ok) {
    if (paidParsed.reason === 'empty') errors.paidPaise = 'Paid is required. Enter 0 if nothing is received yet.';
    else if (paidParsed.reason === 'range') errors.paidPaise = 'Paid amount is too large.';
    else errors.paidPaise = 'Enter a valid amount (up to 2 decimals).';
  } else {
    paidPaise = paidParsed.paise;
    if (!errors.fullPaymentPaise && paidPaise > fullPaymentPaise) {
      errors.paidPaise = 'Paid amount cannot exceed the full payment.';
    }
  }

  return {
    errors,
    data: { projectName, name, fullPaymentPaise, paidPaise },
  };
}

function updateBalancePreview() {
  if (!els) return;
  const { balanceBox, balanceNote, bbFull, bbPaid, bbBalance } = els;
  const fullParsed = parseAmountToPaise(els.full.value);
  const paidParsed = parseAmountToPaise(els.paid.value);

  bbFull.textContent = fullParsed.ok ? formatINR(fullParsed.paise) : '—';
  bbPaid.textContent = paidParsed.ok ? formatINR(paidParsed.paise) : '—';

  balanceBox.classList.remove('is-due', 'is-settled', 'is-danger');
  balanceNote.classList.remove('is-due', 'is-settled', 'is-danger');

  if (!fullParsed.ok || !paidParsed.ok) {
    bbBalance.textContent = '—';
    balanceNote.innerHTML = `${icon('info')}<span>Balance = Full payment − Paid. Enter both amounts to see it update automatically.</span>`;
    return;
  }

  if (fullParsed.paise <= 0) {
    bbBalance.textContent = '—';
    balanceBox.classList.add('is-danger');
    balanceNote.classList.add('is-danger');
    balanceNote.innerHTML = `${icon('alertTriangle')}<span>Full payment must be greater than 0 to calculate a balance.</span>`;
    return;
  }

  const balance = fullParsed.paise - paidParsed.paise;

  if (balance < 0) {
    bbBalance.textContent = formatINR(balance);
    balanceBox.classList.add('is-danger');
    balanceNote.classList.add('is-danger');
    balanceNote.innerHTML = `${icon('alertTriangle')}<span>Paid exceeds the full payment by ${formatINR(Math.abs(balance))}. Please check the amounts.</span>`;
  } else if (balance === 0) {
    bbBalance.textContent = formatINR(0);
    balanceBox.classList.add('is-settled');
    balanceNote.classList.add('is-settled');
    balanceNote.innerHTML = `${icon('checkCircle')}<span>Paid in full — no balance remains on this project.</span>`;
  } else {
    bbBalance.textContent = formatINR(balance);
    balanceBox.classList.add('is-due');
    balanceNote.classList.add('is-due');
    balanceNote.innerHTML = `${icon('clock')}<span>${formatINR(balance)} will remain due after this payment.</span>`;
  }
}

function formatAmountOnBlur(input) {
  if (!input) return;
  const parsed = parseAmountToPaise(input.value);
  if (parsed.ok) input.value = paiseToGroupedInput(parsed.paise);
  else if (input.value.trim() === '') input.value = '';
  updateBalancePreview();
}

export function openProjectModal(project, ctx) {
  const isEdit = Boolean(project && project.id);
  activeModal = { type: 'project', projectId: isEdit ? project.id : null };
  modalBusy = false;

  const projectNameValue = isEdit ? escapeHTML(project.projectName) : '';
  const nameValue = isEdit ? escapeHTML(project.name) : '';
  const fullValue = isEdit ? paiseToGroupedInput(project.fullPaymentPaise) : '';
  const paidValue = isEdit ? paiseToGroupedInput(project.paidPaise) : '';

  const html = `
    <div class="modal-overlay">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle" aria-describedby="modalSubtitle">
        <div class="modal-head">
          <span class="modal-mark" aria-hidden="true">${icon(isEdit ? 'edit' : 'plus')}</span>
          <div class="modal-head-text">
            <h2 id="modalTitle">${isEdit ? 'Edit Project' : 'Add Project'}</h2>
            <p id="modalSubtitle">${isEdit ? 'Update the project details or record a new payment.' : 'Add a project and its payment details. The balance is calculated for you.'}</p>
          </div>
          <button type="button" class="modal-close" data-modal-close aria-label="Close dialog">${icon('x')}</button>
        </div>

        <form class="project-form" id="projectForm" novalidate>
          <div class="modal-body">
            <div class="form-alert" id="projectFormAlert" role="alert" hidden></div>
            <div class="form-grid">
              <div class="field" data-field="projectName">
                <label for="pfProjectName">Project Name <span class="req" aria-hidden="true">*</span></label>
                <div class="text-input">
                  <input id="pfProjectName" name="projectName" type="text" value="${projectNameValue}" maxlength="80" placeholder="e.g. Website redesign" autocomplete="off" aria-required="true" aria-describedby="pfProjectNameError" aria-invalid="false">
                </div>
                <p class="field-error" id="pfProjectNameError" data-error-for="projectName" role="alert"></p>
              </div>

              <div class="field" data-field="name">
                <label for="pfName">Name <span class="req" aria-hidden="true">*</span></label>
                <div class="text-input">
                  <input id="pfName" name="name" type="text" value="${nameValue}" maxlength="80" placeholder="Client or contact name" autocomplete="off" aria-required="true" aria-describedby="pfNameError" aria-invalid="false">
                </div>
                <p class="field-error" id="pfNameError" data-error-for="name" role="alert"></p>
              </div>

              <div class="field" data-field="fullPaymentPaise">
                <label for="pfFull">Full Payment <span class="req" aria-hidden="true">*</span></label>
                <div class="text-input money-input">
                  <span class="currency-prefix" aria-hidden="true">₹</span>
                  <input id="pfFull" name="fullPayment" type="text" inputmode="decimal" value="${fullValue}" placeholder="0" autocomplete="off" aria-required="true" aria-describedby="pfFullError" aria-invalid="false">
                </div>
                <p class="field-error" id="pfFullError" data-error-for="fullPaymentPaise" role="alert"></p>
              </div>

              <div class="field" data-field="paidPaise">
                <label for="pfPaid">Paid <span class="req" aria-hidden="true">*</span></label>
                <div class="text-input money-input">
                  <span class="currency-prefix" aria-hidden="true">₹</span>
                  <input id="pfPaid" name="paid" type="text" inputmode="decimal" value="${paidValue}" placeholder="0" autocomplete="off" aria-required="true" aria-describedby="pfPaidError" aria-invalid="false">
                </div>
                <p class="field-error" id="pfPaidError" data-error-for="paidPaise" role="alert"></p>
              </div>
            </div>

            <div class="balance-box" id="balanceBox">
              <div class="bb-item"><span>Full payment</span><strong id="bbFull">—</strong></div>
              <div class="bb-sep" aria-hidden="true">−</div>
              <div class="bb-item"><span>Paid</span><strong id="bbPaid">—</strong></div>
              <div class="bb-sep" aria-hidden="true">=</div>
              <div class="bb-item bb-result"><span>Balance amount</span><strong id="bbBalance">—</strong></div>
            </div>
            <p class="balance-note" id="balanceNote" aria-live="polite"></p>
          </div>

          <div class="modal-foot">
            <button type="button" class="btn btn-secondary" data-modal-close>Cancel</button>
            <button type="submit" class="btn btn-primary" id="saveProjectBtn">
              <span class="btn-spinner" aria-hidden="true"></span>
              ${icon(isEdit ? 'check' : 'plus')}<span class="btn-label">${isEdit ? 'Save Changes' : 'Add Project'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>`;

  showLayer(html);

  els = {
    form: modalRoot.querySelector('#projectForm'),
    projectName: modalRoot.querySelector('#pfProjectName'),
    name: modalRoot.querySelector('#pfName'),
    full: modalRoot.querySelector('#pfFull'),
    paid: modalRoot.querySelector('#pfPaid'),
    alert: modalRoot.querySelector('#projectFormAlert'),
    saveBtn: modalRoot.querySelector('#saveProjectBtn'),
    balanceBox: modalRoot.querySelector('#balanceBox'),
    balanceNote: modalRoot.querySelector('#balanceNote'),
    bbFull: modalRoot.querySelector('#bbFull'),
    bbPaid: modalRoot.querySelector('#bbPaid'),
    bbBalance: modalRoot.querySelector('#bbBalance'),
    fields: {
      projectName: modalRoot.querySelector('[data-field="projectName"]'),
      name: modalRoot.querySelector('[data-field="name"]'),
      fullPaymentPaise: modalRoot.querySelector('[data-field="fullPaymentPaise"]'),
      paidPaise: modalRoot.querySelector('[data-field="paidPaise"]'),
    },
  };

  updateBalancePreview();

  const onTextInput = (key) => {
    setFieldError(key, '');
    hideFormAlert();
    updateBalancePreview();
  };
  els.projectName.addEventListener('input', () => onTextInput('projectName'));
  els.name.addEventListener('input', () => onTextInput('name'));
  els.full.addEventListener('input', () => onTextInput('fullPaymentPaise'));
  els.paid.addEventListener('input', () => onTextInput('paidPaise'));
  els.full.addEventListener('blur', () => formatAmountOnBlur(els.full));
  els.paid.addEventListener('blur', () => formatAmountOnBlur(els.paid));

  els.form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!els || modalBusy) return;

    const { errors, data } = readProjectForm();
    setFieldErrors(errors);
    const invalidKeys = Object.keys(errors);
    if (invalidKeys.length) {
      showFormAlert('Please fix the highlighted fields and try again.');
      const firstInvalid = els.form.querySelector('.field.has-error input');
      if (firstInvalid) firstInvalid.focus();
      return;
    }

    hideFormAlert();
    setBusy(true);
    setButtonLoading(els.saveBtn, true, isEdit ? 'Saving…' : 'Adding…');

    try {
      const result = isEdit
        ? await api.updateProject(project.id, data)
        : await api.createProject(data);

      closeModal({ restoreFocus: false });
      ctx.toast(isEdit ? 'Project updated successfully.' : 'Project added successfully.', 'success');
      ctx.onSaved(result.project, isEdit);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        closeModal({ restoreFocus: false });
        ctx.onAuthLoss();
        return;
      }
      if (!els) return;
      setBusy(false);
      setButtonLoading(els.saveBtn, false);

      if (error instanceof ApiError && error.status === 422 && error.fields && Object.keys(error.fields).length) {
        setFieldErrors(error.fields);
        showFormAlert(error.message || 'Please fix the highlighted fields.');
        const firstInvalid = els.form.querySelector('.field.has-error input');
        if (firstInvalid) firstInvalid.focus();
        return;
      }

      if (error instanceof ApiError && error.status === 404) {
        closeModal({ restoreFocus: false });
        ctx.toast(error.message || 'This project no longer exists.', 'info');
        if (ctx.onExternalDelete) ctx.onExternalDelete();
        return;
      }

      showFormAlert((error && error.message) || 'Something went wrong while saving. Please try again.');
    }
  });

  els.projectName.focus({ preventScroll: true });
}

/* ---------------------------------------------------------------------- */
/* Delete confirmation                                                     */
/* ---------------------------------------------------------------------- */

export function openDeleteModal(project, ctx) {
  activeModal = { type: 'delete', projectId: project.id };
  modalBusy = false;

  const title = escapeHTML(project.projectName);
  const balanceClass = project.balancePaise > 0 ? 'due' : 'settled';

  const html = `
    <div class="modal-overlay">
      <div class="modal modal-sm" role="alertdialog" aria-modal="true" aria-labelledby="deleteTitle" aria-describedby="deleteDesc">
        <button type="button" class="modal-close delete-close" data-modal-close aria-label="Close dialog">${icon('x')}</button>
        <div class="delete-body">
          <div class="delete-mark" aria-hidden="true">${icon('alertTriangle')}</div>
          <h2 id="deleteTitle">Delete this project?</h2>
          <p id="deleteDesc">You're about to permanently remove <strong>${title}</strong> (${projectCode(project.id)}) and its payment record. This can't be undone.</p>
          <div class="delete-summary">
            <div><span>Project</span><strong>${title}</strong></div>
            <div><span>Name</span><strong>${escapeHTML(project.name)}</strong></div>
            <div><span>Balance amount</span><strong class="${balanceClass}">${formatINR(project.balancePaise)}</strong></div>
          </div>
          <div id="deleteAlert" class="form-alert" role="alert" hidden></div>
          <p class="delete-warning">Deleting removes this record from all totals and reports.</p>
        </div>
        <div class="modal-foot delete-foot">
          <button type="button" class="btn btn-secondary" data-modal-close>Keep project</button>
          <button type="button" class="btn btn-danger" id="confirmDeleteBtn">
            <span class="btn-spinner" aria-hidden="true"></span>${icon('trash')}<span class="btn-label">Delete project</span>
          </button>
        </div>
      </div>
    </div>`;

  showLayer(html);

  const confirmBtn = modalRoot.querySelector('#confirmDeleteBtn');
  const cancelBtn = modalRoot.querySelector('.delete-foot [data-modal-close]');
  const alertEl = modalRoot.querySelector('#deleteAlert');

  confirmBtn.addEventListener('click', async () => {
    if (modalBusy) return;
    alertEl.hidden = true;
    setBusy(true);
    setButtonLoading(confirmBtn, true, 'Deleting…');

    try {
      await api.deleteProject(project.id);
      closeModal({ restoreFocus: false });
      ctx.toast('Project deleted successfully.', 'success');
      ctx.onDeleted(project);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        closeModal({ restoreFocus: false });
        ctx.onAuthLoss();
        return;
      }
      setBusy(false);
      setButtonLoading(confirmBtn, false);

      if (error instanceof ApiError && error.status === 404) {
        closeModal({ restoreFocus: false });
        ctx.toast('This project was already deleted.', 'info');
        if (ctx.onExternalDelete) ctx.onExternalDelete();
        return;
      }

      alertEl.textContent = (error && error.message) || 'Could not delete this project. Please try again.';
      alertEl.hidden = false;
    }
  });

  if (cancelBtn) cancelBtn.focus({ preventScroll: true });
}
