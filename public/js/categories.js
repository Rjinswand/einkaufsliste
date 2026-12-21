export const LIST_KINDS = {
  shopping: {
    id: 'shopping',
    label: 'Einkaufsliste',
    groupLabel: 'Einkaufen',
    emoji: '🛒',
    itemSingular: 'Artikel',
    addPlaceholder: 'Artikel hinzufügen (z. B. 2 L Milch)',
    qtyLabel: 'Menge',
    qtyPlaceholder: 'z. B. 2 L',
    emptySub:
      'Füge oben deinen ersten Artikel hinzu – Mengen wie „2 L Milch“ oder „Drogerie: Shampoo“ werden automatisch erkannt.',
  },
  todo: {
    id: 'todo',
    label: 'To-do-Liste',
    groupLabel: 'To-do-Listen',
    emoji: '✅',
    itemSingular: 'Aufgabe',
    addPlaceholder: 'Aufgabe hinzufügen (z. B. Montag: Arzt anrufen)',
    qtyLabel: 'Dauer / Info',
    qtyPlaceholder: 'z. B. 15 Min.',
    emptySub:
      'Füge oben deine erste Aufgabe hinzu – z. B. „Montag: Steuererklärung“ oder „Dienstag Anruf“.',
  },
};

export const FALLBACK_CATEGORY = {
  id: 'other',
  label: 'Sonstiges',
  emoji: '📌',
};

export const SHOPPING_STORE_PRESET = [
  { id: 'supermarkt', label: 'Supermarkt', emoji: '🏪' },
  { id: 'discounter', label: 'Discounter', emoji: '🛒' },
  { id: 'drogerie', label: 'Drogerie', emoji: '🧴' },
];

export const SHOPPING_AISLE_PRESET = [
  { id: 'produce', label: 'Obst & Gemüse', emoji: '🥦' },
  { id: 'bakery', label: 'Backwaren', emoji: '🥖' },
  { id: 'dairy', label: 'Kühlregal & Milch', emoji: '🥛' },
  { id: 'meat', label: 'Fleisch & Fisch', emoji: '🥩' },
  { id: 'pantry', label: 'Vorrat & Kochen', emoji: '🍝' },
  { id: 'frozen', label: 'Tiefkühl', emoji: '🧊' },
  { id: 'drinks', label: 'Getränke', emoji: '🥤' },
  { id: 'household', label: 'Haushalt & Drogerie', emoji: '🧴' },
];

export const TODO_SHORT_WEEK_PRESET = [
  { id: 'montag', label: 'Montag', emoji: '📅' },
  { id: 'dienstag', label: 'Dienstag', emoji: '📅' },
  { id: 'mittwoch', label: 'Mittwoch', emoji: '📅' },
];

export const TODO_FULL_WEEK_PRESET = [
  { id: 'montag', label: 'Montag', emoji: '📅' },
  { id: 'dienstag', label: 'Dienstag', emoji: '📅' },
  { id: 'mittwoch', label: 'Mittwoch', emoji: '📅' },
  { id: 'donnerstag', label: 'Donnerstag', emoji: '📅' },
  { id: 'freitag', label: 'Freitag', emoji: '📅' },
  { id: 'samstag', label: 'Samstag', emoji: '🌤️' },
  { id: 'sonntag', label: 'Sonntag', emoji: '☀️' },
];

export const CATEGORY_PRESETS = {
  shopping: [
    { id: 'shopping-stores', label: 'Supermarkt / Discounter / Drogerie', items: SHOPPING_STORE_PRESET },
    { id: 'shopping-aisles', label: 'Warengruppen (Obst, Milch, …)', items: SHOPPING_AISLE_PRESET },
  ],
  todo: [
    { id: 'todo-short-week', label: 'Montag / Dienstag / Mittwoch', items: TODO_SHORT_WEEK_PRESET },
    { id: 'todo-full-week', label: 'Ganze Woche (Mo–So)', items: TODO_FULL_WEEK_PRESET },
  ],
};

// Backwards-compatible export for older callers
export const CATEGORIES = [...SHOPPING_STORE_PRESET, ...SHOPPING_AISLE_PRESET, FALLBACK_CATEGORY];

const ALL_KNOWN_META = new Map(
  [
    ...SHOPPING_STORE_PRESET,
    ...SHOPPING_AISLE_PRESET,
    ...TODO_FULL_WEEK_PRESET,
    FALLBACK_CATEGORY,
  ].map((c) => [c.id, c])
);

