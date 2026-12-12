/* Finanzas KODEX — web app for sellers (static, Supabase JS v2) */
'use strict';

/* ================= Config ================= */
const SUPABASE_URL = 'https://ltvpjaqafyggenpdbekl.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_WCyNNOLe4jegZGRbJ6oNPQ_1aBy7mWz';
const LOGIN_DOMAIN = '@finanzas.kodex';

let sb = null;
let profile = null;            // {id,name,username,role}
let productsCache = [];
let sellersCache = [];
let currentView = 'registrar';
let periodMode = 'month';       // day | month | year | range
let refDateISO = todayISO();
let rangeFromISO = refDateISO.slice(0, 7) + '-01';
let rangeToISO = refDateISO;
let sellerFilterId = '';        // owner only: '' = all sellers
let paidFilter = 'all';         // seller dashboard: all | paid | unpaid (history list only, totals always cover the whole period)
let analysisTab = 'item';       // item | cat
let chartGroup = 'day';        // day | month | year (chart bucketing, independent of periodMode)
let chartMetric = 'sales';      // sales | profit
let editingId = null;
let editingBatch = [];   // ids de las filas del lote que se está editando (vacío = no es lote)
let deleteIds = [];
let dashSales = [];             // sales in current dashboard period
let dashAd = {};                // {date: amount}

/* ================= Helpers ================= */
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const fmtMoney = n => new Intl.NumberFormat('es-DO', {
  style: 'currency', currency: 'DOP',
  minimumFractionDigits: 0, maximumFractionDigits: 2
}).format(Number(n) || 0);

const MESES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
function fmtLong(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return d + ' ' + MESES[m - 1] + ' de ' + y;
}
function badgeParts(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return { d: String(d), m: MESES[m - 1] };
}
function fmtDMY(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return d + '/' + m + '/' + y;
}
function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.getUTCFullYear() + '-' + String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' +
         String(dt.getUTCDate()).padStart(2, '0');
}
function todayISO() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
         String(d.getDate()).padStart(2, '0');
}
function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
function periodRange() {
  if (periodMode === 'day') return { from: refDateISO, to: addDays(refDateISO, 1) };
  if (periodMode === 'range') return { from: rangeFromISO, to: addDays(rangeToISO, 1) };
  if (periodMode === 'year') {
    const y = refDateISO.slice(0, 4);
    return { from: y + '-01-01', to: y + '-12-31' };
  }
  const ym = refDateISO.slice(0, 7);
  return { from: ym + '-01', to: shiftMonth(ym, 1) + '-01' };
}
function periodTagText() {
  if (periodMode === 'day') return fmtDMY(refDateISO);
  if (periodMode === 'year') return refDateISO.slice(0, 4);
  if (periodMode === 'range') return fmtDMY(rangeFromISO) + ' – ' + fmtDMY(rangeToISO);
  return refDateISO.slice(5, 7) + '/' + refDateISO.slice(0, 4);
}
const isOwner = () => profile && profile.role === 'owner';
/* Venta pagada = cerrada para el vendedor: solo el dueño puede cambiarla o borrarla
   (lo hace cumplir el trigger sales_protect_paid en Supabase; aquí solo se refleja). */
const LOCKED_MSG = 'Esta venta ya está pagada. Solo el dueño puede cambiarla o borrarla.';
const lockedForMe = rows => !isOwner() && (rows || []).some(r => r && r.paid);

let toastTimer = null;
function toast(msg, isErr) {
  const t = $('toast');
  t.textContent = msg;
  t.className = 'toast' + (isErr ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 3200);
}
function dbError(err, fallback) {
  console.error(err);
  if (!navigator.onLine) return 'Sin conexión. Revisa tu internet e inténtalo de nuevo.';
  const m = (err && err.message) || '';
  if (/ya está pagada|Solo el dueño/i.test(m)) return m;
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Sin conexión con el servidor. Revisa tu internet.';
  return fallback || 'Ocurrió un error. Inténtalo de nuevo.';
}

/* Profit math:
   margin      = qty*price - qty*cost - shipping
   sellerShare = margin / 2            (ad spend NEVER touches sellers)
   ownerNet (seller sale) = share
   ownerNet (own sale)    = margin - adPortion(date)
   adPortion(date) = ad_spend[date] / nº ventas DEL DUEÑO ese día
   (advertising is absorbed entirely by the owner's own sales) */
/* Margen por fórmula de la venta:
   v2 (formula_version = 2, ventas nuevas desde 2026-10-26): venta − compra − ayuda.
   El envío NO suma ni resta. La ayuda sale de la ganancia total antes del 50/50.
   v1 (ventas viejas, formula_version NULL): fórmula original venta − compra − envío,
   sin cambios, para no tocar los números ya anotados. */
const saleMargin = (s, cost) => {
  const venta = (Number(s.quantity) || 0) * (Number(s.unit_sale_price_dop) || 0);
  const compra = (Number(s.quantity) || 0) * (Number(cost) || 0);
  if (Number(s.formula_version) === 2) return venta - compra - (Number(s.shipping_help_dop) || 0);
  return venta - compra - (Number(s.shipping_cost_dop) || 0);
};

const productById = id => productsCache.find(p => String(p.id) === String(id));
/* Costo de una venta: el guardado ese día (unit_cost_dop); si no tiene, el del catálogo.
   Así las ganancias viejas no cambian cuando cambia el costo en el catálogo. */
const costOf = s => {
  if (s && s.unit_cost_dop != null && s.unit_cost_dop !== '') return Number(s.unit_cost_dop) || 0;
  const p = s ? productById(s.product_id) : null;
  return p ? Number(p.cost_dop) || 0 : 0;
};
/* Costo pendiente: la venta no guardó costo y el producto sigue sin costo en el catálogo.
   No se inventa ganancia: cuenta como 0 en los totales y se muestra «Pendiente». */
const costPending = s => !!s && (s.unit_cost_dop == null || s.unit_cost_dop === '') && costOf(s) <= 0;
const marginOf = s => (costPending(s) ? 0 : saleMargin(s, costOf(s)));
const sellerById = id => sellersCache.find(s => s.id === id);
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/* ================= Auth ================= */
async function handleLogin(e) {
  e.preventDefault();
  const errBox = $('login-error');
  errBox.classList.add('hidden');
  const username = $('login-user').value.trim().toLowerCase();
  const password = $('login-pass').value;
  if (!username || !password) {
    errBox.textContent = 'Escribe tu usuario y tu contraseña.';
    errBox.classList.remove('hidden');
    return;
  }
  const btn = $('login-btn');
  btn.disabled = true; btn.textContent = 'Entrando…';
  try {
    const { data, error } = await sb.auth.signInWithPassword({
      email: username + LOGIN_DOMAIN, password
    });
    if (error) throw error;
    const { data: prof, error: pErr } = await sb.from('sellers')
      .select('id,name,username,role').eq('auth_user_id', data.user.id).single();
    if (pErr || !prof) { await sb.auth.signOut(); throw new Error('profile-missing'); }
    profile = prof;
    await enterApp();
  } catch (err) {
    errBox.textContent = loginErrorText(err);
    errBox.classList.remove('hidden');
  } finally {
    btn.disabled = false; btn.textContent = 'Entrar';
  }
}

/* Mensaje del login según el motivo. Nunca dice si el usuario existe: credenciales
   malas (o correo sin confirmar) dan siempre el mismo texto. */
function loginErrorText(err) {
  const m = String((err && err.message) || '');
  const status = Number(err && err.status) || 0;
  const code = String((err && err.code) || '');
  if (m === 'profile-missing') return 'Tu cuenta no tiene un perfil asignado. Habla con Jhowsse.';
  if (status === 429 || /rate.?limit|too many/i.test(m + ' ' + code))
    return 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.';
  if (!navigator.onLine || /Failed to fetch|NetworkError|Load failed|network/i.test(m) ||
      (err && err.name === 'AuthRetryableFetchError') || status >= 500)
    return 'Sin conexión. Revisa tu internet e inténtalo de nuevo.';
  if (status === 400 || /invalid.*credentials|email not confirmed/i.test(m + ' ' + code))
    return 'Usuario o contraseña incorrectos.';
  return 'No se pudo entrar. Inténtalo de nuevo en un momento.';
}

async function restoreSession() {
  const { data } = await sb.auth.getSession();
  const user = data.session && data.session.user;
  if (!user) return false;
  const { data: prof, error } = await sb.from('sellers')
    .select('id,name,username,role').eq('auth_user_id', user.id).single();
  if (error || !prof) { await sb.auth.signOut(); return false; }
  profile = prof;
  return true;
}

async function logout() {
  await sb.auth.signOut();
  profile = null; productsCache = []; sellersCache = [];
  dashSales = []; dashAd = {}; editingId = null; sellerFilterId = '';
  $('login-pass').value = '';
  $('view-main').classList.add('hidden');
  $('view-login').classList.remove('hidden');
}

async function changePassword() {
  const p1 = $('new-pass').value, p2 = $('new-pass2').value;
  const errBox = $('pass-error');
  errBox.classList.add('hidden');
  if (!p1 || p1.length < 6) {
    errBox.textContent = 'La contraseña debe tener al menos 6 caracteres.';
    errBox.classList.remove('hidden'); return;
  }
  if (p1 !== p2) {
    errBox.textContent = 'Las contraseñas no coinciden.';
    errBox.classList.remove('hidden'); return;
  }
  const btn = $('pass-save');
  btn.disabled = true; btn.textContent = 'Guardando…';
  try {
    const { error } = await sb.auth.updateUser({ password: p1 });
    if (error) throw error;
    closeModal('modal-pass-back');
    $('new-pass').value = ''; $('new-pass2').value = '';
    toast('Contraseña actualizada.');
  } catch (err) {
    errBox.textContent = dbError(err, 'No se pudo cambiar la contraseña.');
    errBox.classList.remove('hidden');
  } finally {
    btn.disabled = false; btn.textContent = 'Guardar';
  }
}

/* ================= Navigation ================= */
function showView(v) {
  currentView = v;
  $('view-registrar').classList.toggle('hidden', v !== 'registrar');
  $('view-dashboard').classList.toggle('hidden', v !== 'dashboard');
  $('nav-registrar').classList.toggle('active', v === 'registrar');
  $('nav-dashboard').classList.toggle('active', v === 'dashboard');
  if (v === 'registrar') loadRecent();
  if (v === 'dashboard') loadDashboard();
}

async function enterApp() {
  $('topbar-user').textContent = profile.name + (isOwner() ? ' · Dueño' : ' · Vendedor');
  $('view-login').classList.add('hidden');
  $('view-main').classList.remove('hidden');
  // owner-only controls
  document.querySelectorAll('#btn-refresh-sources, #btn-refresh-all').forEach(b =>
    b.classList.toggle('hidden', !isOwner()));
  $('card-ad-days').classList.toggle('hidden', !isOwner());
  $('card-payouts').classList.toggle('hidden', !isOwner());
  $('card-sources').classList.toggle('hidden', !isOwner());
  $('seller-filter-wrap').classList.toggle('hidden', !isOwner());
  $('paid-filter-pills').classList.toggle('hidden', isOwner());
  try {
    const { data, error } = await sb.from('products')
      .select('id,name,reference,category,subcategory,cost_dop').order('name');
    if (error) throw error;
    productsCache = data || [];
    if (isOwner()) {
      const { data: ss, error: sErr } = await sb.from('sellers').select('id,name,username,role').order('name');
      if (sErr) throw sErr;
      sellersCache = ss || [];
      buildSellerFilter();
    }
    buildProductSelect();
  } catch (err) {
    toast(dbError(err, 'No se pudo cargar el catálogo.'), true);
  }
  resetSaleForm();
  showView('registrar');
}

/* ================= Sale form ================= */
function buildProductSelect() {
  document.querySelectorAll('.item-product').forEach(sel => {
    const cur = sel.value;
    sel.innerHTML = '<option value="">Selecciona un producto</option>' +
      productsCache.map(p => '<option value="' + p.id + '">' + esc(p.name) + '</option>').join('');
    if (cur) sel.value = cur;
  });
}

function itemBlocks() { return [...document.querySelectorAll('#sale-items .sale-item')]; }

function blockParts(block) {
  return {
    search: block.querySelector('.item-search'),
    results: block.querySelector('.ac-results'),
    sel: block.querySelector('.item-product'),
    qty: block.querySelector('.item-qty'),
    cost: block.querySelector('.item-cost'),
    price: block.querySelector('.item-price'),
  };
}

function bindItemBlock(block) {
  const { search, results, sel, qty, cost, price } = blockParts(block);
  search.addEventListener('input', () => {
    const q = norm(search.value.trim());
    if (q.length < 2) { results.classList.add('hidden'); return; }
    const matches = productsCache.filter(p =>
      norm(p.name).includes(q) || norm(p.reference).includes(q)).slice(0, 8);
    if (!matches.length) { results.classList.add('hidden'); return; }
    results.innerHTML = matches.map(p =>
      '<div class="ac-item" data-id="' + p.id + '"><div class="n">' + esc(p.name) +
      '</div><div class="m">' + esc(p.reference || '') + ' · ' + fmtMoney(p.cost_dop) + '</div></div>'
    ).join('');
    results.classList.remove('hidden');
    results.querySelectorAll('.ac-item').forEach(o =>
      o.onclick = () => { selectBlockProduct(block, o.dataset.id); results.classList.add('hidden'); search.value = ''; });
  });
  sel.addEventListener('change', () => selectBlockProduct(block, sel.value || null));
  [qty, cost, price].forEach(el => el.addEventListener('input', updateSummary));
  const rm = block.querySelector('.item-remove');
  if (rm) rm.onclick = () => { block.remove(); renumberItems(); updateSummary(); };
}

function selectBlockProduct(block, id) {
  const p = id ? productById(id) : null;
  const { sel, cost } = blockParts(block);
  sel.value = p ? String(p.id) : '';
  cost.value = p ? (p.cost_dop === 0 ? '' : Number(p.cost_dop)) : '';
  cost.placeholder = p ? (p.cost_dop === 0 ? (isOwner() ? 'Pendiente — escríbelo' : 'Pendiente') : '') : 'Pendiente';
  updateSummary();
}

function renumberItems() {
  const blocks = itemBlocks();
  // el costo solo lo puede cambiar el dueño; el vendedor lo ve pero no lo escribe
  blocks.forEach(b => {
    const c = b.querySelector('.item-cost');
    c.readOnly = !isOwner();
    c.title = isOwner() ? '' : 'El costo lo pone el dueño';
  });
  blocks.forEach((b, i) => {
    b.querySelector('.item-title').textContent = 'Producto ' + (i + 1);
    const rm = b.querySelector('.item-remove');
    if (rm) rm.classList.toggle('hidden', blocks.length <= 1 || !!editingId || editingBatch.length > 0);
  });
  $('sale-add-item').classList.toggle('hidden', !!editingId || editingBatch.length > 0);
}

