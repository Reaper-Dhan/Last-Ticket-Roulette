// One line drawing per item, on a 24 grid. They take the colour of the text around them.
const svg = (body) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;

export const ICON = {
  fork: svg('<path d="M8 3v7a4 4 0 0 0 8 0V3M12 14v7M4 5c-1 2-1 4 0 6M20 5c1 2 1 4 0 6"/>'),
  timetable: svg('<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M8 8h8M8 12h8M8 16h4"/><path d="m15 15 1.6 1.6L20 13.5"/>'),
  brake: svg('<path d="M12 2v8"/><path d="M7.5 21 12 10l4.5 11Z"/><path d="M9.3 17h5.4"/>'),
  thermos: svg('<path d="M9 2h6v4H9zM7.5 6h9v14a1.5 1.5 0 0 1-1.5 1.5H9A1.5 1.5 0 0 1 7.5 20Z"/><path d="M12 10.5v6M9 13.5h6"/>'),
  coal: svg('<path d="M12 2.5c1 4 5.5 6 5.5 11.5a5.5 5.5 0 0 1-11 0c0-2.5 1.2-4 2.5-5 .2 1.5 1 2.3 1.8 2.5C10.5 8.5 10.7 5 12 2.5Z"/>'),
  points: svg('<path d="M4 8h13m-3.5-4L17.5 8l-4 4M20 16H7m3.5-4L6.5 16l4 4"/>'),
  badge: svg('<path d="M12 2.5 20 5v7c0 5-3.5 8-8 9.5C7.5 20 4 17 4 12V5Z"/><path d="m8.5 11.5 2.5 2.5 4.5-5"/>'),
  whistle: svg('<circle cx="9" cy="14.5" r="5.5"/><path d="M9 9h12v4h-6.7"/><circle cx="9" cy="14.5" r="1.6"/><path d="M8 5.5 7 3M12 5l1-2.5"/>'),
  aim: svg('<circle cx="12" cy="12" r="6.5"/><path d="M12 2v6M12 16v6M2 12h6M16 12h6"/>'),
  coin: '<svg class="coin" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="7"/><circle class="hole" cx="8" cy="8" r="3"/></svg>',
  heart: '<svg class="heart" viewBox="0 0 16 15" aria-hidden="true" focusable="false"><path d="M8 14 1.9 7.9a3.9 3.9 0 0 1 0-5.6 3.9 3.9 0 0 1 5.5 0L8 2.9l.6-.6a3.9 3.9 0 0 1 5.5 0 3.9 3.9 0 0 1 0 5.6Z"/></svg>',
  chat: svg('<path d="M4 5h16v11H11l-4.5 4v-4H4Z"/><path d="M8 9h8M8 12.2h5"/>'),
  menu: svg('<path d="M4 6.5h16M4 12h16M4 17.5h16"/>'),
  help: svg('<path d="M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.2-1.5 2.3M12 18.3v.4"/>'),
};