const AISLE_KEYWORDS = [
  {
    id: 'produce',
    words: [
      'apfel', 'äpfel', 'banane', 'birne', 'orange', 'mandarine', 'zitrone', 'limette',
      'traube', 'erdbeere', 'himbeere', 'blaubeere', 'heidelbeere', 'mango', 'kiwi',
      'avocado', 'tomate', 'gurke', 'salat', 'karotte', 'möhre', 'kartoffel', 'zwiebel',
      'knoblauch', 'paprika', 'brokkoli', 'blumenkohl', 'zucchini', 'aubergine', 'spinat',
      'pilz', 'champignon', 'lauch', 'porree', 'ingwer', 'kräuter', 'basilikum', 'petersilie',
      'beere', 'obst', 'gemüse', 'feldsalat', 'rucola', 'radieschen', 'kürbis', 'kohlrabi',
    ],
  },
  {
    id: 'bakery',
    words: [
      'brot', 'brötchen', 'semmel', 'toast', 'baguette', 'croissant', 'brezel', 'kuchen',
      'gebäck', 'ciabatta', 'laugen', 'knäckebrot', 'vollkornbrot', 'muffin', 'wrap',
    ],
  },
  {
    id: 'dairy',
    words: [
      'milch', 'butter', 'käse', 'joghurt', 'quark', 'sahne', 'frischkäse', 'mozzarella',
      'parmesan', 'feta', 'gouda', 'butterkäse', 'schmand', 'crème fraîche', 'skyr',
      'kefir', 'ei', 'eier', 'margarine', 'tofu', 'hafermilch', 'mandelmilch', 'sojamilch',
      'oatly', 'pudding', 'hummus',
    ],
  },
  {
    id: 'meat',
    words: [
      'fleisch', 'hähnchen', 'hühnchen', 'pute', 'rind', 'schwein', 'hackfleisch', 'wurst',
      'schinken', 'salami', 'speck', 'bacon', 'steak', 'schnitzel', 'fisch', 'lachs',
      'thunfisch', 'garnele', 'forelle', 'bratwurst', 'leberkäse',
    ],
  },
  {
    id: 'frozen',
    words: [
      'tiefkühl', 'eis', 'pizza', 'pommes', 'fischstäbchen', 'lasagne',
    ],
  },
  {
    id: 'drinks',
    words: [
      'wasser', 'sprudel', 'saft', 'orangensaft', 'apfelsaft', 'cola', 'limo', 'limonade',
      'eistee', 'tee', 'kaffee', 'espresso', 'bier', 'wein', 'sekt', 'prosecco', 'energydrink',
      'sirup', 'kakao', 'matcha',
    ],
  },
  {
    id: 'pantry',
    words: [
      'nudel', 'pasta', 'spaghetti', 'reis', 'mehl', 'zucker', 'salz', 'pfeffer', 'öl',
      'olivenöl', 'essig', 'pesto', 'tomatenmark', 'passierte', 'sauce', 'soße', 'senf',
      'ketchup', 'mayo', 'müsli', 'haferflocken', 'cornflakes', 'honig', 'marmelade',
      'nutella', 'schokolade', 'chips', 'nüsse', 'mandel', 'linse', 'bohne', 'kichererbse',
      'brühe', 'gewürz', 'backpulver', 'hefe', 'konserve', 'dose', 'couscous', 'bulgur',
    ],
  },
  {
    id: 'household',
    words: [
      'klopapier', 'toilettenpapier', 'küchenrolle', 'taschentuch', 'taschentücher',
      'spülmittel', 'waschmittel', 'weichspüler', 'reiniger', 'müllbeutel', 'schwamm',
      'zahnpasta', 'zahnbürste', 'shampoo', 'duschgel', 'seife', 'deo', 'creme',
      'alufolie', 'backpapier', 'frischhaltefolie', 'batterie', 'windel', 'geschirrspültab',
      'tabs', 'kerze', 'serviette', 'rasierer',
    ],
  },
];

const DROGERIE_WORDS = AISLE_KEYWORDS.find((g) => g.id === 'household').words;

const STORE_PREFIX_ALIASES = [
  { id: 'drogerie', aliases: ['drogerie', 'dm', 'rossmann', 'müller', 'budni'] },
  { id: 'discounter', aliases: ['discounter', 'aldi', 'lidl', 'netto', 'penny', 'norma'] },
  { id: 'supermarkt', aliases: ['supermarkt', 'rewe', 'edeka', 'kaufland', 'tegut', 'hit', 'famila'] },
];

