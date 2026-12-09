import assert from 'node:assert/strict';
import test from 'node:test';
import { pinReel, pins, pinsForTicket, TICKETS } from '../src/lootboxes.js';

test('every box awards pins and all five per-box odds are exact', () => {
  const counts = { Gold: 0, Red: 0, Pink: 0, Purple: 0, Blue: 0 };
  let doubleDrops = 0;
  for (let ticket = 0; ticket < TICKETS; ticket++) {
    const tiers = pinsForTicket(ticket).map((pin) => pin.tier);
    if (tiers.length === 2) {
      assert.deepEqual(tiers, ['Purple', 'Blue']);
      doubleDrops++;
    } else assert.equal(tiers.length, 1);
    for (const tier of tiers) counts[tier]++;
  }
  assert.deepEqual(counts, {
    Gold: TICKETS / 400, Red: TICKETS / 160, Pink: TICKETS / 31,
    Purple: TICKETS / 6, Blue: TICKETS * 4 / 5,
  });
  assert.equal(doubleDrops, 571);
});

test('the reel passes every tier and lands on the same pin and neighbours shown after opening', () => {
  for (const winner of pins) {
    const spin = pinReel(winner, true);
    const rest = pinReel(winner);
    assert.deepEqual(new Set(spin.cards.slice(6, spin.stop)), new Set(pins));
    assert.equal(spin.cards[spin.stop], winner);
    assert.equal(rest.cards[rest.stop], winner);
    assert.deepEqual(spin.cards.slice(spin.stop - rest.stop), rest.cards);
  }
});
