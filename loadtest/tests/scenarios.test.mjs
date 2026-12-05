import assert from 'node:assert/strict';
import { test } from 'node:test';
import { journeyFor, optionsFor, phaseAt } from '../scenarios.js';

test('ramp measures a full five minutes at 500 VUs and gates that interval', () => {
  const options = optionsFor('ramp');
  assert.deepEqual(options.scenarios.ramp.stages[3], { duration: '300s', target: 500 });
  assert.equal(phaseAt('ramp', 299999), 'ramp_up');
  assert.equal(phaseAt('ramp', 300000), 'steady_500');
  assert.equal(phaseAt('ramp', 599999), 'steady_500');
  assert.equal(phaseAt('ramp', 600000), 'ramp_down');
  assert.deepEqual(options.thresholds['http_req_duration{endpoint:feed,phase:steady_500}'], ['p(95)<300']);
  assert.deepEqual(options.thresholds['http_req_failed{phase:steady_500}'], ['rate<0.01']);
  assert.deepEqual(options.thresholds['http_reqs{endpoint:events,phase:steady_500}'], ['count>0']);
});

test('smoke, spike and soak each have the intended scheduling', () => {
  assert.equal(optionsFor('smoke').scenarios.smoke.iterations, 5);
  assert.deepEqual(optionsFor('spike').scenarios.spike.stages[1], { duration: '5s', target: 500 });
  assert.equal(optionsFor('soak').scenarios.soak.duration, '30m');
  assert.equal(optionsFor('soak').scenarios.soak.vus, 100);
  assert.throws(() => optionsFor('constructor'), /PROFILE/);
});

test('journey mix covers browsing, conversions and skips at fixed rates', () => {
  const journeys = Array.from({ length: 100 }, (_, index) => journeyFor('ramp', 27, index));
  const counts = Object.fromEntries(['paginate', 'search', 'detail', 'cart', 'purchase', 'skip'].map(
    (action) => [action, journeys.filter((journey) => journey[action]).length],
  ));
  assert.deepEqual(counts, { paginate: 25, search: 20, detail: 65, cart: 10, purchase: 3, skip: 10 });
  assert.ok(journeys.every((journey) => !journey.purchase || journey.cart && journey.detail));
});

test('short smoke covers every journey type', () => {
  const journeys = Array.from({ length: 5 }, (_, index) => journeyFor('smoke', 1, index));
  for (const action of ['paginate', 'search', 'detail', 'cart', 'purchase', 'skip']) {
    assert.ok(journeys.some((journey) => journey[action]), action);
  }
});