const WEEKDAY_ALIASES = [
  { id: 'montag', aliases: ['montag', 'mo'] },
  { id: 'dienstag', aliases: ['dienstag', 'di'] },
  { id: 'mittwoch', aliases: ['mittwoch', 'mi'] },
  { id: 'donnerstag', aliases: ['donnerstag', 'do'] },
  { id: 'freitag', aliases: ['freitag', 'fr'] },
  { id: 'samstag', aliases: ['samstag', 'sa'] },
  { id: 'sonntag', aliases: ['sonntag', 'so'] },
];

export function normalizeListKind(kind) {
  return kind === 'todo' ? 'todo' : 'shopping';
}

export function getListKindMeta(kind) {
  return LIST_KINDS[normalizeListKind(kind)];
}

export function createCategoryId(label = '') {
  const slug = String(label)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20);
  const rand =
    globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function'
      ? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(3)), (b) =>
          b.toString(16).padStart(2, '0')
        ).join('')
      : Math.random().toString(16).slice(2, 8);
  return slug ? `${slug}-${rand}` : `cat-${rand}`;
}

export function getDefaultPresetForKind(kind, now = Date.now()) {
  const base = normalizeListKind(kind) === 'todo' ? TODO_SHORT_WEEK_PRESET : SHOPPING_STORE_PRESET;
  return base.map((cat, idx) => ({
    id: cat.id,
    label: cat.label,
    emoji: cat.emoji,
    order: idx,
    updatedAt: now,
    deletedAt: null,
  }));
}

export function resolveListCategories(doc) {
  const kind = normalizeListKind(doc?.kind);
  const rawCats = Array.isArray(doc?.customCategories) ? doc.customCategories : null;

  let active;
  if (rawCats && rawCats.length > 0) {
    active = rawCats
      .filter((c) => c && c.deletedAt === null && String(c.label || '').trim().length > 0)
      .sort((a, b) => {
        const ao = Number.isFinite(a.order) ? a.order : 0;
        const bo = Number.isFinite(b.order) ? b.order : 0;
        if (ao !== bo) return ao - bo;
        return String(a.id).localeCompare(String(b.id));
      })
      .map((c) => ({
        id: c.id,
        label: c.label,
        emoji: c.emoji || '🏷️',
      }));
  } else {
    // Legacy schema-1 shopping lists without customCategories keep aisle grouping
    active =
      kind === 'todo' ? [...TODO_SHORT_WEEK_PRESET] : [...SHOPPING_AISLE_PRESET];
  }

  // Always provide a fallback bucket at the end if not already present
  if (!active.some((c) => c.id === FALLBACK_CATEGORY.id)) {
    active.push({ ...FALLBACK_CATEGORY });
  }
  return active;
}

export function getCategoryMeta(id, categories = null) {
  if (Array.isArray(categories)) {
    const hit = categories.find((c) => c.id === id);
    if (hit) return hit;
  }
  return ALL_KNOWN_META.get(id) || FALLBACK_CATEGORY;
}

function matchKeywordGroup(lower, tokens, groups) {
  // Pass 1: exact token match (avoids short substring false positives like "ei" in "Geheimzutat")
  for (const group of groups) {
    for (const word of group.words) {
      if (tokens.includes(word)) {
        return group.id;
      }
    }
  }
  // Pass 2: compound substring match for >= 4 chars plus common German suffixes "tee"/"öl"
  for (const group of groups) {
    for (const word of group.words) {
      if (word.length >= 4 && lower.includes(word)) {
        return group.id;
      }
      if ((word === 'tee' || word === 'öl') && tokens.some((t) => t.endsWith(word))) {
        return group.id;
      }
    }
  }
  return null;
}

