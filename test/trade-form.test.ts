import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const client = readFileSync(new URL('../public/client.js', import.meta.url), 'utf8');
const code = client.slice(client.indexOf('function tradeOptions('), client.indexOf('function renderTradeForm('));
class Option {
  constructor(public textContent: string, public value: string) {}
}
class Select {
  dataset: Record<string, string> = {};
  options: Option[] = [];
  value = '';
  get selectedOptions() { return this.options.filter((option) => option.value === this.value); }
  replaceChildren(...options: Option[]) {
    this.options = options;
    this.value = options[0]?.value ?? '';
  }
}
const tradeOptions = runInNewContext(`${code}\ntradeOptions`, { Option }) as
  (select: Select, options: string[][], placeholder: string) => boolean;

test('trade site selection survives unchanged updates but clears when its Structure changes', () => {
  const select = new Select();
  tradeOptions(select, [['0', 'Site 1: Mine'], ['1', 'Site 2: Greenhouse']], 'No Structure');
  select.value = '0';
  assert.equal(tradeOptions(select, [['0', 'Site 1: Mine'], ['1', 'Site 2: Greenhouse']], 'No Structure'), false);
  assert.equal(select.value, '0');
  assert.equal(tradeOptions(select, [['0', 'Site 1: Pulse Cannon'], ['1', 'Site 2: Greenhouse']], 'No Structure'), true);
  assert.equal(select.value, '');
});
