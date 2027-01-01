// Boot sequence: splash -> session check -> login gate or workspace.

import { api, ApiError } from './api.js';
import { startApp, stopApp } from './app.js';
import { mountToasts } from './toast.js';

const DEFAULT_TITLE = 'DTI ERP · Project & Payment Workspace';
const NOTICE_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none;margin-top:1px"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>';

const el = {
  splash: document.getElementById('splash'),
  loginView: document.getElementById('loginView'),
  appView: document.getElementById('appView'),
  loginForm: document.getElementById('loginForm'),
  loginId: document.getElementById('loginId'),
  password: document.getElementById('password'),
  pwToggle: document.getElementById('pwToggle'),
  rememberMe: document.getElementById('rememberMe'),
  loginError: document.getElementById('loginError'),
  loginNotice: document.getElementById('loginNotice'),
  signInBtn: document.getElementById('signInBtn'),
  fieldLoginId: document.getElementById('fieldLoginId'),
  fieldPassword: document.getElementById('fieldPassword'),
  loginIdError: document.getElementById('loginIdError'),
  passwordError: document.getElementById('passwordError'),
  toastRegion: document.getElementById('toastRegion'),
};

let currentUser = null;
let submitting = false;
let splashTimer = null;

mountToasts(el.toastRegion);

/* ---------------------------------------------------------------------- */
/* View switching                                                          */
/* ---------------------------------------------------------------------- */

function hideSplash() {
  if (!el.splash || el.splash.hidden) return;
  el.splash.classList.add('is-leaving');
  clearTimeout(splashTimer);
  splashTimer = window.setTimeout(() => {
    if (el.splash) el.splash.hidden = true;
  }, 420);
}

function resetLoginForm({ keepId = true } = {}) {
  if (!keepId) el.loginId.value = '';
  el.password.value = '';
  setPasswordVisible(false);
  setFieldState('loginId', '');
  setFieldState('password', '');
  hideLoginError();
  setSubmitting(false);
  if (el.rememberMe) el.rememberMe.checked = false;
}

function showLogin(notice) {
  currentUser = null;
  stopApp();
  el.appView.hidden = true;
  el.loginView.hidden = false;
  document.title = DEFAULT_TITLE;

  if (location.hash) {
    history.replaceState(null, '', location.pathname + location.search);
  }

  resetLoginForm();

  if (notice) {
    showNotice(notice);
  } else {
    hideNotice();
  }

  window.scrollTo(0, 0);
  window.setTimeout(() => {
    const target = el.loginId.value.trim() ? el.password : el.loginId;
    target.focus({ preventScroll: true });
  }, 60);
}

function showApp(user) {
  currentUser = user;
  el.loginView.hidden = true;
  el.appView.hidden = false;
  hideNotice();
  hideLoginError();
  startApp(user, { onSignedOut: handleSignedOut });
}

function handleSignedOut(reason) {
  if (reason === 'expired') {
    showLogin('Your session has expired. Please sign in again to continue.');
  } else {
    showLogin('You have been signed out securely.');
  }
}

/* ---------------------------------------------------------------------- */
/* Notices, errors & field states                                          */
/* ---------------------------------------------------------------------- */

function showNotice(message) {
  el.loginNotice.innerHTML = `${NOTICE_ICON}<span></span>`;
  el.loginNotice.querySelector('span').textContent = message;
  el.loginNotice.hidden = false;
}

function hideNotice() {
  el.loginNotice.hidden = true;
  el.loginNotice.textContent = '';
}

function showLoginError(message) {
  el.loginError.textContent = message;
  el.loginError.hidden = false;
}

function hideLoginError() {
  el.loginError.hidden = true;
  el.loginError.textContent = '';
}

function fieldParts(key) {
  return key === 'loginId'
    ? { wrap: el.fieldLoginId, input: el.loginId, error: el.loginIdError }
    : { wrap: el.fieldPassword, input: el.password, error: el.passwordError };
}

function setFieldState(key, message, { shake = false } = {}) {
  const { wrap, input, error } = fieldParts(key);
  error.textContent = message || '';
  wrap.classList.toggle('has-error', Boolean(message));
  input.setAttribute('aria-invalid', message ? 'true' : 'false');
  if (message) {
    wrap.classList.remove('shake');
    if (shake) {
      // Restart the shake animation on repeated failures.
      void wrap.offsetWidth;
      wrap.classList.add('shake');
    }
  } else {
    wrap.classList.remove('shake');
  }
}

