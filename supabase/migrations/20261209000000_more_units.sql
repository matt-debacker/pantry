-- More inventory units (issue #38): count-style units such as bags and jars,
-- US weights and volumes, and a singular label for each unit ("1 can").
--
-- This lists every unit's final values, so it is the one place to read them.
-- reference.ts mirrors it, and reference.test.ts checks the two match.
-- US units sort ahead of metric within each dimension.

alter table public.units add column label_one text;

insert into public.units (code, label, label_one, dimension, to_base, for_inventory, sort_order) values
  ('oz',      'oz',      'oz',      'weight', 28.3495, true,  1),
  ('lb',      'lb',      'lb',      'weight', 453.592, true,  2),
  ('g',       'g',       'g',       'weight', 1,       true,  3),
  ('kg',      'kg',      'kg',      'weight', 1000,    true,  4),
  ('fl_oz',   'fl oz',   'fl oz',   'volume', 29.5735, true,  5),
  ('cups',    'cups',    'cup',     'volume', 236.588, true,  6),
  ('pints',   'pints',   'pint',    'volume', 473.176, true,  7),
  ('quarts',  'quarts',  'quart',   'volume', 946.353, true,  8),
  ('gallons', 'gallons', 'gallon',  'volume', 3785.41, true,  9),
  ('ml',      'ml',      'ml',      'volume', 1,       true,  10),
  ('L',       'L',       'L',       'volume', 1000,    true,  11),
  ('tsp',     'tsp',     'tsp',     'volume', 4.92892, false, 12),
  ('tbsp',    'tbsp',    'tbsp',    'volume', 14.7868, false, 13),
  ('count',   'count',   'count',   'each',   1,       true,  14),
  ('dozen',   'dozen',   'dozen',   'each',   12,      true,  15),
  ('cans',    'cans',    'can',     'each',   null,    true,  16),
  ('bags',    'bags',    'bag',     'each',   null,    true,  17),
  ('boxes',   'boxes',   'box',     'each',   null,    true,  18),
  ('bottles', 'bottles', 'bottle',  'each',   null,    true,  19),
  ('jars',    'jars',    'jar',     'each',   null,    true,  20),
  ('cartons', 'cartons', 'carton',  'each',   null,    true,  21),
  ('packs',   'packs',   'pack',    'each',   null,    true,  22),
  ('pods',    'pods',    'pod',     'each',   null,    true,  23),
  ('slices',  'slices',  'slice',   'each',   null,    true,  24),
  ('loaves',  'loaves',  'loaf',    'each',   null,    true,  25),
  ('rolls',   'rolls',   'roll',    'each',   null,    true,  26),
  ('sticks',  'sticks',  'stick',   'each',   null,    true,  27),
  ('heads',   'heads',   'head',    'each',   null,    true,  28),
  ('bunches', 'bunches', 'bunch',   'each',   null,    true,  29),
  ('cloves',  'cloves',  'clove',   'each',   null,    true,  30)
on conflict (code) do update set
  label = excluded.label,
  label_one = excluded.label_one,
  dimension = excluded.dimension,
  to_base = excluded.to_base,
  for_inventory = excluded.for_inventory,
  sort_order = excluded.sort_order;

alter table public.units alter column label_one set not null;

-- Count and dozen now convert (1 dozen = 12 count). Other count-style units
-- still have no factor, so cans and bags stay unrelated to count.
comment on column public.units.to_base is
  'Factor to the dimension''s base unit (g, ml, or count). Null means it doesn''t convert.';
