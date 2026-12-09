import { test } from 'node:test';
import assert from 'node:assert/strict';

const moduleUrl = new URL('../public/build-payment.js', import.meta.url).href;
const { buildPayment } = await import(moduleUrl);

test('build payment selects only the required resource cards, including duplicates', () => {
  const design = { cost: { Energy: 2, Crystal: 1 }, credits: 10 };
  const hand = { resources: ['Energy', 'Shield', 'Crystal', 'Energy', 'Energy'], credits: 10 };
  assert.deepEqual(buildPayment(design, hand), {
    indices: [0, 3, 2], missing: [], credits: 10, creditsMissing: 0, affordable: true,
  });
});

test('build payment reports missing types and adjusted credits separately', () => {
  const design = { cost: { Metal: 2, Crystal: 1 }, credits: 10, buildCredits: 15 };
  const hand = { resources: ['Metal', 'Shield', 'Crystal'], credits: 10 };
  assert.deepEqual(buildPayment(design, hand), {
    indices: [0, 2], missing: ['1 Metal'], credits: 15, creditsMissing: 5, affordable: false,
  });
  assert.equal(buildPayment({ ...design, buildCredits: 7 }, { ...hand, resources: ['Metal', 'Crystal', 'Metal'] }).affordable, true);
});

test('build payment reflects changed hand indices and never spends power cards', () => {
  const design = { cost: { Energy: 1 }, credits: 3 };
  assert.deepEqual(buildPayment(design, { resources: ['Energy', 'Shield'], credits: 3 }).indices, [0]);
  const changed = buildPayment(design, { resources: ['Shield', 'Energy'], credits: 3 });
  assert.deepEqual(changed.indices, [1]);
  assert.equal(buildPayment(design, { resources: ['Shield'], credits: 3 }).affordable, false);
});