/* ---------------------------------------------------------------------- */
/* Password visibility                                                     */
/* ---------------------------------------------------------------------- */

function setPasswordVisible(visible) {
  el.password.type = visible ? 'text' : 'password';
  el.pwToggle.classList.toggle('is-visible', visible);
  el.pwToggle.setAttribute('aria-pressed', String(visible));
  el.pwToggle.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
}

el.pwToggle.addEventListener('click', () => {
  const next = el.password.type === 'password';
  setPasswordVisible(next);
  el.password.focus({ preventScroll: true });
});

/* ---------------------------------------------------------------------- */
/* Login submit                                                            */
/* ---------------------------------------------------------------------- */

function setSubmitting(loading) {
  submitting = loading;
  el.signInBtn.disabled = loading;
  el.signInBtn.classList.toggle('is-loading', loading);
  const label = el.signInBtn.querySelector('.btn-label');
  if (label) label.textContent = loading ? 'Signing in…' : 'Sign in to workspace';
  el.loginId.readOnly = loading;
  el.password.readOnly = loading;
}

async function handleLoginSubmit(event) {
  event.preventDefault();
  if (submitting) return;

  const loginId = el.loginId.value.trim();
  const password = el.password.value;

  const errors = {};
  if (!loginId) errors.loginId = 'Please enter your login ID.';
  if (!password) errors.password = 'Please enter your password.';

  setFieldState('loginId', errors.loginId || '', { shake: Boolean(errors.loginId) });
  setFieldState('password', errors.password || '', { shake: Boolean(errors.password) });
  hideLoginError();

  if (errors.loginId || errors.password) {
    (errors.loginId ? el.loginId : el.password).focus({ preventScroll: true });
    return;
  }

  setSubmitting(true);
  try {
    const data = await api.login({
      loginId,
      password,
      remember: Boolean(el.rememberMe && el.rememberMe.checked),
    });
    if (!data || !data.user) throw new ApiError('Unexpected response from the server.', 0);
    setSubmitting(false);
    showApp(data.user);
  } catch (error) {
    setSubmitting(false);

    if (error instanceof ApiError && error.status === 400 && error.fields && Object.keys(error.fields).length) {
      if (error.fields.loginId) setFieldState('loginId', error.fields.loginId, { shake: true });
      if (error.fields.password) setFieldState('password', error.fields.password, { shake: true });
      showLoginError(error.message);
      return;
    }

    if (error instanceof ApiError && error.status === 429) {
      showLoginError(error.message || 'Too many attempts. Please wait a moment and try again.');
      return;
    }

    if (error instanceof ApiError && error.status === 401) {
      showLoginError(error.message || 'Invalid login ID or password. Please try again.');
      const target = el.password;
      el.password.value = '';
      setPasswordVisible(false);
      setFieldState('password', 'Please check your password and try again.', { shake: true });
      target.focus({ preventScroll: true });
      return;
    }

    showLoginError((error && error.message) || 'Unable to sign in right now. Please try again.');
  }
}

el.loginForm.addEventListener('submit', handleLoginSubmit);

el.loginId.addEventListener('input', () => {
  if (el.fieldLoginId.classList.contains('has-error')) setFieldState('loginId', '');
  if (!el.loginError.hidden) hideLoginError();
  if (!el.loginNotice.hidden) hideNotice();
});

el.password.addEventListener('input', () => {
  if (el.fieldPassword.classList.contains('has-error')) setFieldState('password', '');
  if (!el.loginError.hidden) hideLoginError();
  if (!el.loginNotice.hidden) hideNotice();
});

/* ---------------------------------------------------------------------- */
/* Initial session check                                                   */
/* ---------------------------------------------------------------------- */

async function boot() {
  let user = null;
  let bootNotice = '';

  try {
    const data = await api.me();
    user = data && data.user ? data.user : null;
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) {
      bootNotice = 'We could not reach the server. Check your connection, then sign in again.';
    }
  }

  if (user) {
    el.loginView.hidden = true;
    el.appView.hidden = false;
    currentUser = user;
    startApp(user, { onSignedOut: handleSignedOut });
  } else {
    showLogin(bootNotice || null);
  }

  hideSplash();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && currentUser && el.loginView.hidden) {
    // Keep the greeting/date accurate after the tab has been in the background.
    const dateEl = document.getElementById('topbarDate');
    if (dateEl) {
      dateEl.textContent = new Date().toLocaleDateString('en-IN', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    }
  }
});

boot();
