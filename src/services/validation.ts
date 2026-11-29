/**
 * Shared synchronous form validators returning Russian field messages.
 * @module
 */
const length = (value) => Array.from(value).length;
const EMAIL = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const USERNAME = /^[A-Za-zА-Яа-яЁё0-9 _-]+$/u;
const PASSWORD_CHARS = /^[A-Za-z0-9!@#$%^&*()_+=[\]{};:,.?/-]+$/;

/**
 * Maximum field lengths shared by form controls.
 */
export const LIMITS = { email: 254, username: 32, password: 32 };

/**
 * Checks trimmed email presence and format.
 *
 * @param value - Raw email field value.
 * @returns An error message, or an empty string when the format is valid.
 */
export function checkEmail(value) {
  if (!value.trim()) return 'Введите email';
  return EMAIL.test(value.trim()) ? '' : 'Введите корректный email';
}

/**
 * Checks a trimmed name length from two to thirty-two code points and its supported characters.
 *
 * @param value - Raw username field value.
 * @returns An error message, or an empty string when valid.
 */
export function checkUsername(value) {
  const name = value.trim();
  if (length(name) < 2) return 'Минимум 2 символа';
  if (length(name) > LIMITS.username) return `Максимум ${LIMITS.username} символа`;
  if (!USERNAME.test(name)) return 'Только буквы, цифры, пробел, дефис и подчёркивание';
  return '';
}

/**
 * Checks new password length, supported characters, uppercase Latin letters and digits.
 *
 * @param value - Password exactly as entered.
 * @returns An error message, or an empty string when valid.
 */
export function checkNewPassword(value) {
  if (length(value) < 8) return 'Пароль должен быть не короче 8 символов';
  if (length(value) > LIMITS.password) return 'Пароль должен быть не длиннее 32 символов';
  if (!PASSWORD_CHARS.test(value))
    return 'Только латинские буквы, цифры и символы !@#$%^&*()-_=+[]{};:,.?/';
  if (!/[A-Z]/.test(value)) return 'Пароль должен содержать хотя бы одну заглавную букву';
  if (!/[0-9]/.test(value)) return 'Пароль должен содержать хотя бы одну цифру';
  return '';
}

/**
 * Checks presence of an existing password without applying new-password composition rules.
 *
 * @param value - Existing password field value.
 * @returns An error message, or an empty string for a non-empty value.
 */
export const checkPassword = (value) => (value ? '' : 'Введите пароль');
