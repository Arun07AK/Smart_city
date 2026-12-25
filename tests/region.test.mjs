import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectRegion } from '../src/utils/regionDetector.js';

test('an empty entry in the feature list is skipped, not fatal', () => {
  const clinic = { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [76.38, 30.34] } };
  const region = detectRegion({ type: 'FeatureCollection', features: [clinic, null] });
  assert.equal(region.valid, true);
  assert.equal(region.positions, 1);
});
