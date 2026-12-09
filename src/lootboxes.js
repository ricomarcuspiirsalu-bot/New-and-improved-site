// 74,400 tickets make every requested probability an integer number of outcomes.
export const TICKETS = 74_400;
export const pins = [
  { tier: 'Gold', odds: 400, name: 'Sunburst', icon: 'sun' },
  { tier: 'Red', odds: 160, name: 'Ember', icon: 'flame' },
  { tier: 'Pink', odds: 31, name: 'Wildflower', icon: 'flower-2' },
  { tier: 'Purple', odds: 6, name: 'Crescent', icon: 'moon' },
  { tier: 'Blue', odds: 1.25, name: 'Raincloud', icon: 'cloud-rain' },
];

export function pinsForTicket(ticket) {
  let end = 0;
  const result = [];
  for (const pin of pins.slice(0, -1)) {
    const start = end;
    end += TICKETS / pin.odds;
    if (ticket >= start && ticket < end) result.push(pin);
  }
  // Blue occupies the last 80% of tickets, overlapping the tail of Purple.
  const blue = pins.at(-1);
  if (ticket >= TICKETS - TICKETS / blue.odds) result.push(blue);
  return result;
}

export function drawPins() {
  const value = new Uint32Array(1);
  const limit = 2 ** 32 - (2 ** 32 % TICKETS);
  do {
    crypto.getRandomValues(value);
  } while (value[0] >= limit);
  return pinsForTicket(value[0] % TICKETS);
}

// The strip is presentation only. The award is already drawn before any cards are arranged.
export function pinReel(winner, spin = false) {
  const centre = 8;
  const index = pins.indexOf(winner);
  const resting = Array.from({ length: centre * 2 + 1 },
    (_, i) => pins[(index + i - centre + pins.length * 2) % pins.length]);
  const lead = [];
  if (spin) {
    for (let pass = 0; pass < 5; pass++) {
      const bag = [...pins];
      while (bag.length) lead.push(bag.splice(Math.floor(Math.random() * bag.length), 1)[0]);
    }
  }
  return { cards: [...lead, ...resting], stop: lead.length + centre };
}