export function guessCategory(name, options = {}) {
  const lower = String(name || '').toLowerCase().trim();
  if (!lower) return 'other';

  const kind = normalizeListKind(options.kind);
  const availableIds = Array.isArray(options.categories)
    ? new Set(options.categories.map((c) => c.id))
    : null;
  const tokens = lower.split(/[^\p{L}]+/u).filter(Boolean);

  if (kind === 'todo') {
    for (const wd of WEEKDAY_ALIASES) {
      if (availableIds && !availableIds.has(wd.id)) continue;
      if (tokens.some((t) => wd.aliases.includes(t))) {
        return wd.id;
      }
    }
    if (Array.isArray(options.categories)) {
      for (const cat of options.categories) {
        if (cat.id === 'other') continue;
        const catLower = String(cat.label || '').toLowerCase();
        if (catLower.length >= 3 && tokens.includes(catLower)) {
          return cat.id;
        }
      }
    }
    return 'other';
  }

  // Shopping mode: check store-based categories first when configured
  if (!availableIds || availableIds.has('drogerie') || availableIds.has('discounter') || availableIds.has('supermarkt')) {
    // Explicit store keyword inside name
    for (const store of STORE_PREFIX_ALIASES) {
      if (availableIds && !availableIds.has(store.id)) continue;
      if (tokens.some((t) => store.aliases.includes(t))) {
        return store.id;
      }
    }
    // Drogerie item heuristic
    if (
      (!availableIds || availableIds.has('drogerie')) &&
      matchKeywordGroup(lower, tokens, [{ id: 'drogerie', words: DROGERIE_WORDS }])
    ) {
      return 'drogerie';
    }
    // If store categories exist and aisle categories do NOT exist, default to supermarkt when available
    if (availableIds && !availableIds.has('dairy') && !availableIds.has('produce')) {
      if (availableIds.has('supermarkt')) return 'supermarkt';
      return 'other';
    }
  }

  // Fallback to aisle-based keyword matching (legacy schema-1 lists or aisle preset)
  const aisleMatch = matchKeywordGroup(lower, tokens, AISLE_KEYWORDS);
  if (aisleMatch && (!availableIds || availableIds.has(aisleMatch))) {
    return aisleMatch;
  }

  return 'other';
}

const QTY_PREFIX_RE =
  /^(\d+(?:[.,]\d+)?\s*(?:x|×|kg|g|mg|l|ml|cl|dl|stk\.?|stück|pkg\.?|pack(?:ung(?:en)?)?|fl\.?|flasche(?:n)?|dose(?:n)?|bund|becher|tafel(?:n)?|glas|gläser|netz|sack|kiste|rollen?)?)\s+(.+)$/i;

function matchLeadingCategoryPrefix(input, kind, categories) {
  const colonMatch = /^([^:]{2,28}):\s*(.+)$/.exec(input);
  if (!colonMatch) return null;

  const prefixRaw = colonMatch[1].trim().toLowerCase();
  const rest = colonMatch[2].trim();
  if (!rest) return null;

  // Match against custom category labels first
  if (Array.isArray(categories)) {
    for (const cat of categories) {
      if (cat.id === 'other') continue;
      if (cat.label.toLowerCase() === prefixRaw || cat.id.toLowerCase() === prefixRaw) {
        return { categoryId: cat.id, name: rest };
      }
    }
  }

  const aliases = kind === 'todo' ? WEEKDAY_ALIASES : STORE_PREFIX_ALIASES;
  for (const entry of aliases) {
    if (entry.aliases.includes(prefixRaw)) {
      const exists = !Array.isArray(categories) || categories.some((c) => c.id === entry.id);
      if (exists) {
        return { categoryId: entry.id, name: rest };
      }
    }
  }

  return null;
}

export function parseItemInput(rawInput, options = {}) {
  const trimmed = String(rawInput || '').trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    return { name: '', qty: '', category: 'other' };
  }

  const kind = normalizeListKind(options.kind);
  const categories = Array.isArray(options.categories) ? options.categories : null;

  let workingText = trimmed;
  let explicitCategory = null;

  const prefixHit = matchLeadingCategoryPrefix(workingText, kind, categories);
  if (prefixHit) {
    explicitCategory = prefixHit.categoryId;
    workingText = prefixHit.name;
  }

  let qty = '';
  let name = workingText;

  // Only parse leading quantities for shopping lists so TODOs like "3 Mails beantworten" stay intact
  if (kind === 'shopping') {
    const match = QTY_PREFIX_RE.exec(workingText);
    if (match) {
      const possibleQty = match[1].trim();
      const rest = match[2].trim();
      if (rest.length >= 2) {
        qty = possibleQty;
        name = rest;
      }
    }
  }

  const category =
    explicitCategory ?? guessCategory(name, { kind, categories: categories ?? undefined });

  return {
    name: name.slice(0, 140),
    qty: qty.slice(0, 40),
    category,
  };
}