function addItemBlock() {
  const block = document.createElement('div');
  block.className = 'sale-item';
  block.innerHTML =
    '<div class="item-head"><span class="item-title"></span>' +
    '<button type="button" class="item-remove">Quitar</button></div>' +
    '<label class="field"><span>Buscar producto</span><div class="ac-wrap">' +
    '<input type="text" class="item-search" placeholder="Modelo, referencia o marca" autocomplete="off">' +
    '<div class="ac-results hidden"></div></div></label>' +
    '<label class="field"><span>Producto</span><select class="item-product">' +
    '<option value="">Selecciona un producto</option></select></label>' +
    '<div class="row3">' +
    '<label class="field"><span>Cantidad</span><input type="number" class="item-qty" value="1" min="1" step="1" inputmode="numeric"></label>' +
    '<label class="field"><span>Costo (RD$)</span><input type="number" class="item-cost" placeholder="Pendiente" min="0" step="0.01" inputmode="decimal"></label>' +
    '<label class="field"><span>Precio de venta (RD$)</span><input type="number" class="item-price" placeholder="0.00" min="0" step="1" inputmode="decimal"></label>' +
    '</div>';
  $('sale-items').appendChild(block);
  buildProductSelect();
  bindItemBlock(block);
  renumberItems();
  blockParts(block).search.focus();
}

function bindSaleForm() {
  bindItemBlock(itemBlocks()[0]);
  // un solo vigilante para todo el formulario: cierra las sugerencias al tocar fuera
  document.addEventListener('click', e => {
    itemBlocks().forEach(b => {
      const { search, results } = blockParts(b);
      if (!results.contains(e.target) && e.target !== search) results.classList.add('hidden');
    });
  });
  $('sale-ship').addEventListener('input', updateSummary);
  const helpInput = $('sale-help');
  if (helpInput) helpInput.addEventListener('input', updateSummary);
  $('sale-add-item').onclick = addItemBlock;
  $('sale-save').onclick = saveSale;
  $('sale-cancel').onclick = resetSaleForm;
}

function readBlock(block) {
  const { sel, qty, cost, price } = blockParts(block);
  return {
    product: sel.value ? productById(sel.value) : null,
    qty: Math.max(1, parseInt(qty.value, 10) || 1),
    cost: Math.max(0, Number(cost.value) || 0),
    price: Math.max(0, Number(price.value) || 0),
  };
}

function readSaleCommon() {
  const helpEl = $('sale-help');
  return {
    ship: Math.max(0, Number($('sale-ship').value) || 0),
    help: helpEl ? Math.max(0, Number(helpEl.value) || 0) : 0,
    date: $('sale-date').value || todayISO(),
    desc: $('sale-desc').value.trim().slice(0, 300),
  };
}

function updateSummary() {
  let venta = 0, gross = 0, pendingItems = 0;
  itemBlocks().forEach(b => {
    const it = readBlock(b);
    if (it.product && it.cost <= 0) pendingItems++;
    venta += it.qty * it.price;
    gross += it.qty * it.price - it.qty * it.cost;
  });
  const ship = Math.max(0, Number($('sale-ship').value) || 0);
  const helpEl = $('sale-help');
  const help = helpEl ? Math.max(0, Number(helpEl.value) || 0) : 0;
  // editando una venta vieja: su fórmula original (resta el envío, ignora la ayuda)
  const editingOrig = editingId ? findSaleInCache(editingId)
    : (editingBatch.length ? findSaleInCache(editingBatch[0]) : null);
  const editingOld = editingOrig && Number(editingOrig.formula_version) !== 2;
  const margin = editingOld ? gross - ship : gross - help;
  const pct = venta > 0 ? (margin / venta * 100) : 0;
  $('ss-venta').textContent = fmtMoney(venta);
  if (isOwner()) {
    $('ss-mid-label').textContent = 'Ganancia antes de anuncios';
    $('ss-mid').textContent = fmtMoney(margin);
  } else {
    $('ss-mid-label').textContent = 'Tu parte (50%)';
    $('ss-mid').textContent = fmtMoney(margin / 2);
  }
  $('ss-margen').textContent = pct.toFixed(1) + '%';
  // producto sin costo: no se muestra una ganancia inventada
  const hint = $('sale-hint');
  if (pendingItems) {
    $('ss-mid').textContent = 'Pendiente';
    $('ss-margen').textContent = '—';
    hint.textContent = isOwner()
      ? 'Falta el costo de un producto. Escríbelo para calcular la ganancia.'
      : 'Este producto no tiene costo. El dueño lo completará y entonces se calculará tu parte.';
  }
  hint.classList.toggle('hidden', !pendingItems);
}

function resetSaleForm() {
  editingId = null;
  editingBatch = [];
  setSaleDate(todayISO());
  const blocks = itemBlocks();
  blocks.slice(1).forEach(b => b.remove());
  const first = blockParts(blocks[0]);
  first.qty.value = '1';
  first.search.value = '';
  first.sel.value = '';
  first.cost.value = ''; first.cost.placeholder = 'Pendiente';
  first.price.value = '';
  $('sale-ship').value = '0';
  const helpEl0 = $('sale-help');
  if (helpEl0) helpEl0.value = '0';
  const helpWrap0 = $('sale-help-wrap');
  if (helpWrap0) helpWrap0.classList.remove('hidden');
  $('sale-desc').value = '';
  $('sale-error').classList.add('hidden');
  $('sale-save').textContent = 'Registrar venta';
  $('sale-cancel').classList.add('hidden');
  renumberItems();
  updateSummary();
}

async function saveSale() {
  const errBox = $('sale-error');
  errBox.classList.add('hidden');
  const common = readSaleCommon();
  const btn = $('sale-save');

  // edición de un lote completo: se actualiza cada fila en su lugar, sin cambiar el vendedor
  if (editingBatch.length) {
    const items = itemBlocks().map(readBlock);
    if (items.length !== editingBatch.length) { errBox.textContent = 'No se pudo cargar el lote completo. Inténtalo de nuevo.'; errBox.classList.remove('hidden'); return; }
    for (let i = 0; i < items.length; i++) {
      if (!items[i].product) { errBox.textContent = 'Elige el producto ' + (i + 1) + '.'; errBox.classList.remove('hidden'); return; }
      if (items[i].price <= 0) { errBox.textContent = 'Escribe el precio de venta del producto ' + (i + 1) + '.'; errBox.classList.remove('hidden'); return; }
    }
    btn.disabled = true; btn.textContent = 'Guardando…';
    try {
      for (let i = 0; i < items.length; i++) {
        let orig = findSaleInCache(editingBatch[i]);
        if (!orig) {
          const { data: fresh, error: freshErr } = await sb.from('sales').select('*').eq('id', editingBatch[i]).single();
          if (freshErr || !fresh) throw new Error('missing');
          orig = fresh;
        }
        const row = {
          seller_id: orig.seller_id,
          product_id: items[i].product.id,
          quantity: items[i].qty,
          unit_sale_price_dop: items[i].price,
          shipping_cost_dop: i === 0 ? common.ship : 0,
          unit_cost_dop: items[i].cost > 0 ? items[i].cost : null,
          sale_date: common.date,
          description: common.desc,
        };
        if (Number(orig.formula_version) === 2) row.shipping_help_dop = i === 0 ? common.help : 0;
        if (orig.seller_id !== profile.id) {
          row.edited_by_seller_id = profile.id;
          row.edited_at = new Date().toISOString();
        }
        const { error } = await sb.from('sales').update(row).eq('id', editingBatch[i]);
        if (error) throw error;
      }
      toast('Venta actualizada.');
      resetSaleForm();
      loadRecent();
    } catch (err) {
      errBox.textContent = dbError(err, 'No se pudo guardar la venta.');
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = editingBatch.length ? 'Guardar cambios' : 'Registrar venta';
    }
    return;
  }

  if (editingId) {
    const it = readBlock(itemBlocks()[0]);
    if (!it.product) { errBox.textContent = 'Busca y elige un producto primero.'; errBox.classList.remove('hidden'); return; }
    if (it.price <= 0) { errBox.textContent = 'Escribe el precio de venta.'; errBox.classList.remove('hidden'); return; }
    let orig = findSaleInCache(editingId);
    if (!orig) {
      const { data: fresh, error: freshErr } = await sb.from('sales').select('*').eq('id', editingId).single();
      if (freshErr || !fresh) { errBox.textContent = 'No se pudo cargar la venta original. Inténtalo de nuevo.'; errBox.classList.remove('hidden'); return; }
      orig = fresh;
    }
    btn.disabled = true; btn.textContent = 'Guardando…';
    const row = {
      seller_id: orig.seller_id,
      product_id: it.product.id,
      quantity: it.qty,
      unit_sale_price_dop: it.price,
      shipping_cost_dop: common.ship,
      unit_cost_dop: it.cost > 0 ? it.cost : null,
      sale_date: common.date,
      description: common.desc,
    };
    // solo las ventas v2 guardan ayuda; las viejas no se tocan en ese campo
    if (Number(orig.formula_version) === 2) row.shipping_help_dop = common.help;
    if (orig.seller_id !== profile.id) {
      row.edited_by_seller_id = profile.id;
      row.edited_at = new Date().toISOString();
    }
    try {
      const { error } = await sb.from('sales').update(row).eq('id', editingId);
      if (error) throw error;
      toast('Venta actualizada.');
      resetSaleForm();
      loadRecent();
    } catch (err) {
      errBox.textContent = dbError(err, 'No se pudo guardar la venta.');
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = editingId ? 'Guardar cambios' : 'Registrar venta';
    }
    return;
  }

  const items = itemBlocks().map(readBlock);
  for (let i = 0; i < items.length; i++) {
    if (!items[i].product) { errBox.textContent = 'Elige el producto ' + (i + 1) + '.'; errBox.classList.remove('hidden'); return; }
    if (items[i].price <= 0) { errBox.textContent = 'Escribe el precio de venta del producto ' + (i + 1) + '.'; errBox.classList.remove('hidden'); return; }
  }
  btn.disabled = true; btn.textContent = 'Guardando…';
  const batch = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0;
        return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
      });
  const rows = items.map((it, i) => ({
    seller_id: profile.id,
    product_id: it.product.id,
    quantity: it.qty,
    unit_sale_price_dop: it.price,
    shipping_cost_dop: i === 0 ? common.ship : 0,
    shipping_help_dop: i === 0 ? common.help : 0,
    unit_cost_dop: it.cost > 0 ? it.cost : null,
    formula_version: 2,
    sale_date: common.date,
    description: common.desc,
    batch_id: batch,
  }));
  try {
    const { error } = await sb.from('sales').insert(rows);
    if (error) throw error;
    toast(items.length > 1 ? 'Venta registrada (' + items.length + ' productos).' : 'Venta registrada.');
    resetSaleForm();
    loadRecent();
  } catch (err) {
    errBox.textContent = dbError(err, 'No se pudo guardar la venta.');
    errBox.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Registrar venta';
  }
}

