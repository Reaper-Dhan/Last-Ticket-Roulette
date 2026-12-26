// The story of the No. 6. Written for this game.
export const PROLOGUE = [
  { label: 'By post, twelve winters late', title: 'One way', text: [
    'The envelope holds a single ticket. The No. 6, Hollow Line, one way. Your name is on it in a clerk’s careful hand.',
    'They tore up the Hollow Line years ago.',
  ] },
  { label: 'The platform', title: 'The last time', text: [
    'You held a ticket for the No. 6 once before. You gave it to your sister. Nell wanted to be home by morning, and you said you would catch the next one.',
    'There was no next one. The No. 6 went out into the blizzard and was never seen again.',
  ] },
  { label: 'The dining car', title: 'It stops for you', text: [
    'There is nobody in the cab. One table is laid, without plates: an old lever gun, and a handful of shells.',
    'The one who sits down opposite has a railway lamp where a head should be. It is burning green.',
  ] },
  { label: 'Conditions of travel', title: 'Three sections', text: [
    '“Departure. Tunnel. Terminus,” says the Conductor. “We take turns. Keep one ticket whole to the end of the line, and you may ask this train for one thing.”',
    'You already know what you will ask for.',
  ] },
];

// Told after each section won in solo or co-op.
export const CHAPTERS = [
  { label: 'Departure, cleared', title: 'Lost property', text: [
    'Everything on the luggage rack has a tag. A thermos. A whistle. A tuning fork. All handed in on the same night, twelve winters ago.',
    'The last tag is tied to a red wool glove. You know the darning on the thumb. You did it yourself, badly, for Nell.',
  ] },
  { label: 'Tunnel, cleared', title: 'The box at Harrow Viaduct', text: [
    'A lit window slides past in the dark. A signal box. A man is asleep across the levers, and the lamp beside him is green.',
    '“Thirty-one hours on shift,” the Conductor says, not looking. “The bridge was already down. The guard saw it, and fired to wake him. Six shots, all blanks. That is what the gun was for.”',
    '“He slept through every one.”',
  ] },
  { label: 'Terminus', title: 'Tobias Wick', text: [
    'The train slows, high above the snow. Ahead, the rails stop in mid-air.',
    '“I was the signalman,” says the Conductor. “I have shown this train a green light every night since. I cannot turn the lamp myself. I have tried.” He lays the gun down. “You kept your ticket. Ask.”',
  ] },
];

export const CHOICES = [
  { id: 'red', label: 'Turn his lamp to red', note: 'Stop the train for everyone' },
  { id: 'door', label: 'Ask for Nell, and leave', note: 'Take her home' },
];

export const EPILOGUES = {
  red: { label: 'Ending: Red', title: 'Relieved', text: [
    'The glass is hot, and stiff with twelve years of frost. It turns. Red floods the car, the snow and the broken rails, and the No. 6 stops with a yard to spare.',
    'The doors open. They climb down one by one, stiff and blinking, asking what station this is. The last of them is wearing one red glove.',
    'In the dining car the Conductor sits very still. “Relieved,” says Tobias Wick, the way a man says it at the end of a shift. Then the lamp goes out.',
  ] },
  door: { label: 'Ending: Green', title: 'The next one', text: [
    'Nell is on the platform before you finish saying her name, one hand bare, cross about the cold. She thinks it is the same night. You let her.',
    'Behind you a whistle blows. The lamp is still green. The No. 6 pulls out for the viaduct with every other seat still taken.',
    'Next winter an envelope comes. Neither of you opens it. It is thick enough to hold a great many tickets.',
  ] },
};

// Told when a section is lost, by section.
export const DEFEATS = [
  'Your last ticket tears. The snow outside begins to run backwards, and the platform slides into view again. You are just getting on.',
  'Your last ticket tears. In the dark a man sleeps on beside a green lamp. The tunnel takes a breath, and lets you in again.',
  'Your last ticket tears, and the rails run out. There is no crash. Only the dining car, the table laid, and the lamp burning green. “Again,” says the Conductor, almost kindly.',
];

export const PREMISE = {
  last: 'Everyone at this table was sold a journey home. The company printed one ticket back. The Conductor stands in the aisle and waits to see who is holding it.',
  coop: 'Two tickets came in the post, twelve winters late, for a train that never arrived. You each lost someone on the No. 6. The Conductor will hear one request, if one of you lasts to the end of the line.',
  duel: 'The same seat on the No. 6 has been sold twice. The Conductor regrets the error. He will honour one ticket, and has left you the gun to settle whose.',
};

// Full Carriage: AI passengers by seat (p1 is used when the human seat is filled by the company).
export const PASSENGERS = { p1: 'Big Anselm', p2: 'Mr. Quill', p3: 'Old Tamsin', p4: 'Corporal Ode', p5: 'Miss Vesper', p6: 'Doctor Rao', p7: 'Ilse Brandt', p8: 'Tommy Pell' };

export const LAST_END = {
  won: { label: 'Alighting', title: 'Your stop', text: [
    'Every other seat is empty and the train is slowing. The Conductor inspects your ticket for a long moment, then holds the door.',
    'On the platform you count your pockets. There is a stub in there for everyone who sat down. You do not remember picking them up.',
  ] },
  lost: { label: 'Carried on', title: 'No return', text: [
    'The company sold every seat and printed one return. The door opens, somebody else steps down, and it shuts again.',
    'The Conductor tears your stub in half, neatly, and asks if you would care to see the dinner menu. There has not been dinner for years.',
  ] },
};

export const DUEL_END = {
  won: 'The Conductor punches your ticket and wishes you a pleasant journey. Only then do you remember that nobody has ever come back from one.',
  lost: 'Your ticket is void. The train slows just enough to put you off in the snow. It is some time before you realise you were the lucky one.',
};
