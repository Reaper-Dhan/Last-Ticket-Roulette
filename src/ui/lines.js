// The Conductor's announcements. All written for this game.
const LINES = {
  lastStart: [
    'All seated. One return ticket. Please sort it out among yourselves.',
    'The company regrets a printing shortage. Kindly resolve it quietly.',
    'Good evening, all of you. I shall only need to remember one face.',
  ],
  lastWon: ['One passenger may alight. Mind the gap; it is considerable.', 'A single ticket is left, and it has a holder. How tidy.'],
  lastLost: ['Someone is getting off. It is not you.', 'Your seat is reserved. Permanently.'],
  conSelfBang: ['I appear to have shot myself. Kindly do not record it.', 'My own lamp. My own fault. Carry on.'],
  absorbed: ['The brass took it. Nothing is torn.', 'Stopped by official insignia. Most irregular.'],
  duelWon: ['This section is yours. The other passenger may disagree.', 'One section to you. The seat is not settled yet.'],
  duelLost: ['This section goes across the table.', 'One section to your rival. Sit up.'],
  depart: [
    'This service is now departing. It will not be returning.',
    'Good evening. Kindly keep your hands where the lamp can see them.',
    'Tickets, please. No, keep them. You will want them close.',
    'Welcome aboard. The doors are locked for your comfort.',
    'All seated. The dining car has stopped serving dinner.',
  ],
  tunnel: [
    'We are entering the Tunnel. The windows will be of no further use.',
    'Tunnel ahead. Passengers may scream at a moderate volume.',
    'Lights are rationed from this point. Luck is rationed too.',
    'The mountain has us now. Please continue.',
  ],
  terminus: [
    'Next stop, Terminus. There is no stop after it.',
    'Approaching the end of the line. Check you have all your lives.',
    'Terminus. Passengers are asked to leave nothing behind, including doubts.',
    'Final section. The timetable has nothing further to say.',
  ],
  loaded: [
    'Twelve places in the tube. Not all of them are empty promises.',
    'The gun has been loaded in full view of nobody.',
    'The counts are announced. The order is a company secret.',
    'Fresh load. Please do not ask which comes first.',
    'Reloading. We apologise for the brief delay to your fate.',
  ],
  click: [
    'A blank. The company regrets the suspense.',
    'Nothing but noise. You may resume breathing.',
    'Click. Noted in the log.',
    'Empty. The gun changes hands regardless.',
    'No passenger was inconvenienced. This time.',
  ],
  selfClick: [
    'Trust, rewarded. The iron has warmed to you.',
    'Bold, and for once correct.',
    'Your own counsel held. Carry on.',
    'A brave reading of the timetable.',
  ],
  selfBang: [
    'Self-service has its drawbacks.',
    'You were warned about leaning into things.',
    'That was addressed to you, and delivered by you.',
  ],
  bang: [
    'Delivered. No signature required.',
    'A ticket is torn. The stub is non-refundable.',
    'Right on time, for once.',
    'Please mind the recoil.',
    'That one was carrying something.',
  ],
  conBang: [
    'Ah. My lamp has a new crack. How festive.',
    'Struck. I shall file a complaint with myself.',
    'You have my attention. All of it.',
    'Very good. I have buttons to spare, not patience.',
  ],
  conClick: [
    'I expected nothing and was not disappointed.',
    'The lamp stays green. For now.',
    'My turn continues. So does the track.',
  ],
  friendly: [
    'Companions travelling together are advised to aim elsewhere.',
    'How touching. Your partner will remember that.',
    'The company does not mediate disputes between passengers.',
  ],
  out: [
    'One passenger has left the service early.',
    'A seat is now vacant. Please do not put your bags on it.',
    'No tickets remain. Kindly stay where you are.',
  ],
  buy: [
    'Paid in full. No receipts.',
    'The luggage rack is lighter. Someone is not.',
    'Lost property, now found, now yours.',
    'Spend it now. It is worth nothing further up the line.',
  ],
  fork: ['The fork hums. Only one of you hears it.', 'A clear note, in private.'],
  timetable: ['Consulting the timetable. A rare sign of optimism.', 'Somewhere down the line, a shell is expected.'],
  brake: ['Emergency cord pulled. A penalty would normally apply.', 'One shell leaves early, without a ticket.'],
  thermos: ['Still warm. Somehow.', 'Refreshments are a courtesy, not a promise.'],
  coal: ['Hot coal in the breech. The company advises gloves.', 'That shell is now running express.'],
  points: ['The points have changed. So has your destination.', 'Switching tracks. Hold on to what you knew.'],
  badge: ['Staff badge displayed. It only protects once.', 'Official brass. Slightly bulletproof.'],
  whistle: ['A whistle. All hands remain still.', 'Silence on the platform, by order.'],
  nerve: ['The barrel is warm. The next live one will say more.', 'Steady hands. The iron approves.', 'Courage noted. It will be passed on, at speed.'],
  low: ['One ticket left. Do hold it carefully.', 'Down to a single stub. The lamp leans closer.', 'Last ticket. Window seats are no longer available.'],
  roundWon: ['This section is yours. The train does not slow.', 'Well travelled. Another carriage of the night awaits.', 'You may keep going. Nobody may get off.'],
  roundLost: ['This section is closed. You may request it again.', 'We will run that stretch of track once more.', 'The service has been rewound. Do better.'],
  won: ['Dawn, unscheduled. I shall have to report it.', 'You are permitted to leave. Nobody has ever checked the permit.'],
  lost: ['Your journey has been extended. Indefinitely.', 'Please make yourself comfortable. You are staff now.'],
};

const recent = [];
export function line(key) {
  const all = LINES[key];
  if (!all) return '';
  let fresh = all.filter((l) => !recent.includes(l));
  if (!fresh.length) fresh = all.filter((l) => l !== recent[recent.length - 1]);
  const pick = fresh[Math.floor(Math.random() * fresh.length)];
  recent.push(pick);
  if (recent.length > 14) recent.shift();
  return pick;
}
export const LINE_COUNT = Object.values(LINES).reduce((n, a) => n + a.length, 0);