function editSale(id) {
  const s = allSalesCache.find(x => x.id === id) || dashSales.find(x => x.id === id);
  if (!s) return;
  resetSaleForm();
  editingId = id;
  showView('registrar');
  setSaleDate(s.sale_date);
  const first = blockParts(itemBlocks()[0]);
  const p = productById(s.product_id);
  first.sel.value = p ? String(p.id) : '';
  const cost = costOf(s);
  first.qty.value = s.quantity;
  first.cost.value = cost === 0 ? '' : cost;
  first.price.value = s.unit_sale_price_dop;
  $('sale-ship').value = s.shipping_cost_dop;
  const isV2 = Number(s.formula_version) === 2;
  const helpWrap = $('sale-help-wrap');
  if (helpWrap) helpWrap.classList.toggle('hidden', !isV2);
  const helpEl = $('sale-help');
  if (helpEl) helpEl.value = isV2 ? (Number(s.shipping_help_dop) || 0) : '0';
  $('sale-desc').value = s.description || '';
  $('sale-save').textContent = 'Guardar cambios';
  $('sale-cancel').classList.remove('hidden');
  renumberItems();
  updateSummary();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function confirmDelete() {
  if (!deleteIds.length) return;
  try {
    const { error } = await sb.from('sales').delete().in('id', deleteIds);
    if (error) throw error;
    toast('Venta eliminada.');
    closeModal('modal-del-back');
    deleteIds = [];
    loadRecent();
    if (currentView === 'dashboard') loadDashboard();
  } catch (err) {
    toast(dbError(err, 'No se pudo eliminar.'), true);
  }
}

/* ================= Sale cards ================= */
let allSalesCache = [];   // recent sales (registrar view)

function batchCountsOf(rows) {
  const m = {};
  (rows || []).forEach(x => { if (x.batch_id) m[x.batch_id] = (m[x.batch_id] || 0) + 1; });
  return m;
}

function saleCardHTML(s, opts) {
  const p = productById(s.product_id);
  const bp = badgeParts(s.sale_date);
  const venta = (Number(s.quantity) || 0) * (Number(s.unit_sale_price_dop) || 0);
  const pend = costPending(s);
  const margin = marginOf(s);
  const money = v => (pend ? 'Pendiente' : fmtMoney(v));
  const seller = sellerById(s.seller_id);
  const editedBadge = (() => {
    if (!s.edited_by_seller_id || s.edited_by_seller_id === s.seller_id) return '';
    const ed = sellerById(s.edited_by_seller_id);
    const short = ed ? (ed.name === 'Jhowsse' ? 'Jh' : ed.name.split(' ')[0]) : '';
    return short ? '<span class="edited-badge">editado por ' + esc(short) + '</span>' : '';
  })();
  const qtyTxt = s.quantity + ' × ' + fmtMoney(s.unit_sale_price_dop);

  let nums;
  if (isOwner()) {
    const isOwn = s.seller_id === profile.id;
    if (isOwn) {
      const adP = opts.adPortion || 0;
      const net = margin - adP;
      nums =
        '<div><div class="sn-label">Venta</div><div class="sn-value">' + fmtMoney(venta) + '</div>' +
        '<div class="sn-label" style="margin-top:8px">Publicidad asignada</div><div class="sn-value">−' + fmtMoney(adP) + '</div></div>' +
        '<div style="text-align:right"><div class="sn-label">Ganancia</div><div class="sn-value">' + money(margin) + '</div>' +
        '<div class="sn-label" style="margin-top:8px">Ganancia neta</div><div class="sn-value green">' + money(net) + '</div></div>';
    } else {
      // seller's sale: ad spend never applies — owner's half, no ad rows
      nums =
        '<div><div class="sn-label">Venta</div><div class="sn-value">' + fmtMoney(venta) + '</div></div>' +
        '<div style="text-align:right"><div class="sn-label">Ganancia neta</div><div class="sn-value green">' + money(margin / 2) + '</div></div>';
    }
  } else {
    nums =
      '<div><div class="sn-label">Venta</div><div class="sn-value">' + fmtMoney(venta) + '</div></div>' +
      '<div style="text-align:right"><div class="sn-label">Tu parte (50%)</div><div class="sn-value green">' + money(margin / 2) + '</div></div>';
  }

  return '<div class="sale-card' + ((!isOwner() && s.paid) ? ' paid-card' : '') + '" data-detail="' + s.id + '">' +
    '<div class="sale-top">' +
      '<div class="date-badge" title="' + fmtDMY(s.sale_date) + '"><div class="d">' + bp.d + '</div><div class="m">' + bp.m + '</div></div>' +
      '<div class="sale-info">' +
        '<div class="sale-name">' + esc(p ? p.name : 'Producto') + '</div>' +
        '<div class="sale-sub">' + esc(qtyTxt) + '</div>' +
        (s.description ? '<div class="sale-desc">' + esc(s.description) + '</div>' : '') +
        (isOwner() && seller ? '<span class="seller-badge">' + esc(seller.name) + '</span>' : '') +
        editedBadge +
        (pend ? '<span class="pending-badge">Costo pendiente</span>' : '') +
        ((opts.batchCount || 1) > 1 ? '<span class="batch-badge">Venta múltiple · ' + opts.batchCount + ' productos</span>' : '') +
        ((!isOwner() && s.paid) ? '<span class="paid-badge">Pagado ✓</span>' : '') +
        '<div class="sale-links">' +
          (lockedForMe([s]) ? '' :
            '<button class="link-dim" data-edit="' + s.id + '">Editar</button>' +
            '<button class="link-dim" data-del="' + s.id + '">Eliminar</button>') +
          '<button class="link-dim" data-factura="' + s.id + '">Factura</button>' +
          ((isOwner() && s.seller_id !== profile.id)
            ? '<button class="paid-btn ' + (s.paid ? 'paid-on' : 'paid-off') + '" data-paid="' + s.id + '" data-paid-state="' + (s.paid ? '1' : '0') + '">' + (s.paid ? 'Pagado ✓' : 'Marcar pagado') + '</button>'
            : '') +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="sale-nums">' + nums + '</div>' +
  '</div>';
}

/* Un lote se muestra como UNA tarjeta: los totales son la suma de sus filas,
   los mismos números que hoy mostraban las tarjetas separadas. */
function groupSaleItems(items) {
  const groups = [], byKey = {};
  (items || []).forEach(it => {
    const key = it.s.batch_id || ('single:' + it.s.id);
    if (!byKey[key]) { byKey[key] = []; groups.push(byKey[key]); }
    byKey[key].push(it);
  });
  return groups;
}

function batchCardHTML(group) {
  const first = group[0].s;
  const bp = badgeParts(first.sale_date);
  let venta = 0, margin = 0, ad = 0;
  group.forEach(({ s, adP }) => {
    const p = productById(s.product_id);
    venta += (Number(s.quantity) || 0) * (Number(s.unit_sale_price_dop) || 0);
    margin += marginOf(s);
    ad += adP || 0;
  });
  const seller = sellerById(first.seller_id);
  const editedOne = group.find(({ s }) => s.edited_by_seller_id && s.edited_by_seller_id !== s.seller_id);
  const editedBadge = (() => {
    if (!editedOne) return '';
    const ed = sellerById(editedOne.s.edited_by_seller_id);
    const short = ed ? (ed.name === 'Jhowsse' ? 'Jh' : ed.name.split(' ')[0]) : '';
    return short ? '<span class="edited-badge">editado por ' + esc(short) + '</span>' : '';
  })();
  const paidAll = group.every(({ s }) => s.paid);
  const pend = group.some(({ s }) => costPending(s));
  const money = v => (pend ? 'Pendiente' : fmtMoney(v));

  let nums;
  if (isOwner()) {
    if (first.seller_id === profile.id) {
      const net = margin - ad;
      nums =
        '<div><div class="sn-label">Venta</div><div class="sn-value">' + fmtMoney(venta) + '</div>' +
        '<div class="sn-label" style="margin-top:8px">Publicidad asignada</div><div class="sn-value">−' + fmtMoney(ad) + '</div></div>' +
        '<div style="text-align:right"><div class="sn-label">Ganancia</div><div class="sn-value">' + money(margin) + '</div>' +
        '<div class="sn-label" style="margin-top:8px">Ganancia neta</div><div class="sn-value green">' + money(net) + '</div></div>';
    } else {
      nums =
        '<div><div class="sn-label">Venta</div><div class="sn-value">' + fmtMoney(venta) + '</div></div>' +
        '<div style="text-align:right"><div class="sn-label">Ganancia neta</div><div class="sn-value green">' + money(margin / 2) + '</div></div>';
    }
  } else {
    nums =
      '<div><div class="sn-label">Venta</div><div class="sn-value">' + fmtMoney(venta) + '</div></div>' +
      '<div style="text-align:right"><div class="sn-label">Tu parte (50%)</div><div class="sn-value green">' + money(margin / 2) + '</div></div>';
  }

  return '<div class="sale-card' + ((!isOwner() && paidAll) ? ' paid-card' : '') + '" data-detail="' + first.id + '">' +
    '<div class="sale-top">' +
      '<div class="date-badge" title="' + fmtDMY(first.sale_date) + '"><div class="d">' + bp.d + '</div><div class="m">' + bp.m + '</div></div>' +
      '<div class="sale-info">' +
        '<div class="sale-name">Venta múltiple · ' + group.length + ' productos</div>' +
        '<div class="sale-sub">Toca la tarjeta para ver los productos</div>' +
        (first.description ? '<div class="sale-desc">' + esc(first.description) + '</div>' : '') +
        (isOwner() && seller ? '<span class="seller-badge">' + esc(seller.name) + '</span>' : '') +
        editedBadge +
        (pend ? '<span class="pending-badge">Costo pendiente</span>' : '') +
        ((!isOwner() && paidAll) ? '<span class="paid-badge">Pagado ✓</span>' : '') +
        '<div class="sale-links">' +
          (lockedForMe(group.map(g => g.s)) ? '' :
            '<button class="link-dim" data-edit="' + first.id + '">Editar</button>' +
            '<button class="link-dim" data-del="' + first.id + '">Eliminar</button>') +
          '<button class="link-dim" data-factura="' + first.id + '">Factura</button>' +
          ((isOwner() && first.seller_id !== profile.id)
            ? '<button class="paid-btn ' + (paidAll ? 'paid-on' : 'paid-off') + '" data-paid="' + first.id + '" data-paid-state="' + (paidAll ? '1' : '0') + '">' + (paidAll ? 'Pagado ✓' : 'Marcar pagado') + '</button>'
            : '') +
        '</div>' +
      '</div>' +
    '</div>' +
    '<div class="sale-nums">' + nums + '</div>' +
  '</div>';
}

function renderSaleCards(box, items) {
  const groups = groupSaleItems(items);
  box.innerHTML = groups.map(g =>
    g.length > 1 ? batchCardHTML(g) : saleCardHTML(g[0].s, { adPortion: g[0].adP, batchCount: 1 })
  ).join('');
  bindSaleCardButtons(box);
}

/* Clic en la tarjeta = solo vista: lista lo vendido, sin campos editables.
   Sin costo, margen, publicidad ni 50/50: solo productos y totales. */
function ensureDetailModal() {
  let back = $('modal-detail-back');
  if (back) return back;
  back = document.createElement('div');
  back.id = 'modal-detail-back';
  back.className = 'modal-back hidden';
  back.innerHTML =
    '<div class="modal"><h2 id="detail-title">Detalle de la venta</h2>' +
    '<div class="card-sub" id="detail-sub" style="margin-bottom:10px"></div>' +
    '<div id="detail-rows"></div>' +
    '<div id="detail-foot" style="margin-top:10px"></div>' +
    '<div class="btn-row"><button class="btn btn-secondary" id="detail-close">Cerrar</button></div></div>';
  document.body.appendChild(back);
  back.addEventListener('click', e => { if (e.target === back) closeModal('modal-detail-back'); });
  $('detail-close').onclick = () => closeModal('modal-detail-back');
  return back;
}

function openSaleDetail(id) {
  const s = findSaleInCache(id);
  if (!s) return;
  const rows = invoiceRowsFor(s);
  ensureDetailModal();
  const seller = sellerById(s.seller_id);
  $('detail-title').textContent = rows.length > 1
    ? 'Venta múltiple · ' + rows.length + ' productos' : 'Detalle de la venta';
  $('detail-sub').textContent = fmtDMY(s.sale_date)
    + (isOwner() && seller ? ' · ' + seller.name : '')
    + ' · ' + (rows.every(r => r.paid) ? 'Pagado ✓' : 'Sin pagar');
  let subtotal = 0;
  $('detail-rows').innerHTML = rows.map(r => {
    const p = productById(r.product_id);
    const sub = (Number(r.quantity) || 0) * (Number(r.unit_sale_price_dop) || 0);
    subtotal += sub;
    return '<div class="ad-row"><div><div class="ad-date">' + esc(p ? p.name : 'Producto') + '</div>' +
      '<div class="ad-src">' + r.quantity + ' × ' + fmtMoney(r.unit_sale_price_dop) + '</div></div>' +
      '<div class="ad-amt">' + fmtMoney(sub) + '</div></div>';
  }).join('');
  const ship = Number(rows[0].shipping_cost_dop) || 0;
  $('detail-foot').innerHTML =
    '<div class="ad-row"><div><div class="ad-date">Envío</div></div><div class="ad-amt">' + fmtMoney(ship) + '</div></div>' +
    '<div class="ad-row"><div><div class="ad-date">Total</div></div><div class="ad-amt">' + fmtMoney(subtotal + ship) + '</div></div>';
  openModal('modal-detail-back');
}

function editSaleOrBatch(id) {
  const s = findSaleInCache(id);
  if (s && lockedForMe(invoiceRowsFor(s))) { toast(LOCKED_MSG, true); return; }
  if (s && s.batch_id) {
    const rows = invoiceRowsFor(s);
    if (rows.length > 1) return editBatch(rows);
  }
  editSale(id);
}

/* Editar un lote carga TODAS sus filas en el formulario (bloques fijos, igual
   que al editar una venta simple) y al guardar actualiza cada fila en su lugar. */
function editBatch(rows) {
  resetSaleForm();
  editingBatch = rows.map(r => Number(r.id));
  showView('registrar');
  setSaleDate(rows[0].sale_date);
  rows.forEach((r, i) => {
    while (itemBlocks().length <= i) addItemBlock();
    const b = blockParts(itemBlocks()[i]);
    const p = productById(r.product_id);
    b.sel.value = p ? String(p.id) : '';
    const cost = costOf(r);
    b.qty.value = r.quantity;
    b.cost.value = cost === 0 ? '' : cost;
    b.price.value = r.unit_sale_price_dop;
  });
  $('sale-ship').value = rows[0].shipping_cost_dop;
  const isV2 = Number(rows[0].formula_version) === 2;
  const helpWrap = $('sale-help-wrap');
  if (helpWrap) helpWrap.classList.toggle('hidden', !isV2);
  const helpEl = $('sale-help');
  if (helpEl) helpEl.value = isV2 ? (Number(rows[0].shipping_help_dop) || 0) : '0';
  $('sale-desc').value = rows[0].description || '';
  $('sale-save').textContent = 'Guardar cambios';
  $('sale-cancel').classList.remove('hidden');
  renumberItems();
  updateSummary();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* Eliminar desde una tarjeta múltiple borra el lote completo, con la misma
   confirmación de siempre. */
function askDelete(id) {
  const s = findSaleInCache(id);
  const rows = (s && s.batch_id) ? invoiceRowsFor(s) : (s ? [s] : []);
  if (lockedForMe(rows)) { toast(LOCKED_MSG, true); return; }
  deleteIds = rows.length ? rows.map(r => Number(r.id)) : [id];
  const p = document.querySelector('#modal-del-back p');
  if (p) p.textContent = rows.length > 1
    ? '¿Eliminar esta venta con ' + rows.length + ' productos? Esta acción no se puede deshacer.'
    : '¿Eliminar esta venta? Esta acción no se puede deshacer.';
  openModal('modal-del-back');
}

function findSaleInCache(id) {
  return allSalesCache.find(x => Number(x.id) === id) || dashSales.find(x => Number(x.id) === id);
}

function paintPaidButton(btn, paid) {
  btn.className = 'paid-btn ' + (paid ? 'paid-on' : 'paid-off');
  btn.textContent = paid ? 'Pagado ✓' : 'Marcar pagado';
  btn.dataset.paidState = paid ? '1' : '0';
}

async function togglePaid(btn, saleId, currentlyPaid) {
  const newPaid = !currentlyPaid;
  const cached = findSaleInCache(saleId);
  // a multi-product registration is paid (or un-paid) as a whole
  let ids = [saleId];
  if (cached && cached.batch_id) {
    const same = [...allSalesCache, ...dashSales].filter(x => x.batch_id === cached.batch_id);
    ids = [...new Set(same.map(x => Number(x.id)))];
    if (!ids.includes(saleId)) ids.push(saleId);
  }
  const paintAll = val => document.querySelectorAll('[data-paid]').forEach(b => {
    if (ids.includes(Number(b.dataset.paid))) paintPaidButton(b, val);
  });
  const setCaches = val => [...allSalesCache, ...dashSales].forEach(x => {
    if (ids.includes(Number(x.id))) x.paid = val;
  });
  paintAll(newPaid);                       // instant UI
  setCaches(newPaid);
  btn.disabled = true;
  try {
    const { error } = await sb.from('sales').update({ paid: newPaid }).in('id', ids);
    if (error) throw error;
    toast(newPaid ? 'Venta marcada como pagada.' : 'Venta marcada como pendiente de pago.');
  } catch (err) {
    setCaches(currentlyPaid);
    paintAll(currentlyPaid);
    toast(dbError(err, 'No se pudo actualizar el estado de pago.'), true);
  } finally {
    btn.disabled = false;
  }
}

function bindSaleCardButtons(container) {
  container.querySelectorAll('[data-edit]').forEach(b =>
    b.onclick = () => editSaleOrBatch(Number(b.dataset.edit)));
  container.querySelectorAll('[data-del]').forEach(b =>
    b.onclick = () => askDelete(Number(b.dataset.del)));
  container.querySelectorAll('[data-factura]').forEach(b =>
    b.onclick = () => openInvoiceNameModal(Number(b.dataset.factura)));
  container.querySelectorAll('[data-paid]').forEach(b =>
    b.onclick = () => togglePaid(b, Number(b.dataset.paid), b.dataset.paidState === '1'));
  // clic en la tarjeta abre solo la vista; los botones hacen solo lo suyo
  container.querySelectorAll('.sale-card').forEach(c =>
    c.onclick = e => { if (e.target.closest('button')) return; openSaleDetail(Number(c.dataset.detail)); });
}

async function loadRecent() {
  const box = $('recent-sales');
  box.innerHTML = '<div class="empty">Cargando…</div>';
  try {
    let q = sb.from('sales').select('*').order('sale_date', { ascending: false })
      .order('created_at', { ascending: false }).limit(10);
    if (!isOwner()) q = q.eq('seller_id', profile.id);
    const { data, error } = await q;
    if (error) throw error;
    allSalesCache = data || [];
    // ad portions for owner
    let adMap = {};
    if (isOwner() && allSalesCache.length) {
      const dates = [...new Set(allSalesCache.map(s => s.sale_date))];
      const { data: ads } = await sb.from('ad_spend').select('spend_date,amount_dop')
        .in('spend_date', dates);
      const allDay = await fetchAll(() => sb.from('sales').select('id,sale_date,seller_id').in('sale_date', dates).order('id'));
      (ads || []).forEach(a => adMap[a.spend_date] = Number(a.amount_dop));
      var dayCounts = {};
      // ad spend is split only among the OWNER's sales of the day
      (allDay || []).forEach(s => { if (s.seller_id === profile.id) dayCounts[s.sale_date] = (dayCounts[s.sale_date] || 0) + 1; });
    }
    if (!allSalesCache.length) { box.innerHTML = '<div class="empty">Sin ventas todavía.</div>'; return; }
    const items = allSalesCache.map(s => {
      let adP = 0;
      if (isOwner()) {
        const amt = Number(adMap[s.sale_date]) || 0;
        const n = dayCounts[s.sale_date] || 1;
        adP = amt / n;
      }
      return { s, adP };
    });
    renderSaleCards(box, items);
  } catch (err) {
    box.innerHTML = '<div class="empty">No se pudieron cargar las ventas.</div>';
  }
}

/* ================= Dashboard ================= */
function buildSellerFilter() {
  const sel = $('seller-filter');
  sel.innerHTML = '<option value="">Todos</option>' +
    sellersCache.map(s => '<option value="' + s.id + '">' + esc(s.name) + '</option>').join('');
  sel.value = sellerFilterId;
}

function syncFilterUI() {
  const isRange = periodMode === 'range';
  $('ref-field').classList.toggle('hidden', isRange);
  $('range-fields').classList.toggle('hidden', !isRange);
  $('ref-date-btn-label').textContent = fmtDMY(refDateISO);
  if (isRange) $('range-btn-label').textContent = fmtDMY(rangeFromISO) + ' – ' + fmtDMY(rangeToISO);
}

/* ============ Range picker (v7) ============ */
const MESES_LONG = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio',
  'Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
let pkViewY = 0, pkViewM = 0;
let pkFrom = null, pkTo = null, pkLastPreset = null;
let pkMode = 'range';            // 'range' | 'single'
let pkSingleTarget = null;       // 'sale' | 'ref' | 'ad'
let pkSingleVal = null;

function pkOpen() {
  pkMode = 'range';
  pkFrom = rangeFromISO; pkTo = rangeToISO; pkLastPreset = null;
  const [y, m] = pkTo.split('-').map(Number);
  pkViewY = y; pkViewM = m - 1;
  pkRender();
  $('picker-back').classList.remove('hidden');
}
function pkOpenSingle(target) {
  pkMode = 'single'; pkSingleTarget = target; pkLastPreset = null;
  const hid = target === 'sale' ? 'sale-date' : target === 'ref' ? 'ref-date' : 'ad-date';
  pkSingleVal = $(hid).value || todayISO();
  const [y, m] = pkSingleVal.split('-').map(Number);
  pkViewY = y; pkViewM = m - 1;
  pkRender();
  $('picker-back').classList.remove('hidden');
}
function pkClose() { $('picker-back').classList.add('hidden'); }
function pkShiftView(d) {
  const dt = new Date(pkViewY, pkViewM + d, 1);
  pkViewY = dt.getFullYear(); pkViewM = dt.getMonth();
  pkRender();
}
function pkRender() {
  $('pk-title').textContent = MESES_LONG[pkViewM] + ' ' + pkViewY;
  const single = pkMode === 'single';
  // presets: single mode shows only Hoy/Ayer
  document.querySelectorAll('#pk-presets button').forEach(x => {
    const show = single ? (x.dataset.pr === 'today' || x.dataset.pr === 'yesterday') : true;
    x.style.display = show ? '' : 'none';
    x.classList.toggle('active', x.dataset.pr === pkLastPreset);
  });
  // footer labels
  $('pk-from-label').textContent = single ? 'Fecha' : 'Fecha de inicio';
  $('pk-to-wrap').classList.toggle('hidden', single);
  const grid = $('pk-grid');
  grid.innerHTML = '';
  const first = new Date(pkViewY, pkViewM, 1);
  const offset = (first.getDay() + 6) % 7; // Monday-first
  for (let i = 0; i < 42; i++) {
    const d = new Date(pkViewY, pkViewM, 1 - offset + i);
    const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
                String(d.getDate()).padStart(2, '0');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pk-day';
    b.textContent = d.getDate();
    if (d.getMonth() !== pkViewM) b.classList.add('dim');
    if (single) {
      if (iso === pkSingleVal) b.classList.add('single');
    } else if (pkFrom && pkTo) {
      if (iso === pkFrom && iso === pkTo) b.classList.add('single');
      else {
        if (iso === pkFrom) b.classList.add('range-start');
        if (iso === pkTo) b.classList.add('range-end');
        if (iso > pkFrom && iso < pkTo) b.classList.add('in-range');
      }
    } else if (pkFrom && iso === pkFrom) b.classList.add('single');
    b.addEventListener('click', () => single ? pkPickSingle(iso) : pkPick(iso));
    grid.appendChild(b);
  }
  $('pk-from').textContent = fmtDMY(single ? pkSingleVal : pkFrom);
  $('pk-to').textContent = fmtDMY(pkTo);
}
function pkPick(iso) {
  pkLastPreset = null;
  if (!pkFrom || (pkFrom && pkTo)) { pkFrom = iso; pkTo = null; }
  else if (iso >= pkFrom) { pkTo = iso; }
  else { pkFrom = iso; }
  pkRender();
}
function pkPickSingle(iso) {
  pkLastPreset = null;
  pkSingleVal = iso;
  pkRender();
}
function pkSetSingle(iso) {
  pkSingleVal = iso;
  const [y, m] = iso.split('-').map(Number);
  pkViewY = y; pkViewM = m - 1;
  pkRender();
}
function pkSetRange(from, to) {
  pkFrom = from; pkTo = to;
  const [y, m] = to.split('-').map(Number);
  pkViewY = y; pkViewM = m - 1;
  pkRender();
}
function pkPresetDates(which) {
  const t = todayISO();
  const dow = (new Date(t + 'T12:00:00Z').getUTCDay() + 6) % 7; // Monday-first
  const monday = addDays(t, -dow);
  const thisMonthStart = t.slice(0, 7) + '-01';
  switch (which) {
    case 'today': return [t, t];
    case 'yesterday': { const y = addDays(t, -1); return [y, y]; }
    case 'thisWeek': return [monday, addDays(monday, 6)];
    case 'lastWeek': { const s = addDays(monday, -7); return [s, addDays(s, 6)]; }
    case 'thisMonth': return [thisMonthStart, t];
    case 'lastMonth': {
      const prevStart = shiftMonth(t.slice(0, 7), -1) + '-01';
      return [prevStart, addDays(thisMonthStart, -1)];
    }
    case 'last7': return [addDays(t, -6), t];
    case 'last30': return [addDays(t, -29), t];
    default: return [t, t];
  }
}
function pkApply() {
  if (pkMode === 'single') {
    if (!pkSingleVal) { toast('Selecciona una fecha.', true); return; }
    const v = pkSingleVal;
    pkClose();
    if (pkSingleTarget === 'sale') setSaleDate(v);
    else if (pkSingleTarget === 'ref') {
      $('ref-date').value = v; refDateISO = v;
      syncFilterUI(); loadDashboard();
    } else {
      $('ad-date').value = v; $('ad-date-label').textContent = fmtDMY(v);
    }
    return;
  }
  if (!pkFrom) { toast('Selecciona la fecha de inicio.', true); return; }
  rangeFromISO = pkFrom;
  rangeToISO = pkTo || pkFrom;
  pkClose();
  syncFilterUI();
  loadDashboard();
}

/* single-date field helpers */
function setSaleDate(iso) {
  $('sale-date').value = iso;
  $('sale-date-label').textContent = fmtDMY(iso);
  $('reg-date-label').textContent = fmtLong(iso);
}

/* Supabase entrega como máximo 1,000 filas por consulta: se piden en tandas hasta traerlas todas. */
const PAGE_SIZE = 1000;
async function fetchAll(makeQuery) {
  let all = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await makeQuery().range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    all = all.concat(data || []);
    if (!data || data.length < PAGE_SIZE) return all;
  }
}

function dashQuery() {
  const { from, to } = periodRange();
  let q = sb.from('sales').select('*')
    .gte('sale_date', from).order('sale_date', { ascending: false })
    .order('created_at', { ascending: false }).order('id', { ascending: false });
  if (periodMode !== 'year') q = q.lt('sale_date', to);
  else q = q.lte('sale_date', to);
  if (!isOwner()) q = q.eq('seller_id', profile.id);
  else if (sellerFilterId) q = q.eq('seller_id', sellerFilterId);
  return q;
}

async function loadDashboard() {
  const { from, to } = periodRange();
  $('period-tag').textContent = periodTagText();
  $('analysis-tag').textContent = $('period-tag').textContent;
  $('chart-eyebrow').textContent = chartGroup === 'year' ? 'Por año' :
    chartGroup === 'month' ? 'Por mes' : 'Por día';
  $('analysis-eyebrow').textContent = 'Respeta el filtro de ' +
    (periodMode === 'day' ? 'día' : periodMode === 'year' ? 'año' :
     periodMode === 'range' ? 'rango' : 'mes');
  try {
    dashSales = await fetchAll(dashQuery);
    dashAd = {};
    if (isOwner()) {
      const ads = await fetchAll(() => {
        let aq = sb.from('ad_spend').select('spend_date,amount_dop').gte('spend_date', from).order('spend_date');
        return periodMode === 'year' ? aq.lte('spend_date', to) : aq.lt('spend_date', to);
      });
      (ads || []).forEach(a => dashAd[a.spend_date] = Number(a.amount_dop));
    }
    renderStats();
    renderChart();
    renderTopProducts();
    renderAnalysis();
    if (isOwner()) { renderAdDays(); renderPayouts(); }
    // Período anterior para la comparación (solo lectura; si falla, el resto del panel sigue)
    try { await loadPrevPeriod(); } catch (e) { console.error(e); dashPrevSales = null; }
    renderInsights();
    renderHistory();
    syncPaidPills();
  } catch (err) {
    toast(dbError(err, 'No se pudo cargar el panel.'), true);
  }
}

function adPortionMap(sales = dashSales, ad = dashAd) {
  const counts = {};
  // ad spend is divided only among the OWNER's sales of each day
  sales.forEach(s => { if (s.seller_id === profile.id) counts[s.sale_date] = (counts[s.sale_date] || 0) + 1; });
  const map = {};
  Object.keys(ad).forEach(d => {
    const n = counts[d] || 0;
    map[d] = n > 0 ? ad[d] / n : 0;
  });
  return map;
}

function renderStats() {
  const row = $('stats-row');
  const n = dashSales.length;
  const ventas = dashSales.reduce((a, s) => a + (Number(s.quantity) || 0) * (Number(s.unit_sale_price_dop) || 0), 0);
  const units = dashSales.reduce((a, s) => a + (Number(s.quantity) || 0), 0);
  if (isOwner()) {
    const costo = dashSales.reduce((a, s) => {
      const p = productById(s.product_id);
      return a + (Number(s.quantity) || 0) * costOf(s);
    }, 0);
    const envios = dashSales.reduce((a, s) => a + (Number(s.shipping_cost_dop) || 0), 0);
    const adMap = adPortionMap();
    const adTotal = Object.keys(dashAd).reduce((a, d) => a + dashAd[d], 0);
    const adAssigned = dashSales.reduce((a, s) => a + (s.seller_id === profile.id ? (adMap[s.sale_date] || 0) : 0), 0);
    const adUnassigned = adTotal - adAssigned;
    let net = 0;
    dashSales.forEach(s => {
      const p = productById(s.product_id);
      const m = marginOf(s);
      // ad spend is deducted ONLY from the owner's own sales
      net += s.seller_id === profile.id ? m - (adMap[s.sale_date] || 0) : m / 2;
    });
    const marginPct = ventas > 0 ? (net / ventas * 100) : 0;
    const nPend = dashSales.filter(costPending).length;
    row.innerHTML =
      statHTML('Ventas', fmtMoney(ventas), n + ' ventas · ' + units + ' unidades') +
      statHTML('Costo productos', fmtMoney(costo), '') +
      statHTML('Envíos', fmtMoney(envios), '') +
      statHTML('Publicidad', fmtMoney(adTotal), fmtMoney(adUnassigned) + ' en días sin ventas') +
      statHTML('Ganancia neta', (net < 0 ? '−' : '') + fmtMoney(Math.abs(net)),
        'Margen ' + marginPct.toFixed(1) + '%' + (nPend ? ' · ' + nPend + ' con costo pendiente' : ''), net < 0 ? 'red' : '');
  } else {
    let share = 0, sharePaid = 0, shareUnpaid = 0;
    dashSales.forEach(s => {
      const p = productById(s.product_id);
      const half = marginOf(s) / 2;
      share += half;
      if (s.paid) sharePaid += half; else shareUnpaid += half;
    });
    row.innerHTML =
      statHTML('Ventas', fmtMoney(ventas), n + ' ventas · ' + units + ' unidades') +
      statHTML('Mi parte (50%)', fmtMoney(share), (() => {
        const k = dashSales.filter(costPending).length;
        return k ? k + (k === 1 ? ' venta' : ' ventas') + ' con costo pendiente' : '';
      })(), 'green') +
      statHTML('Pagado', fmtMoney(sharePaid), '', 'green') +
      statHTML('Sin pagar', fmtMoney(shareUnpaid), '') +
      statHTML('N.º ventas', String(n), '');
  }
}
function statHTML(label, value, sub, cls) {
  return '<div class="stat"><div class="s-label">' + label + '</div>' +
    '<div class="s-value' + (cls ? ' ' + cls : '') + '">' + value + '</div>' +
    (sub ? '<div class="s-sub">' + sub + '</div>' : '') + '</div>';
}

/* Net profit of one sale, same logic as the dashboard cards:
   owner's own sale -> margin - adPortion; seller's sale -> margin/2 (owner view);
   seller view -> margin/2 */
function saleNetOf(s, adMap) {
  const p = productById(s.product_id);
  const m = marginOf(s);
  if (isOwner()) return s.seller_id === profile.id ? m - (adMap[s.sale_date] || 0) : m / 2;
  return m / 2;
}

function renderChart() {
  const box = $('chart');
  $('chart-metric-tag').classList.toggle('hidden', chartMetric !== 'profit');
  const W = 640, H = 300, PL = 44, PB = 30, PT = 8;
  const adMap = isOwner() ? adPortionMap() : {};
  const valOf = chartMetric === 'profit'
    ? (s => saleNetOf(s, adMap))
    : (s => (Number(s.quantity) || 0) * (Number(s.unit_sale_price_dop) || 0));
  const keyOf = s => chartGroup === 'year' ? s.sale_date.slice(0, 4)
    : chartGroup === 'month' ? s.sale_date.slice(0, 7) : s.sale_date;
  const multiYear = new Set(dashSales.map(s => s.sale_date.slice(0, 4))).size > 1;
  const labelOf = k => {
    if (chartGroup === 'year') return k;
    if (chartGroup === 'month') {
      const mm = MESES[Number(k.slice(5, 7)) - 1];
      return multiYear ? mm + " '" + k.slice(2, 4) : mm;
    }
    return k.slice(8, 10);
  };
  const agg = {};
  dashSales.forEach(s => { const k = keyOf(s); agg[k] = (agg[k] || 0) + valOf(s); });
  const shown = Object.keys(agg).sort()
    .map(k => ({ label: labelOf(k), total: agg[k] }))
    .filter(b => b.total !== 0);
  if (!shown.length) { box.innerHTML = '<div class="empty">Sin ventas en el período.</div>'; return; }
  const vals = shown.map(b => b.total);
  const hi = Math.max(1, ...vals), lo = Math.min(0, ...vals);
  const step = niceStep(hi - lo);
  const yMax = Math.ceil(hi / step) * step;
  const yMin = Math.floor(lo / step) * step;
  const span = (yMax - yMin) || 1;
  const iw = W - PL - 8, ih = H - PT - PB;
  const yOf = v => PT + ih - ((v - yMin) / span) * ih;
  const bw = Math.min(120, (iw / Math.max(1, shown.length)) * 0.55);
  const barFill = chartMetric === 'profit' ? '#4ade80' : '#22c55e';
  const tipLabel = chartMetric === 'profit' ? 'Ganancia' : 'Ventas';
  const axFmt = v => Math.abs(v) >= 1000 ? (v / 1000) + ' K' : String(v);
  let svg = '<svg class="bar-chart" viewBox="0 0 ' + W + ' ' + H + '">';
  for (let v = yMin; v <= yMax + 1e-9; v += step) {
    const y = yOf(v);
    svg += '<line x1="' + PL + '" y1="' + y.toFixed(1) + '" x2="' + W + '" y2="' + y.toFixed(1) +
      '" stroke="#1a222c" stroke-width="1"/>' +
      '<text x="' + (PL - 8) + '" y="' + (y + 4).toFixed(1) + '" fill="#5d6672" font-size="11" text-anchor="end">' +
      axFmt(v) + '</text>';
  }
  shown.forEach((b, i) => {
    const y0 = yOf(0), y1 = yOf(b.total);
    const y = Math.min(y0, y1), h = Math.abs(y1 - y0);
    const x = PL + (iw / shown.length) * i + ((iw / shown.length) - bw) / 2;
    const fill = b.total < 0 ? '#ef4444' : barFill;
    svg += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) +
      '" height="' + Math.max(0, h).toFixed(1) + '" rx="5" fill="' + fill + '">' +
      '<title>' + tipLabel + ': ' + fmtMoney(b.total) + '</title></rect>';
    if (shown.length <= 31) {
      svg += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 8) + '" fill="#5d6672" font-size="11" text-anchor="middle">' + esc(b.label) + '</text>';
    }
  });
  svg += '</svg>';
  box.innerHTML = svg;
}
function niceStep(max) {
  const raw = max / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / mag;
  return (n >= 5 ? 5 : n >= 2 ? 2 : 1) * mag;
}

