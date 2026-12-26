// How the train looks and sounds. Cosmetic and local: every player picks their own, and the rules,
// the red of a live shell and the pale ring of a blank never change.
// Data only, shared by the scene, the menus (style.css has the matching colours) and the ambience.

const winter = {
  name: 'Blizzard', blurb: 'Snow, pines and a cold moon. The original line.',
  view: 'winter', weather: 'snow',
  fog: 0x0b0c11, dawnFog: 0x8b8590, density: 0.115,
  // light
  key: 0xffb660, bulb: 0xffe6b8, inner: 0xe6a23a, beam: [1, 0.66, 0.3], shade: 0x1c2b24,
  sconce: 0xd8382b, accent: 0xd8382b, accentPower: 7,
  hemi: [0x7f9fc6, 0x2a1510, 0.55], rim: 0x9fc2ea, sweep: 0xffd9a0,
  dawnHemi: 0xffd9c0, dawnRim: 0xffb98a, doorWin: 0x5c7890, dawnDoor: 0xffd9b8,
  envWindow: 0x9fc0e0,
  // the car: [base, dark grain], and the light grain they share
  panel: ['#3a2418', '14,7,4'], walnut: ['#3b2316', '12,6,3'], tabletop: ['#4a2c1b', '18,8,4'], grain: '190,130,80', bevel: '205,150,95',
  brass: 0xc99a4c, leather: 0x5a2222, iron: 0x2b3038, ceiling: 0x2a1e19, curtain: 0x4a171c,
  carpet: ['#33141a', '185,138,62'], felt: ['#26302a', '150,130,100', '185,138,62'],
  // the air
  dust: [0.75, 0.72, 0.68], dustSize: 1, dustGlow: 1, shaken: 0xdbe8f4,
  // the picture: tint of its shadows and of its highlights
  cool: [0.90, 0.97, 1.12], warm: [1.05, 1, 0.93],
};

