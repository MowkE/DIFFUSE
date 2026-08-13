// log.js
// The receipts panel. Every quoted number in here was measured from the
// running simulation; predictions arrive separately and get their own color.

let box = null;
const MAX_LINES = 140;

export function initLog() {
  box = document.getElementById('log-lines');
}

export function logLine(tag, tone, html) {
  if (!box) return;
  const div = document.createElement('div');
  div.className = 'log-line tone-' + tone;
  div.innerHTML = '<span class="log-tag">' + tag + '</span>' + html;
  box.appendChild(div);
  while (box.childElementCount > MAX_LINES) box.firstElementChild.remove();
  box.scrollTop = box.scrollHeight;
}

// Standard receipt phrasing: measured value in ink, prediction in stain.
export function receiptHTML(measStr, predStr, offPct) {
  return '<b class="meas">' + measStr + '</b> measured, '
    + '<span class="pred">' + predStr + '</span> predicted, '
    + 'off by ' + offPct.toFixed(1) + '%';
}