function renderTopProducts() {
  const box = $('top-products');
  const agg = {};
  dashSales.forEach(s => {
    const p = productById(s.product_id);
    const key = s.product_id;
    if (!agg[key]) agg[key] = { name: p ? p.name : 'Producto', units: 0, total: 0 };
    agg[key].units += Number(s.quantity) || 0;
    agg[key].total += (Number(s.quantity) || 0) * (Number(s.unit_sale_price_dop) || 0);
  });
  const rows = Object.values(agg).sort((a, b) => b.units - a.units).slice(0, 8);
  if (!rows.length) { box.innerHTML = '<div class="empty">Sin ventas en el período.</div>'; return; }
  box.innerHTML = rows.map((r, i) =>
    '<div class="rank-row"><span class="rk">' + String(i + 1).padStart(2, '0') + '</span>' +
    '<div class="rn"><div class="t">' + esc(r.name) + '</div>' +
    '<div class="s">' + fmtMoney(r.total) + ' en ventas</div></div>' +
    '<span class="rc">' + r.units + '</span></div>'
  ).join('');
}

/* ================= Gráficos de análisis =================
   Solo LEEN las ventas y la publicidad ya cargadas (dashSales, dashAd, dashPrev*).
   No escriben, no cambian ni borran nada en la base de datos.
   Usan las mismas cuentas que las tarjetas de arriba (marginOf, saleNetOf, adPortionMap). */
