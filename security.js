/**
 * ============================================================================
 * TERTIB DISIPLIN - Security Utilities Module
 * ============================================================================
 * Menyediakan:
 * 1. escapeHTML()   : sanitasi nilai dinamis sebelum disisipkan ke innerHTML
 *                     (mitigasi Cross-Site Scripting / XSS).
 * 2. SessionManager : pengelolaan sesi login berbasis sessionStorage + token
 *                     acak (crypto.getRandomValues) alih-alih localStorage,
 *                     dilengkapi batas waktu (expiry) dan rate-limiting login
 *                     di sisi klien.
 * Catatan: Ini adalah lapisan pertahanan sisi klien. Otorisasi SEJATI tetap
 * harus divalidasi di server (Google Apps Script / backend) — lihat README.
 */

(function (global) {
  'use strict';

  // ---------- 1. Sanitasi HTML (anti-XSS) ----------
  const HTML_ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
    '`': '&#96;',
    '=': '&#61;'
  };

  /**
   * Escape string untuk penggunaan aman di dalam template innerHTML.
   * Nilai non-string (angka/boolean) dikonversi aman; null/undefined -> ''.
   */
  function escapeHTML(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"'`=]/g, (ch) => HTML_ESCAPE_MAP[ch]);
  }

  // ---------- 2. Session Manager ----------
  const SESSION_KEY = 'td_session_v2';
  const RATE_KEY = 'td_login_rate';
  const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 jam
  const MAX_ATTEMPTS = 5;                    // maks percobaan login
  const LOCKOUT_MS = 5 * 60 * 1000;          // kunci selama 5 menit

  function randomToken(len = 32) {
    const bytes = new Uint8Array(len);
    (global.crypto || global.msCrypto).getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  const SessionManager = {
    /** Simpan sesi (user TANPA data rahasia) + token & expiry. */
    create(user) {
      this.clear();
      const safeUser = Object.assign({}, user || {});
      // Jangan pernah menyimpan field rahasia ke storage.
      ['password', 'pin_code', 'pincode', 'token'].forEach((k) => delete safeUser[k]);
      const session = {
        user: safeUser,
        token: randomToken(),
        issuedAt: Date.now(),
        expiresAt: Date.now() + SESSION_TTL_MS
      };
      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
      } catch (e) { /* storage penuh/di-block: sesi tetap hidup in-memory */ }
      this._memory = session;
      return session;
    },

    /** Ambil sesi aktif; otomatis invalidate jika kedaluwarsa/rusak. */
    get() {
      let session = null;
      try {
        const raw = sessionStorage.getItem(SESSION_KEY);
        if (raw) session = JSON.parse(raw);
      } catch (e) { session = null; }

      if (!session || !session.token || !session.expiresAt || Date.now() > session.expiresAt) {
        this.clear();
        return null;
      }
      this._memory = session;
      return session;
    },

    getUser() {
      const s = this.get();
      return s ? s.user : null;
    },

    getToken() {
      const s = this.get();
      return s ? s.token : null;
    },

    isAuthenticated() {
      return Boolean(this.get());
    },

    clear() {
      this._memory = null;
      try { sessionStorage.removeItem(SESSION_KEY); } catch (e) {}
      try { localStorage.removeItem('tertib_disiplin_auth_user'); } catch (e) {} // migrasi sesi lama
    },

    /** Token sesi dikirim sebagai header Bearer ke backend utk validasi server-side. */
    authHeaders(extra = {}) {
      const headers = Object.assign({}, extra);
      const token = this.getToken();
      if (token) headers['Authorization'] = 'Bearer ' + token;
      return headers;
    },

    // ---------- Rate limiting login (client-side, defense-in-depth) ----------
    _readRate() {
      try {
        const r = JSON.parse(localStorage.getItem(RATE_KEY) || '{"count":0,"until":0}');
        if (Date.now() > (r.until || 0)) return { count: 0, until: 0 };
        return r;
      } catch (e) { return { count: 0, until: 0 }; }
    },

    isLoginLocked() {
      const r = this._readRate();
      return r.count >= MAX_ATTEMPTS && Date.now() < r.until;
    },

    loginLockRemainingSeconds() {
      const r = this._readRate();
      return Math.max(0, Math.ceil((r.until - Date.now()) / 1000));
    },

    recordFailedLogin() {
      const r = this._readRate();
      const count = r.count + 1;
      const until = count >= MAX_ATTEMPTS ? Date.now() + LOCKOUT_MS : (r.until || 0);
      try { localStorage.setItem(RATE_KEY, JSON.stringify({ count, until })); } catch (e) {}
    },

    resetLoginRate() {
      try { localStorage.removeItem(RATE_KEY); } catch (e) {}
    }
  };

  // ---------- 3. Validasi Password yang lebih kuat ----------
  /**
   * Minimal 8 karakter, memuat huruf dan angka, bukan PIN sederhana berulang,
   * dan tidak termasuk daftar password umum.
   */
  function validatePasswordStrength(pwd) {
    if (!pwd || pwd.length < 8) return 'Password minimal 8 karakter.';
    if (!/[A-Za-z]/.test(pwd) || !/[0-9]/.test(pwd)) return 'Password harus memuat huruf DAN angka.';
    if (/^(\d)\1{5,}$/.test(pwd) || /^(08|12)3456$/.test(pwd)) return 'PIN terlalu mudah ditebak (contoh: 123456). Ganti dengan kombinasi lain.';
    const common = ['admin123', 'password', 'qwerty', '12345678', '11111111'];
    if (common.includes(pwd.toLowerCase())) return 'Password terlalu umum. Gunakan kata sandi yang unik.';
    return null; // lolos
  }

  global.SecurityUtils = {
    escapeHTML,
    SessionManager,
    validatePasswordStrength
  };
})(window);