export const THEMES = Object.freeze({
  winter,
  desert: {
    ...winter, name: 'Red Desert', blurb: 'A sun that never quite sets, and sand against the glass.',
    view: 'desert', weather: 'sand',
    fog: 0x1c0d08, dawnFog: 0xc99a6a, density: 0.1,
    key: 0xffa850, inner: 0xff9a34, beam: [1, 0.58, 0.22], shade: 0x5a2a16,
    sconce: 0xff8a2a, accent: 0xff6a24, accentPower: 7.5,
    hemi: [0xe09a70, 0x3a1a0c, 0.62], rim: 0xff8a4a, sweep: 0xffc890,
    dawnHemi: 0xffe2b8, dawnRim: 0xffd08a, doorWin: 0xc0603a,
    envWindow: 0xff9a5c,
    panel: ['#5e3a20', '26,12,5'], walnut: ['#6b4224', '28,13,5'], tabletop: ['#7a4c2a', '34,16,6'], grain: '238,180,112', bevel: '244,190,122',
    brass: 0xc8794a, leather: 0x1f5c59, iron: 0x3a2c26, ceiling: 0x4a2e1c, curtain: 0x9a4a20,
    carpet: ['#4a2214', '64,170,160'], felt: ['#3d2a1a', '190,140,90', '72,176,166'],
    dust: [0.95, 0.66, 0.4], dustSize: 1.1, dustGlow: 1.25, shaken: 0xd9a066,
    cool: [1.02, 0.96, 1.02], warm: [1.08, 1, 0.88],
  },
  neon: {
    ...winter, name: 'Neon City', blurb: 'Rain on the glass, and signs in every colour but daylight.',
    view: 'neon', weather: 'rain',
    fog: 0x0a0816, dawnFog: 0x8a7aa8, density: 0.1,
    key: 0xffb9d2, bulb: 0xffe4f2, inner: 0xff5cb4, beam: [1, 0.45, 0.78], shade: 0x1a1430,
    sconce: 0x1fd6ea, accent: 0xff2fa0, accentPower: 9,
    hemi: [0x6a7cf0, 0x2a0a30, 0.7], rim: 0x35d8f0, sweep: 0xff7ad0,
    doorWin: 0x7a40d0,
    envWindow: 0x9a5cff,
    panel: ['#1d1930', '5,4,12'], walnut: ['#1a1628', '4,3,10'], tabletop: ['#231c3a', '6,4,14'], grain: '120,104,200', bevel: '130,110,220',
    brass: 0x9aa6c8, leather: 0x471560, iron: 0x23263a, ceiling: 0x15121f, curtain: 0x14256a,
    carpet: ['#15112a', '40,214,232'], felt: ['#1b1734', '120,100,190', '255,70,170'],
    dust: [0.6, 0.6, 0.95], shaken: 0xb0a0ff,
    cool: [0.93, 0.93, 1.16], warm: [1.04, 0.97, 1.03],
  },
  marsh: {
    ...winter, name: 'Ghost Marsh', blurb: 'Green moon, black water, and lights that keep pace with you.',
    view: 'marsh', weather: 'marsh',
    fog: 0x0a120c, dawnFog: 0x8a9a78, density: 0.15,
    key: 0xe2dc86, bulb: 0xf6f6c8, inner: 0xb4c444, beam: [0.78, 0.86, 0.34], shade: 0x26301a,
    sconce: 0x58e066, accent: 0x46c854, accentPower: 6,
    hemi: [0x86c496, 0x16200e, 0.55], rim: 0x9af0a8, sweep: 0xb4ffba,
    dawnHemi: 0xeaf0c8, dawnRim: 0xf0e8a0, doorWin: 0x4a8a5c,
    envWindow: 0x8ae0a0,
    panel: ['#2f2d1c', '9,10,4'], walnut: ['#2c2a1a', '8,9,4'], tabletop: ['#3b3722', '12,13,6'], grain: '168,172,104', bevel: '176,184,112',
    brass: 0x93a066, leather: 0x34401c, iron: 0x28322c, ceiling: 0x1f2216, curtain: 0x24402a,
    carpet: ['#1b2718', '140,170,84'], felt: ['#1f2c1e', '120,140,90', '150,176,92'],
    dust: [0.5, 1, 0.5], dustSize: 1.5, dustGlow: 1.5, shaken: 0xc4ecc0,
    cool: [0.90, 1.04, 0.98], warm: [1.02, 1.03, 0.90],
  },
  deep: {
    ...winter, name: 'Deep Sea', blurb: 'The line runs under the water here. Do not open a window.',
    view: 'deep', weather: 'bubbles',
    fog: 0x04121a, dawnFog: 0x5aa8b0, density: 0.12,
    key: 0xffcf94, bulb: 0xfff0d0, inner: 0xf0b45a, beam: [0.95, 0.76, 0.46], shade: 0x14363c,
    sconce: 0x28cbd8, accent: 0x1c9ccc, accentPower: 8,
    hemi: [0x5cc4d8, 0x08222a, 0.68], rim: 0x74e4ec, sweep: 0xa0f4ff,
    dawnHemi: 0xc8f6f0, dawnRim: 0x9af0e4, doorWin: 0x2a8098,
    envWindow: 0x5cd0e0,
    panel: ['#17343c', '4,12,16'], walnut: ['#16303a', '4,11,15'], tabletop: ['#1f424a', '6,16,20'], grain: '120,190,190', bevel: '130,200,200',
    brass: 0xc8a05a, leather: 0x7a3a26, iron: 0x24383f, ceiling: 0x12272e, curtain: 0x145058,
    carpet: ['#0d2a34', '200,160,90'], felt: ['#12323c', '100,150,150', '200,160,90'],
    dust: [0.6, 0.95, 1], dustSize: 1.3, shaken: 0xa8ecf4,
    cool: [0.88, 1.02, 1.10], warm: [1.03, 1, 0.94],
  },
});

/** One at random, but not the one that is up now. */
export function anotherTheme(now) {
  const others = Object.keys(THEMES).filter((id) => id !== now);
  return others[Math.floor(Math.random() * others.length)];
}

/** The theme with this id, or the original one if a saved id is no longer known. */
export const themeOf = (id) => (Object.hasOwn(THEMES, id) ? THEMES[id] : THEMES.winter);