const INS_GREEN = '#22c55e';      // serie única (ventas)
const INS_PROFIT = '#1fb855';     // ganancia, cuando va junto a publicidad
const INS_ADS = '#3b82f6';        // publicidad
const INS_PREV = '#8a94a1';       // período anterior (referencia, en gris)
const INS_NEG = '#ef4444';        // ganancia negativa (igual que el gráfico de ventas)
const INS_GRID = '#1a222c', INS_AXIS = '#5d6672';
const DIAS_SEM = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DIAS_SEM_LONG = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
let sellersMetric = 'sales';      // sales | profit
let topMetric = 'units';          // units | profit
let weekdayMetric = 'sales';      // sales | profit
let dashPrevSales = null;         // ventas del período anterior (null = no se pudo cargar)
let dashPrevAd = {};
let dashPrevInfo = null;          // { from, to (exclusivo), label, partial }

const saleTotal = s => (Number(s.quantity) || 0) * (Number(s.unit_sale_price_dop) || 0);
const isoToDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const daysBetween = (a, b) => Math.round((isoToDate(b) - isoToDate(a)) / 86400000);
const fmtSigned = v => (v < 0 ? '−' : '') + fmtMoney(Math.abs(v));
const shortDM = iso => Number(iso.slice(8, 10)) + ' ' + MESES[Number(iso.slice(5, 7)) - 1];

/* Período anterior del mismo largo. Si el período actual va por la mitad
   (mes o año en curso), se compara contra el mismo tramo de días del anterior. */
function prevPeriodInfo() {
  const today = todayISO();
  if (periodMode === 'day') {
    const d = addDays(refDateISO, -1);
    return { from: d, to: refDateISO, label: fmtDMY(d), partial: false };
  }
  if (periodMode === 'range') {
    const len = daysBetween(rangeFromISO, rangeToISO) + 1;
    const from = addDays(rangeFromISO, -len);
    return { from, to: rangeFromISO, label: fmtDMY(from) + ' – ' + fmtDMY(addDays(rangeFromISO, -1)), partial: false };
  }
  if (periodMode === 'year') {
    const y = Number(refDateISO.slice(0, 4)), py = String(y - 1);
    if (today.slice(0, 4) === String(y)) {
      let md = today.slice(5);
      if (md === '02-29') md = '02-28';
      return { from: py + '-01-01', to: addDays(py + '-' + md, 1), label: '1 ene – ' + shortDM(py + '-' + md) + ' ' + py, partial: true };
    }
    return { from: py + '-01-01', to: String(y) + '-01-01', label: py, partial: false };
  }
  const ym = refDateISO.slice(0, 7), pym = shiftMonth(ym, -1);
  const pLast = Number(addDays(ym + '-01', -1).slice(8, 10));
  const mLabel = MESES_LONG[Number(pym.slice(5, 7)) - 1] + ' ' + pym.slice(0, 4);
  if (today.slice(0, 7) === ym) {
    const day = Math.min(Number(today.slice(8, 10)), pLast);
    const end = pym + '-' + String(day).padStart(2, '0');
    return { from: pym + '-01', to: addDays(end, 1), label: '1–' + day + ' ' + MESES[Number(pym.slice(5, 7)) - 1] + ' ' + pym.slice(0, 4), partial: true };
  }
  return { from: pym + '-01', to: ym + '-01', label: mLabel, partial: false };
}

/* Solo lectura: mismas reglas que dashQuery (vendedor / filtro de vendedor). */
async function loadPrevPeriod() {
  dashPrevInfo = prevPeriodInfo();
  const { from, to } = dashPrevInfo;
  dashPrevSales = await fetchAll(() => {
    let q = sb.from('sales').select('*').gte('sale_date', from).lt('sale_date', to)
      .order('sale_date', { ascending: false }).order('id', { ascending: false });
    if (!isOwner()) q = q.eq('seller_id', profile.id);
    else if (sellerFilterId) q = q.eq('seller_id', sellerFilterId);
    return q;
  });
  dashPrevAd = {};
  if (isOwner()) {
    const ads = await fetchAll(() => sb.from('ad_spend').select('spend_date,amount_dop')
      .gte('spend_date', from).lt('spend_date', to).order('spend_date'));
    (ads || []).forEach(a => dashPrevAd[a.spend_date] = Number(a.amount_dop));
  }
}

/* Totales de un grupo de ventas con la misma lógica que las tarjetas. */
function periodTotals(sales, ad) {
  const adMap = isOwner() ? adPortionMap(sales, ad) : {};
  let ventas = 0, net = 0;
  sales.forEach(s => { ventas += saleTotal(s); net += saleNetOf(s, adMap); });
  return { ventas, net, n: sales.length };
}

/* ---------- Tooltip (mouse y toque) ---------- */
function insTip() {
  let t = document.getElementById('chart-tip');
  if (!t) { t = document.createElement('div'); t.id = 'chart-tip'; t.className = 'chart-tip hidden'; document.body.appendChild(t); }
  return t;
}
function insShowTip(el, x, y) {
  const t = insTip();
  t.innerHTML = el.getAttribute('data-tip');
  t.classList.remove('hidden');
  const r = t.getBoundingClientRect();
  let left = x + 14, top = y + 14;
  if (left + r.width > window.innerWidth - 8) left = x - r.width - 14;
  if (left < 8) left = 8;
  if (top + r.height > window.innerHeight - 8) top = y - r.height - 14;
  t.style.left = left + 'px'; t.style.top = Math.max(8, top) + 'px';
  document.querySelectorAll('.hbar-row.on').forEach(e => e !== el && e.classList.remove('on'));
  if (el.classList.contains('hbar-row')) el.classList.add('on');
}
function insHideTip() {
  const t = document.getElementById('chart-tip');
  if (t) t.classList.add('hidden');
  document.querySelectorAll('.hbar-row.on').forEach(e => e.classList.remove('on'));
}
function bindInsTips() {
  const inChart = e => e.target.closest && e.target.closest('#view-dashboard [data-tip]');
  document.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    const el = inChart(e);
    if (el) insShowTip(el, e.clientX, e.clientY); else insHideTip();
  });
  document.addEventListener('click', e => {
    const el = inChart(e);
    if (el) insShowTip(el, e.clientX, e.clientY); else insHideTip();
  });
  window.addEventListener('scroll', insHideTip, { passive: true });
  let rt = null;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => { if (profile && dashSales) renderInsights(); }, 150);
  });
}
const tipKey = c => '<span class="tk" style="background:' + c + '"></span>';
const tipAttr = html => ' data-tip="' + String(html).replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '"';

/* ---------- Piezas de dibujo ---------- */
function insWidth(box) { return Math.max(280, Math.round(box.clientWidth || box.parentNode.clientWidth || 600)); }
const axFmtK = v => Math.abs(v) >= 1000000 ? (v / 1000000).toFixed(v % 1000000 ? 1 : 0) + ' M'
  : Math.abs(v) >= 1000 ? Math.round(v / 1000) + ' K' : String(Math.round(v));
function yScale(vals, ih, PT) {
  const hi = Math.max(1, ...vals), lo = Math.min(0, ...vals);
  const step = niceStep(hi - lo);
  const yMax = Math.ceil(hi / step) * step, yMin = Math.floor(lo / step) * step;
  const span = (yMax - yMin) || 1;
  return { step, yMax, yMin, yOf: v => PT + ih - ((v - yMin) / span) * ih };
}
function gridSVG(sc, PL, W) {
  let g = '';
  for (let v = sc.yMin; v <= sc.yMax + 1e-9; v += sc.step) {
    const y = sc.yOf(v).toFixed(1);
    g += '<line x1="' + PL + '" y1="' + y + '" x2="' + W + '" y2="' + y + '" stroke="' + INS_GRID + '" stroke-width="1"/>' +
      '<text x="' + (PL - 8) + '" y="' + (Number(y) + 4) + '" fill="' + INS_AXIS + '" font-size="11" text-anchor="end">' + axFmtK(v) + '</text>';
  }
  return g;
}
/* Barra con la punta redondeada (4px) y la base recta sobre el cero. */
function barPath(x, w, y0, y1) {
  const h = Math.abs(y1 - y0);
  if (h < 0.5) return '';
  const r = Math.min(4, w / 2, h);
  if (y1 <= y0) { // hacia arriba
    return 'M' + x + ',' + y0 + 'V' + (y1 + r) + 'Q' + x + ',' + y1 + ' ' + (x + r) + ',' + y1 +
      'H' + (x + w - r) + 'Q' + (x + w) + ',' + y1 + ' ' + (x + w) + ',' + (y1 + r) + 'V' + y0 + 'Z';
  }
  return 'M' + x + ',' + y0 + 'V' + (y1 - r) + 'Q' + x + ',' + y1 + ' ' + (x + r) + ',' + y1 +
    'H' + (x + w - r) + 'Q' + (x + w) + ',' + y1 + ' ' + (x + w) + ',' + (y1 - r) + 'V' + y0 + 'Z';
}
const fx = n => n.toFixed(1);

/* Barras horizontales en HTML (nombres largos se cortan con «…»). */
function hbarsHTML(rows, fmt) {
  const max = Math.max(...rows.map(r => Math.abs(r.value)), 1);
  const hasNeg = rows.some(r => r.value < 0);
  const zero = hasNeg ? Math.abs(Math.min(...rows.map(r => r.value))) / (max + Math.abs(Math.min(0, ...rows.map(r => r.value)))) * 100 : 0;
  const scale = hasNeg ? (100 - zero) / max : 100 / max;
  const negScale = hasNeg ? zero / Math.abs(Math.min(...rows.map(r => r.value))) : 0;
  return rows.map(r => {
    const neg = r.value < 0;
    const w = neg ? Math.abs(r.value) * negScale : r.value * scale;
    const left = neg ? zero - w : zero;
    const style = 'left:' + left.toFixed(2) + '%;width:' + w.toFixed(2) + '%;background:' + (neg ? INS_NEG : (r.color || INS_GREEN)) +
      (neg ? ';border-radius:4px 0 0 4px' : (hasNeg ? ';border-radius:0 4px 4px 0' : ';border-radius:0 4px 4px 0'));
    return '<div class="hbar-row"' + tipAttr(r.tip) + '>' +
      '<span class="hn">' + esc(r.label) + '</span>' +
      '<span class="ht"><span class="hb" style="' + style + '"></span></span>' +
      '<span class="hv">' + fmt(r.value) + '</span></div>';
  }).join('');
}

