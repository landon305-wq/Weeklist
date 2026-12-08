// ==========================================
// WeekCart — app
// Picks dinners (plus optional breakfasts, lunches and snacks) that fit your budget, food choices and
// daily calorie/protein goals, adds up exactly what to buy (rounded to real package sizes, sharing
// ingredients between meals so less goes to waste), and sorts the list in the order you walk the store.
// ==========================================
(function () {
    // ---------- safety net: if a data file didn't upload, keep working and say which file is missing ----------
    const MISSING = [];
    if (!window.WC_ITEMS || !window.WC_NUTR) { MISSING.push('data-items.js'); window.WC_ITEMS = window.WC_ITEMS || []; window.WC_NUTR = window.WC_NUTR || {}; }
    if (!window.WC_RECIPES || !window.WC_CATEGORIES) { MISSING.push('data-recipes.js'); window.WC_RECIPES = window.WC_RECIPES || []; window.WC_CATEGORIES = window.WC_CATEGORIES || { protein: [], style: [], avoid: [] }; }
    if (!window.WC_CHAINS) { MISSING.push('data-stores.js'); window.WC_CHAINS = [{ id: 'aldi', name: 'ALDI', base: 'a', idx: 1, layout: 'aldi', group: 'Stores', match: /aldi/i }, { id: 'kroger', name: 'Kroger', base: 'k', idx: 1, layout: 'standard', group: 'Stores', kroger: true, match: /kroger/i }, { id: 'local', name: 'Local supermarket', base: 'k', idx: 1.05, layout: 'standard', group: 'Stores', match: null }]; }
    if (!window.WC_GROCERY_INDEX) { MISSING.push('data-region.js'); window.WC_GROCERY_INDEX = { states: {}, names: {}, zip3: [] }; }
    if (!window.WC_PERISHABLE) window.WC_PERISHABLE = [];
    window.WC_LAYOUTS = window.WC_LAYOUTS || { aldi: { name: 'Store', note: '', order: Object.keys(window.WC_SECTIONS || {}) }, standard: { name: 'Store', note: '', order: Object.keys(window.WC_SECTIONS || {}) }, walmart: { name: 'Store', note: '', order: Object.keys(window.WC_SECTIONS || {}) } };
    if (!window.WC_LAYOUTS.walmart) window.WC_LAYOUTS.walmart = window.WC_LAYOUTS.standard;
    // recipes that use an ingredient this copy of data-items.js doesn't have are skipped (an old data-items.js)
    const knownItem = new Set(window.WC_ITEMS.map(i => i.id));
    const before = window.WC_RECIPES.length;
    window.WC_RECIPES = window.WC_RECIPES.filter(r => r.ing.every(([id]) => knownItem.has(id) && window.WC_NUTR[id]));
    if (window.WC_RECIPES.length < before && !MISSING.includes('data-items.js')) MISSING.push('data-items.js (the newest copy)');
    const ITEMS = {}; window.WC_ITEMS.forEach(i => { ITEMS[i.id] = i; });
    const RECIPES = window.WC_RECIPES;
    const R = {}; RECIPES.forEach(r => { R[r.id] = r; });
    const SECTIONS = window.WC_SECTIONS, LAYOUTS = window.WC_LAYOUTS, CATS = window.WC_CATEGORIES;
    const CHAINS = window.WC_CHAINS, NUTR = window.WC_NUTR, PERISH = new Set(window.WC_PERISHABLE);
    const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const KEY_SET = 'weekcart_settings_v1', KEY_PLAN = 'weekcart_plan_v2', KEY_LIVE = 'weekcart_live_v3', KEY_MY = 'weekcart_myprices_v1';
    const GI = window.WC_GROCERY_INDEX;

    const $ = id => document.getElementById(id);
    const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const money = n => '$' + (Math.round(n * 100) / 100).toFixed(2);
    const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
    const recall = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };

    // ---------- settings ----------
    let S = Object.assign({
        store: 'aldi', storeInfo: null, zip: '', budget: 100, people: 4, dinners: 5, breakfast: false, lunch: false,
        proteins: [], styles: [], avoid: [], staples: true, worker: '', krogerLoc: null,
        calGoal: '', proGoal: '', snacks: false, leftovers: false, minWaste: false, instacart: false, krogerCard: false, workerOff: false
    }, recall(KEY_SET) || {});
    // Live Kroger prices are on for everyone through the site's shared helper, unless you turned them off or set your own
    const DEFAULT_WORKER = 'https://weekcart.landon305.workers.dev';
    if (!S.worker && !S.workerOff) S.worker = DEFAULT_WORKER;
    if (!CHAINS.some(c => c.id === S.store)) S.store = 'aldi';
    let PLAN = recall(KEY_PLAN);
    let LIVE = null;      // live Kroger prices: { locId, date, items: { id: {price, units, name, aisle, aisleNum, url, size} } }
    let NEARBY = null;    // stores found near the ZIP code
    let MY = recall(KEY_MY) || {};   // prices you typed in from your receipts: { storeId: { itemId: price per package } }
    let editing = null;              // item whose price is being edited
    let showExtras = false;          // the "snacks & extras" picker is open
    let tab = 'list';

    const CHAIN_BY_ID = {}; CHAINS.forEach(c => { CHAIN_BY_ID[c.id] = c; });
    const chain = () => CHAIN_BY_ID[S.store] || CHAINS[CHAINS.length - 1];
    const layout = () => LAYOUTS[chain().layout];
    const storeLabel = () => S.storeInfo && S.storeInfo.chain === S.store ? S.storeInfo.name : chain().name;

    // ---------- recipe nutrition (per serving) ----------
    const servesOf = r => r.type === 'snack' ? 1 : (r.serves || 4);
    function nutr(rid) {
        const r = R[rid]; let cal = 0, pro = 0;
        r.ing.forEach(([id, q]) => { cal += NUTR[id][0] * q; pro += NUTR[id][1] * q; });
        return { cal: Math.round(cal / servesOf(r)), pro: Math.round(pro / servesOf(r)) };
    }
    // ---------- vegan: no meat, fish, dairy, eggs or honey in any ingredient ----------
    const ANIMAL_IDS = new Set(['honey', 'broth', 'rotis', 'delitur', 'deliham', 'pepperoni', 'mayo', 'ranch', 'caesar', 'pesto', 'alfredo', 'gravy', 'soupcream', 'tuna', 'meatballs', 'jerky', 'cannedchk',
        'tortellini', 'naan', 'pancake', 'frzwaffle', 'pierogi', 'cornbread', 'x_cookies', 'granola', 'protpowder', 'x_protbar', 'x_cheesecrackers', 'x_frzpizza', 'x_icecream', 'x_creamer', 'pizzadough', 'eggnoodle']);
    const isAnimal = id => { const it = ITEMS[id]; return ANIMAL_IDS.has(id) || it.s === 'meat' || it.s === 'dairy' || (it.alg || []).some(a => ['dairy', 'egg', 'fish', 'shellfish', 'beef', 'pork'].includes(a)); };
    const isVegan = r => r.ing.every(([id]) => !isAnimal(id));
    if (!CATS.style.some(c => c.id === 'vegan')) CATS.style.splice(1, 0, { id: 'vegan', name: 'Vegan', icon: '🌱' });
    CATS.style.forEach(c => { if (c.id === 'slowcooker') { c.name = 'Crockpot / slow cooker'; c.icon = '🫕'; } });
    if (!CATS.avoid.some(c => c.id === 'animal')) CATS.avoid.unshift({ id: 'animal', name: 'All animal products (vegan)', icon: '🌱' });
    RECIPES.forEach(r => {
        if (isVegan(r) && !r.tags.includes('vegan')) r.tags.push('vegan');
        if (r.tags.includes('crockpot') && !r.tags.includes('slowcooker')) r.tags.push('slowcooker');
        r.nu = nutr(r.id);
        if (r.type === 'dinner') { if (r.nu.pro >= 35) r.tags.push('protein'); if (r.nu.cal < 600) r.tags.push('light'); }
    });

    // ---------- prices ----------
    function liveFor(id) { return chain().kroger && LIVE && LIVE.items && LIVE.items[id] ? LIVE.items[id] : null; }
    function packOf(id) { const l = liveFor(id); return l ? l.units : ITEMS[id].p; }
    // ---------- where you are: ZIP → state → grocery price level ----------
    function stateOf(zip) {
        if (!/^\d{3}/.test(zip || '')) return null;
        const z = parseInt(zip.slice(0, 3), 10);
        const hit = GI.zip3.find(([a, b]) => z >= a && z <= b);
        return hit ? hit[2] : null;
    }
    function region() {
        const st = stateOf(S.zip);
        if (!st || !GI.states[st]) return { st: null, idx: 100, factor: 1 };
        return { st, name: GI.names[st], idx: GI.states[st], factor: GI.states[st] / 100 };
    }
    const myPrice = id => (MY[S.store] && MY[S.store][id] > 0) ? MY[S.store][id] : null;
    let priceCache = {}, priceKey = '';
    function priceOf(id) {
        const l = liveFor(id); if (l) return S.krogerCard && l.promo > 0 && l.promo < l.reg ? l.promo : (l.reg || l.price);
        const mine = myPrice(id); if (mine) return mine;
        const key = S.store + '|' + S.zip;
        if (priceKey !== key) { priceCache = {}; priceKey = key; }
        if (id in priceCache) return priceCache[id];
        const c = chain(), base = ITEMS[id][c.base] * c.idx * region().factor;
        return (priceCache[id] = Math.max(0.25, Math.round(base * 10) / 10 - 0.01));
    }
    function regionText() {
        const r = region();
        if (!r.st) return 'not yet adjusted for your area (add your ZIP code)';
        const d = Math.round(r.idx - 100);
        return `adjusted for ${esc(r.name)} (groceries there run ${d === 0 ? 'about average' : Math.abs(d) + '% ' + (d > 0 ? 'above' : 'below') + ' the U.S. average'})`;
    }
    const myCount = () => Object.keys(MY[S.store] || {}).length;
    const countsCost = id => !(S.staples && ITEMS[id].staple);

    // ---------- recipe filters ----------
    function allergensOf(r) { const a = new Set(); r.ing.forEach(([id]) => (ITEMS[id].alg || []).forEach(x => a.add(x))); if (r.pro === 'fish') a.add('fish'); if (!r.tags.includes('vegan')) a.add('animal'); return a; }
    const allowed = r => !S.avoid.some(x => allergensOf(r).has(x));
    function dinnerPool() {
        const base = RECIPES.filter(r => r.type === 'dinner' && allowed(r));
        const byPro = S.proteins.length ? base.filter(r => S.proteins.includes(r.pro)) : base;
        const byStyle = S.styles.length ? byPro.filter(r => r.tags.some(t => S.styles.includes(t))) : byPro;
        const notes = [];
        let pool = byStyle;
        if (pool.length < S.dinners) {
            if (S.styles.length) notes.push(`Only ${pool.length} recipe${pool.length === 1 ? '' : 's'} matched every style you picked, so some other meals with your proteins were added.`);
            pool = byStyle.concat(byPro.filter(r => !byStyle.includes(r)));
        }
        if (pool.length < S.dinners && base.length > pool.length) {
            notes.push('Not enough recipes matched your proteins, so a few others that fit your "avoid" list were added.');
            pool = pool.concat(base.filter(r => !pool.includes(r)));
        }
        if (pool.length < S.dinners) notes.push(`Only ${pool.length} dinner recipes avoid everything on your list, so your plan has ${pool.length} dinners.`);
        return { pool, preferred: new Set(byStyle.map(r => r.id)), notes };
    }
    const sidePool = type => RECIPES.filter(r => r.type === type && allowed(r) && (!S.proteins.length || r.pro === 'veg' || S.proteins.includes(r.pro)));
    const useLunchRecipes = () => S.lunch && !S.leftovers;

    // ---------- swapping a recipe's protein (and back to its typical one) ----------
    // [item id, label, how much of it replaces 1 unit of the usual protein]
    const SWAP_GROUPS = {
        ground: [['gbeef', 'Ground beef', 1], ['gturkey', 'Ground turkey', 1], ['itsausage', 'Italian sausage', 1], ['lentils', 'Lentils (meatless)', 0.75], ['blackbean', 'Black beans (meatless)', 1.5]],
        chicken: [['chkbreast', 'Chicken breast', 1], ['chkthigh', 'Chicken thighs', 1], ['porktender', 'Pork tenderloin', 1], ['tofu', 'Tofu (vegan)', 1], ['chickpea', 'Chickpeas (vegan)', 1.5]],
        beefchunk: [['stewbeef', 'Beef stew meat', 1], ['chuckroast', 'Beef chuck roast', 1], ['chkthigh', 'Chicken thighs', 1], ['porkshould', 'Pork shoulder', 1]],
        pork: [['porkchop', 'Pork chops', 1], ['porktender', 'Pork tenderloin', 1], ['chkbreast', 'Chicken breast', 1], ['chkthigh', 'Chicken thighs', 1], ['tofu', 'Tofu (vegan)', 1]],
        porkroast: [['porkshould', 'Pork shoulder', 1], ['chuckroast', 'Beef chuck roast', 1], ['chkthigh', 'Chicken thighs', 1]],
        fish: [['salmon', 'Salmon', 1], ['tilapia', 'Tilapia', 1], ['cod', 'Cod', 1], ['shrimp', 'Shrimp', 1], ['chkbreast', 'Chicken breast', 1]],
        tofu: [['tofu', 'Tofu', 1], ['chkbreast', 'Chicken breast', 1], ['chkthigh', 'Chicken thighs', 1], ['shrimp', 'Shrimp', 1]]
    };
    const GROUP_OF = { gbeef: 'ground', gturkey: 'ground', chkbreast: 'chicken', chkthigh: 'chicken', stewbeef: 'beefchunk', chuckroast: 'beefchunk', porkchop: 'pork', porktender: 'pork', porkshould: 'porkroast', salmon: 'fish', tilapia: 'fish', cod: 'fish', shrimp: 'fish', tofu: 'tofu' };
    // the recipe's main protein: the first ingredient that has swap options
    function mainProtein(r) { const e = r.ing.find(([id]) => GROUP_OF[id] && SWAP_GROUPS[GROUP_OF[id]].some(o => o[0] === id && ITEMS[id])); return e ? e[0] : null; }
    function swapOptions(r) { const m = mainProtein(r); return m ? SWAP_GROUPS[GROUP_OF[m]].filter(o => ITEMS[o[0]]) : []; }
    const subOf = rid => (PLAN && PLAN.subs && PLAN.subs[rid]) || null;
    // the ingredient list as you'll actually cook it (with your protein swap)
    function ingOf(r) {
        const to = subOf(r.id), from = mainProtein(r);
        if (!to || !from || to === from) return r.ing;
        const opt = swapOptions(r), a = opt.find(o => o[0] === from), b = opt.find(o => o[0] === to);
        if (!a || !b) return r.ing;
        return r.ing.map(e => e[0] === from ? [to, e[1] * b[2] / a[2], e[2]] : e);
    }
    const labelOf = (r, id) => (swapOptions(r).find(o => o[0] === id) || [id, ITEMS[id] ? ITEMS[id].n : id])[1];

    // cans: use the whole can instead of "¾ of a can" (nobody wants a third of a can of chickpeas in the fridge).
    // Tomato paste and other "a spoonful" cans stay exact.
    const WHOLE_CANS = new Set(['blackbean', 'kidbean', 'chickpea', 'refried', 'dicedtom', 'crushtom', 'corncan', 'pinto', 'whitebean', 'tomsauce', 'cannedchk', 'greenchile', 'enchsauce', 'soupcream', 'tuna', 'coconut', 'marinara', 'alfredo']);
    function qty(id, q) {
        if (!WHOLE_CANS.has(id) || q <= 0) return q;
        const w = Math.floor(q + 1e-9), f = q - w;
        if (f < 0.01) return q;
        return f >= 0.3 || w === 0 ? w + 1 : w;   // round up to a whole can; a sliver over a full can is dropped
    }

    // ---------- how much of each recipe to make ----------
    // returns [recipe id, multiplier of the written recipe, servings each person eats]
    function mealsOf(plan) {
        const out = [];
        const dinnerX = S.leftovers ? 2 : 1;
        const f = plan.portion || 1;   // bigger or smaller portions to match a calorie goal
        plan.dinners.forEach(id => out.push([id, S.people / servesOf(R[id]) * dinnerX * f, dinnerX]));
        const split = (ids, days) => ids.forEach((id, i) => {
            const d = Math.floor(days / ids.length) + (i < days % ids.length ? 1 : 0);
            out.push([id, S.people / 4 * d * f, d]);
        });
        if (plan.breakfasts.length) split(plan.breakfasts, 7);
        if (plan.lunches.length) split(plan.lunches, 5);
        (plan.snacks || []).forEach(([id, perDay]) => out.push([id, S.people * perDay * 7, perDay * 7]));
        return out;
    }
    function needs(plan) {
        const need = {}, uses = {};
        mealsOf(plan).forEach(([rid, m]) => ingOf(R[rid]).forEach(([id, q]) => {
            need[id] = (need[id] || 0) + qty(id, q * m);
            (uses[id] = uses[id] || new Set()).add(R[rid].n);
        }));
        return { need, uses };
    }
    const pkgs = (id, amt) => amt <= 0 ? 0 : Math.max(1, Math.ceil(amt / packOf(id) - 0.08));
    function costOfNeed(need, have) {
        let t = 0;
        for (const id in need) if (countsCost(id) && !(have && have[id])) t += pkgs(id, need[id]) * priceOf(id);
        return t;
    }
    // money spent on fresh food that won't get used
    function wasteOf(need) {
        let w = 0;
        for (const id in need) if (countsCost(id) && PERISH.has(id)) w += (pkgs(id, need[id]) - need[id] / packOf(id)) * priceOf(id);
        return w;
    }
    // extra cost (plus a nudge against waste) of adding one recipe to the current needs
    function addCost(need, rid, m, wasteW) {
        let d = 0;
        R[rid].ing.forEach(([id, q]) => {
            if (!countsCost(id)) return;
            const before = need[id] || 0, after = before + qty(id, q * m);
            const dp = (pkgs(id, after) - pkgs(id, before)) * priceOf(id);
            d += dp;
            if (wasteW && PERISH.has(id)) {
                const wb = before ? pkgs(id, before) - before / packOf(id) : 0, wa = pkgs(id, after) - after / packOf(id);
                d += (wa - wb) * priceOf(id) * wasteW;
            }
        });
        return d;
    }

    // ---------- daily nutrition (per person) ----------
    const goals = () => ({ cal: +S.calGoal || 0, pro: +S.proGoal || 0 });
    const hasGoals = () => goals().cal > 0 || goals().pro > 0;
    // a typical day of this plan, per person: one breakfast, one lunch, one dinner and the daily snacks
    function dailyNutrition(plan) {
        const avg = (ids, weights) => {
            if (!ids.length) return [0, 0];
            let c = 0, p = 0, w = 0;
            ids.forEach((id, i) => { const k = weights ? weights[i] : 1; c += R[id].nu.cal * k; p += R[id].nu.pro * k; w += k; });
            return [Math.round(c / w), Math.round(p / w)];
        };
        const parts = { breakfast: avg(plan.breakfasts, [4, 3]), lunch: [0, 0], dinner: avg(plan.dinners), snack: [0, 0] };
        if (plan.lunches.length) parts.lunch = avg(plan.lunches, [3, 2]);
        else if (S.leftovers && S.lunch) parts.lunch = parts.dinner.slice();
        const f = plan.portion || 1;
        ['breakfast', 'lunch', 'dinner'].forEach(k => { parts[k] = [Math.round(parts[k][0] * f), Math.round(parts[k][1] * f)]; });
        (plan.snacks || []).forEach(([id, n]) => { parts.snack[0] += R[id].nu.cal * n; parts.snack[1] += R[id].nu.pro * n; });
        const cal = parts.dinner[0] + parts.breakfast[0] + parts.lunch[0] + parts.snack[0];
        const pro = parts.dinner[1] + parts.breakfast[1] + parts.lunch[1] + parts.snack[1];
        const covers = { breakfast: plan.breakfasts.length > 0, lunch: plan.lunches.length > 0 || (S.leftovers && S.lunch) };
        return { cal, pro, parts, covers };
    }
    // snacks that close the gap to the daily goals (per person per day, max 3)
    function pickSnacks(plan) {
        const g = goals();
        if (!S.snacks || !hasGoals()) return [];
        const d = dailyNutrition(Object.assign({}, plan, { snacks: [] }));
        // meals you didn't plan still happen: assume a typical breakfast/lunch for them
        let cal = d.cal + (d.covers.breakfast ? 0 : 350) + (d.covers.lunch ? 0 : 500);
        let pro = d.pro + (d.covers.breakfast ? 0 : 15) + (d.covers.lunch ? 0 : 20);
        const pool = RECIPES.filter(r => r.type === 'snack' && allowed(r) && (!S.proteins.length || r.pro === 'veg' || S.proteins.includes(r.pro)));
        const out = [];
        // seeded per plan, so re-fitting portions doesn't reshuffle the snacks
        if (!plan.snackSeed) plan.snackSeed = 1 + Math.floor(Math.random() * 2147483646);
        let seed = plan.snackSeed;
        const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
        const sorted = pool.slice().sort((a, b) => a.id < b.id ? -1 : 1);
        for (let i = 0; i < 4; i++) {
            const calGap = g.cal ? g.cal - cal : 0, proGap = g.pro ? g.pro - pro : 0;
            // a snack can repeat once (two a day), but not more, and new ones are preferred
            const opts = sorted.filter(r => { const o = out.find(x => x[0] === r.id); return !o || o[1] < 2; });
            let cands = [];
            if (proGap > 6) cands = opts.filter(r => !g.cal || r.nu.cal <= Math.max(calGap, 0) + 120)
                .map(r => [r, (r.nu.pro + 0.02 * Math.min(r.nu.cal, Math.max(calGap, 0))) / Math.max(60, r.nu.cal)]);
            else if (calGap > 120) cands = opts.filter(r => r.nu.cal <= calGap + 100).map(r => [r, r.nu.cal + r.nu.pro * 4]);
            if (!cands.length) break;
            cands.forEach(c => { if (out.find(x => x[0] === c[0].id)) c[1] *= 0.6; });
            cands.sort((a, b) => b[1] - a[1]);
            const top = cands.filter(c => c[1] >= cands[0][1] * 0.72).slice(0, 8);
            const best = top[Math.floor(rnd() * top.length)][0];
            const o = out.find(x => x[0] === best.id);
            if (o) o[1]++; else out.push([best.id, 1]);
            cal += best.nu.cal; pro += best.nu.pro;
        }
        return out;
    }

    // ---------- fit the plan to the daily goals: portion size + snacks ----------
    function fitGoals(plan) {
        plan.portion = 1;
        plan.snacks = pickSnacks(plan);
        const g = goals();
        if (!g.cal && !g.pro) return plan;
        for (let k = 0; k < 3; k++) {
            const d = dailyNutrition(Object.assign({}, plan, { portion: 1 }));
            const extra = (d.covers.breakfast ? 0 : 350) + (d.covers.lunch ? 0 : 500);
            const mealsCal = d.parts.dinner[0] + d.parts.breakfast[0] + d.parts.lunch[0];
            let f = 1;
            if (g.cal && mealsCal > 0) f = (g.cal - d.parts.snack[0] - extra) / mealsCal;
            else if (g.pro && mealsCal > 0) { const mp = d.parts.dinner[1] + d.parts.breakfast[1] + d.parts.lunch[1]; f = (g.pro - d.parts.snack[1] - (d.covers.breakfast ? 0 : 15) - (d.covers.lunch ? 0 : 20)) / Math.max(1, mp); }
            plan.portion = Math.round(Math.max(0.8, Math.min(1.6, f)) * 20) / 20;
            const snacks = pickSnacks(plan);
            if (JSON.stringify(snacks) === JSON.stringify(plan.snacks)) break;
            plan.snacks = snacks;
        }
        return plan;
    }

    // ---------- the planner ----------
    function buildPlan() {
        const { pool, preferred, notes } = dinnerPool();
        const sc = S.people;
        const dinnerX = S.leftovers ? 2 : 1;
        const bPool = sidePool('breakfast'), lPool = sidePool('lunch');
        const singlePro = S.proteins.length === 1;
        const recent = new Set(PLAN && PLAN.dinners ? PLAN.dinners : []);
        const g = goals();
        const dinnerShare = S.snacks ? 0.36 : 0.4;
        const perMeal = S.budget / Math.max(1, S.dinners + (S.breakfast ? 2 : 0) + (useLunchRecipes() ? 2 : 0));
        // share of calories coming from protein that the goals call for (e.g. 150 g in 2,200 cal = 27%)
        const targetPct = g.pro ? Math.min(0.4, g.pro * 4 / (g.cal || 2000)) : 0;
        const proDensityPenalty = r => targetPct ? Math.max(0, targetPct - r.nu.pro * 4 / Math.max(1, r.nu.cal)) / targetPct : 0;
        const goalPenalty = r => {
            let p = 0;
            if (g.cal) { const t = g.cal * dinnerShare; p += Math.abs(r.nu.cal - t) / t * perMeal * 0.9; }
            if (g.pro) { const t = g.pro * dinnerShare; p += Math.max(0, t - r.nu.pro) / t * perMeal * 1.1; }
            if (g.pro) p += proDensityPenalty(r) * perMeal * 1.4;
            return p;
        };
        const wasteW = S.minWaste ? 3 : (S.people <= 2 ? 1.2 : 0.7);   // small households and "minimize leftovers" work harder to finish every package
        const tries = [];
        const nTries = pool.length > 120 ? 160 : pool.length > 60 ? 220 : 300;   // bigger recipe pools need fewer random tries
        for (let t = 0; t < nTries; t++) {
            const need = {}, plan = { dinners: [], breakfasts: [], lunches: [], snacks: [] };
            const proCount = {};
            const noise = Math.max(3, perMeal * 0.15);
            const add = (rid, m) => R[rid].ing.forEach(([id, q]) => { need[id] = (need[id] || 0) + qty(id, q * m); });
            const pickSide = (list, n, days) => {
                const chosen = [];
                for (let i = 0; i < n && list.length; i++) {
                    const m = sc / 4 * Math.ceil(days / n);
                    const opts = list.filter(r => !chosen.includes(r.id)).map(r => ({ id: r.id, c: addCost(need, r.id, m, wasteW) + Math.random() * noise + (g.pro ? Math.max(0, g.pro * 0.22 - r.nu.pro) / (g.pro * 0.22) * perMeal * 0.6 + proDensityPenalty(r) * perMeal * 1.2 : 0) }));
                    if (!opts.length) break;
                    opts.sort((a, b) => a.c - b.c);
                    const pick = opts[Math.floor(Math.random() * Math.min(3, opts.length))].id;
                    chosen.push(pick); add(pick, m);
                }
                return chosen;
            };
            if (S.breakfast) plan.breakfasts = pickSide(bPool, 2, 7);
            if (useLunchRecipes()) plan.lunches = pickSide(lPool, 2, 5);
            for (let i = 0; i < S.dinners; i++) {
                const opts = pool.filter(r => !plan.dinners.includes(r.id)).map(r => {
                    const m = sc / servesOf(r) * dinnerX;
                    let c = addCost(need, r.id, m, wasteW) + Math.random() * noise * 1.6 + goalPenalty(r);
                    if (!singlePro) c += (proCount[r.pro] || 0) * 5 + ((proCount[r.pro] || 0) >= 2 ? 12 : 0);
                    if (!preferred.has(r.id)) c += 15;
                    if (recent.has(r.id)) c += perMeal * 0.6;
                    if (r.tags.includes('slowcooker') && plan.dinners.some(d => R[d].tags.includes('slowcooker'))) c += 6;
                    return { id: r.id, c };
                });
                if (!opts.length) break;
                const min = Math.min(...opts.map(o => o.c)), temp = Math.max(3, perMeal * 0.3);
                const w = opts.map(o => Math.exp(-(o.c - min) / temp));
                let rr = Math.random() * w.reduce((a, b) => a + b, 0), k = 0;
                while (k < w.length - 1 && (rr -= w[k]) > 0) k++;
                const pick = opts[k].id;
                plan.dinners.push(pick); add(pick, sc / servesOf(R[pick]) * dinnerX);
                proCount[R[pick].pro] = (proCount[R[pick].pro] || 0) + 1;
            }
            fitGoals(plan);
            const n2 = needs(plan).need;
            const cost = costOfNeed(n2), waste = wasteOf(n2);
            const variety = new Set(plan.dinners.map(d => R[d].pro)).size + new Set(plan.dinners.flatMap(d => R[d].tags)).size * 0.3;
            let fit = 0;
            if (hasGoals()) {
                const dn = dailyNutrition(plan);
                const cal = dn.cal + (dn.covers.breakfast ? 0 : 350) + (dn.covers.lunch ? 0 : 500), pro = dn.pro + (dn.covers.breakfast ? 0 : 15) + (dn.covers.lunch ? 0 : 20);
                if (g.cal) fit -= Math.abs(cal - g.cal) / g.cal * 6;
                if (g.pro) fit -= Math.max(0, g.pro - pro) / g.pro * 6;
            }
            tries.push({ plan, cost, waste, variety, fit });
        }
        const under = tries.filter(x => x.cost <= S.budget);
        let best;
        if (under.length) {
            under.forEach(x => { x.score = x.variety * 2 + Math.random() * 4 - (x.cost / S.budget) * 2 - x.waste / Math.max(20, S.budget) * (S.minWaste ? 30 : 8) + x.fit; });
            under.sort((a, b) => b.score - a.score);
            best = under[Math.floor(Math.random() * Math.min(4, under.length))];
        } else {
            tries.sort((a, b) => a.cost - b.cost);
            best = tries[0];
        }
        if (S.minWaste) trimWaste(best.plan);
        best.plan.dinners = orderWeek(best.plan.dinners);
        return Object.assign(best.plan, { created: new Date().toISOString(), notes, have: {}, got: {}, store: S.store, overBudget: best.cost > S.budget });
    }
    function orderWeek(ids) {
        const long = ids.filter(id => R[id].time > 45), short = ids.filter(id => R[id].time <= 45);
        return shuffle(short).concat(long);
    }

    // ---------- squeeze out leftovers: try swapping each meal for one that wastes less ----------
    function trimWaste(plan) {
        const { pool } = dinnerPool();
        const bPool = sidePool('breakfast'), lPool = sidePool('lunch');
        const score = p => { const n = needs(p).need; const c = costOfNeed(n, PLAN && PLAN.have); return { waste: wasteOf(n), cost: c }; };
        let cur = score(plan);
        const startCost = cur.cost;
        const limit = Math.max(S.budget, startCost);
        const slots = [['dinners', pool], ['breakfasts', bPool], ['lunches', lPool]];
        for (let pass = 0; pass < 4; pass++) {
            let improved = false;
            for (const [key, list] of slots) {
                for (let i = 0; i < plan[key].length; i++) {
                    let best = null;
                    for (const r of list) {
                        if (plan[key].includes(r.id)) continue;
                        const trial = Object.assign({}, plan, { [key]: plan[key].map((x, j) => j === i ? r.id : x) });
                        const sc = score(trial);
                        if (sc.cost > limit) continue;
                        if (hasGoals()) { const g = goals(), d = dailyNutrition(trial), d0 = dailyNutrition(plan); if (g.pro && d.pro < d0.pro - 8) continue; if (g.cal && Math.abs(d.cal - g.cal) > Math.abs(d0.cal - g.cal) + 150) continue; }
                        if (sc.waste < cur.waste - 0.25 && (!best || sc.waste < best.sc.waste)) best = { id: r.id, sc };
                    }
                    if (best) { plan[key][i] = best.id; cur = best.sc; improved = true; }
                }
            }
            if (!improved) break;
        }
        fitGoals(plan);
        return cur;
    }
    function minimizeLeftovers() {
        const before = shoppingList();
        const w0 = wasteOf(needs(PLAN).need);
        const keep = JSON.stringify([PLAN.dinners, PLAN.breakfasts, PLAN.lunches]);
        trimWaste(PLAN);
        const w1 = wasteOf(needs(PLAN).need);
        store(KEY_PLAN, PLAN);
        renderResults();
        const after = shoppingList();
        if (JSON.stringify([PLAN.dinners, PLAN.breakfasts, PLAN.lunches]) === keep) toast(`This plan already uses ${after.usedPct}% of its fresh food. Turn on "Minimize leftover food" and make a new plan to go further.`);
        else toast(`♻️ Swapped meals to waste less: fresh food used ${before.usedPct}% → ${after.usedPct}% (about ${money(Math.max(0, w0 - w1))} less thrown out).`);
    }

    // ---------- swapping one dinner ----------
    function swapDinner(idx) {
        const { pool } = dinnerPool();
        const dinnerX = S.leftovers ? 2 : 1;
        const others = Object.assign({}, PLAN, { dinners: PLAN.dinners.filter((_, i) => i !== idx) });
        const base = needs(others).need;
        const baseCost = costOfNeed(base, PLAN.have);
        const opts = pool.filter(r => !PLAN.dinners.includes(r.id)).map(r => ({ id: r.id, c: baseCost + addCost(base, r.id, S.people / servesOf(r) * dinnerX, 0) }));
        if (!opts.length) return toast('No other recipes match your choices.');
        const fit = opts.filter(o => o.c <= S.budget);
        const list = fit.length ? fit : opts.sort((a, b) => a.c - b.c).slice(0, 3);
        const pick = list[Math.floor(Math.random() * list.length)].id;
        if (PLAN.subs) delete PLAN.subs[PLAN.dinners[idx]];
        PLAN.dinners[idx] = pick;
        fitGoals(PLAN);
        store(KEY_PLAN, PLAN);
        renderResults();
        toast(`Swapped in ${R[pick].n}`);
    }

    // ---------- choose a recipe from the whole bank ----------
    const CHOOSER_TABS = [['all', '📚 All'], ['slowcooker', '🫕 Crockpot'], ['vegan', '🌱 Vegan'], ['chicken', '🍗 Chicken'], ['beef', '🥩 Beef'], ['pork', '🥓 Pork'], ['turkey', '🦃 Turkey'], ['fish', '🐟 Seafood'], ['veg', '🥦 Meatless'],
        ['quick', '⏱️ 30 min'], ['small', '👫 Serves 2'], ['mexican', '🌮 Mexican'], ['italian', '🍝 Italian'], ['asian', '🥢 Asian'], ['comfort', '🍲 Comfort'], ['soup', '🥣 Soups'], ['healthy', '🥗 Healthy']];
    let chooser = { idx: 0, tab: 'all', q: '', sort: 'name' };
    function chooserMatches() {
        const t = chooser.tab, words = chooser.q.toLowerCase().split(/\s+/).filter(Boolean);
        return RECIPES.filter(r => r.type === 'dinner' && allowed(r)).filter(r =>
            t === 'all' ? true : t === 'small' ? servesOf(r) <= 2 : ['chicken', 'beef', 'pork', 'turkey', 'fish', 'veg'].includes(t) ? r.pro === t : r.tags.includes(t))
            .filter(r => words.every(w => (r.n + ' ' + r.tags.join(' ') + ' ' + r.ing.map(([id]) => ITEMS[id].n).join(' ')).toLowerCase().includes(w)))
            .sort((a, b) => chooser.sort === 'time' ? a.time - b.time : chooser.sort === 'protein' ? b.nu.pro - a.nu.pro : chooser.sort === 'cal' ? a.nu.cal - b.nu.cal : a.n.localeCompare(b.n));
    }
    function chooserList() {
        const list = chooserMatches(), cur = PLAN.dinners;
        if (!list.length) return '<p class="hint center">No recipes match. Try another tab or clear the search.</p>';
        return list.map(r => {
            let c = 0; r.ing.forEach(([id, q]) => { if (countsCost(id)) c += q / packOf(id) * priceOf(id); });
            const inPlan = cur.includes(r.id);
            return `<button class="ch-item ${inPlan ? 'in' : ''}" data-pick="${r.id}" ${inPlan ? 'disabled' : ''}><span class="ch-emoji">${r.emoji}</span><span class="ch-main"><b>${esc(r.n)}</b>
                <small>⏱️ ${r.time >= 120 ? Math.round(r.time / 60) + ' hr' : r.time + ' min'} · 🔥 ${r.nu.cal} cal · 💪 ${r.nu.pro}g · ~${money(c / servesOf(r))}/serving · serves ${servesOf(r)}${r.tags.includes('vegan') ? ' · 🌱' : ''}${r.tags.includes('slowcooker') ? ' · 🫕' : ''}${inPlan ? ' · already in your week' : ''}</small></span></button>`;
        }).join('');
    }
    function openChooser(idx) {
        chooser.idx = idx;
        const d = $('settings');
        const paint = () => {
            d.innerHTML = `<div class="dialog card chooser"><button class="close" data-close aria-label="Close">✕</button>
                <h2>📖 Pick a recipe for ${esc(R[PLAN.dinners[idx]].n)}</h2>
                <div class="ch-tabs">${CHOOSER_TABS.map(([id, l]) => `<button class="chip ${chooser.tab === id ? 'on' : ''}" data-chtab="${id}">${l}</button>`).join('')}</div>
                <div class="ch-tools"><input id="ch-q" type="search" placeholder="🔍 Search recipes or ingredients (e.g. chickpea, curry, crockpot chicken)" value="${esc(chooser.q)}" autocomplete="off">
                <select id="ch-sort"><option value="name">A–Z</option><option value="time">Quickest</option><option value="protein">Most protein</option><option value="cal">Fewest calories</option></select>
                <button class="btn small" data-chrandom>🎲 Random</button></div>
                <p class="hint" id="ch-count"></p><div class="ch-list" id="ch-list"></div></div>`;
            d.querySelector('#ch-sort').value = chooser.sort;
            const fill = () => { $('ch-list').innerHTML = chooserList(); $('ch-count').textContent = `${chooserMatches().length} recipes`; d.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { pickDinner(idx, b.dataset.pick); d.hidden = true; }); };
            fill();
            d.querySelectorAll('[data-chtab]').forEach(b => b.onclick = () => { chooser.tab = b.dataset.chtab; paint(); });
            const q = $('ch-q'); q.oninput = () => { chooser.q = q.value; fill(); };
            d.querySelector('#ch-sort').onchange = e => { chooser.sort = e.target.value; fill(); };
            d.querySelector('[data-chrandom]').onclick = () => { const l = chooserMatches().filter(r => !PLAN.dinners.includes(r.id)); if (!l.length) return; pickDinner(idx, l[Math.floor(Math.random() * l.length)].id); d.hidden = true; };
            d.querySelector('[data-close]').onclick = () => { d.hidden = true; };
            d.onclick = e => { if (e.target === d) d.hidden = true; };
        };
        paint(); d.hidden = false;
        setTimeout(() => { const q = $('ch-q'); if (q && matchMedia('(min-width: 700px)').matches) q.focus(); }, 50);
    }
    function pickDinner(idx, rid) {
        if (PLAN.subs) delete PLAN.subs[PLAN.dinners[idx]];
        PLAN.dinners[idx] = rid;
        fitGoals(PLAN); store(KEY_PLAN, PLAN); renderResults();
        toast(`Swapped in ${R[rid].n}. Your list is updated.`);
    }

    // ---------- shopping list ----------
    function shoppingList() {
        const { need, uses } = needs(PLAN);
        const rows = Object.keys(need).map(id => {
            const it = ITEMS[id], n = pkgs(id, need[id]), live = liveFor(id);
            const left = n * packOf(id) - need[id];
            return {
                id, it, n, need: need[id], price: priceOf(id), total: n * priceOf(id), live,
                uses: [...uses[id]], staple: S.staples && it.staple && !(PLAN.buyStaple && PLAN.buyStaple[id]), left, leftFrac: left / packOf(id)
            };
        });
        // snacks & extras you added by hand
        const ex = PLAN.extras || {};
        Object.keys(ex).forEach(id => {
            if (!ITEMS[id] || !(ex[id] > 0)) return;
            const row = rows.find(r => r.id === id);
            if (row) { row.n += ex[id]; row.total = row.n * row.price; row.uses.push('Extras'); row.staple = false; row.left += ex[id] * packOf(id); }
            else rows.push({ id, it: ITEMS[id], n: ex[id], need: 0, price: priceOf(id), total: ex[id] * priceOf(id), live: liveFor(id), uses: ['Extras'], staple: false, left: 0, leftFrac: 0, extra: true });
        });
        (PLAN.custom || []).forEach((c, i) => rows.push({ id: 'c' + i, custom: i, it: { n: c.name, s: c.s || 'snacks', pk: '' }, n: c.qty || 1, need: 0, price: c.price || 0, total: (c.qty || 1) * (c.price || 0), uses: ['Extras'], staple: false, left: 0, leftFrac: 0, extra: true }));
        const pantry = rows.filter(r => r.staple);
        const buy = rows.filter(r => !r.staple);
        const total = buy.filter(r => !PLAN.have[r.id]).reduce((s, r) => s + r.total, 0);
        // how much of the fresh food gets used
        let freshBought = 0, freshUsed = 0;
        buy.filter(r => PERISH.has(r.id) && !PLAN.have[r.id] && !r.extra).forEach(r => { freshBought += r.total; freshUsed += r.need / packOf(r.id) * r.price; });
        const leftovers = buy.filter(r => PERISH.has(r.id) && !r.extra && r.leftFrac >= 0.3 && !PLAN.have[r.id]).sort((a, b) => b.leftFrac * b.price - a.leftFrac * a.price);
        // group by aisle (live Kroger) or by section in this store's usual layout
        const lay = layout();
        const groups = {};
        const liveMode = chain().kroger && LIVE;
        // the walk you asked for: produce first, then fresh meat, then the pantry aisles, then the cold cases, frozen last
        const ZONE = { produce: 0, meat: 1, deli: 1, dairy: 3, frozen: 4 };
        const zoneOf = sec => sec in ZONE ? ZONE[sec] : 2;
        buy.forEach(r => {
            let key, label, icon, order;
            const num = r.live ? parseInt(r.live.aisleNum, 10) : NaN;
            const zone = zoneOf(r.it.s);
            if (liveMode && zone === 2 && !isNaN(num)) { key = 'a:' + num; label = 'Aisle ' + num; icon = '🔢'; order = 2000 + num; }   // pantry aisles in number order
            else {
                key = 's:' + r.it.s; label = SECTIONS[r.it.s].name; icon = SECTIONS[r.it.s].icon;
                order = zone * 1000 + (zone === 2 ? 500 : 0) + lay.order.indexOf(r.it.s);
            }
            (groups[key] = groups[key] || { label, icon, order, rows: [], secs: {} }).rows.push(r);
            groups[key].secs[SECTIONS[r.it.s].name] = 1;
        });
        Object.values(groups).forEach(g => { if (g.label.startsWith('Aisle ')) g.label += ' · ' + Object.keys(g.secs).join(', '); });
        const list = Object.values(groups).sort((a, b) => a.order - b.order);
        list.forEach(g => g.rows.sort((a, b) => a.it.n.localeCompare(b.it.n)));
        return { groups: list, pantry, total, count: buy.length, usedPct: freshBought ? Math.round(freshUsed / freshBought * 100) : 100, leftovers };
    }

    // ---------- formatting amounts ----------
    function frac(x) {
        const w = Math.floor(x + 1e-6), f = x - w;
        const table = [[0, ''], [0.125, '⅛'], [0.25, '¼'], [0.333, '⅓'], [0.5, '½'], [0.667, '⅔'], [0.75, '¾'], [1, '']];
        let best = table[0]; table.forEach(t => { if (Math.abs(f - t[0]) < Math.abs(f - best[0])) best = t; });
        const whole = best[0] === 1 ? w + 1 : w;
        if (!whole && !best[1]) return x > 0 ? '⅛' : '0';
        return (whole ? whole : '') + best[1];
    }
    const ingName = it => it.n.replace(/ \(.+\)$/, '').toLowerCase();
    function amount(id, q) {
        const it = ITEMS[id];
        const unit = it.pl ? (q > 1.01 ? it.pl : it.u) : it.u;
        const measure = /^(slices?|cloves?|stalks?|heads?|bunch(es)?|packs?|packets?|cans?|jars?|cups?|tbsp|tsp|oz|lb)$/.test(unit);
        return measure ? `${frac(q)} ${unit} ${ingName(it)}` : `${frac(q)} ${unit}`;
    }
    const pkgText = (r) => {
        if (!r.live) return r.it.pk;
        let t = r.live.size || '';
        if (r.live.promo > 0 && r.live.promo < r.live.reg) t += S.krogerCard ? ` · 🏷️ card sale (reg. ${money(r.live.reg)})` : ` · 🏷️ ${money(r.live.promo)} with Kroger card`;
        return t;
    };
    function leftoverText(r) {
        const f = r.leftFrac;
        const amt = f >= 0.9 ? 'almost a whole' : f >= 0.6 ? 'about ⅔ of a' : f >= 0.45 ? 'about half a' : 'about ⅓ of a';
        return `${amt} ${r.it.pk.replace(/^~/, '').replace(/^about /, '')} of ${r.it.n.toLowerCase()}`;
    }

    // ==========================================
    // RENDER
    // ==========================================
    function chips(group, list, selected) {
        return list.map(c => `<button type="button" class="chip ${selected.includes(c.id) ? 'on' : ''}" data-chip="${group}" data-id="${c.id}" aria-pressed="${selected.includes(c.id)}">${c.icon} ${esc(c.name)}</button>`).join('');
    }
    function storeHint() {
        const c = chain();
        if (c.kroger && S.worker) return `<span class="live-dot"></span> Live prices and real aisle numbers from ${S.krogerLoc ? `<b>${esc(S.krogerLoc.name)}</b>${S.krogerLoc.addr ? ' (' + esc(S.krogerLoc.addr) + ')' : ''}` : 'your nearest ' + esc(c.name) + '-family store'}. Meat and produce sold by the pound are priced as a whole typical package, like at the register.
            <label class="tog kcard"><input type="checkbox" id="f-kcard" ${S.krogerCard ? 'checked' : ''}><span></span> 🏷️ I use a Kroger card (count card sale prices)</label>`;
        let t = (c.id === 'local' ? 'Typical supermarket prices' : `Typical ${esc(c.name)} prices`) + ', ' + regionText() + '.';
        t += myCount() ? ` Using ${myCount()} price${myCount() === 1 ? '' : 's'} you entered.` : ' Tap any price on your list to enter what you really paid.';
        t += ' <a href="#" data-act="settings">Ways to get real prices</a>';
        return t;
    }
    function storeBox() {
        const c = chain();
        const info = S.storeInfo && S.storeInfo.chain === S.store ? S.storeInfo : null;
        const near = NEARBY ? (NEARBY.error ? `<p class="hint err">${esc(NEARBY.error)}</p>`
            : NEARBY.loading ? '<p class="hint">🔎 Looking for grocery stores near you…</p>'
            : `<div class="near-list">${NEARBY.list.map((s, i) => `<button type="button" class="near ${info && info.name === s.name && info.addr === s.addr ? 'on' : ''}" data-near="${i}">
                <span class="near-name">${esc(s.name)}</span><span class="near-sub">${s.dist.toFixed(1)} mi${s.addr ? ' · ' + esc(s.addr) : ''}</span>
                <span class="near-tag ${s.chain === 'local' ? 'est' : ''}">${s.chain === 'local' ? 'typical prices' : esc(CHAINS.find(x => x.id === s.chain).name) + ' prices'}</span></button>`).join('')}</div>
                <p class="hint">Store list from OpenStreetMap. ${NEARBY.list.length ? '' : 'Nothing found nearby. Pick a chain below.'}</p>`) : '';
        return `<div class="field">
            <label>Store</label>
            <div class="store-cur"><span class="store-icon">🏪</span><div><b>${esc(info ? info.name : c.name)}</b><small>${info ? `${info.dist.toFixed(1)} mi${info.addr ? ' · ' + esc(info.addr) : ''}` : 'Pick a store near you, or a chain'}</small></div></div>
            <div class="row store-row">
                <button type="button" class="btn small" id="find-stores">📍 Find stores near my ZIP</button>
                <select id="f-chain" aria-label="Or pick a chain">${chainOptions()}</select>
            </div>
            ${near}
            <p class="hint" id="store-hint">${storeHint()}</p>
        </div>`;
    }
    function chainOptions() {
        const groups = [];
        CHAINS.forEach(x => { let g = groups.find(gg => gg.name === x.group); if (!g) groups.push(g = { name: x.group, list: [] }); g.list.push(x); });
        return groups.map(g => `<optgroup label="${esc(g.name)}">${g.list.map(x => `<option value="${x.id}" ${x.id === S.store ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>`).join('');
    }
    function renderForm() {
        const lay = layout();
        $('form').innerHTML = `
            <div class="row">
                <div class="field"><label for="f-zip">ZIP code</label><input id="f-zip" inputmode="numeric" maxlength="5" placeholder="e.g. 45202" value="${esc(S.zip)}"></div>
                <div class="field"><label for="f-budget">Weekly budget</label><div class="money-in"><span>$</span><input id="f-budget" type="number" min="20" max="1000" step="5" value="${S.budget}"></div></div>
            </div>
            ${storeBox()}
            <div class="row">
                <div class="field"><label>People</label><div class="stepper" data-step="people"><button type="button" data-d="-1" aria-label="fewer people">−</button><b>${S.people}</b><button type="button" data-d="1" aria-label="more people">+</button></div></div>
                <div class="field"><label>Dinners</label><div class="stepper" data-step="dinners"><button type="button" data-d="-1" aria-label="fewer dinners">−</button><b>${S.dinners}</b><button type="button" data-d="1" aria-label="more dinners">+</button></div></div>
            </div>
            <div class="field toggles">
                <label class="tog"><input type="checkbox" id="f-breakfast" ${S.breakfast ? 'checked' : ''}><span></span> Add breakfasts for the week</label>
                <label class="tog"><input type="checkbox" id="f-lunch" ${S.lunch ? 'checked' : ''}><span></span> Add weekday lunches</label>
                <label class="tog"><input type="checkbox" id="f-leftovers" ${S.leftovers ? 'checked' : ''}><span></span> <i class="tog-t">Cook once, eat twice <small>(double dinners for leftovers)</small></i></label>
                <label class="tog"><input type="checkbox" id="f-minwaste" ${S.minWaste ? 'checked' : ''}><span></span> <i class="tog-t">♻️ Minimize leftover food <small>(pick meals that finish every package)</small></i></label>
                <p class="hint" id="one-hint" ${S.people === 1 && !S.leftovers ? '' : 'hidden'}>🙋 Cooking for one? Turn on <b>Cook once, eat twice</b>. Recipes come in family-size packages, so making 2 servings and eating the second for lunch wastes far less.</p>
            </div>
            <div class="field goals">
                <label>Daily goals per person <small>(optional)</small></label>
                <div class="row">
                    <div class="goal-in"><input id="f-cal" type="number" min="800" max="6000" step="50" placeholder="2000" value="${esc(S.calGoal)}"><span>calories</span></div>
                    <div class="goal-in"><input id="f-pro" type="number" min="20" max="400" step="5" placeholder="120" value="${esc(S.proGoal)}"><span>g protein</span></div>
                </div>
                <label class="tog"><input type="checkbox" id="f-snacks" ${S.snacks ? 'checked' : ''}><span></span> Add snacks to help reach my goals</label>
            </div>
            <div class="field"><label>Proteins <small>(pick any, or none for all)</small></label><div class="chips">${chips('proteins', window.WC_CATEGORIES.protein, S.proteins)}</div></div>
            <div class="field"><label>Meal styles <small>(optional)</small></label><div class="chips">${chips('styles', CATS.style, S.styles)}</div></div>
            <div class="field"><label>Avoid <small>(allergies & dislikes)</small></label><div class="chips avoid">${chips('avoid', CATS.avoid, S.avoid)}</div></div>
            <div class="field toggles"><label class="tog"><input type="checkbox" id="f-staples" ${S.staples ? 'checked' : ''}><span></span> I already have basics (oil, flour, salt, spices, ketchup…)</label></div>
            <button type="button" class="btn primary big" id="go">🛒 Make my plan</button>
            <p class="hint center">${esc(lay.name)} layout: ${esc(lay.note)}</p>`;
        bindForm();
    }

    function bar(v, goal) { const p = Math.min(100, v / goal * 100); return `<div class="nbar ${v > goal * 1.1 ? 'over' : v < goal * 0.85 ? 'under' : 'ok'}"><i style="width:${p}%"></i></div>`; }
    function nutritionCard() {
        const d = dailyNutrition(PLAN), g = goals();
        const missing = [!d.covers.breakfast && 'breakfast', !d.covers.lunch && 'lunch'].filter(Boolean);
        const row = (label, v, goal, unit) => `<div class="nrow"><div class="nrow-top"><span>${label}</span><b>${v.toLocaleString()}${unit}${goal ? ` <small>/ ${goal.toLocaleString()}${unit}</small>` : ''}</b></div>${goal ? bar(v, goal) : ''}</div>`;
        const parts = Object.entries(d.parts).filter(([, v]) => v[0] > 0).map(([k, v]) => `<span>${{ dinner: '🍽️ Dinners', breakfast: '🌅 Breakfasts', lunch: '🥪 Lunches', snack: '🍎 Snacks' }[k]} ${v[0]} cal · ${v[1]}g</span>`).join('');
        return `<div class="card nutri"><div class="kicker">A TYPICAL DAY ON THIS PLAN, PER PERSON</div>
            ${!hasGoals() ? '<p class="hint">Add daily goals on the left to plan around calories and protein.</p>' : ''}
            ${row('🔥 Calories', d.cal, g.cal, '')}${row('💪 Protein', d.pro, g.pro, 'g')}
            <div class="nparts">${parts}</div>
            ${missing.length ? `<p class="hint">Your plan doesn't include ${missing.join(' or ')}, so ${hasGoals() ? 'the rest of your day comes from food you plan yourself' : 'these totals only count the meals in your plan'}.</p>` : ''}
            ${PLAN.dinners.length < 7 && !(S.leftovers && !S.lunch) ? `<p class="hint">${7 - PLAN.dinners.length} night${7 - PLAN.dinners.length === 1 ? ' is' : 's are'} left open for eating out or using up what's in the fridge.</p>` : ''}
            ${PLAN.portion && PLAN.portion !== 1 ? `<p class="hint">🍽️ Portions are sized at <b>${PLAN.portion}×</b> a normal serving to fit your ${goals().cal ? goals().cal.toLocaleString() + '-calorie' : 'protein'} goal. The recipes and shopping list already include the extra food.</p>` : ''}
            ${PLAN.snacks && PLAN.snacks.length ? `<p class="hint">🍎 Daily snacks added for your goals: ${PLAN.snacks.map(([id, n]) => esc(R[id].n) + (n > 1 ? ' ×' + n : '')).join(', ')}.</p>` : ''}
            ${hasGoals() && !S.snacks && (goals().pro && d.pro < goals().pro * 0.9 || goals().cal && d.cal < goals().cal * 0.9) ? `<p class="hint note">💡 Turn on <b>Add snacks to help reach my goals</b> to close the gap.</p>` : ''}
        </div>`;
    }

    function renderResults() {
        const box = $('results');
        if (!PLAN) { box.innerHTML = emptyState(); return; }
        if (PLAN.store !== S.store) { box.innerHTML = `<div class="card empty"><p>You switched stores. Press <b>Make my plan</b> to rebuild your list for ${esc(storeLabel())}.</p></div>`; return; }
        const L = shoppingList();
        const pct = Math.min(100, L.total / S.budget * 100);
        const servings = mealsOf(PLAN).reduce((s, [rid, m]) => s + m * servesOf(R[rid]), 0);
        const over = L.total > S.budget;
        const src = chain().kroger && LIVE ? `Live prices from ${S.krogerLoc ? esc(S.krogerLoc.name) + (S.krogerLoc.addr ? ', ' + esc(S.krogerLoc.addr) : '') : 'Kroger'} · ${esc(LIVE.date)}${S.krogerCard ? ' · with Kroger card sales' : ' · regular prices'}`
            : `Estimated ${esc(chain().id === 'local' ? 'typical supermarket' : chain().name)} prices ${regionText()}${myCount() ? `, plus ${myCount()} of your own` : ''}`;
        const head = `<div class="card summary">
            <div class="sum-top"><div><div class="kicker">THIS WEEK AT ${esc(storeLabel().toUpperCase())}</div><div class="sum-total ${over ? 'over' : ''}">${money(L.total)}<small> of ${money(S.budget)}</small></div></div>
            <div class="sum-side"><b>${money(L.total / Math.max(1, servings))}</b><span>per serving</span></div></div>
            <div class="budget-bar ${over ? 'over' : ''}"><i style="width:${pct}%"></i></div>
            <p class="hint">${over ? `⚠️ This is the cheapest plan that matches your choices. Try fewer dinners, turning off snacks, or adding "Meatless" and "Chicken".` : `🎉 ${money(S.budget - L.total)} left over.`} ${src}. Prices are approximate, so check the shelf tag.</p>
            <div class="waste"><span class="waste-pct ${L.usedPct >= 85 ? 'good' : L.usedPct >= 70 ? 'ok' : 'meh'}">🥬 ${L.usedPct}%</span><span>of the fresh food you buy gets used in this plan.${L.leftovers.length ? ` Extra: ${L.leftovers.slice(0, 3).map(leftoverText).map(esc).join('; ')}.` : ''}</span></div>
            ${PLAN.notes && PLAN.notes.length ? `<p class="hint note">ℹ️ ${PLAN.notes.map(esc).join(' ')}</p>` : ''}
        </div>`;
        const nCount = PLAN.dinners.length + PLAN.breakfasts.length + PLAN.lunches.length;
        const tabs = `<div class="tabs" role="tablist">
            <button role="tab" data-tab="list" class="${tab === 'list' ? 'on' : ''}">🛒 List <small>${L.count}</small></button>
            <button role="tab" data-tab="recipes" class="${tab === 'recipes' ? 'on' : ''}">🍽️ Recipes <small>${nCount}</small></button>
            <button role="tab" data-tab="week" class="${tab === 'week' ? 'on' : ''}">📅 Week</button></div>`;
        const body = tab === 'recipes' ? recipesView() : tab === 'week' ? weekView() : listView(L);
        box.innerHTML = head + nutritionCard() + tabs + tools() + body;
        bindResults();
    }
    function tools() {
        return `<div class="list-tools"><button class="btn small primary-soft" data-act="print">🖨️ Print list & recipes</button><button class="btn small" data-act="trim">♻️ Minimize leftovers</button><button class="btn small" data-act="extras">➕ Snacks & extras</button><button class="btn small" data-act="copy">📋 Copy list</button><button class="btn small insta" data-act="instacart">🥕 Shop on Instacart</button><button class="btn small" data-act="regen">🔄 New plan</button></div>`;
    }
    function emptyState() {
        return `<div class="card empty"><div class="empty-art">🥕🧅🥖🧀🍗</div><h2>Your week, planned in one click</h2>
            <p>Set your budget, goals and what you like to eat. WeekCart picks dinners that share ingredients (so less goes to waste), adds up exactly what to buy in real package sizes, and puts the list in the order you walk the store.</p></div>`;
    }

    const EXTRA_GROUPS = window.WC_EXTRA_GROUPS || [
        ['🍿 Snacks', ['x_granolabar', 'x_protbar', 'x_crackers', 'x_cheesecrackers', 'x_pretzels', 'x_popcorn', 'x_potatochips', 'chips', 'x_trailmix', 'x_cookies', 'x_applesauce', 'x_fruitcups']],
        ['💪 Protein snacks', ['stringcheese', 'yogcup', 'jerky', 'protpowder', 'edamame', 'hummus', 'cottage', 'eggs']],
        ['🍎 Fruit & veggies', ['banana', 'apple', 'x_grapes', 'x_oranges', 'berries', 'babycarrot', 'cucumber']],
        ['🥤 Drinks', ['x_coffee', 'x_creamer', 'x_oj', 'milk', 'x_sparkling', 'x_water', 'x_tea']],
        ['🧊 Frozen treats & easy meals', ['x_icecream', 'x_frzpizza', 'frzwaffle']]
    ];
    let exQuery = '';
    const exOpen = { 0: true };
    const exOk = id => ITEMS[id] && !(ITEMS[id].alg || []).some(x => S.avoid.includes(x));
    function exProteinTag(id) {
        const nu = NUTR[id], it = ITEMS[id];
        if (!nu || it.p <= 1 || nu[1] < 6 || !nu[0] || nu[1] * 4 / nu[0] < 0.2) return '';
        return ` <i class="ex-pro">${Math.round(nu[1])}g/${esc(it.u)}</i>`;
    }
    function extrasPanel() {
        const ex = PLAN.extras || {};
        const chip = id => {
            const n = ex[id] || 0;
            return `<span class="ex-chip ${n ? 'on' : ''}" data-name="${esc((ITEMS[id].n + ' ' + (ITEMS[id].t || '')).toLowerCase())}"><button type="button" data-addextra="${id}">${esc(ITEMS[id].n)}${exProteinTag(id)} <small>${money(priceOf(id))}</small>${n ? ` <b>×${n}</b>` : ' ＋'}</button>${n ? `<button type="button" class="ex-minus" data-subextra="${id}" aria-label="One less">−</button>` : ''}</span>`;
        };
        const total = EXTRA_GROUPS.reduce((t, [, ids]) => t + ids.filter(exOk).length, 0);
        const groups = EXTRA_GROUPS.map(([title, ids], gi) => {
            const list = ids.filter(exOk); if (!list.length) return '';
            const added = list.filter(id => ex[id]).length;
            return `<details class="ex-group" data-gi="${gi}" ${exOpen[gi] ? 'open' : ''}><summary><span class="ex-title">${title}</span><small>${list.length} items${added ? ` · <b>${added} added</b>` : ''}</small></summary><div class="ex-chips">${list.map(chip).join('')}</div></details>`;
        }).join('');
        return `<div class="card extras"><div class="ex-head"><h3>➕ Snacks & extras</h3><button class="btn small ghost" data-act="extras">Done</button></div>
            <p class="hint">Browse ${total} items by aisle, or search. Tap to add (tap again for more). They go into your total and the right aisle. Items with a green <i class="ex-pro">g</i> tag are high in protein.</p>
            <input id="ex-search" class="ex-search" type="search" placeholder="🔍 Search snacks, drinks, frozen, paper towels…" value="${esc(exQuery)}" autocomplete="off">
            <p class="hint ex-none" id="ex-none" hidden>Nothing matches. Add it yourself below. ⬇️</p>
            ${groups}
            <div class="ex-group"><h4>✏️ Something else</h4><div class="ex-custom"><input id="ex-name" placeholder="Item (e.g. birthday candles)"><div class="money-in"><span>$</span><input id="ex-price" type="number" step="0.01" min="0" placeholder="0.00"></div><button class="btn small primary-soft" data-act="addcustom">Add</button></div></div></div>`;
    }
    function filterExtras() {
        const q = exQuery.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
        let any = false;
        document.querySelectorAll('details.ex-group').forEach(d => {
            let vis = 0;
            d.querySelectorAll('.ex-chip').forEach(c => { const ok = words.every(w => c.dataset.name.includes(w)); c.hidden = !ok; if (ok) vis++; });
            d.hidden = !vis; if (vis) any = true;
            d.open = q ? vis > 0 : !!exOpen[d.dataset.gi];
        });
        const none = document.getElementById('ex-none'); if (none) none.hidden = !q || any;
    }
    function listView(L) {
        const groups = L.groups.map(g => `<section class="aisle"><h3>${g.icon} ${esc(g.label)}</h3>${g.rows.map(r => {
            const fromPantry = PLAN.buyStaple && PLAN.buyStaple[r.id];
            const have = PLAN.have[r.id], got = PLAN.got[r.id];
            const name = r.live ? r.live.name : r.it.n;
            return `<div class="item ${got ? 'got' : ''} ${have ? 'have' : ''}">
                <label class="check"><input type="checkbox" data-got="${r.id}" ${got ? 'checked' : ''} aria-label="Got ${esc(r.it.n)}"><span></span></label>
                <div class="item-main"><div class="item-name">${r.n > 1 ? `<b>${r.n}×</b> ` : ''}${esc(name)}</div>
                <div class="item-sub">${esc(pkgText(r))}${r.live && r.live.url ? ` · <a href="${esc(r.live.url)}" target="_blank" rel="noopener">view</a>` : ''} · for ${esc(r.uses.slice(0, 3).join(', '))}${r.uses.length > 3 ? ' +' + (r.uses.length - 3) : ''}</div></div>
                <div class="item-right">${editing === r.id
                    ? `<div class="price-edit"><span>$</span><input type="number" step="0.01" min="0" inputmode="decimal" id="price-in" value="${priceOf(r.id).toFixed(2)}" aria-label="Price per package"><button class="btn small primary-soft" data-saveprice="${r.id}">Save</button></div><small class="pe-hint">per ${esc(r.it.pk)}${myPrice(r.id) ? ` · <a href="#" data-clearprice="${r.id}">use estimate</a>` : ''}</small>`
                    : r.custom !== undefined ? `<div class="item-price">${money(r.total)}</div>`
                    : `<button class="item-price" data-editprice="${r.id}" title="Tap to enter the price you paid">${have ? '<s>' + money(r.total) + '</s>' : money(r.total)}${myPrice(r.id) ? ' <span class="mine">✓ yours</span>' : r.live ? '' : ' <span class="est">est.</span>'}</button>`}
                ${r.extra ? `<button class="have-btn" data-unextra="${r.id}">Remove</button>` : fromPantry ? `<button class="have-btn" data-unbuystaple="${r.id}">Back to pantry</button>` : `<button class="have-btn" data-have="${r.id}">${have ? 'Need it' : 'Have it'}</button>`}</div></div>`;
        }).join('')}</section>`).join('');
        const pantry = L.pantry.length ? `<details class="card pantry" open><summary>🧂 Check your pantry for ${L.pantry.length} basics (not in the total)</summary><p class="hint">Out of something? Tap <b>＋ Add to list</b> and it moves onto your shopping list.</p><ul>${L.pantry.map(r => `<li><span>${esc(r.it.n)}</span> <button class="btn small ghost pantry-add" data-buystaple="${r.id}">＋ Add to list <small>${money(priceOf(r.id))}</small></button></li>`).join('')}</ul></details>` : '';
        return `${showExtras ? extrasPanel() : ''}<p class="hint">Tap an item when it's in your cart. Tap "Have it" for things already at home. Tap a price to type in what it really costs at your store. WeekCart remembers it next time.</p>
            <div class="card list">${groups}</div>${pantry}`;
    }

    function recipeCard(rid, kind, idx, forPrint) {
        const r = R[rid];
        const pf = kind === 'snack' ? 1 : (PLAN.portion || 1);
        const batch = (kind === 'dinner' ? S.people / servesOf(r) * (S.leftovers ? 2 : 1) : S.people / servesOf(r)) * pf;
        const ings = ingOf(r);
        let cost = 0; ings.forEach(([id, q]) => { if (countsCost(id)) cost += q / packOf(id) * priceOf(id); });
        const per = cost / servesOf(r);
        const timeTxt = r.time >= 120 ? `${Math.round(r.time / 60)} hr (hands-off)` : `${r.time} min`;
        const tags = r.tags.map(t => (CATS.style.find(c => c.id === t) || {}).name).filter(Boolean);
        const makes = Math.max(1, S.people * (kind === 'dinner' && S.leftovers ? 2 : 1));   // whole servings: portions are sized to your goal, not the head count
        const portionNote = Math.abs(pf - 1) > 0.02 ? ` (${Math.round(pf * 100)}% portions for your calorie goal)` : '';
        const sub = kind === 'dinner' ? (S.leftovers ? `makes ${makes} servings: dinner + leftovers${portionNote}` : `makes ${makes} serving${makes === 1 ? '' : 's'}${portionNote}`)
            : kind === 'breakfast' ? 'about 3–4 mornings' : kind === 'lunch' ? 'about 2–3 days' : 'daily snack' + ((PLAN.snacks.find(x => x[0] === r.id) || [0, 1])[1] > 1 ? ' ×2' : '');
        return `<article class="card recipe">
            <div class="rec-head"><span class="rec-emoji">${r.emoji}</span><div class="rec-title"><div class="kicker">${kind.toUpperCase()} · ${sub}</div><h3>${esc(r.n)}</h3>
            <div class="rec-meta">⏱️ ${timeTxt} · ~${money(per)}/serving</div>
            <div class="rec-nutri"><span>🔥 ${r.nu.cal} cal</span><span>💪 ${r.nu.pro}g protein</span><small>per serving</small></div>
            ${tags.length ? `<div class="rec-tags">${tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}</div></div>
            ${proteinLine(r, kind, forPrint)}
            ${forPrint ? '' : '<details><summary>Ingredients & steps</summary>'}
                <ul class="ing">${ings.map(([id, q, note]) => `<li>${esc(amount(id, qty(id, q * batch)))}${note ? ` <small>(${esc(note)})</small>` : ''}</li>`).join('')}</ul>
                <ol class="steps">${r.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
            ${forPrint ? '' : '</details>'}
            ${kind === 'dinner' && !forPrint ? `<div class="swap-row"><button class="btn small ghost" data-swap="${idx}">🎲 Random swap</button><button class="btn small ghost" data-choose="${idx}">📖 Choose a recipe</button></div>` : ''}
        </article>`;
    }
    // "Typical protein: beef" and a menu to swap it (and back)
    function proteinLine(r, kind, forPrint) {
        const main = mainProtein(r); if (!main) return r.tags.includes('vegan') ? '<div class="rec-pro">🌱 Vegan · typical protein: plant-based (beans, lentils or tofu)</div>' : '';
        const cur = subOf(r.id) || main, opts = swapOptions(r);
        const typical = `Typical protein: <b>${esc(labelOf(r, main))}</b>`;
        if (forPrint || kind !== 'dinner') return `<div class="rec-pro">🍖 ${typical}${cur !== main ? ` · using <b>${esc(labelOf(r, cur))}</b>` : ''}</div>`;
        return `<div class="rec-pro">🍖 ${typical} · <label>Make it with <select data-sub="${r.id}">${opts.map(o => `<option value="${o[0]}" ${o[0] === cur ? 'selected' : ''}>${esc(o[1])}${o[0] === main ? ' (typical)' : ''}</option>`).join('')}</select></label>
            ${cur !== main ? `<button class="linkish" data-sub-reset="${r.id}">↺ back to typical</button><div class="rec-sub-note">The steps say ${esc(labelOf(r, main).toLowerCase())}; use ${esc(labelOf(r, cur).toLowerCase())} the same way${/tofu|chickpea|lentil|bean/.test(cur) ? ' (it needs less cooking time: just heat it through)' : ''}.</div>` : ''}</div>`;
    }
    function recipesHTML(forPrint) {
        let html = PLAN.dinners.map((id, i) => recipeCard(id, 'dinner', i, forPrint)).join('');
        if (PLAN.breakfasts.length) html += `<h3 class="group-h">🌅 Breakfasts</h3>` + PLAN.breakfasts.map(id => recipeCard(id, 'breakfast', 0, forPrint)).join('');
        if (PLAN.lunches.length) html += `<h3 class="group-h">🥪 Lunches</h3>` + PLAN.lunches.map(id => recipeCard(id, 'lunch', 0, forPrint)).join('');
        if (PLAN.snacks && PLAN.snacks.length) html += `<h3 class="group-h">🍎 Snacks</h3>` + PLAN.snacks.map(([id]) => recipeCard(id, 'snack', 0, forPrint)).join('');
        return html;
    }
    const recipesView = () => recipesHTML(false);
    function weekSlots() {
        const n = PLAN.dinners.length;
        const slots = Array(7).fill(null);
        const spots = n >= 7 ? [0, 1, 2, 3, 4, 5, 6] : [[0, 2, 4], [0, 2, 4, 6], [0, 1, 3, 4, 6], [0, 1, 2, 3, 4, 6]][Math.max(0, n - 3)] || [0, 2];
        PLAN.dinners.forEach((id, i) => { slots[spots[i]] = id; });
        return slots;
    }
    function weekView() {
        const slots = weekSlots();
        const rows = DAYS.map((d, i) => {
            const id = slots[i];
            const prev = slots.slice(0, i).reverse().find(Boolean);
            const b = PLAN.breakfasts.length ? R[PLAN.breakfasts[i % PLAN.breakfasts.length]] : null;
            let lunch = '';
            if (PLAN.lunches.length && i < 5) lunch = `🥪 ${esc(R[PLAN.lunches[i % PLAN.lunches.length]].n)}`;
            else if (S.leftovers && S.lunch && prev) lunch = `🥡 Leftover ${esc(R[prev].n)}`;
            let dinner;
            if (id) dinner = `${R[id].emoji} <b>${esc(R[id].n)}</b>${R[id].tags.includes('slowcooker') ? ' <small>start it in the morning</small>' : ''}`;
            else if (S.leftovers && !S.lunch && prev) dinner = `♻️ <b>Leftovers</b> <small>(${esc(R[prev].n)})</small>`;
            else dinner = `🍽️ <b>Free night</b> <small>(no meal planned)</small>`;
            const snacks = PLAN.snacks && PLAN.snacks.length ? `<div class="mini">🍎 ${PLAN.snacks.map(([sid]) => esc(R[sid].n)).join(' · ')}</div>` : '';
            return `<div class="day"><div class="day-name">${d.slice(0, 3)}</div><div class="day-meals">
                ${b ? `<div class="mini">🌅 ${esc(b.n)}</div>` : ''}${lunch ? `<div class="mini">${lunch}</div>` : ''}${snacks}
                <div class="dinner">${dinner}</div></div></div>`;
        }).join('');
        return `<div class="card week">${rows}</div><p class="hint center">Quick meals go early in the week. Slow-cooker and longer recipes land on the days with more time.</p>`;
    }

    // ---------- print: list + recipes + week, on paper ----------
    function printAll() {
        const L = shoppingList();
        const d = dailyNutrition(PLAN), g = goals();
        const list = L.groups.map(gr => `<div class="p-group"><h3>${gr.icon} ${esc(gr.label)}</h3><ul>${gr.rows.filter(r => !PLAN.have[r.id]).map(r =>
            `<li><span class="p-box"></span>${r.n > 1 ? `<b>${r.n}×</b> ` : ''}${esc(r.live ? r.live.name : r.it.n)} <small>${esc(pkgText(r))}</small><em>${money(r.total)}</em></li>`).join('')}</ul></div>`).join('');
        const slots = weekSlots();
        const week = DAYS.map((day, i) => `<tr><th>${day.slice(0, 3)}</th><td>${slots[i] ? esc(R[slots[i]].n) : (S.leftovers && !S.lunch ? 'Leftovers' : 'Free night')}</td></tr>`).join('');
        $('print-area').innerHTML = `
            <header class="p-head"><h1>🛒 WeekCart</h1><div><b>${esc(storeLabel())}</b> · ${S.people} ${S.people === 1 ? 'person' : 'people'} · ${money(L.total)} of ${money(S.budget)}<br>
            <small>Daily per person: ${d.cal} cal${g.cal ? ' (goal ' + g.cal + ')' : ''} · ${d.pro}g protein${g.pro ? ' (goal ' + g.pro + 'g)' : ''}</small></div></header>
            <h2>Shopping list</h2><div class="p-list">${list}</div>
            ${L.pantry.length ? `<p class="p-pantry"><b>Check your pantry:</b> ${L.pantry.map(r => esc(r.it.n)).join(', ')}</p>` : ''}
            <h2 class="p-break">This week</h2><table class="p-week">${week}</table>
            <h2>Recipes</h2><div class="p-recipes">${recipesHTML(true)}</div>`;
        document.body.classList.add('printing');
        const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
        window.addEventListener('afterprint', done);
        try { window.print(); } catch (e) { done(); }
        setTimeout(() => { if (!window.matchMedia('print').matches) done(); }, 1500);
    }

    function render() {
        try { renderForm(); renderResults(); }
        catch (e) {
            $('form').innerHTML = `<div class="hint err"><b>Something went wrong loading WeekCart.</b> Usually that means a file is missing or out of date. Re-upload all the WeekCart files to your site, then refresh with Ctrl+Shift+R.<br><small>${esc(e.message)}</small></div>`;
            console.error(e);
        }
        if (MISSING.length) {
            const box = document.createElement('div');
            box.className = 'missing-files';
            box.innerHTML = `⚠️ <b>Some WeekCart files are missing from this site:</b> ${MISSING.map(f => `<code>${esc(f)}</code>`).join(', ')}. Upload them next to <code>index.html</code>, then refresh. The site still works, but with fewer recipes, stores or price adjustments.`;
            const f = $('form'); if (f && !f.querySelector('.missing-files')) f.prepend(box);
        }
    }

    // ==========================================
    // NEARBY STORES (free: ZIP → location from zippopotam.us, stores from OpenStreetMap)
    // ==========================================
    function milesBetween(a, b, c, d) {
        const r = x => x * Math.PI / 180, R0 = 3958.8;
        const dl = r(c - a), dn = r(d - b);
        const h = Math.sin(dl / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(dn / 2) ** 2;
        return 2 * R0 * Math.asin(Math.sqrt(h));
    }
    function chainFor(tags) {
        const text = [tags.brand, tags.name, tags.operator].filter(Boolean).join(' ');
        const c = CHAINS.find(x => x.match && x.match.test(text));
        return c ? c.id : 'local';
    }
    async function findNearby() {
        if (!/^\d{5}$/.test(S.zip)) { toast('Enter your 5-digit ZIP code first.'); $('f-zip').focus(); return; }
        NEARBY = { loading: true }; renderForm();
        try {
            const zr = await fetch(`https://api.zippopotam.us/us/${S.zip}`);
            if (!zr.ok) throw new Error('That ZIP code wasn\'t found.');
            const z = await zr.json();
            const lat = parseFloat(z.places[0].latitude), lon = parseFloat(z.places[0].longitude);
            let list = [];
            for (const meters of [12000, 30000]) {
                const q = `[out:json][timeout:25];nwr["shop"="supermarket"](around:${meters},${lat},${lon});out center tags;`;
                const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }) });
                if (!res.ok) throw new Error('The store map is busy. Try again in a minute.');
                const j = await res.json();
                list = (j.elements || []).map(e => {
                    const t = e.tags || {}, la = e.lat || (e.center && e.center.lat), lo = e.lon || (e.center && e.center.lon);
                    if (!t.name || !la) return null;
                    const addr = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ') + (t['addr:city'] ? (t['addr:street'] ? ', ' : '') + t['addr:city'] : '');
                    return { name: t.name, addr, dist: milesBetween(lat, lon, la, lo), chain: chainFor(t) };
                }).filter(Boolean);
                if (list.length >= 4) break;
            }
            const seen = new Set();
            list = list.sort((a, b) => a.dist - b.dist).filter(s => { const k = s.name + '|' + Math.round(s.dist * 10); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 12);
            NEARBY = { list, city: z.places[0]['place name'] };
        } catch (e) {
            NEARBY = { error: (e && e.message && !/fetch/i.test(e.message) ? e.message : 'Couldn\'t reach the store finder. Check your internet, or pick a chain from the menu.') };
        }
        renderForm();
    }

    // ==========================================
    // EVENTS
    // ==========================================
    function saveSettings() { store(KEY_SET, S); }
    function setStore(id, info) {
        S.store = id; S.storeInfo = info || null; saveSettings(); loadLiveCache(); render();
    }
    function bindForm() {
        document.querySelectorAll('[data-chip]').forEach(b => b.onclick = () => {
            const g = b.dataset.chip, id = b.dataset.id, arr = S[g];
            const i = arr.indexOf(id); if (i >= 0) arr.splice(i, 1); else arr.push(id);
            saveSettings(); b.classList.toggle('on'); b.setAttribute('aria-pressed', arr.includes(id));
        });
        document.querySelectorAll('[data-step]').forEach(st => st.querySelectorAll('button').forEach(b => b.onclick = () => {
            const k = st.dataset.step, lim = k === 'people' ? [1, 10] : [2, 7];
            S[k] = Math.max(lim[0], Math.min(lim[1], S[k] + +b.dataset.d));
            st.querySelector('b').textContent = S[k]; saveSettings();
            $('one-hint').hidden = !(S.people === 1 && !S.leftovers);
        }));
        $('f-zip').oninput = e => { S.zip = e.target.value.replace(/\D/g, '').slice(0, 5); e.target.value = S.zip; saveSettings(); };
        if (!window.__kcard) { window.__kcard = true; document.addEventListener('change', e => { if (e.target && e.target.id === 'f-kcard') { S.krogerCard = e.target.checked; priceCache = {}; saveSettings(); if (PLAN) renderResults(); } }); }
        $('f-zip').onchange = () => { $('store-hint').innerHTML = storeHint(); bindSettingsLinks(); if (PLAN) renderResults(); };
        $('f-budget').oninput = e => { const v = parseFloat(e.target.value); if (v > 0) { S.budget = v; saveSettings(); } };
        $('f-breakfast').onchange = e => { S.breakfast = e.target.checked; saveSettings(); };
        $('f-lunch').onchange = e => { S.lunch = e.target.checked; saveSettings(); };
        $('f-leftovers').onchange = e => { S.leftovers = e.target.checked; saveSettings(); $('one-hint').hidden = !(S.people === 1 && !S.leftovers); };
        $('f-minwaste').onchange = e => { S.minWaste = e.target.checked; saveSettings(); };
        $('f-snacks').onchange = e => { S.snacks = e.target.checked; S.snacksTouched = true; saveSettings(); };
        const goalTyped = () => { if (!S.snacksTouched && (S.calGoal || S.proGoal) && !S.snacks) { S.snacks = true; $('f-snacks').checked = true; } saveSettings(); };
        $('f-cal').oninput = e => { S.calGoal = e.target.value; goalTyped(); };
        $('f-pro').oninput = e => { S.proGoal = e.target.value; goalTyped(); };
        $('f-staples').onchange = e => { S.staples = e.target.checked; saveSettings(); if (PLAN) renderResults(); };
        $('f-chain').onchange = e => { NEARBY = null; setStore(e.target.value, null); };
        $('find-stores').onclick = findNearby;
        document.querySelectorAll('[data-near]').forEach(b => b.onclick = () => {
            const s = NEARBY.list[+b.dataset.near];
            setStore(s.chain, { name: s.name, addr: s.addr, dist: s.dist, chain: s.chain });
            toast(`Shopping at ${s.name}`);
        });
        $('go').onclick = generate;
        bindSettingsLinks();
    }
    function bindSettingsLinks() { document.querySelectorAll('[data-act="settings"]').forEach(a => a.onclick = e => { e.preventDefault(); openSettings(); }); }
    function bindResults() {
        document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; renderResults(); });
        document.querySelectorAll('[data-got]').forEach(c => c.onchange = () => { PLAN.got[c.dataset.got] = c.checked; store(KEY_PLAN, PLAN); c.closest('.item').classList.toggle('got', c.checked); });
        document.querySelectorAll('[data-buystaple]').forEach(b => b.onclick = () => { const id = b.dataset.buystaple; PLAN.buyStaple = PLAN.buyStaple || {}; PLAN.buyStaple[id] = true; store(KEY_PLAN, PLAN); const y = window.scrollY; renderResults(); window.scrollTo(0, y); toast(`Added ${ITEMS[id].n} to your list`); });
        document.querySelectorAll('[data-unbuystaple]').forEach(b => b.onclick = () => { const id = b.dataset.unbuystaple; if (PLAN.buyStaple) delete PLAN.buyStaple[id]; store(KEY_PLAN, PLAN); const y = window.scrollY; renderResults(); window.scrollTo(0, y); });
        document.querySelectorAll('[data-have]').forEach(b => b.onclick = () => { const id = b.dataset.have; PLAN.have[id] = !PLAN.have[id]; store(KEY_PLAN, PLAN); renderResults(); });
        document.querySelectorAll('[data-swap]').forEach(b => b.onclick = () => swapDinner(+b.dataset.swap));
        document.querySelectorAll('[data-choose]').forEach(b => b.onclick = () => openChooser(+b.dataset.choose));
        document.querySelectorAll('[data-sub]').forEach(sel => sel.onchange = () => { const r = R[sel.dataset.sub]; PLAN.subs = PLAN.subs || {}; if (sel.value === mainProtein(r)) delete PLAN.subs[r.id]; else PLAN.subs[r.id] = sel.value; store(KEY_PLAN, PLAN); const y = window.scrollY; renderResults(); window.scrollTo(0, y); toast(`${r.n}: ${labelOf(r, sel.value)}. Your list is updated.`); });
        document.querySelectorAll('[data-sub-reset]').forEach(b => b.onclick = () => { if (PLAN.subs) delete PLAN.subs[b.dataset.subReset]; store(KEY_PLAN, PLAN); const y = window.scrollY; renderResults(); window.scrollTo(0, y); });
        const bumpExtra = (id, d) => { PLAN.extras = PLAN.extras || {}; PLAN.extras[id] = Math.max(0, (PLAN.extras[id] || 0) + d); if (!PLAN.extras[id]) delete PLAN.extras[id]; store(KEY_PLAN, PLAN); const y = window.scrollY; renderResults(); window.scrollTo(0, y); };
        document.querySelectorAll('[data-addextra]').forEach(b => b.onclick = () => bumpExtra(b.dataset.addextra, 1));
        document.querySelectorAll('[data-subextra]').forEach(b => b.onclick = () => bumpExtra(b.dataset.subextra, -1));
        const exs = document.getElementById('ex-search');
        if (exs) { exs.oninput = () => { exQuery = exs.value; filterExtras(); }; filterExtras(); }
        document.querySelectorAll('details.ex-group').forEach(d => d.ontoggle = () => { if (!exQuery.trim()) exOpen[d.dataset.gi] = d.open; });
        document.querySelectorAll('[data-unextra]').forEach(b => b.onclick = () => {
            const id = b.dataset.unextra;
            if (/^c\d+$/.test(id)) PLAN.custom.splice(+id.slice(1), 1); else if (PLAN.extras) delete PLAN.extras[id];
            store(KEY_PLAN, PLAN); renderResults();
        });
        document.querySelectorAll('[data-editprice]').forEach(b => b.onclick = () => { editing = b.dataset.editprice; renderResults(); const i = $('price-in'); if (i) { i.focus(); i.select(); } });
        const saveIt = id => {
            const v = parseFloat($('price-in').value);
            MY[S.store] = MY[S.store] || {};
            if (v > 0) MY[S.store][id] = Math.round(v * 100) / 100; else delete MY[S.store][id];
            store(KEY_MY, MY); priceKey = ''; editing = null; renderResults(); renderForm();
            if (v > 0) toast(`Saved: ${ITEMS[id].n} = ${money(v)} at ${chain().name}`);
        };
        document.querySelectorAll('[data-saveprice]').forEach(b => b.onclick = () => saveIt(b.dataset.saveprice));
        const pin = $('price-in'); if (pin) pin.onkeydown = e => { if (e.key === 'Enter') saveIt(editing); if (e.key === 'Escape') { editing = null; renderResults(); } };
        document.querySelectorAll('[data-clearprice]').forEach(a => a.onclick = e => { e.preventDefault(); const id = a.dataset.clearprice; if (MY[S.store]) delete MY[S.store][id]; store(KEY_MY, MY); priceKey = ''; editing = null; renderResults(); renderForm(); });
        document.querySelectorAll('#results [data-act]').forEach(b => b.onclick = e => {
            const a = b.dataset.act;
            if (a === 'print') printAll();
            if (a === 'copy') copyList();
            if (a === 'trim') minimizeLeftovers();
            if (a === 'instacart') { if (S.worker && S.instacart) sendToInstacart(b); else instacartHelp(); }
            if (a === 'extras') { showExtras = !showExtras; tab = 'list'; renderResults(); if (showExtras) { const c = document.querySelector('.extras'); if (c) c.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }
            if (a === 'addcustom') {
                const name = $('ex-name').value.trim(), price = parseFloat($('ex-price').value) || 0;
                if (!name) { toast('Type the item name first.'); return; }
                PLAN.custom = PLAN.custom || []; PLAN.custom.push({ name, price, qty: 1 });
                store(KEY_PLAN, PLAN); renderResults(); toast(`Added ${name}`);
            }
            if (a === 'regen') generate();
            if (a === 'settings') { e.preventDefault(); openSettings(); }
        });
    }
    async function generate() {
        const btn = $('go');
        if (chain().kroger && S.worker) {
            btn.disabled = true;
            try { await ensureLive(msg => { btn.textContent = msg; }); }
            catch (e) { toast('Live prices failed, so estimates are being used. ' + (e.message || '')); LIVE = null; }
            btn.disabled = false;
        }
        btn.textContent = '🛒 Make my plan';
        const keep = PLAN ? { extras: PLAN.extras, custom: PLAN.custom, buyStaple: PLAN.buyStaple } : {};   // your added snacks & extras carry over to the new plan
        PLAN = Object.assign(buildPlan(), keep);
        store(KEY_PLAN, PLAN);
        tab = 'list';
        renderResults();
        $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    function listText() {
        const L = shoppingList();
        const lines = [`WeekCart: ${storeLabel()} list (${money(L.total)})`, ''];
        L.groups.forEach(g => { lines.push(`${g.icon} ${g.label.toUpperCase()}`); g.rows.filter(r => !PLAN.have[r.id]).forEach(r => lines.push(`☐ ${r.n > 1 ? r.n + '× ' : ''}${r.live ? r.live.name : r.it.n}${pkgText(r) ? ' (' + pkgText(r) + ')' : ''} ${money(r.total)}`)); lines.push(''); });
        lines.push('DINNERS: ' + PLAN.dinners.map(id => R[id].n).join(', '));
        return lines.join('\n');
    }
    function copyList() {
        (navigator.clipboard ? navigator.clipboard.writeText(listText()) : Promise.reject()).then(() => toast('List copied. Paste it into your notes or a text.'), () => toast('Couldn\'t copy. Try Print instead.'));
    }
    function instacartHelp() {
        const d = $('settings');
        d.innerHTML = `<div class="dialog card"><button class="close" data-close aria-label="Close">✕</button>
            <h2>🥕 Shop this list on Instacart</h2>
            <p><b>The one-click button isn't connected yet.</b> Sending a whole list to Instacart needs a free Instacart developer key, and Instacart reviews new sites before giving one out (usually a few weeks).</p>
            <div class="ways">
                <div class="way"><b>Right now</b><span>Copy your list, open Instacart, choose your store, and search each item. Your list is already in store order, so it goes quickly.</span>
                    <div class="dialog-btns"><button class="btn primary" id="ic-copy">📋 Copy list</button><a class="btn ghost" href="https://www.instacart.com/store" target="_blank" rel="noopener">Open Instacart ↗</a></div></div>
                <div class="way"><b>Once you have a key</b><span>Add it to your worker and turn on the Instacart switch. This button then sends the whole list in one click, and you pick any store and see its real prices.</span>
                    <div class="dialog-btns"><button class="btn ghost" id="ic-setup">Show me the setup</button></div></div>
            </div></div>`;
        d.hidden = false;
        d.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { d.hidden = true; });
        d.onclick = e => { if (e.target === d) d.hidden = true; };
        $('ic-copy').onclick = () => (navigator.clipboard ? navigator.clipboard.writeText(listText()) : Promise.reject()).then(() => toast('List copied!'), () => toast('Couldn\'t copy. Use Print instead.'));
        $('ic-setup').onclick = () => { openSettings(); setTimeout(() => { const h = [...document.querySelectorAll('.dialog h2')].find(x => /Instacart/.test(x.textContent)); if (h) h.scrollIntoView({ block: 'start' }); }, 50); };
    }
    async function sendToInstacart(btn) {
        const L = shoppingList();
        const items = [];
        L.groups.forEach(g => g.rows.filter(r => !PLAN.have[r.id]).forEach(r => items.push({
            name: r.it.n.replace(/ \(.+\)$/, ''), display_text: `${r.n > 1 ? r.n + ' × ' : ''}${r.it.n}${r.it.pk ? ' (' + r.it.pk + ')' : ''}`,
            line_item_measurements: [{ quantity: r.n, unit: 'each' }]
        })));
        btn.disabled = true; btn.textContent = '🥕 Making your Instacart list…';
        try {
            const res = await fetch(S.worker.replace(/\/+$/, '') + '/instacart', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title: `WeekCart: ${PLAN.dinners.length} dinners`, line_items: items, landing_page_configuration: { partner_linkback_url: location.href.split('#')[0] } })
            });
            const j = await res.json();
            if (!res.ok || !j.products_link_url) throw new Error(j.error || j.message || ('Instacart said ' + res.status));
            btn.outerHTML = `<a class="btn small primary-soft" href="${esc(j.products_link_url)}" target="_blank" rel="noopener">🥕 Open your Instacart list ↗</a>`;
        } catch (e) { btn.disabled = false; btn.textContent = '🥕 Shop on Instacart'; toast('Instacart: ' + (e.message || 'something went wrong')); }
    }
    function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2800); }

    // ==========================================
    // LIVE KROGER PRICES (through your own free Cloudflare Worker — see the setup guide)
    // ==========================================
    function usedItemIds() { const s = new Set(); RECIPES.forEach(r => r.ing.forEach(([id]) => s.add(id))); return [...s]; }
    function loadLiveCache() {
        const c = recall(KEY_LIVE);
        const today = new Date().toISOString().slice(0, 10);
        LIVE = c && S.krogerLoc && c.locId === S.krogerLoc.id && c.date === today ? c : null;
    }
    async function api(path) {
        const url = S.worker.replace(/\/+$/, '') + path;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Kroger said ${res.status}`);
        return res.json();
    }
    async function findStore() {
        if (!/^\d{5}$/.test(S.zip)) throw new Error('Enter your ZIP code first.');
        const j = await api(`/locations?filter.zipCode.near=${S.zip}&filter.limit=5&filter.radiusInMiles=25`);
        const list = (j.data || []).map(l => ({ id: l.locationId, name: `${l.name}`, addr: l.address ? `${l.address.addressLine1}, ${l.address.city}` : '', chain: l.chain }));
        if (!list.length) throw new Error('No Kroger-family stores within 25 miles of that ZIP.');
        return list;
    }
    async function ensureLive(progress) {
        if (!S.krogerLoc || S.krogerLoc.zip !== S.zip) {
            progress('📍 Finding your store…');
            const list = await findStore();
            S.krogerLoc = Object.assign({ zip: S.zip }, list[0]); saveSettings();
        }
        loadLiveCache();
        if (LIVE) return;
        const ids = usedItemIds();
        const out = {};
        let done = 0;
        const queue = ids.slice();
        const worker = async () => {
            while (queue.length) {
                const id = queue.shift();
                try { const r = await liveLookup(id); if (r) out[id] = r; } catch (e) { /* fall back to estimate for this item */ }
                done++; progress(`💲 Checking prices… ${done}/${ids.length}`);
            }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
        if (!Object.keys(out).length) throw new Error('No prices came back.');
        LIVE = { locId: S.krogerLoc.id, date: new Date().toISOString().slice(0, 10), items: out };
        store(KEY_LIVE, LIVE);
    }
    function parseSize(sz) {
        if (!sz) return null;
        const s = sz.toLowerCase().replace(/,/g, '');
        let m;
        if ((m = s.match(/([\d.]+)\s*(?:ct|count|pk|pack)\b/))) return { ct: parseFloat(m[1]) };
        if ((m = s.match(/([\d.]+)\s*fl\.?\s*oz/))) return { oz: parseFloat(m[1]) };
        if ((m = s.match(/([\d.]+)\s*(?:gal|gallon)/))) return { oz: parseFloat(m[1]) * 128 };
        if ((m = s.match(/([\d.]+)\s*(?:qt|quart)/))) return { oz: parseFloat(m[1]) * 32 };
        if ((m = s.match(/([\d.]+)\s*(?:pt|pint)/))) return { oz: parseFloat(m[1]) * 16 };
        if ((m = s.match(/([\d.]+)\s*(?:lb|lbs|pound)/))) return { oz: parseFloat(m[1]) * 16 };
        if ((m = s.match(/([\d.]+)\s*oz/))) return { oz: parseFloat(m[1]) };
        if (/each|\bea\b/.test(s)) return { ct: 1 };
        return null;
    }
    // Cross-check: is this store product really what the recipe uses? Kroger files canned Dinty Moore beef stew under
    // "Meat & Seafood", so the department alone isn't enough. Fresh meat, dairy and deli must be refrigerated (or frozen),
    // frozen food must be frozen, produce must come from Produce, and pantry food must be shelf-stable.
    function sameKindOfFood(it, p) {
        const temp = String((p.temperature || {}).indicator || '').toLowerCase(), cats = (p.categories || []).join(' ').toLowerCase();
        const cold = temp === 'refrigerated' || temp === 'frozen';
        switch (it.s) {
            case 'meat': return !temp || cold;
            case 'dairy': case 'deli': return !temp || cold;
            case 'frozen': return !temp || temp === 'frozen' || /frozen/.test(cats);
            case 'produce': return (!cats || /produce/.test(cats)) && temp !== 'frozen';
            case 'canned': case 'pasta': case 'baking': case 'breakfast': return temp !== 'frozen' && (temp !== 'refrigerated' || it.id === 'tortellini');
            default: return temp !== 'frozen' || it.s === 'frozen';
        }
    }
    async function liveLookup(id) {
        const it = ITEMS[id];
        const j = await api(`/products?filter.term=${encodeURIComponent(it.t)}&filter.locationId=${S.krogerLoc.id}&filter.limit=12`);
        const must = it.must ? new RegExp(it.must, 'i') : null, not = it.not ? new RegExp(it.not, 'i') : null;
        let best = null;
        (j.data || []).forEach(p => {
            const desc = p.description || '';
            if (must && !must.test(desc)) return;
            if (not && not.test(desc)) return;
            if (!sameKindOfFood(it, p)) return;
            const item = (p.items || [])[0]; if (!item || !item.price) return;
            const byWeight = item.soldBy === 'WEIGHT';
            let reg = item.price.regular, promo = item.price.promo > 0 && item.price.promo < reg ? item.price.promo : 0;
            if (!(reg > 0)) return;
            let units = it.p, sizeText = item.size || '';
            if (byWeight) {
                // Kroger quotes these per pound; you have to buy a whole package, so price a typical one
                const lbs = it.u === 'lb' ? it.p : (it.oz ? it.p * it.oz / 16 : 1);
                const perLb = reg;
                reg = Math.round(perLb * lbs * 100) / 100;
                if (promo) promo = Math.round(promo * lbs * 100) / 100;
                sizeText = `≈${Math.round(lbs * 10) / 10} lb pack at ${money(perLb)}/lb`;
            } else {
                const size = parseSize(item.size);
                if (size && size.oz && it.oz) units = size.oz / it.oz;
                else if (size && size.ct && it.ct) units = size.ct * it.ct;
                if (!(units > 0) || units / it.p > 25 || units / it.p < 0.04) units = it.p;
            }
            const per = reg / units;
            const ratio = units / it.p;
            // sanity check against the usual price: way too cheap or pricey usually means the wrong product or size
            const vsUsual = per / (it.k / it.p);
            if (vsUsual < 0.35 || vsUsual > 3.5) return;
            const score = per * (ratio > 3.5 || ratio < 0.3 ? 1.6 : 1);
            const aisle = (p.aisleLocations || [])[0];
            if (!best || score < best.score) best = {
                score, price: reg, reg, promo, units, name: desc, size: sizeText, byWeight,
                aisle: aisle ? (aisle.description || (aisle.number ? 'Aisle ' + aisle.number : '')) : '', aisleNum: aisle ? aisle.number : '',
                url: p.productPageURI ? 'https://www.kroger.com' + p.productPageURI.split('?')[0] : ''
            };
        });
        if (best) delete best.score;
        return best;
    }

    // ---------- settings dialog ----------
    function openSettings() {
        const d = $('settings');
        d.innerHTML = `<div class="dialog card"><button class="close" data-close aria-label="Close">✕</button>
            <h2>💲 Getting real prices</h2>
            <p>Most grocery chains don't share their prices with outside apps, so WeekCart starts with careful estimates: typical prices for your chain, adjusted for your state. There are three ways to swap in real prices:</p>
            <div class="ways">
                <div class="way"><b>1. Type in what you paid</b><span>Works at <b>any</b> store, no setup. Tap any price on your list and enter the shelf or receipt price. WeekCart remembers it for that store, so your estimates get more accurate every week.</span></div>
                <div class="way"><b>2. Send your list to Instacart</b><span>Works with most chains: ALDI, Publix, H-E-B, Tom Thumb, Costco, Safeway and many more. You pick the store on Instacart and see its real prices. Needs a free Instacart developer key (steps below).</span></div>
                <div class="way"><b>3. Kroger-family direct prices</b><span>Kroger is the only grocer with a free, open price feed. It also gives exact aisle numbers. Works for Kroger, Ralphs, King Soopers, Fry's, Smith's, Fred Meyer, Harris Teeter and other Kroger banners.</span></div>
            </div>
            <p class="hint">Options 2 and 3 share one small free "worker" that keeps your keys secret. You only set it up once.</p>
            <h2>🔧 Set up the worker (for Kroger and/or Instacart)</h2>
            <p>Secret keys can't live inside a public website, so they go in a tiny free worker that you own. Setup takes about 15 minutes:</p>
            <ol class="setup">
                <li><i>(For Kroger)</i> Make a free account at <a href="https://developer.kroger.com" target="_blank" rel="noopener">developer.kroger.com</a> and register an app with the <b>Product</b> scope (production environment). Copy its <b>Client ID</b> and <b>Client Secret</b>.</li>
                <li>Make a free account at <a href="https://dash.cloudflare.com" target="_blank" rel="noopener">Cloudflare</a>. Go to <b>Workers & Pages → Create → Worker</b>, name it (like <code>weekcart</code>) and deploy.</li>
                <li>Click <b>Edit code</b>, delete what's there, paste in everything from <code>worker.js</code> (it came with this site) and click <b>Deploy</b>.</li>
                <li>In the worker's <b>Settings → Variables and Secrets</b>, add <code>KROGER_CLIENT_ID</code> and <code>KROGER_CLIENT_SECRET</code> as <b>Secrets</b> (skip these if you only want Instacart). Add <code>ALLOWED_ORIGIN</code> as your site's address (like <code>https://yourname.github.io</code>).</li>
                <li>Paste your worker's address below. It looks like <code>https://weekcart.yourname.workers.dev</code>.</li>
            </ol>
            <label for="s-worker">Worker address</label>
            <input id="s-worker" placeholder="${DEFAULT_WORKER}" value="${esc(S.worker)}">
            <div class="dialog-btns"><button class="btn primary" id="s-save">Save & test</button>${S.worker ? '<button class="btn ghost" id="s-off">Turn off</button>' : ''}</div>
            <div id="s-msg" class="hint"></div>
            ${S.krogerLoc ? `<p class="hint">Current store: <b>${esc(S.krogerLoc.name)}</b> ${esc(S.krogerLoc.addr || '')}</p>` : ''}
            <p class="hint">Kroger allows 10,000 lookups a day for free. WeekCart uses about 100 per store per day and saves the results, so you'll never come close.</p>
            <hr>
            <h2>🥕 Turn on Instacart</h2>
            <p>Your list becomes an Instacart page where you pick <b>any store Instacart carries near you</b>, see its real prices, and can order pickup or delivery (or just use it to check prices).</p>
            <ol class="setup">
                <li>Apply at <a href="https://www.instacart.com/company/business/developers" target="_blank" rel="noopener">Instacart Developer Platform</a>. Once you're approved, create an API key in the developer dashboard.</li>
                <li>In your Cloudflare worker's <b>Variables and Secrets</b>, add the key as a secret named <code>INSTACART_API_KEY</code>.</li>
                <li>While you're testing with a <b>Development</b> key, also add a text variable <code>INSTACART_BASE</code> set to the development server address shown in Instacart's docs or dashboard. Delete it once your <b>Production</b> key is approved (production uses <code>https://connect.instacart.com</code>).</li>
                <li>Turn on the switch below. A <b>🥕 Shop on Instacart</b> button appears above your list.</li>
            </ol>
            <label class="tog"><input type="checkbox" id="s-insta" ${S.instacart ? 'checked' : ''}><span></span> My worker has an Instacart key</label>
            </div>`;
        d.hidden = false;
        d.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { d.hidden = true; });
        d.onclick = e => { if (e.target === d) d.hidden = true; };
        $('s-save').onclick = async () => {
            const url = $('s-worker').value.trim();
            const msg = $('s-msg');
            if (!/^https:\/\//.test(url)) { msg.textContent = 'The address should start with https://'; return; }
            S.worker = url; S.workerOff = false; S.krogerLoc = null; saveSettings();
            msg.textContent = 'Testing…';
            try {
                const ping = await fetch(url.replace(/\/+$/, '') + '/');
                if (!ping.ok) throw new Error('The worker didn\'t answer.');
                if (!/^\d{5}$/.test(S.zip)) { msg.innerHTML = '✅ Worker found. Add your ZIP code to test Kroger prices.'; return; }
                const list = await findStore();
                S.krogerLoc = Object.assign({ zip: S.zip }, list[0]); if (!chain().kroger) S.store = 'kroger'; saveSettings();
                msg.innerHTML = `✅ Connected! Nearest store: <b>${esc(list[0].name)}</b>, ${esc(list[0].addr)}`;
                renderForm();
            } catch (e) { msg.textContent = '❌ ' + (e.message || 'Could not reach the worker.') + ' Check the address and the worker\'s secrets. (If you only set up Instacart, that\'s fine: just turn on the Instacart switch below.)'; }
        };
        $('s-insta').onchange = e => { S.instacart = e.target.checked; saveSettings(); if (PLAN) renderResults(); };
        const off = $('s-off'); if (off) off.onclick = () => { S.worker = ''; S.workerOff = true; S.krogerLoc = null; LIVE = null; saveSettings(); d.hidden = true; render(); };
    }

    // hooks for testing
    window.WC = { trimWaste, minimizeLeftovers, wasteOf, buildPlan, shoppingList, dailyNutrition, get S() { return S; }, get PLAN() { return PLAN; }, set PLAN(p) { PLAN = p; }, needs, costOfNeed, parseSize, render, R, ITEMS, chain, findNearby, printAll };

    document.addEventListener('DOMContentLoaded', () => {
        loadLiveCache();
        if (PLAN && !PLAN.snacks) PLAN.snacks = [];
        document.querySelectorAll('[data-act="settings"]').forEach(a => a.onclick = e => { e.preventDefault(); openSettings(); });
        render();
    });
})();
