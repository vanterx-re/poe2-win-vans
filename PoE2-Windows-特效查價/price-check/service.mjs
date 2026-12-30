// Line-delimited JSON service for the Windows overlay. No game files are opened.
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PriceLookup } from './lookup.mjs';
import { editCondition } from './trade.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const lookup = new PriceLookup(join(root, 'names.json'));

async function handle(message) {
  if (message.op === 'leagues') return { leagues: await lookup.client.leagues() };
  if (message.op === 'league') {
    lookup.client.setLeague(message.league);
    lookup.client.loadPrices().catch(() => {});
    return { league: lookup.client.league };
  }
  if (message.op === 'slack') {
    lookup.allowSlack = Boolean(message.allow);
    return { allowSlack: lookup.allowSlack };
  }
  if (message.op === 'parse') {
    const item = lookup.dictionary.parse(message.text ?? '');
    return { item: item && item.fromGame ? { title: item.title, rarity: item.rarity } : null };
  }
  if (message.op === 'lookup') return lookup.lookupText(message.text ?? '');
  if (message.op === 'search') return { names: await lookup.searchName(message.query ?? '') };
  if (message.op === 'select') return { view: await lookup.selectName(message.name) };
  if (message.op === 'edit') {
    const conditions = message.conditions ?? [];
    const found = conditions.find(item => item.id === message.id);
    if (found) {
      if (message.toggle) found.selected = !found.selected;
      if (typeof message.text === 'string') editCondition(found, message.text);
    }
    return { conditions };
  }
  if (message.op === 'research') return { view: await lookup.searchSelected(message.conditions ?? [], message.slack ?? 0) };
  throw new Error(`未知的查價指令 ${message.op}`);
}

process.stdout.on('error', () => {});
process.stdin.on('error', () => {});

const input = createInterface({ input: process.stdin });
input.on('line', async line => {
  if (!line.trim()) return;
  let message;
  try { message = JSON.parse(line); } catch {
    process.stdout.write(JSON.stringify({ id: null, error: '無效的查價請求' }) + '\n');
    return;
  }
  try {
    const result = await handle(message);
    process.stdout.write(JSON.stringify({ id: message.id, ...result }) + '\n');
  } catch (error) {
    process.stdout.write(JSON.stringify({ id: message.id, error: error.message }) + '\n');
  }
});