/* ---------- 7. Comparación con el período anterior ---------- */
function renderComparison() {
  const tiles = $('cmp-tiles'), box = $('cmp-chart'), leg = $('cmp-legend');
  if (!dashPrevSales || !dashPrevInfo) {
    tiles.innerHTML = ''; leg.innerHTML = '';
    box.innerHTML = '<div class="empty">No se pudo cargar el período anterior.</div>';
    return;
  }
  const info = dashPrevInfo;
  $('cmp-eyebrow').textContent = 'Frente a ' + info.label + (info.partial ? ' (mismos días)' : '');
  const cur = periodTotals(dashSales, dashAd), prev = periodTotals(dashPrevSales, dashPrevAd);
  const delta = (a, b) => {
    if (!b) return a ? '<span class="cmp-delta">nuevo</span>' : '<span class="cmp-delta">=</span>';
    const pct = (a - b) / Math.abs(b) * 100;
    const cls = pct > 0.05 ? 'up' : pct < -0.05 ? 'down' : '';
    return '<span class="cmp-delta ' + cls + '">' + (pct > 0 ? '▲ +' : pct < 0 ? '▼ ' : '') + pct.toFixed(1).replace('-', '−') + '%</span>';
  };
  const netLabel = isOwner() ? 'Ganancia neta' : 'Mi parte (50%)';
  tiles.innerHTML =
    '<div class="cmp-tile"><div class="s-label">Ventas</div><div class="s-value">' + fmtMoney(cur.ventas) + delta(cur.ventas, prev.ventas) +
      '</div><div class="s-prev">Antes: ' + fmtMoney(prev.ventas) + '</div></div>' +
    '<div class="cmp-tile"><div class="s-label">' + netLabel + '</div><div class="s-value">' + fmtSigned(cur.net) + delta(cur.net, prev.net) +
      '</div><div class="s-prev">Antes: ' + fmtSigned(prev.net) + '</div></div>' +
    '<div class="cmp-tile"><div class="s-label">N.º ventas</div><div class="s-value">' + cur.n + delta(cur.n, prev.n) +
      '</div><div class="s-prev">Antes: ' + prev.n + '</div></div>';

  if (periodMode === 'day') {
    leg.innerHTML = '';
    box.innerHTML = '<div class="muted ins-note">Elige mes, año o rango para ver cómo se acumulan las ventas día a día.</div>';
    return;
  }
  // Ventas acumuladas: por día (mes / rango) o por mes (año)
  const byMonth = periodMode === 'year';
  const { from, to } = periodRange();
  const endEx = periodMode === 'year' ? addDays(to, 1) : to;  // fin exclusivo
  const curFrom = from, prevFrom = info.from;
  const nSlots = byMonth ? 12 : daysBetween(curFrom, endEx);
  const slotOf = (iso, start) => byMonth ? Number(iso.slice(5, 7)) - 1 : daysBetween(start, iso);
  const cum = (sales, start, n) => {
    const a = new Array(n).fill(0);
    sales.forEach(s => { const i = slotOf(s.sale_date, start); if (i >= 0 && i < n) a[i] += saleTotal(s); });
    for (let i = 1; i < n; i++) a[i] += a[i - 1];
    return a;
  };
  // si el período va por la mitad, las dos líneas llegan hasta hoy (mismos días)
  const today = todayISO();
  const curLen = today >= curFrom && today < endEx ? Math.min(nSlots, slotOf(today, curFrom) + 1) : nSlots;
  const curCum = cum(dashSales, curFrom, nSlots).slice(0, curLen);
  const prevLen = byMonth ? 12 : daysBetween(prevFrom, info.to);
  const prevCum = cum(dashPrevSales, prevFrom, prevLen).slice(0, info.partial ? curLen : Math.min(nSlots, prevLen));
  if (!curCum.some(v => v) && !prevCum.some(v => v)) {
    leg.innerHTML = ''; box.innerHTML = '<div class="empty">Sin ventas en ninguno de los dos períodos.</div>'; return;
  }
  const curName = byMonth ? refDateISO.slice(0, 4) : 'Este período';
  const prevName = info.label;
  leg.innerHTML = '<span class="key"><span class="sw line" style="background:' + INS_GREEN + '"></span>' + esc(curName) + '</span>' +
    '<span class="key"><span class="sw dash"></span>' + esc(prevName) + '</span>';

  const W = insWidth(box), H = 230, PL = 46, PR = 12, PT = 10, PB = 26;
  const iw = W - PL - PR, ih = H - PT - PB;
  const sc = yScale([...curCum, ...prevCum], ih, PT);
  const xOf = i => PL + (nSlots === 1 ? iw / 2 : (i / (nSlots - 1)) * iw);
  const pts = arr => arr.map((v, i) => fx(xOf(i)) + ',' + fx(sc.yOf(v))).join(' ');
  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Ventas acumuladas, este período frente al anterior">';
  svg += gridSVG(sc, PL, W - PR);
  // etiquetas del eje X
  const tickEvery = byMonth ? 1 : nSlots <= 10 ? 1 : nSlots <= 31 ? (W < 480 ? 7 : 5) : Math.ceil(nSlots / 6);
  for (let i = 0; i < nSlots; i += tickEvery) {
    const lab = byMonth ? MESES[i] : (periodMode === 'range' ? shortDM(addDays(curFrom, i)) : String(i + 1));
    if (byMonth && W < 480 && i % 2) continue;
    svg += '<text x="' + fx(xOf(i)) + '" y="' + (H - 6) + '" fill="' + INS_AXIS + '" font-size="11" text-anchor="middle">' + esc(lab) + '</text>';
  }
  if (prevCum.length) svg += '<polyline points="' + pts(prevCum) + '" fill="none" stroke="' + INS_PREV + '" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round" stroke-linecap="round"/>';
  if (curCum.length) svg += '<polyline points="' + pts(curCum) + '" fill="none" stroke="' + INS_GREEN + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
  if (curCum.length) {
    const li = curCum.length - 1;
    svg += '<circle cx="' + fx(xOf(li)) + '" cy="' + fx(sc.yOf(curCum[li])) + '" r="4.5" fill="' + INS_GREEN + '" stroke="#0f141b" stroke-width="2"/>';
  }
  // zonas de toque por día / mes con el detalle
  const colW = nSlots === 1 ? iw : iw / (nSlots - 1);
  for (let i = 0; i < nSlots; i++) {
    const lab = byMonth ? MESES_LONG[i] : (periodMode === 'range' ? 'Día ' + (i + 1) + ' · ' + shortDM(addDays(curFrom, i)) : 'Día ' + (i + 1));
    let tip = '<b>' + esc(lab) + '</b> <span class="dim">(acumulado)</span>';
    tip += '<br>' + tipKey(INS_GREEN) + esc(curName) + ': ' + (i < curCum.length ? '<b>' + fmtMoney(curCum[i]) + '</b>' : '<span class="dim">todavía no</span>');
    if (i < prevCum.length) tip += '<br>' + tipKey(INS_PREV) + esc(prevName) + ': <b>' + fmtMoney(prevCum[i]) + '</b>';
    const x0 = Math.max(PL, xOf(i) - colW / 2), x1 = Math.min(W - PR, xOf(i) + colW / 2);
    svg += '<rect x="' + fx(x0) + '" y="' + PT + '" width="' + fx(Math.max(1, x1 - x0)) + '" height="' + ih + '" fill="transparent"' + tipAttr(tip) + '/>';
  }
  svg += '</svg>';
  box.innerHTML = svg;
}

/* ---------- 1. Ventas por vendedor (solo dueño) ---------- */
function renderSellersChart() {
  const box = $('sellers-chart');
  const adMap = adPortionMap();
  const agg = {};
  dashSales.forEach(s => {
    const k = s.seller_id;
    if (!agg[k]) { const sl = sellerById(k); agg[k] = { label: sl ? sl.name : 'Vendedor', ventas: 0, net: 0, n: 0, units: 0 }; }
    agg[k].ventas += saleTotal(s); agg[k].net += saleNetOf(s, adMap); agg[k].n++; agg[k].units += Number(s.quantity) || 0;
  });
  const list = Object.values(agg);
  if (!list.length) { box.innerHTML = '<div class="empty">Sin ventas en el período.</div>'; return; }
  const val = r => sellersMetric === 'profit' ? r.net : r.ventas;
  list.sort((a, b) => val(b) - val(a));
  const totV = list.reduce((a, r) => a + r.ventas, 0);
  box.innerHTML = hbarsHTML(list.map(r => ({
    label: r.label, value: val(r),
    tip: '<b>' + esc(r.label) + '</b><br>Ventas: <b>' + fmtMoney(r.ventas) + '</b>' +
      (totV ? ' <span class="dim">(' + (r.ventas / totV * 100).toFixed(1) + '% del total)</span>' : '') +
      '<br>Tu ganancia: <b>' + fmtSigned(r.net) + '</b><br><span class="dim">' + r.n + (r.n === 1 ? ' venta' : ' ventas') + ' · ' + r.units + ' unidades</span>'
  })), v => fmtSigned(v)) +
  '<div class="muted ins-note">' + (sellersMetric === 'profit'
    ? 'Ganancia que te queda: de tus ventas, el margen menos la publicidad; de los vendedores, tu 50%.'
    : 'Toca una barra para ver el detalle.') + '</div>';
}

/* ---------- 2. Productos más vendidos (gráfico) ---------- */
function renderTopChart() {
  const box = $('top-chart');
  $('top-profit-pill').textContent = isOwner() ? 'Ganancia' : 'Mi parte';
  const adMap = isOwner() ? adPortionMap() : {};
  const agg = {};
  dashSales.forEach(s => {
    const p = productById(s.product_id), k = s.product_id;
    if (!agg[k]) agg[k] = { label: p ? p.name : 'Producto', units: 0, ventas: 0, net: 0, n: 0 };
    agg[k].units += Number(s.quantity) || 0; agg[k].ventas += saleTotal(s); agg[k].net += saleNetOf(s, adMap); agg[k].n++;
  });
  const list = Object.values(agg);
  if (!list.length) { box.innerHTML = '<div class="empty">Sin ventas en el período.</div>'; return; }
  const val = r => topMetric === 'profit' ? r.net : r.units;
  list.sort((a, b) => val(b) - val(a) || b.ventas - a.ventas);
  const rows = list.slice(0, 10);
  const netName = isOwner() ? 'Ganancia' : 'Mi parte';
  box.innerHTML = hbarsHTML(rows.map(r => ({
    label: r.label, value: val(r),
    tip: '<b>' + esc(r.label) + '</b><br>Unidades: <b>' + r.units + '</b><br>Ventas: <b>' + fmtMoney(r.ventas) +
      '</b><br>' + netName + ': <b>' + fmtSigned(r.net) + '</b>'
  })), v => topMetric === 'profit' ? fmtSigned(v) : String(v) + (v === 1 ? ' ud.' : ' uds.')) +
  (list.length > 10 ? '<div class="muted ins-note">' + (list.length - 10 === 1 ? 'Hay 1 producto más con ventas que no sale aquí.' : 'Hay ' + (list.length - 10) + ' productos más con ventas que no salen aquí.') + '</div>' : '');
}

/* ---------- 6. Mejor día de la semana ---------- */
function renderWeekdayChart() {
  const box = $('weekday-chart');
  $('weekday-profit-pill').textContent = isOwner() ? 'Ganancia' : 'Mi parte';
  if (periodMode === 'day') { box.innerHTML = '<div class="muted ins-note">Elige mes, año o rango para comparar los días de la semana.</div>'; return; }
  if (!dashSales.length) { box.innerHTML = '<div class="empty">Sin ventas en el período.</div>'; return; }
  const order = [1, 2, 3, 4, 5, 6, 0]; // lunes primero
  const profit = weekdayMetric === 'profit';
  const adMap = isOwner() ? adPortionMap() : {};
  const valOf = profit ? (s => saleNetOf(s, adMap)) : saleTotal;
  const metricName = profit ? (isOwner() ? 'Ganancia' : 'Mi parte') : 'Ventas';
  const tot = new Array(7).fill(0), cnt = new Array(7).fill(0);
  dashSales.forEach(s => { const d = isoToDate(s.sale_date).getDay(); tot[d] += valOf(s); cnt[d]++; });
  // cuántas veces cae cada día en el período (para el promedio)
  const { from, to } = periodRange();
  const endEx = periodMode === 'year' ? addDays(to, 1) : to;
  const lastEx = todayISO() < endEx && todayISO() >= from ? addDays(todayISO(), 1) : endEx;
  const occ = new Array(7).fill(0);
  for (let d = from; d < lastEx; d = addDays(d, 1)) occ[isoToDate(d).getDay()]++;
  const best = order.reduce((b, d) => tot[d] > tot[b] ? d : b, order[0]);
  const W = insWidth(box), H = 220, PL = 46, PR = 8, PT = 22, PB = 26;
  const iw = W - PL - PR, ih = H - PT - PB;
  const sc = yScale(order.map(d => tot[d]), ih, PT);
  const band = iw / 7, bw = Math.min(46, band * 0.62);
  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Ventas por día de la semana">';
  svg += gridSVG(sc, PL, W - PR);
  order.forEach((d, i) => {
    const x = PL + band * i + (band - bw) / 2, y0 = sc.yOf(0), y1 = sc.yOf(tot[d]);
    svg += '<path d="' + barPath(x, bw, y0, y1) + '" fill="' + (tot[d] < 0 ? INS_NEG : INS_GREEN) + '"' + (d === best ? '' : ' fill-opacity="0.55"') + '/>';
    svg += '<text x="' + fx(x + bw / 2) + '" y="' + (H - 7) + '" fill="' + (d === best ? '#f2f5f9' : INS_AXIS) + '" font-size="11"' + (d === best ? ' font-weight="700"' : '') + ' text-anchor="middle">' + DIAS_SEM[d] + '</text>';
    if (d === best && tot[d] > 0) svg += '<text x="' + fx(x + bw / 2) + '" y="' + fx(y1 - 7) + '" fill="#f2f5f9" font-size="11" font-weight="700" text-anchor="middle">' + axFmtK(tot[d]) + '</text>';
    const prom = occ[d] ? tot[d] / occ[d] : 0;
    const tip = '<b>' + DIAS_SEM_LONG[d] + (d === best && tot[d] > 0 ? ' · mejor día' : '') + '</b><br>' + metricName + ': <b>' + fmtSigned(tot[d]) + '</b><br>' +
      cnt[d] + (cnt[d] === 1 ? ' venta' : ' ventas') + (occ[d] ? '<br><span class="dim">Promedio por ' + DIAS_SEM_LONG[d].toLowerCase() + ': ' + fmtSigned(prom) + ' (' + occ[d] + ' en el período)</span>' : '');
    svg += '<rect x="' + fx(PL + band * i) + '" y="' + PT + '" width="' + fx(band) + '" height="' + ih + '" fill="transparent"' + tipAttr(tip) + '/>';
  });
  svg += '</svg>';
  const note = tot[best] > 0 ? '<div class="muted ins-note">' + (profit ? 'El día que más ganancia te deja es el' : 'El día que más vendes es el') + ' <b style="color:var(--text)">' + DIAS_SEM_LONG[best].toLowerCase() + '</b>.' + (profit && isOwner() ? ' De tus ventas cuenta el margen menos la publicidad; de los vendedores, tu 50%.' : '') + ' La barra más clara es el mejor día; toca una barra para ver el promedio.</div>' : '';
  box.innerHTML = svg + note;
}

