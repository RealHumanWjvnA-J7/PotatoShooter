// Tiny DOM helpers. Everything user-provided goes through textContent, never
// innerHTML - player names are untrusted input.

export const $ = (id) => document.getElementById(id);

/**
 * el('div', { class: 'x', onclick: fn, dataset: {...} }, 'text', childNode, ...)
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === false) return;
    if (k === 'class') node.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else node.setAttribute(k, String(v));
  });
  children.flat().forEach((c) => {
    if (c === null || c === undefined || c === false) return;
    node.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  });
  return node;
}

export function show(node, on = true) {
  (typeof node === 'string' ? $(node) : node).classList.toggle('hidden', !on);
}

export function isShown(node) {
  return !(typeof node === 'string' ? $(node) : node).classList.contains('hidden');
}

export function formatTime(ms) {
  if (ms === null || ms === undefined) return '--:--';
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
