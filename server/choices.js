import { randomUUID } from 'node:crypto';

// Every choice of a dish has an id that stays the same when it is renamed or
// moved: what it takes from the stock hangs on it. `before`: the options the dish
// has now. Ids that are not from there are not taken over. A page that was
// opened before there were ids sends none, so those are found by their names.
export function withChoiceIds(options, before = []) {
  const known = before.flatMap((g) => g.choices.map((c) => ({ id: c.id, group: g.name, name: c.name }))).filter((c) => c.id);
  const free = new Set(known.map((c) => c.id));
  const take = (id) => (free.delete(id) ? id : null); // each only once
  const each = (groups, idOf) => groups.map((g) => ({ ...g, choices: g.choices.map((c) => ({ ...c, id: idOf(c, g) })) }));
  const sure = each(options, (c) => take(c.id));
  return each(sure, (c, g) => c.id ?? take(known.find((k) => free.has(k.id) && k.group === g.name && k.name === c.name)?.id) ?? randomUUID());
}