/* ---------- 4. Publicidad frente a ganancia (solo dueño) ---------- */
function renderAdsChart() {
  const box = $('ads-chart'), leg = $('ads-legend'), note = $('ads-note');
  if (sellerFilterId) {
    leg.innerHTML = ''; note.textContent = '';
    box.innerHTML = '<div class="muted ins-note">Quita el filtro de vendedor para ver la publicidad frente a la ganancia de todo el negocio.</div>';
    return;
  }
  const { from, to } = periodRange();
  const span = periodMode === 'day' ? 1 : daysBetween(from, periodMode === 'year' ? addDays(to, 1) : to);
  const byMonth = span > 62;
  $('ads-eyebrow').textContent = periodMode === 'day' ? 'Este día' : byMonth ? 'Por mes' : 'Por semana';
  // semana = lunes a domingo; etiqueta con el lunes (o el inicio del período)
  const keyOf = iso => {
    if (byMonth) return iso.slice(0, 7);
    if (periodMode === 'day') return iso;
    const wd = (isoToDate(iso).getDay() + 6) % 7;
    const mon = addDays(iso, -wd);
    return mon < from ? from : mon;
  };
  const agg = {};
  const get = k => agg[k] || (agg[k] = { ad: 0, gross: 0 });
  Object.keys(dashAd).forEach(d => { get(keyOf(d)).ad += dashAd[d]; });
  dashSales.forEach(s => { get(keyOf(s.sale_date)).gross += saleNetOf(s, {}); });
  const keys = Object.keys(agg).sort();
  if (!keys.length || keys.every(k => !agg[k].ad && !agg[k].gross)) {
    leg.innerHTML = ''; note.textContent = '';
    box.innerHTML = '<div class="empty">Sin ventas ni publicidad en el período.</div>'; return;
  }
  leg.innerHTML = '<span class="key"><span class="sw" style="background:' + INS_PROFIT + '"></span>Ganancia antes de publicidad</span>' +
    '<span class="key"><span class="sw" style="background:' + INS_ADS + '"></span>Publicidad</span>';
  const labelOf = k => byMonth ? MESES[Number(k.slice(5, 7)) - 1] + (new Set(keys.map(x => x.slice(0, 4))).size > 1 ? " '" + k.slice(2, 4) : '')
    : shortDM(k);
  const W = insWidth(box), H = 220, PL = 46, PR = 8, PT = 10, PB = 26;
  const iw = W - PL - PR, ih = H - PT - PB;
  const sc = yScale(keys.flatMap(k => [agg[k].ad, agg[k].gross]), ih, PT);
  const band = iw / keys.length, bw = Math.min(30, (band * 0.7 - 2) / 2);
  const showEvery = keys.length > 8 && W < 480 ? 2 : 1;
  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Publicidad frente a ganancia">';
  svg += gridSVG(sc, PL, W - PR);
  let totAd = 0, totGross = 0;
  keys.forEach((k, i) => {
    const a = agg[k]; totAd += a.ad; totGross += a.gross;
    const cx = PL + band * i + band / 2, y0 = sc.yOf(0);
    const gx = cx - bw - 1, ax = cx + 1;
    svg += '<path d="' + barPath(gx, bw, y0, sc.yOf(a.gross)) + '" fill="' + (a.gross < 0 ? INS_NEG : INS_PROFIT) + '"/>';
    svg += '<path d="' + barPath(ax, bw, y0, sc.yOf(a.ad)) + '" fill="' + INS_ADS + '"/>';
    if (i % showEvery === 0) svg += '<text x="' + fx(cx) + '" y="' + (H - 7) + '" fill="' + INS_AXIS + '" font-size="11" text-anchor="middle">' + esc(labelOf(k)) + '</text>';
    const net = a.gross - a.ad;
    const head = byMonth ? MESES_LONG[Number(k.slice(5, 7)) - 1] + ' ' + k.slice(0, 4) : periodMode === 'day' ? fmtDMY(k) : 'Semana del ' + shortDM(k);
    const tip = '<b>' + esc(head) + '</b><br>' + tipKey(INS_PROFIT) + 'Ganancia antes de publicidad: <b>' + fmtSigned(a.gross) + '</b><br>' +
      tipKey(INS_ADS) + 'Publicidad: <b>' + fmtMoney(a.ad) + '</b><br>Queda: <b>' + fmtSigned(net) + '</b>' +
      (a.ad > 0 ? '<br><span class="dim">Cada RD$1 en publicidad: RD$' + (a.gross / a.ad).toFixed(2) + ' de ganancia</span>' : '');
    svg += '<rect x="' + fx(PL + band * i) + '" y="' + PT + '" width="' + fx(band) + '" height="' + ih + '" fill="transparent"' + tipAttr(tip) + '/>';
  });
  svg += '</svg>';
  box.innerHTML = svg;
  note.innerHTML = 'En el período: ganancia antes de publicidad <b style="color:var(--text)">' + fmtSigned(totGross) + '</b>, publicidad <b style="color:var(--text)">' +
    fmtMoney(totAd) + '</b>' + (totAd > 0 ? ' · cada RD$1 en publicidad dejó <b style="color:var(--text)">RD$' + (totGross / totAd).toFixed(2) + '</b> de ganancia' : '') +
    '. La ganancia incluye tus ventas completas y tu 50% de las ventas de los vendedores.';
}

function renderInsights() {
  const own = isOwner();
  $('sellers-card').classList.toggle('hidden', !own);
  $('ads-card').classList.toggle('hidden', !own);
  renderComparison();
  if (own) { renderSellersChart(); renderAdsChart(); }
  renderTopChart();
  renderWeekdayChart();
}

function renderAnalysis() {
  const tb = $('analysis-table').querySelector('tbody');
  $('analysis-net-head').textContent = isOwner() ? 'Ganancia neta' : 'Mi parte';
  const adMap = isOwner() ? adPortionMap() : {};
  const agg = {};
  dashSales.forEach(s => {
    const p = productById(s.product_id);
    const key = analysisTab === 'item' ? s.product_id : (p ? (p.category || 'Sin categoría') : 'Sin categoría');
    if (!agg[key]) agg[key] = {
      name: analysisTab === 'item' ? (p ? p.name : 'Producto') : key,
      sub: analysisTab === 'item' ? (p ? (p.category || '') : '') : '',
      units: 0, ingresos: 0, net: 0
    };
    const qty = Number(s.quantity) || 0;
    const ing = qty * (Number(s.unit_sale_price_dop) || 0);
    const m = marginOf(s);
    let net;
    if (isOwner()) {
      // ad spend is deducted ONLY from the owner's own sales
      net = s.seller_id === profile.id ? m - (adMap[s.sale_date] || 0) : m / 2;
    } else {
      net = m / 2;
    }
    agg[key].units += qty; agg[key].ingresos += ing; agg[key].net += net;
  });
  const rows = Object.values(agg).sort((a, b) => b.ingresos - a.ingresos);
  if (!rows.length) { tb.innerHTML = '<tr><td colspan="4" class="empty">Sin ventas en el período.</td></tr>'; return; }
  tb.innerHTML = rows.map(r =>
    '<tr><td><div style="font-weight:700">' + esc(r.name) + '</div>' +
    (r.sub ? '<div class="sub">' + esc(r.sub) + '</div>' : '') + '</td>' +
    '<td class="num">' + r.units + '</td>' +
    '<td class="num">' + fmtMoney(r.ingresos) + '</td>' +
    '<td class="num green">' + fmtMoney(r.net) + '</td></tr>'
  ).join('');
}

function renderAdDays() {
  const box = $('ad-days-list');
  const counts = {};
  // a day counts as "with sales" only if the OWNER sold that day
  dashSales.forEach(s => { if (s.seller_id === profile.id) counts[s.sale_date] = (counts[s.sale_date] || 0) + 1; });
  const rows = Object.keys(dashAd)
    .filter(d => !counts[d])
    .sort()
    .map(d => ({ date: d, amt: dashAd[d] }))
    .filter(r => r.amt > 0); // días con gasto 0 no se muestran en el panel
  const total = rows.reduce((a, r) => a + r.amt, 0);
  $('ad-unassigned').textContent = fmtMoney(total) + ' sin asignar';
  if (!rows.length) { box.innerHTML = '<div class="empty">Todo el gasto está asignado a días con ventas.</div>'; return; }
  box.innerHTML = rows.map(r =>
    '<div class="ad-row"><div><div class="ad-date">' + fmtLong(r.date) + '</div>' +
    '<div class="ad-src">Manual</div></div>' +
    '<div class="ad-amt">' + fmtMoney(r.amt) +
    '<span class="ad-warn">Sin ventas · gasto conservado en el día</span></div></div>'
  ).join('');
}

function renderHistory() {
  const box = $('history-list');
  if (!dashSales.length) { box.innerHTML = '<div class="empty">Sin ventas en el período.</div>'; return; }
  // seller paid filter: narrows the list only; stats always cover the whole period
  const shown = paidFilter === 'all' ? dashSales :
    dashSales.filter(s => paidFilter === 'paid' ? s.paid : !s.paid);
  if (!shown.length) {
    box.innerHTML = '<div class="empty">' +
      (paidFilter === 'paid' ? 'Sin ventas pagadas en el período.' : 'Sin ventas sin pagar en el período.') + '</div>';
    return;
  }
  const adMap = isOwner() ? adPortionMap() : {};
  renderSaleCards(box, shown.map(s => ({ s, adP: adMap[s.sale_date] || 0 })));
}

/* ================= Pagos a vendedores (solo dueño) ================= */
/* Por vendedor: su 50% del período, lo pagado y lo que se le debe. Las ventas con costo
   pendiente no se pagan desde aquí (no se sabe cuánto es); un lote con alguna fila
   pendiente queda fuera completo, para no pagarlo a medias. */
function payoutGroups() {
  const pendBatch = new Set(dashSales.filter(s => s.batch_id && costPending(s)).map(s => s.batch_id));
  const by = {};
  dashSales.forEach(s => {
    if (s.seller_id === profile.id) return;          // tus propias ventas no se le pagan a nadie
    const g = by[s.seller_id] || (by[s.seller_id] = { id: s.seller_id, n: 0, share: 0, paid: 0, owed: 0, pend: 0, payIds: [] });
    g.n++;
    const blocked = costPending(s) || (s.batch_id && pendBatch.has(s.batch_id));
    if (costPending(s)) { if (!s.paid) g.pend++; return; }
    const half = marginOf(s) / 2;
    g.share += half;
    if (s.paid) g.paid += half;
    else { g.owed += half; if (!blocked) g.payIds.push(Number(s.id)); }
  });
  return Object.values(by).sort((a, b) => b.owed - a.owed);
}

function renderPayouts() {
  const tb = $('payouts-table').querySelector('tbody');
  $('payouts-tag').textContent = periodTagText();
  const groups = payoutGroups();
  if (!groups.length) { tb.innerHTML = '<tr><td colspan="6" class="empty">Sin ventas de vendedores en el período.</td></tr>'; return; }
  tb.innerHTML = groups.map(g => {
    const seller = sellerById(g.id);
    return '<tr><td><div style="font-weight:700">' + esc(seller ? seller.name : 'Vendedor') + '</div>' +
      (g.pend ? '<div class="sub pend-sub">' + g.pend + (g.pend === 1 ? ' venta pendiente' : ' ventas pendientes') + ' de costo</div>' : '') + '</td>' +
      '<td class="num">' + g.n + '</td>' +
      '<td class="num">' + fmtMoney(g.share) + '</td>' +
      '<td class="num green">' + fmtMoney(g.paid) + '</td>' +
      '<td class="num" style="font-weight:750">' + fmtMoney(g.owed) + '</td>' +
      '<td class="num">' + (g.payIds.length
        ? '<button class="paid-btn paid-off" data-payall="' + esc(g.id) + '">Marcar todo pagado</button>'
        : '<span class="muted">Al día</span>') + '</td></tr>';
  }).join('');
  tb.querySelectorAll('[data-payall]').forEach(b => b.onclick = () => askPayAll(b.dataset.payall));
}

let payAllIds = [];
function ensurePayModal() {
  let back = $('modal-pay-back');
  if (back) return back;
  back = document.createElement('div');
  back.id = 'modal-pay-back';
  back.className = 'modal-back hidden';
  back.innerHTML =
    '<div class="modal"><h2>Marcar como pagado</h2>' +
    '<p class="card-sub" id="pay-text" style="margin-bottom:6px"></p>' +
    '<p id="pay-error" class="error hidden"></p>' +
    '<div class="btn-row"><button class="btn btn-secondary" id="pay-cancel">Cancelar</button>' +
    '<button class="btn btn-primary" id="pay-confirm">Marcar pagado</button></div></div>';
  document.body.appendChild(back);
  back.addEventListener('click', e => { if (e.target === back) closeModal('modal-pay-back'); });
  $('pay-cancel').onclick = () => closeModal('modal-pay-back');
  $('pay-confirm').onclick = confirmPayAll;
  return back;
}

function askPayAll(sellerId) {
  const g = payoutGroups().find(x => String(x.id) === String(sellerId));
  if (!g || !g.payIds.length) return;
  payAllIds = g.payIds;
  const seller = sellerById(sellerId);
  ensurePayModal();
  $('pay-error').classList.add('hidden');
  $('pay-text').textContent = '¿Marcar ' + g.payIds.length + (g.payIds.length === 1 ? ' venta' : ' ventas') + ' de ' +
    (seller ? seller.name : 'este vendedor') + (g.payIds.length === 1 ? ' como pagada (' : ' como pagadas (') + fmtMoney(g.owed) + ')? ' +
    'Período: ' + periodTagText() + '.' + (g.pend ? ' Las ventas con costo pendiente no se incluyen.' : '');
  openModal('modal-pay-back');
}

async function confirmPayAll() {
  if (!payAllIds.length) return;
  const btn = $('pay-confirm');
  btn.disabled = true; btn.textContent = 'Guardando…';
  try {
    for (let i = 0; i < payAllIds.length; i += 200) {
      const { error } = await sb.from('sales').update({ paid: true }).in('id', payAllIds.slice(i, i + 200));
      if (error) throw error;
    }
    closeModal('modal-pay-back');
    toast(payAllIds.length + (payAllIds.length === 1 ? ' venta marcada' : ' ventas marcadas') + ' como pagadas.');
    payAllIds = [];
  } catch (err) {
    $('pay-error').textContent = dbError(err, 'No se pudo marcar como pagado. Revisa el panel: algunas ventas pueden haberse marcado.');
    $('pay-error').classList.remove('hidden');
  } finally {
    btn.disabled = false; btn.textContent = 'Marcar pagado';
    loadDashboard();
  }
}

