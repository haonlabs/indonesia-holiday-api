import assert from 'node:assert/strict';
import { SLOW_MS, failureLabel, failureMessage, loadingLabel, progressWidth } from '../docs/calendar.js';

assert.equal(failureLabel(500), 'API error · HTTP 500');
assert.equal(failureLabel(404), 'API error · HTTP 404');
assert.equal(failureLabel(0), 'API unreachable');

assert.equal(loadingLabel(0), 'Loading holidays…');
assert.equal(loadingLabel(SLOW_MS - 1), 'Loading holidays…');
assert.equal(loadingLabel(SLOW_MS), 'Waking up… up to 1 min');

assert.equal(progressWidth(0), 0);
assert.equal(progressWidth(30000), 50);
assert.equal(progressWidth(120000), 95);

assert.equal(failureMessage(503, false), 'The server answered with HTTP 503');
assert.equal(failureMessage(0, true), 'The API didn’t answer within 75 s');
assert.equal(failureMessage(0, false), 'Could not reach the API');

console.log('docs status checks passed');
