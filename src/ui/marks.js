// LIVE = red shell with a solid star. BLANK = pale shell with an open ring. Colour is never the only cue.
const svg = (cls, box, body) => `<svg class="mark ${cls}" viewBox="${box}" aria-hidden="true" focusable="false">${body}</svg>`;
const shell = (cls, body) => svg(cls, '0 0 20 30',
  `<path class="case" d="M3 4q0-3 3-3h8q3 0 3 3v19H3Z"/><path class="brass" d="M2 23h16v6H2Z"/>${body}`);

export const MARK = {
  live: shell('m-live', '<path class="stamp" d="M10 6l1.7 3.9 4.2.4-3.2 2.8 1 4.1L10 15l-3.7 2.2 1-4.1-3.2-2.8 4.2-.4Z"/>'),
  blank: shell('m-blank', '<circle class="ring" cx="10" cy="12" r="4.2"/>'),
  unknown: shell('m-unknown', '<path class="q" d="M7.4 10a2.7 2.7 0 1 1 3.6 2.6q-1 .4-1 1.8M10 17v.6"/>'),
  ticket: svg('ticket on', '0 0 24 16', '<path d="M1 1h22v4a3 3 0 0 0 0 6v4H1v-4a3 3 0 0 0 0-6Z"/><path class="cut" d="M7 3v10M10 6h9M10 10h6"/>'),
  stub: svg('ticket off', '0 0 24 16', '<path d="M1 1h7l-2 3 3 3-3 4 2 4H1v-4a3 3 0 0 0 0-6Z"/>'),
  token: svg('token', '0 0 16 16', '<circle cx="8" cy="8" r="7"/><circle class="hole" cx="8" cy="8" r="2.4"/>'),
};