/* ================= Exportar (CSV) ================= */
/* Descarga las ventas del filtro actual. El vendedor nunca ve costo ni publicidad. */
const csvCell = v => {
  const t = v == null ? '' : String(v);
  return /[",\n\r;]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
};
const num2 = n => String(Math.round((Number(n) || 0) * 100) / 100);

function exportSales() {
  const rows = isOwner() ? dashSales
    : (paidFilter === 'all' ? dashSales : dashSales.filter(s => paidFilter === 'paid' ? s.paid : !s.paid));
  if (!rows.length) { toast('No hay ventas en el período para exportar.', true); return; }
  const adMap = isOwner() ? adPortionMap() : {};
  const invoiceNum = s => {
    let id = Number(s.id);
    if (s.batch_id) dashSales.forEach(x => { if (x.batch_id === s.batch_id) id = Math.min(id, Number(x.id)); });
    return 'KDX-' + String(id).padStart(6, '0');
  };
  const sorted = [...rows].sort((a, b) => a.sale_date.localeCompare(b.sale_date) || Number(a.id) - Number(b.id));
  const PEND = 'Costo pendiente';
  let head, lines;
  if (isOwner()) {
    head = ['Fecha', 'Vendedor', 'Producto', 'Cantidad', 'Precio', 'Venta', 'Costo (unidad)', 'Envío', 'Ayuda envío',
      'Publicidad asignada', 'Ganancia', 'Parte del vendedor', 'Tu ganancia neta', 'Pagado', 'Nota', 'Factura'];
    lines = sorted.map(s => {
      const p = productById(s.product_id), seller = sellerById(s.seller_id);
      const own = s.seller_id === profile.id, pend = costPending(s);
      const qty = Number(s.quantity) || 0, price = Number(s.unit_sale_price_dop) || 0;
      const m = marginOf(s), ad = own ? (adMap[s.sale_date] || 0) : 0;
      return [fmtDMY(s.sale_date), seller ? seller.name : '', p ? p.name : 'Producto', qty, num2(price), num2(qty * price),
        pend ? PEND : num2(costOf(s)), num2(s.shipping_cost_dop), num2(s.shipping_help_dop),
        own ? num2(ad) : '', pend ? PEND : num2(m), own ? '' : (pend ? PEND : num2(m / 2)),
        pend ? PEND : num2(own ? m - ad : m / 2), own ? '' : (s.paid ? 'Sí' : 'No'), s.description || '', invoiceNum(s)];
    });
  } else {
    head = ['Fecha', 'Producto', 'Cantidad', 'Precio', 'Venta', 'Mi parte (50%)', 'Pagado', 'Nota'];
    lines = sorted.map(s => {
      const p = productById(s.product_id);
      const qty = Number(s.quantity) || 0, price = Number(s.unit_sale_price_dop) || 0;
      return [fmtDMY(s.sale_date), p ? p.name : 'Producto', qty, num2(price), num2(qty * price),
        costPending(s) ? PEND : num2(marginOf(s) / 2), s.paid ? 'Sí' : 'No', s.description || ''];
    });
  }
  const csv = '\ufeff' + [head, ...lines].map(r => r.map(csvCell).join(',')).join('\r\n');
  const name = 'ventas-kodex-' + periodTagText().replace(/[^0-9]+/g, '-').replace(/^-|-$/g, '') +
    (isOwner() && sellerFilterId && sellerById(sellerFilterId) ? '-' + norm(sellerById(sellerFilterId).name).replace(/[^a-z0-9]+/g, '-') : '') + '.csv';
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Exportadas ' + rows.length + (rows.length === 1 ? ' venta.' : ' ventas.'));
}

function syncPaidPills() {
  $('paid-filter-pills').querySelectorAll('.pill').forEach(p =>
    p.classList.toggle('active', p.dataset.f === paidFilter));
}

/* ================= Factura ================= */
/* La factura es solo un documento para el cliente: NUNCA incluye costo,
   margen, publicidad ni la parte 50/50. El nombre del cliente se escribe
   al generar y NO se guarda en la base de datos (no hay columna ni tabla
   de clientes; el nombre vive solo en la factura generada). */
let invoiceSaleId = null;

function invoiceRowsFor(sale) {
  if (sale.batch_id) {
    const seen = {};
    const rows = [...allSalesCache, ...dashSales].filter(x => {
      if (x.batch_id !== sale.batch_id || seen[x.id]) return false;
      seen[x.id] = true;
      return true;
    });
    if (rows.length) return rows;
  }
  return [sale];
}

function ensureInvoiceModal() {
  let back = $('modal-inv-back');
  if (back) return back;
  back = document.createElement('div');
  back.id = 'modal-inv-back';
  back.className = 'modal-back hidden';
  back.innerHTML =
    '<div class="modal"><h2>Generar factura</h2>' +
    '<label class="field"><span>Nombre del cliente (opcional)</span>' +
    '<input type="text" id="inv-client-name" placeholder="Ej.: Juan Pérez" autocomplete="off"></label>' +
    '<label class="field"><span>Meses de garantía</span>' +
    '<input type="number" id="inv-warranty-months" value="6" min="0" step="1" inputmode="numeric"></label>' +
    '<div class="muted" style="margin-top:10px">Si dejas el nombre vacío saldrá “Consumidor final”. ' +
    'El nombre y los meses no se guardan en ningún lado, solo aparecen en la factura.</div>' +
    '<div class="btn-row">' +
    '<button class="btn btn-secondary" id="inv-cancel">Cancelar</button>' +
    '<button class="btn btn-primary" id="inv-generate">Generar</button>' +
    '</div></div>';
  document.body.appendChild(back);
  back.addEventListener('click', e => { if (e.target === back) closeModal('modal-inv-back'); });
  $('inv-cancel').onclick = () => closeModal('modal-inv-back');
  $('inv-generate').onclick = generateInvoice;
  $('inv-client-name').addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); generateInvoice(); }
  });
  return back;
}

function openInvoiceNameModal(saleId) {
  const s = findSaleInCache(saleId);
  if (!s) { toast('No se pudo cargar la venta.', true); return; }
  invoiceSaleId = saleId;
  ensureInvoiceModal();
  $('inv-client-name').value = '';
  openModal('modal-inv-back');
  $('inv-client-name').focus();
}

function generateInvoice() {
  const sale = findSaleInCache(invoiceSaleId);
  if (!sale) { toast('No se pudo cargar la venta.', true); return; }
  const client = ($('inv-client-name').value || '').trim() || 'Consumidor final';
  const monthsRaw = ($('inv-warranty-months').value || '').trim();
  const months = monthsRaw === '' ? 0 : Math.max(0, parseInt(monthsRaw, 10) || 0);
  closeModal('modal-inv-back');
  const rows = invoiceRowsFor(sale);
  const items = rows.map(r => {
    const p = productById(r.product_id);
    const qty = Number(r.quantity) || 0;
    const unit = Number(r.unit_sale_price_dop) || 0;
    return { name: p ? p.name : 'Producto', qty, unit, sub: qty * unit };
  });
  const subtotal = items.reduce((a, it) => a + it.sub, 0);
  const ship = rows.reduce((a, r) => a + (Number(r.shipping_cost_dop) || 0), 0);
  const total = subtotal + ship;
  // número estable para ventas múltiples: el id menor del lote
  const numId = rows.reduce((m, r) => Math.min(m, Number(r.id)), Number(sale.id));
  const num = 'KDX-' + String(numId).padStart(6, '0');

  let wrap = $('invoice-print-wrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.id = 'invoice-print-wrap';
    wrap.className = 'hidden';
    document.body.appendChild(wrap);
  }
  const warrantyHTML = months > 0
    ? '<div class="inv-warranty"><div class="inv-w-title">TÉRMINO Y CONDICIONES DE GARANTÍA:</div>' +
      '<div>Garantía de ' + months + (months === 1 ? ' mes' : ' meses') + '</div>' +
      '<div>• No aplica alto voltaje ni daño físico</div></div>'
    : '';
  wrap.innerHTML =
    '<div class="inv-actions">' +
      '<button class="btn btn-primary" id="inv-print">Imprimir / Guardar PDF</button>' +
      '<button class="btn btn-secondary" id="inv-close">Cerrar</button>' +
    '</div>' +
    '<div id="invoice-sheet">' +
      '<div class="inv-hero"><div class="inv-brand"><img class="inv-logo" src="logo.png" alt="KODEX GAMING">' +
      '<div class="inv-num">Factura ' + num + '</div></div>' +
      '<div class="inv-fecha">FECHA: ' + fmtDMY(sale.sale_date) + '</div></div>' +
      '<div class="inv-cliente"><span>CLIENTE:</span><div>' + esc(client) + '</div></div>' +
      '<table class="inv-table"><thead><tr><th>Descripción</th><th class="num">Cant.</th>' +
      '<th class="num">Precio</th><th class="num">Subtotal</th></tr></thead>' +
      '<tbody>' + items.map(it =>
        '<tr><td>' + esc(it.name) + '</td><td class="num">' + it.qty + '</td>' +
        '<td class="num">' + fmtMoney(it.unit) + '</td><td class="num">' + fmtMoney(it.sub) + '</td></tr>').join('') +
      '</tbody></table>' +
      '<div class="inv-bottom">' + warrantyHTML +
        '<div class="inv-totals">' +
          '<div><span>Subtotal</span><span>' + fmtMoney(subtotal) + '</span></div>' +
          '<div class="inv-ship"><span>Envío</span><span>' + fmtMoney(ship) + '</span></div>' +
          '<div class="inv-total"><span>TOTAL</span><span>' + fmtMoney(total) + '</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="inv-footer">Gracias por su compra · Ventas por WhatsApp: 809-879-6463 · kodexgaming.com</div>' +
    '</div>';
  wrap.classList.remove('hidden');
  $('inv-print').onclick = () => window.print();
  $('inv-close').onclick = () => wrap.classList.add('hidden');
  wrap.scrollIntoView({ behavior: 'smooth' });
}

/* ================= Modals ================= */
function openModal(id) { $(id).classList.remove('hidden'); }
function closeModal(id) { $(id).classList.add('hidden'); }

async function saveAd() {
  const errBox = $('ad-error');
  errBox.classList.add('hidden');
  const date = $('ad-date').value;
  const amt = Math.max(0, Number($('ad-amount').value) || 0);
  if (!date) { errBox.textContent = 'Elige la fecha.'; errBox.classList.remove('hidden'); return; }
  const btn = $('ad-save');
  btn.disabled = true; btn.textContent = 'Guardando…';
  try {
    const { error } = await sb.from('ad_spend')
      .upsert({ spend_date: date, amount_dop: amt }, { onConflict: 'spend_date' });
    if (error) throw error;
    closeModal('modal-ad-back');
    $('ad-amount').value = '';
    toast('Publicidad registrada.');
    if (currentView === 'dashboard') loadDashboard();
  } catch (err) {
    errBox.textContent = dbError(err, 'No se pudo guardar.');
    errBox.classList.remove('hidden');
  } finally {
    btn.disabled = false; btn.textContent = 'Guardar';
  }
}

/* ================= Bindings ================= */
function bindAll() {
  $('login-form').addEventListener('submit', handleLogin);

  $('nav-registrar').onclick = () => showView('registrar');
  $('nav-dashboard').onclick = () => showView('dashboard');
  $('btn-ver-panel').onclick = () => showView('dashboard');

  const doLogout = () => logout();
  $('btn-logout').onclick = doLogout;
  $('btn-logout-2').onclick = doLogout;

  const openPass = () => { $('pass-error').classList.add('hidden'); openModal('modal-pass-back'); };
  $('btn-change-pass').onclick = openPass;
  $('btn-change-pass-2').onclick = openPass;
  $('pass-cancel').onclick = () => closeModal('modal-pass-back');
  $('pass-save').onclick = changePassword;

  const refresh = () => {
    if (currentView === 'dashboard') loadDashboard();
    else { resetSaleForm(); loadRecent(); }
    toast('Recargado.');
  };
  $('btn-refresh-sources').onclick = refresh;
  $('btn-refresh-all').onclick = refresh;

  // ad modal
  const openAd = () => {
    $('ad-error').classList.add('hidden');
    if (!$('ad-date').value) {
      $('ad-date').value = todayISO();
      $('ad-date-label').textContent = fmtDMY(todayISO());
    }
    openModal('modal-ad-back');
  };
  $('btn-reg-publicidad').onclick = openAd;
  $('ad-cancel').onclick = () => closeModal('modal-ad-back');
  $('ad-save').onclick = saveAd;

  // delete modal
  $('del-cancel').onclick = () => { deleteIds = []; closeModal('modal-del-back'); };
  $('del-confirm').onclick = confirmDelete;
  $('btn-export').onclick = exportSales;

  // close modals on backdrop click
  document.querySelectorAll('.modal-back').forEach(m =>
    m.addEventListener('click', e => { if (e.target === m) m.classList.add('hidden'); }));

  // dashboard filters
  $('period-pills').querySelectorAll('.pill').forEach(p =>
    p.onclick = () => {
      $('period-pills').querySelectorAll('.pill').forEach(x => x.classList.remove('active'));
      p.classList.add('active');
      periodMode = p.dataset.p;
      if (periodMode === 'range' && (!rangeFromISO || !rangeToISO)) {
        rangeFromISO = refDateISO.slice(0, 7) + '-01';
        rangeToISO = todayISO();
      }
      syncFilterUI();
      loadDashboard();
    });
  $('ref-date-btn').addEventListener('click', () => pkOpenSingle('ref'));
  $('sale-date-btn').addEventListener('click', () => pkOpenSingle('sale'));
  $('ad-date-btn').addEventListener('click', () => pkOpenSingle('ad'));
  $('range-btn').addEventListener('click', () => pkOpen());
  $('pk-prev').addEventListener('click', () => { pkShiftView(-1); });
  $('pk-next').addEventListener('click', () => { pkShiftView(1); });
  $('pk-cancel').addEventListener('click', () => pkClose());
  $('pk-done').addEventListener('click', () => pkApply());
  $('picker-back').addEventListener('click', e => { if (e.target === $('picker-back')) pkClose(); });
  document.querySelectorAll('#pk-presets button').forEach(b =>
    b.addEventListener('click', () => {
      const [f, t] = pkPresetDates(b.dataset.pr);
      pkLastPreset = b.dataset.pr;
      if (pkMode === 'single') pkSetSingle(f); else pkSetRange(f, t);
    }));
  $('seller-filter').addEventListener('change', () => {
    sellerFilterId = $('seller-filter').value;
    loadDashboard();
  });
  $('paid-filter-pills').querySelectorAll('.pill').forEach(p =>
    p.onclick = () => {
      paidFilter = p.dataset.f;
      syncPaidPills();
      renderHistory();
    });
  $('analysis-tabs').querySelectorAll('.pill').forEach(p =>
    p.onclick = () => {
      $('analysis-tabs').querySelectorAll('.pill').forEach(x => x.classList.remove('active'));
      p.classList.add('active');
      analysisTab = p.dataset.t;
      renderAnalysis();
    });
  $('chart-group-pills').querySelectorAll('.pill').forEach(p =>
    p.onclick = () => {
      $('chart-group-pills').querySelectorAll('.pill').forEach(x => x.classList.remove('active'));
      p.classList.add('active');
      chartGroup = p.dataset.g;
      $('chart-eyebrow').textContent = chartGroup === 'year' ? 'Por año' :
        chartGroup === 'month' ? 'Por mes' : 'Por día';
      renderChart();
    });
  $('chart-metric-pills').querySelectorAll('.pill').forEach(p =>
    p.onclick = () => {
      $('chart-metric-pills').querySelectorAll('.pill').forEach(x => x.classList.remove('active'));
      p.classList.add('active');
      chartMetric = p.dataset.m;
      renderChart();
    });

  $('sellers-metric-pills').querySelectorAll('.pill').forEach(p =>
    p.onclick = () => {
      $('sellers-metric-pills').querySelectorAll('.pill').forEach(x => x.classList.remove('active'));
      p.classList.add('active');
      sellersMetric = p.dataset.m;
      renderSellersChart();
    });
  $('top-metric-pills').querySelectorAll('.pill').forEach(p =>
    p.onclick = () => {
      $('top-metric-pills').querySelectorAll('.pill').forEach(x => x.classList.remove('active'));
      p.classList.add('active');
      topMetric = p.dataset.m;
      renderTopChart();
    });
  $('weekday-metric-pills').querySelectorAll('.pill').forEach(p =>
    p.onclick = () => {
      $('weekday-metric-pills').querySelectorAll('.pill').forEach(x => x.classList.remove('active'));
      p.classList.add('active');
      weekdayMetric = p.dataset.m;
      renderWeekdayChart();
    });
  bindInsTips();

  bindSaleForm();
}

/* ================= Init ================= */
(async function init() {
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  bindAll();
  $('ref-date').value = refDateISO;
  $('ad-date').value = todayISO();
  $('ad-date-label').textContent = fmtDMY(todayISO());
  setSaleDate(todayISO());
  syncFilterUI();
  try {
    if (await restoreSession()) await enterApp();
  } catch (err) {
    console.error(err);
  }
})();
