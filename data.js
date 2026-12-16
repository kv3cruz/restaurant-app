// Seed data for the demo. Prices in USD (mid-range US restaurant & bar), tax included. q = image search for tools/fetch-images.mjs
const PREP_SIZES = { shot: ['Shot', '1.5 oz', 45], copa: ['Glass', '2 oz', 60], doble: ['Double', '3 oz', 90], jarra: ['Pitcher', '1 L', 240], botella: ['Bottle', '750 ml', 750] };

const COOK = { name: 'Doneness', min: 1, max: 1, options: [['Rare', 0], ['Medium', 0], ['Medium well', 0], ['Well done', 0]] };
const SIDE = { name: 'Side', min: 1, max: 1, options: [['French fries', 0], ['Mashed potatoes', 0], ['Green salad', 0], ['Rice', 0]] };
const SAUCE = { name: 'Salsas', min: 0, max: 3, options: [['Green', 0], ['Red', 0], ['Habanero', 0], ['Chipotle', 0]] };

const SEED = {
  tax: 0.16,
  tables: [
    ...Array.from({ length: 12 }, (_, i) => ({ id: 'M' + (i + 1), area: 'Dining', seats: [2, 4, 4, 6, 2, 4, 8, 4, 2, 4, 6, 4][i] })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: 'B' + (i + 1), area: 'Bar', seats: 1 })),
  ],
  categories: [
    { id: 'entradas', name: 'Starters', emoji: '🥑', area: 'cocina' },
    { id: 'fuertes', name: 'Mains', emoji: '🍽️', area: 'cocina' },
    { id: 'postres', name: 'Desserts', emoji: '🍰', area: 'cocina' },
    { id: 'cocteles', name: 'Cocktails', emoji: '🍹', area: 'bar' },
    { id: 'destilados', name: 'Spirits', emoji: '🥃', area: 'bar' },
    { id: 'cervezas', name: 'Beer', emoji: '🍺', area: 'bar' },
    { id: 'sinalcohol', name: 'Non-alcoholic', emoji: '🥤', area: 'bar' },
  ],
  items: [
    // Starters
    { id: 'guacamole', cat: 'entradas', name: 'Guacamole & chips', price: 12, emoji: '🥑', desc: 'Avocado, pico de gallo and house tortilla chips.', q: ['wiki:Guacamole'],
      groups: [{ name: 'Extras', min: 0, max: 3, options: [['Pork rinds', 3], ['Fresh cheese', 2], ['Grasshoppers', 4]] }, { name: 'Spice level', min: 1, max: 1, options: [['Mild', 0], ['Medium', 0], ['Extra hot', 0]] }] },
    { id: 'sopa', cat: 'entradas', name: 'French onion soup', price: 9, emoji: '🍲', desc: 'Beef broth, caramelized onion and gruyère.', q: ['meal:French Onion Soup'],
      groups: [{ name: 'Extras', min: 0, max: 2, options: [['Extra bread', 1], ['Double cheese', 2]] }] },
    { id: 'ensalada', cat: 'entradas', name: 'Caesar salad', price: 11, emoji: '🥗', desc: 'Romaine, parmesan, croutons and Caesar dressing.', q: ['wiki:Caesar_salad'],
      groups: [{ name: 'Protein', min: 0, max: 1, options: [['Grilled chicken', 5], ['Shrimp', 7], ['Salmon', 8]] }, { name: 'Dressing', min: 1, max: 1, options: [['Caesar', 0], ['Vinaigrette', 0], ['On the side', 0]] }] },
    { id: 'tacos', cat: 'entradas', name: 'Fish tacos (3)', price: 14, emoji: '🌮', desc: 'Battered fish, purple cabbage and chipotle mayo.', q: ['meal:Fish Tacos', 'meal:Tacos', 'meal:Fish'],
      groups: [{ name: 'Tortilla', min: 1, max: 1, options: [['Corn', 0], ['Flour', 0]] }, SAUCE] },
    // Mains
    { id: 'ribeye', cat: 'fuertes', name: 'Rib eye 14 oz', price: 42, emoji: '🥩', desc: 'Grilled, with herb butter.', q: ['meal:Steak Diane', 'meal:Steak'],
      groups: [COOK, SIDE, { name: 'Extras', min: 0, max: 3, options: [['Mushrooms', 3], ['Pepper sauce', 3], ['Bone marrow', 8]] }] },
    { id: 'hamburguesa', cat: 'fuertes', name: 'House burger', price: 17, emoji: '🍔', desc: '7 oz beef patty, cheddar, bacon, brioche bun.', q: ['meal:Burger', 'meal:Hamburger'],
      groups: [COOK, SIDE, { name: 'Extras', min: 0, max: 4, options: [['Extra bacon', 3], ['Avocado', 2], ['Fried egg', 2], ['Double patty', 6]] }, { name: 'Hold', min: 0, max: 3, options: [['No onion', 0], ['No tomato', 0], ['No pickles', 0]] }] },
    { id: 'salmon', cat: 'fuertes', name: 'Baked salmon', price: 28, emoji: '🐟', desc: 'Salmon with fennel, tomato and lemon.', q: ['meal:Baked salmon', 'meal:Salmon'],
      groups: [SIDE, { name: 'Sauce', min: 1, max: 1, options: [['Lemon butter', 0], ['Mango habanero', 0], ['No sauce', 0]] }] },
    { id: 'pasta', cat: 'fuertes', name: 'Fettuccine Alfredo', price: 19, emoji: '🍝', desc: 'Fettuccine in a creamy parmesan sauce.', q: ['meal:Fettuccine Alfredo', 'meal:Fettucine alfredo', 'meal:Pasta'],
      groups: [{ name: 'Protein', min: 0, max: 1, options: [['Chicken', 5], ['Shrimp', 7]] }, { name: 'Extras', min: 0, max: 2, options: [['Garlic bread', 3], ['Extra parmesan', 2]] }] },
    { id: 'enchiladas', cat: 'fuertes', name: 'Chicken enchiladas', price: 18, emoji: '🫔', desc: 'Chicken, creamy green salsa and melted cheese.', q: ['meal:Chicken Enchilada', 'meal:Enchilada'],
      groups: [{ name: 'Sauce', min: 1, max: 1, options: [['Green', 0], ['Red', 0], ['Mole', 2]] }, { name: 'Sides', min: 0, max: 2, options: [['Rice', 0], ['Beans', 0]] }] },
    // Desserts
    { id: 'pastel', cat: 'postres', name: 'Chocolate cake', price: 10, emoji: '🍫', desc: 'Warm dark chocolate cake.', q: ['meal:Chocolate Gateau', 'meal:Chocolate'],
      groups: [{ name: 'Add', min: 0, max: 1, options: [['Vanilla ice cream', 3], ['Whipped cream', 1]] }] },
    { id: 'cheesecake', cat: 'postres', name: 'Berry cheesecake', price: 9, emoji: '🍰', desc: 'Baked New York-style cheesecake.', q: ['meal:Cheesecake', 'meal:New York cheesecake'], groups: [] },
    { id: 'pay', cat: 'postres', name: 'Apple pie', price: 8, emoji: '🥧', desc: 'With cinnamon and pecan crumble.', q: ['meal:Apple Frangipan', 'meal:Apple'],
      groups: [{ name: 'Add', min: 0, max: 1, options: [['Vanilla ice cream', 3]] }] },

    // Cocktails: each size pours `ml` scaled from the base recipe (glass = 60 ml)
    { id: 'margarita', cat: 'cocteles', name: 'Margarita', emoji: '🍸', desc: 'Tequila, triple sec and lime.', q: ['drink:Margarita'], base: { tequila: 60, triplesec: 20 },
      sizes: { copa: 12, doble: 17, jarra: 45 }, groups: [{ name: 'Flavor', min: 1, max: 1, options: [['Classic', 0], ['Mango', 2], ['Tamarind', 2], ['Strawberry', 2]] }, { name: 'Rim', min: 1, max: 1, options: [['Salt', 0], ['Chamoy & tajín', 1], ['No rim', 0]] }] },
    { id: 'mojito', cat: 'cocteles', name: 'Mojito', emoji: '🌿', desc: 'White rum, mint, lime and soda.', q: ['drink:Mojito'], base: { ron: 60 },
      sizes: { copa: 12, doble: 17, jarra: 44 }, groups: [{ name: 'Flavor', min: 1, max: 1, options: [['Classic', 0], ['Mixed berries', 2], ['Passion fruit', 2]] }] },
    { id: 'cubalibre', cat: 'cocteles', name: 'Cuba libre', emoji: '🥤', desc: 'Rum, cola and lime.', q: ['drink:Cuba Libre'], base: { ron: 60 },
      sizes: { copa: 10, doble: 14, jarra: 38 }, groups: [] },
    { id: 'paloma', cat: 'cocteles', name: 'Paloma', emoji: '🍊', desc: 'Tequila, grapefruit soda and salt.', q: ['drink:Paloma'], base: { tequila: 60 },
      sizes: { copa: 11, doble: 15, jarra: 40 }, groups: [] },
    { id: 'gintonic', cat: 'cocteles', name: 'Gin & tonic', emoji: '🧊', desc: 'Gin, tonic water and cucumber.', q: ['drink:Gin And Tonic', 'drink:Gin Tonic'], base: { ginebra: 60 },
      sizes: { copa: 12, doble: 17 }, groups: [{ name: 'Botanical', min: 1, max: 1, options: [['Cucumber', 0], ['Berries', 1], ['Rosemary & grapefruit', 1]] }] },
    { id: 'oldfashioned', cat: 'cocteles', name: 'Old fashioned', emoji: '🥃', desc: 'Whisky, sugar, bitters and orange.', q: ['drink:Old Fashioned'], base: { whisky: 60 },
      sizes: { copa: 15, doble: 21 }, groups: [] },
    { id: 'pinacolada', cat: 'cocteles', name: 'Piña colada', emoji: '🍍', desc: 'Rum, coconut cream and pineapple.', q: ['drink:Pina Colada', 'drink:Piña Colada'], base: { ron: 60 },
      sizes: { copa: 12, doble: 17, jarra: 44 }, groups: [] },
    { id: 'moscow', cat: 'cocteles', name: 'Moscow mule', emoji: '🫚', desc: 'Vodka, ginger beer and lime.', q: ['drink:Moscow Mule'], base: { vodka: 60 },
      sizes: { copa: 12, doble: 17 }, groups: [] },

    // Spirits sold straight from the bottle: shot, double or the whole bottle
    { id: 'd_tequila', cat: 'destilados', name: 'Reposado tequila', emoji: '🥃', q: ['ing:Tequila'], base: { tequila: 45 }, straight: true, sizes: { shot: 9, doble: 16, botella: 160 } },
    { id: 'd_mezcal', cat: 'destilados', name: 'Espadín mezcal', emoji: '🥃', q: ['ing:Mezcal', 'ing:Tequila'], base: { mezcal: 45 }, straight: true, sizes: { shot: 11, doble: 20, botella: 190 } },
    { id: 'd_whisky', cat: 'destilados', name: '12-year whisky', emoji: '🥃', q: ['ing:Scotch', 'ing:Whiskey'], base: { whisky: 45 }, straight: true, sizes: { shot: 14, doble: 26, botella: 260 } },
    { id: 'd_ron', cat: 'destilados', name: 'House rum', emoji: '🥃', q: ['ing:Dark rum', 'ing:Rum'], base: { ron: 45 }, straight: true, sizes: { shot: 8, doble: 14, botella: 130 } },
    { id: 'd_vodka', cat: 'destilados', name: 'Vodka', emoji: '🥃', q: ['ing:Vodka'], base: { vodka: 45 }, straight: true, sizes: { shot: 8, doble: 14, botella: 130 } },
    { id: 'd_ginebra', cat: 'destilados', name: 'Gin', emoji: '🥃', q: ['ing:Gin'], base: { ginebra: 45 }, straight: true, sizes: { shot: 9, doble: 16, botella: 150 },
      groups: [{ name: 'Mixer', min: 0, max: 1, options: [['Tonic water', 2], ['Sparkling water', 1], ['Soda', 1]] }] },

    // Beer and non-alcoholic: by the unit
    { id: 'clara', cat: 'cervezas', name: 'Lager', price: 6, unit: 'u_lager', emoji: '🍺', q: ['wiki:Pale_lager', 'wiki:Lager'], groups: [{ name: 'Style', min: 1, max: 1, options: [['Plain', 0], ['Michelada', 3], ['Cubana', 3]] }] },
    { id: 'oscura', cat: 'cervezas', name: 'Dark beer', price: 7, unit: 'u_dark', emoji: '🍺', q: ['ing:Guinness stout', 'ing:Stout'], groups: [{ name: 'Style', min: 1, max: 1, options: [['Plain', 0], ['Michelada', 3]] }] },
    { id: 'artesanal', cat: 'cervezas', name: 'Craft IPA', price: 8, unit: 'u_ipa', emoji: '🍻', q: ['ing:Ale', 'ing:Beer'], groups: [] },
    { id: 'limonada', cat: 'sinalcohol', name: 'Lemonade', price: 5, emoji: '🍋', q: ['wiki:Lemonade'], groups: [{ name: 'Type', min: 1, max: 1, options: [['Still', 0], ['Sparkling', 1], ['Strawberry', 1]] }] },
    { id: 'refresco', cat: 'sinalcohol', name: 'Soda', price: 3, unit: 'u_soda', emoji: '🥤', q: ['wiki:Cola'], groups: [{ name: 'Flavor', min: 1, max: 1, options: [['Cola', 0], ['Diet cola', 0], ['Grapefruit', 0], ['Apple', 0]] }] },
    { id: 'cafe', cat: 'sinalcohol', name: 'Americano', price: 3.5, emoji: '☕', q: ['ing:Coffee'], groups: [{ name: 'Milk', min: 0, max: 1, options: [['Whole', 0], ['Lactose-free', 0], ['Oat', 1]] }] },
  ],
  // Stock at the start of today. Bottles are tracked in ml (left = ml in the open one, stock = sealed ones); units are counted one by one.
  // min = reorder level in bottles or units, cost = US wholesale per bottle or unit, color = liquid in the level graphic
  bottles: [
    { id: 'tequila', name: 'Reposado tequila', ml: 750, left: 410, stock: 6, min: 3, cost: 32, color: '#e3a33b' },
    { id: 'mezcal', name: 'Espadín mezcal', ml: 750, left: 180, stock: 1, min: 1, cost: 40, color: '#d9c58a' },
    { id: 'ron', name: 'House rum', ml: 750, left: 620, stock: 6, min: 3, cost: 18, color: '#dfe7ea' },
    { id: 'vodka', name: 'Vodka', ml: 750, left: 95, stock: 0, min: 1, cost: 22, color: '#bfe0f5' },
    { id: 'whisky', name: '12-year whisky', ml: 750, left: 530, stock: 3, min: 2, cost: 55, color: '#b4662a' },
    { id: 'ginebra', name: 'Gin', ml: 750, left: 300, stock: 4, min: 2, cost: 28, color: '#bfe8e2' },
    { id: 'triplesec', name: 'Triple sec', ml: 750, left: 520, stock: 2, min: 1, cost: 16, color: '#f3c98b' },
    { id: 'u_lager', kind: 'unit', name: 'Lager bottle (12 oz)', stock: 54, min: 24, cost: 1.4 },
    { id: 'u_dark', kind: 'unit', name: 'Dark beer bottle (12 oz)', stock: 31, min: 24, cost: 1.6 },
    { id: 'u_ipa', kind: 'unit', name: 'Craft IPA can (12 oz)', stock: 9, min: 12, cost: 2.25 },
    { id: 'u_soda', kind: 'unit', name: 'Soda bottle (12 oz)', stock: 66, min: 24, cost: 0.6 },
  ],
  // Bartenders registered in the demo (made-up people)
  staff: [{ id: 'ana', name: 'Ana Torres' }, { id: 'luis', name: 'Luis Vega' }, { id: 'sofia', name: 'Sofia Reyes' }],
  // Measuring cups: each size has its own color, so the camera can tell them apart
  cups: [{ id: 'c20', ml: 20, color: 'Red' }, { id: 'c30', ml: 30, color: 'Yellow' }, { id: 'c45', ml: 45, color: 'Green' }, { id: 'c60', ml: 60, color: 'Blue' }, { id: 'c90', ml: 90, color: 'Purple' }],
  // Other ingredients, as a share of the price: gives demo products a realistic cost (editable per size in Products)
  otherCost: { entradas: 0.28, fuertes: 0.32, postres: 0.25, cocteles: 0.05, sinalcohol: 0.18 },
};
