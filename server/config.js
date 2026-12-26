// Limits and timing shared by the Node server and the Cloudflare Worker.
export const DEFAULT_LIMITS = {
  maxConnections: 100,
  maxPerIp: 16,
  maxRooms: 50,
  maxRoomsPerIp: 8,
  maxListed: 30, // public rooms shown at once
  burst: 30, // messages per socket
  perSecond: 15,
  guesses: 10, // wrong codes or tokens per address, refilling over a minute
};

export const DEFAULT_TIMING = {
  pace: 1,
  rejoinMs: 60000, // a dropped seat is held this long once the game is on
  lobbyMs: 10 * 60000, // and this long before it: a phone goes to sleep while its owner sends the code to a friend
  strangerMs: 30000, // but not in a public room, where somebody else could have the seat
  hostMs: 20000, // before an absent host's role passes to somebody who is there
  turnMs: 45000, // for one move; then the gun goes on without a shot
  wholeTurnMs: 120000, // for all the moves of one turn together, not counting what the table spends watching them
  departMs: 60000, // a public Full Carriage room leaves by itself this long after the second passenger boards
  boardMs: 20000, // but gives each new arrival at least this long
  coverMs: 12000,
  idleMs: 30 * 60000,
  heartbeatMs: 15000,
  listMs: 250,
};
