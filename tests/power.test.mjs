import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeGeoJsonData, withPowerSwitch } from '../src/utils/geoJsonAnalyzer.js';

const line = (properties) => ({
  type: 'Feature',
  properties,
  geometry: { type: 'LineString', coordinates: [[76.38, 30.34], [76.39, 30.35]] }
});
const availability = (...features) =>
  analyzeGeoJsonData({ type: 'FeatureCollection', features }).dataAvailability;

test('power lines in the file are counted, not replaced by the simulated 14', () => {
  const { power } = withPowerSwitch(availability(line({ power: 'line' }), line({ power: 'line' })), true);
  assert.equal(power.count, 2);
  assert.doesNotMatch(power.detail, /Simulated/);
});

test('without power data the switch shows the simulated feed, and off shows none', () => {
  const file = availability(line({ highway: 'primary' }));
  assert.equal(withPowerSwitch(file, true).power.count, 14);
  assert.match(withPowerSwitch(file, true).power.detail, /Simulated/);
  assert.equal(withPowerSwitch(file, false).power.available, false);
});
