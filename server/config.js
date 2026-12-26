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

export const DEFAULT_TIMING = { pace: 1, rejoinMs: 60000, coverMs: 12000, idleMs: 30 * 60000, heartbeatMs: 15000, listMs: 250 };
