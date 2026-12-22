(() => {
  'use strict';
  const root = document.getElementById('soRoot');
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const norm = value => String(value ?? '').trim().replace(/\s+/g,' ').toLowerCase();
  const rupees = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
  const money = value => rupees.format(Number(value || 0));
  const paise = value => money(value / 100);
  const count = value => new Intl.NumberFormat('en-IN').format(value || 0);
  const dateFormat = new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'});
  const date = value => value && Number.isFinite(new Date(value).getTime()) ? dateFormat.format(new Date(value)) : '—';
  const api = (action,payload={},options) => UMAuth.api(action,payload,options);
  const button = (action,label,extra='',primary=false) => `<button type="button" class="so-btn${primary ? ' so-primary' : ''}" data-so-action="${action}" ${extra}>${esc(label)}</button>`;
  const optionList = (rows,selected,placeholder) => `<option value="">${esc(placeholder)}</option>` + rows.map(([key,label]) => `<option value="${esc(key)}"${key===selected ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const empty = (title,message) => `<div class="so-empty"><strong>${esc(title)}</strong><p>${esc(message)}</p></div>`;
  const problem = message => `<div class="so-error" role="alert">${esc(message)}</div>`;
  const spinner = message => `<div class="so-loading" role="status"><span class="spinner" aria-hidden="true"></span>${esc(message)}</div>`;
  const percentOf = (amount,bp) => Math.floor(amount/10000)*bp+Math.floor(((amount%10000)*bp+5000)/10000);
  const currentUser = () => UMAuth.user?.id || '';
  const state = {uid:'',ready:false,loading:false,distributorRefreshing:null,view:'new',masters:null,cart:[],form:{customerCode:'',poNumber:'',deliveryDate:'',shippingAddress:'',remarks:''},query:'',addQuantity:1,
    catalogue:null,matrixDraft:new Map(),matrixGroups:new Map(),editRevision:0,
    pending:null,reviewing:false,submitting:false,success:null,masterRun:0,detailRun:0,history:{filters:{},page:1,size:25,result:null,run:0,loading:false}};
  const initialForm = () => ({customerCode:'',poNumber:'',deliveryDate:'',shippingAddress:'',remarks:''});
  const active = () => document.getElementById('tab-punch-sale-order').classList.contains('active');
  const customer = () => state.catalogue ? state.catalogue.customers.get(state.form.customerCode) :
    state.masters?.customers.find(c => c.code === state.form.customerCode);
  const product = sku => state.masters?.products.find(p => p.sku === sku);
  const scoped = selector => root.querySelector(selector);
  const loadingSet = busy => {root.setAttribute('aria-busy',String(busy));};

  function dialog(id,title){
    const el=document.createElement('dialog');el.className='so-dialog';el.setAttribute('aria-labelledby',id);
    el.innerHTML=`<div class="so-dialog-head"><h3 id="${id}" tabindex="-1">${esc(title)}</h3>${button('close','Close','aria-label="Close '+esc(title)+'"')}</div><div class="so-dialog-body" data-so-dialog-body></div><div class="so-dialog-footer" data-so-dialog-footer></div>`;
    document.body.appendChild(el);return el;
  }
  const review=dialog('soReviewTitle','Review primary order'),detail=dialog('soDetailTitle','Order details');
  const bodyOf = el => el.querySelector('[data-so-dialog-body]');
  const footerOf = el => el.querySelector('[data-so-dialog-footer]');

  function header(){
    return `<div class="so-workspace-head"><div class="so-tabs" role="group" aria-label="Primary order workspace">${button('new-tab','New order',`aria-pressed="${state.view==='new'}"`)}${button('history-tab','Order history',`aria-pressed="${state.view==='history'}"`)}</div><div class="so-actions">${button('new-distributor','+ New distributor','',true)}${button('distributor-requests','My distributor requests')}${state.view==='new' ? button('refresh-masters','Refresh distributors & products') : button('refresh-history','Refresh orders')+button('export-history','Export Excel')}</div></div>`;
  }
  function customerInfo(){
    const c=customer();
    return c ? `<div class="so-customer-info"><strong>${esc(c.name)}</strong><span>${esc(c.code)} · ${esc([c.city,c.state].filter(Boolean).join(', '))}</span><p>${esc(c.billingAddress || 'Enter the delivery address below.')}</p><span>${c.gstin ? 'GSTIN '+esc(c.gstin)+' · ' : ''}${esc(c.distributorType || "Distributor")} · TD ${count((c.tdBp || 0)/100)}% on eligible SKUs · CD ${count((c.cdBp || 0)/100)}%</span></div>` : '<p class="so-note">Choose a distributor to apply its approved pricing.</p>';
  }
  function totals(){
    const c=customer(),out={grossPaise:0,discountPaise:0,taxablePaise:0,taxPaise:0,totalPaise:0,totalQty:0,lines:[]};
    for(const item of state.cart){
      const p=product(item.sku);if(!p || !Number.isInteger(item.quantity) || item.quantity<1 || item.quantity>state.masters.limits.quantity)return null;
      const gross=p.unitPricePaise*item.quantity,discount=0,taxable=gross-discount,tax=percentOf(taxable,p.gstBp);
      const line={...item,grossPaise:gross,discountPaise:discount,taxablePaise:taxable,taxPaise:tax,totalPaise:taxable+tax};out.lines.push(line);
      for(const key of ['grossPaise','discountPaise','taxablePaise','taxPaise','totalPaise'])out[key]+=line[key];out.totalQty+=item.quantity;
    }
    return out;
  }
  function summaryMarkup(t){
    if(!t)return problem('Check product availability and quantities before reviewing the order.');
    return `<dl class="so-totals"><div><dt>Product lines</dt><dd>${count(t.lineCount ?? t.lines?.length ?? state.cart.length)}</dd></div><div><dt>Total quantity</dt><dd>${count(t.totalQty)}</dd></div><div><dt>Gross value</dt><dd>${paise(t.grossPaise)}</dd></div><div><dt>Discount</dt><dd>− ${paise(t.discountPaise)}</dd></div><div><dt>Taxable value</dt><dd>${paise(t.taxablePaise)}</dd></div><div><dt>GST</dt><dd>${paise(t.taxPaise)}</dd></div><div class="so-grand-total"><dt>Order value</dt><dd>${paise(t.totalPaise)}</dd></div></dl>`;
  }
  function submittedNotice(){
    return state.success ? `<section class="so-success" role="status"><div><strong>Order ${esc(state.success.orderNo)} submitted</strong><p>${money(state.success.totalAmount)} recorded for processing.</p></div><div class="so-actions">${button('view-order','View order',`data-id="${esc(state.success.id)}"`)}${button('history-tab','Order history')}</div></section>` : '';
  }
  function masterIssues(){
    const m=state.masters;
    return m.issues.length ? `<div class="so-master-notice">${count(m.issues.length)} active master record(s) need correction and are unavailable for ordering.${m.canManage ? '<details><summary>Review master issues</summary><ul>'+m.issues.map(i=>'<li>'+esc(i.sheet+' · '+i.key+' · '+i.message)+'</li>').join('')+'</ul></details>' : ' Contact your administrator if a distributor or product is missing.'}</div>` : '';
  }
  function emptyMasters(){
    const m=state.masters;
    return !m.customers.length || !m.products.length ? `<section class="so-panel">${empty(!m.customers.length ? 'No active distributors assigned' : 'No orderable products yet',!m.customers.length ? 'Ask your administrator to add active distributors and assign your user ID and state.' : 'Ask your administrator to add active product variants with a unit price and GST percentage.')}</section>` : '';
  }

  const matrixTotalsKeys = [
    'grossPaise', 'standardDiscountPaise', 'tdDiscountPaise', 'additionalDiscountPaise', 'cdDiscountPaise', 'cdEligiblePaise', 'discountPaise',
    'taxablePaise', 'taxPaise', 'totalPaise', 'totalQty', 'lineCount'
  ];
  const matrixFields = [
    ['customerCode', 'Distributor', 'select', true],
    ['poNumber', 'Customer PO reference', 'text', false, 120],
    ['deliveryDate', 'Requested delivery date', 'date', false],
    ['shippingAddress', 'Delivery address', 'textarea', true, 1000],
    ['remarks', 'Order remarks', 'textarea', false, 2000]
  ];
  const matrixDefaultLabels = { mrp:'MRP', rate:'Rate', gst:'GST', lineNotes:'Line remarks' };
  const usualSizes = ['xxxs','xxs','xs','s','m','l','xl','xxl','xxxl','xxxxl','xxxxxl'];
  const sizeSort = new Intl.Collator('en-IN', { numeric:true, sensitivity:'base' });
  const percentFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits:2 });
  const showBp = value => percentFormat.format(Number(value || 0) / 100) + '%';
  function ratioBp(amount, basis) {
    if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(basis) || basis <= 0) return 0;
    const divisor = BigInt(basis);
    return Number((BigInt(amount) * 10000n + divisor / 2n) / divisor);
  }
  const matrixMode = () => state.masters?.matrix?.version === 2;
  const blankMatrixTotals = () => Object.fromEntries(matrixTotalsKeys.map(key => [key, 0]));
  const fieldSettings = (key, label = matrixDefaultLabels[key], mandatory = false) =>
    state.masters.matrix.settings[key] || { label, visible:true, mandatory, defaultValue:'', order:100 };

  function compareSizes(left, right) {
    if (!left || !right) return Number(!left) - Number(!right);
    const l = usualSizes.indexOf(left), r = usualSizes.indexOf(right);
    if (l >= 0 && r >= 0) return l - r;
    if ((l >= 0) !== (r >= 0)) return l >= 0 ? -1 : 1;
    return sizeSort.compare(left, right);
  }

  function buildMatrixCatalogue(masters) {
    const groups = new Map(), variants = new Map(), labels = new Map(), customers = new Map();
    for (const customer of masters.customers) customers.set(customer.code, customer);
    for (const variant of masters.products) {
      const key = norm(variant.code), size = norm(variant.size), sku = norm(variant.sku);
      if (!groups.has(key)) groups.set(key, { key, code:variant.code, name:variant.name, sizes:new Map(), search:[], slabs:[] });
      const group = groups.get(key);
      if (!group.sizes.has(size)) group.sizes.set(size, []);
      group.sizes.get(size).push(variant);
      group.search.push(variant.code, variant.name, variant.sku, variant.size, variant.color);
      if (!labels.has(size)) labels.set(size, variant.size || 'Standard');
      variants.set(sku, { variant, group, size });
    }
    for (const group of groups.values()) group.search = group.search.map(norm).join('\n');
    for (const slab of masters.matrix.slabs) groups.get(norm(slab.productCode))?.slabs.push(slab);
    for (const group of groups.values()) group.slabs.sort((left,right) => right.minQty - left.minQty || right.priority - left.priority);
    return { groups, variants, labels, customers };
  }

  function matrixDefaults(previous = {}) {
    const next = {};
    for (const [key, label, , mandatory] of matrixFields) {
      const setting = fieldSettings(key, label, mandatory);
      next[key] = previous[key] ?? String(setting.defaultValue ?? '');
    }
    if (previous.deliveryDate == null && next.deliveryDate && next.deliveryDate < state.masters.today) next.deliveryDate = '';
    if (!state.catalogue.customers.has(next.customerCode)) next.customerCode = '';
    const distributor = state.catalogue.customers.get(next.customerCode);
    if (previous.shippingAddress == null && !next.shippingAddress && distributor) {
      next.shippingAddress = distributor.shippingAddress || distributor.billingAddress || '';
    }
    return next;
  }

  function matrixDraftLine(variant, value, notes) {
    const quantity = value === '' ? 0 : (/^\d+$/.test(value) ? Number(value) : NaN);
    const valid = Number.isSafeInteger(quantity) && quantity >= 0 && quantity <= state.masters.limits.quantity;
    return { sku:variant.sku, value, quantity:valid ? quantity : null, notes };
  }

  function matrixOrderLines() {
    return [...state.matrixDraft.values()].filter(line => line.quantity !== 0);
  }

  function matrixLineTerms(variant, quantity, standardBp, additionalBp, eligibleQty, tdBp=0, cdBp=0) {
    // The approved SKU master controls TD; blank cells are normalized to true by the server.
    if (variant.tdApplicable === false) tdBp = 0;
    if (variant.cdApplicable === false) cdBp = 0;
    const grossPaise = variant.unitPricePaise * quantity;
    const standardDiscountPaise = 0; // Legacy parameter retained for compatibility.
    const afterStandard = grossPaise - standardDiscountPaise;
    const tdDiscountPaise = percentOf(afterStandard, tdBp);
    const eligibleGross = variant.unitPricePaise * eligibleQty;
    const eligibleNet = eligibleGross;
    const additionalDiscountPaise = percentOf(eligibleNet - percentOf(eligibleNet, tdBp), additionalBp);
    const afterShipper = afterStandard - tdDiscountPaise - additionalDiscountPaise;
    const cdDiscountPaise = percentOf(afterShipper, cdBp);
    const taxablePaise = afterShipper - cdDiscountPaise;
    const taxPaise = percentOf(taxablePaise, variant.gstBp);
    return {
      grossPaise, standardDiscountPaise, tdDiscountPaise, additionalDiscountPaise, cdDiscountPaise, cdEligiblePaise:cdBp ? afterShipper : 0,
      discountPaise:standardDiscountPaise + tdDiscountPaise + additionalDiscountPaise + cdDiscountPaise,
      taxablePaise, taxPaise, totalPaise:taxablePaise + taxPaise, totalQty:quantity, lineCount:1
    };
  }

  function computeMatrixGroup(group) {
    const totals = blankMatrixTotals(), lines = new Map();
    const chosen = [];
    let quantity = 0, invalid = false;
    for (const variants of group.sizes.values()) {
      let sizeSelections = 0;
      for (const variant of variants) {
        const key = norm(variant.sku), line = state.matrixDraft.get(key);
        if (!line || line.quantity === 0) continue;
        sizeSelections++;
        if (line.quantity === null) { invalid = true; continue; }
        quantity += line.quantity;
        chosen.push({ key, variant, quantity:line.quantity });
      }
      if (sizeSelections > 1) invalid = true;
    }
    const eligible = [];
    const standardBp = 0;
    for (const line of chosen) {
      const slab = group.slabs.find(row => line.quantity >= row.minQty) || null;
      const additionalBp = slab?.discountBp || 0;
      const shipperCount = slab ? Math.floor(line.quantity / slab.minQty) : 0;
      const eligibleQty = slab ? shipperCount * slab.minQty : 0;
      if (slab) eligible.push({size:line.variant.size || "Standard", slab, shipperCount, eligibleQty, looseQty:line.quantity-eligibleQty});
      const terms = matrixLineTerms(line.variant, line.quantity, standardBp, additionalBp, eligibleQty, customer()?.tdBp || 0, customer()?.cdBp || 0);
      lines.set(line.key, terms);
      for (const key of matrixTotalsKeys) totals[key] += terms[key];
    }
    return { totals, lines, quantity, eligible, invalid };
  }

  function updateMatrixGroup(key) {
    const group = state.catalogue.groups.get(key);
    if (!group) return;
    const current = computeMatrixGroup(group);
    if (current.quantity || current.invalid) state.matrixGroups.set(key, current);
    else state.matrixGroups.delete(key);
  }

  function updateAllMatrixGroups() {
    state.matrixGroups.clear();
    const keys = new Set();
    for (const line of matrixOrderLines()) {
      const match = state.catalogue.variants.get(norm(line.sku));
      if (match) keys.add(match.group.key);
    }
    for (const key of keys) updateMatrixGroup(key);
  }

  function matrixGroupSlabText(current) {
    return current?.eligible?.length ? current.eligible.map(e => e.size + ": " + e.shipperCount + " case(s), " + e.eligibleQty + " eligible, " + e.looseQty + " loose · " + showBp(e.slab.discountBp)).join(" · ") : "No shipper discount";
  }

  function matrixSlabText(slab) {
    return slab ? count(slab.minQty) + ' pcs/case · ' + showBp(slab.discountBp) + ' shipper discount' : 'No shipper discount';
  }

  function matrixTotals() {
    const selected = matrixOrderLines(), totals = blankMatrixTotals();
    let error = '';
    if (selected.length > state.masters.limits.lines) error = 'Reduce the order to ' + count(state.masters.limits.lines) + ' product lines.';
    for (const line of selected) {
      if (!state.catalogue.variants.has(norm(line.sku))) error ||= 'Remove unavailable products from the order.';
      if (line.quantity === null) error ||= 'Enter whole quantities from 0 to ' + count(state.masters.limits.quantity) + '.';
    }
    for (const group of state.matrixGroups.values()) {
      if (group.invalid) error ||= 'Choose a single SKU for each product and size.';
    }
    const priced = [...state.matrixGroups.values()].flatMap(group => [...group.lines.entries()]).sort((a,b)=>a[0]<b[0]?-1:1);
    let running=0, allocated=0;
    const cdBp=customer()?.cdBp || 0;
    for (const [sku,terms] of priced) {
      const base=terms.grossPaise-terms.standardDiscountPaise-terms.tdDiscountPaise-terms.additionalDiscountPaise;
      const variant=state.catalogue.variants.get(sku).variant;
      const eligible=cdBp && variant.cdApplicable!==false;
      terms.cdEligiblePaise=eligible ? base : 0;
      if (eligible) {
        running+=base;
        const next=percentOf(running,cdBp);
        terms.cdDiscountPaise=next-allocated; allocated=next;
      } else terms.cdDiscountPaise=0;
      terms.discountPaise=terms.standardDiscountPaise+terms.tdDiscountPaise+terms.additionalDiscountPaise+terms.cdDiscountPaise;
      terms.taxablePaise=base-terms.cdDiscountPaise;
      terms.taxPaise=percentOf(terms.taxablePaise,variant.gstBp);
      terms.totalPaise=terms.taxablePaise+terms.taxPaise;
      for (const key of matrixTotalsKeys) totals[key]+=terms[key];
    }
    if (matrixTotalsKeys.some(key => !Number.isSafeInteger(totals[key]))) error ||= 'The order total exceeds the supported range.';
    return { totals, error };
  }

  function matrixSummaryValues(totals, standardBp) {
    const { grossPaise, standardDiscountPaise, additionalDiscountPaise, discountPaise } = totals;
    const approvedBp = standardBp ?? ratioBp(standardDiscountPaise, grossPaise);
    const additionalBp = ratioBp(additionalDiscountPaise, grossPaise - standardDiscountPaise - (totals.tdDiscountPaise || 0));
    const combinedBp = totals.combinedDiscountBp ?? ratioBp(discountPaise, grossPaise);
    const discount = (value, bp) => value == null ? '—' : '− ' + paise(value) + ' (' + showBp(bp) + ')';
    return {
      lineCount:count(totals.lineCount), totalQty:count(totals.totalQty), grossPaise:paise(grossPaise),
      standardDiscountPaise:discount(standardDiscountPaise, approvedBp),
      tdDiscountPaise:totals.tdDiscountPaise == null ? "—" : "− " + paise(totals.tdDiscountPaise),
      beforeCdPaise:totals.cdDiscountPaise == null ? '—' : paise(totals.taxablePaise + totals.cdDiscountPaise),
      cdEligiblePaise:totals.cdEligiblePaise == null ? '—' : paise(totals.cdEligiblePaise),
      cdDiscountPaise:totals.cdDiscountPaise == null ? '—' : '− ' + paise(totals.cdDiscountPaise) + (totals.cdDiscountPaise > 0 ? ' (2%)' : ''),
      additionalDiscountPaise:discount(additionalDiscountPaise, additionalBp),
      discountPaise:discount(discountPaise, combinedBp), taxablePaise:paise(totals.taxablePaise),
      taxPaise:paise(totals.taxPaise), totalPaise:paise(totals.totalPaise)
    };
  }

  function matrixSummaryMarkup(totals, standardBp, legacy = false, showStandard = false) {
    const labels = {
      lineCount:'Product lines', totalQty:'Total quantity', grossPaise:'Gross value', standardDiscountPaise:'Standard discount', tdDiscountPaise:'TD (Trade Discount)',
      additionalDiscountPaise:legacy ? 'Additional quantity discount' : 'Shipper discount', beforeCdPaise:'Subtotal before CD', cdEligiblePaise:'CD eligible value', cdDiscountPaise:'CD (Bill-level)', discountPaise:'Total discount', taxablePaise:'Taxable value',
      taxPaise:'GST amount', totalPaise:'Order value'
    };
    const values = matrixSummaryValues(totals, standardBp);
    return '<dl class="so-totals">' + Object.entries(labels).filter(([key]) => key === "standardDiscountPaise" ? showStandard : key === "beforeCdPaise" ? totals.cdDiscountPaise != null : totals[key] != null || !["tdDiscountPaise","cdDiscountPaise","cdEligiblePaise"].includes(key)).map(([key,label]) =>
      '<div' + (key === 'totalPaise' ? ' class="so-grand-total"' : '') + '><dt>' + label +
      '</dt><dd data-so-total="' + key + '">' + esc(values[key]) + '</dd></div>'
    ).join('') + '</dl>';
  }

  function matrixFieldMarkup(definition) {
    const [key, label, type, mandatory, limit] = definition;
    const config = fieldSettings(key, label, mandatory);
    if (!config.visible && key !== 'customerCode') return '';
    const value = state.form[key] || '';
    const required = config.mandatory || key === 'customerCode' ? ' required' : '';
    let control;
    if (type === 'select') {
      const choices = state.masters.customers.map(c => [c.code, c.code + ' · ' + c.name + ' · ' + c.state]);
      control = '<select name="customerCode"' + required + '>' + optionList(choices, value, 'Select distributor') + '</select>';
    } else if (type === 'textarea') {
      control = '<textarea name="' + key + '" maxlength="' + limit + '" rows="' + (key === 'shippingAddress' ? 3 : 2) + '"' + required + '>' + esc(value) + '</textarea>';
    } else {
      const attributes = type === 'date' ? ' min="' + esc(state.masters.today) + '" max="2099-12-31"' : ' maxlength="' + limit + '"';
      control = '<input name="' + key + '" type="' + type + '" value="' + esc(value) + '"' + attributes + required + '>';
    }
    return '<label' + (type === 'textarea' ? ' class="so-full"' : '') + '>' + esc(config.label || label) + control + '</label>';
  }

  function renderMatrixNew() {
    const m = state.masters;
    const fields = [...matrixFields].sort((a,b) => fieldSettings(a[0],a[1],a[3]).order - fieldSettings(b[0],b[1],b[3]).order)
      .map(matrixFieldMarkup).join('');
    root.innerHTML = header() + submittedNotice() + masterIssues() + emptyMasters() +
      '<form id="soOrderForm" autocomplete="off"><div class="so-order-layout so-matrix-layout"><div class="so-order-main">' +
      '<section class="so-panel"><div class="so-panel-head"><h3>Distributor &amp; delivery</h3><span class="so-pill">Primary order</span></div>' +
      '<div class="so-fields">' + fields + '<label>Punched by<input value="' + esc(UMAuth.user?.name || UMAuth.user?.id) +
      '" readonly aria-readonly="true"></label><div class="so-full" data-so-customer-info>' + customerInfo() + '</div></div></section>' +
      '<section class="so-panel"><div class="so-panel-head"><h3>Product matrix</h3></div><div class="so-matrix-search">' +
      '<label>Find a product<input name="productSearch" type="search" value="' + esc(state.query) +
      '" placeholder="Product code, name, SKU, size or colour"></label></div>' +
      '<p class="so-note">Enter whole quantities in the size columns. If a size has several SKUs, clear the selected quantity to choose another.</p>' +
      '<div data-so-product-results></div></section>' +
      '<section class="so-panel"><div class="so-panel-head"><h3>Order items</h3>' + button('reset-order','Reset order') +
      '</div><div data-so-cart></div></section></div>' +
      '<aside class="so-summary so-panel"><h3>Order summary</h3><div data-so-summary>' + matrixSummaryMarkup(blankMatrixTotals()) +
      '</div><p class="so-error so-matrix-error" data-so-matrix-error role="alert" hidden></p>' +
      '<p class="so-note">Approved TD on eligible SKUs, then complete SKU shipper discount, then CD (2% if eligible), then GST.</p>' +
      '<button class="so-btn so-primary so-review-btn" type="submit"' + (!m.customers.length || !m.products.length ? ' disabled' : '') +
      '>Review order</button><p class="so-note">Prices and discounts are verified when you review.</p></aside></div><div data-so-form-message></div></form>';
    renderMatrixProducts();
    renderMatrixCart();
    renderMatrixTotals();
  }

  function matrixPriceMarkup(variant) {
    const rows = [
      ['mrp', variant.mrpPaise == null || variant.mrpPaise === '' ? '—' : paise(variant.mrpPaise)],
      ['rate', paise(variant.unitPricePaise)],
      ['gst', showBp(variant.gstBp)]
    ];
    return rows.filter(([key]) => fieldSettings(key).visible).map(([key,value]) =>
      '<span><b>' + esc(fieldSettings(key).label || matrixDefaultLabels[key]) + '</b> ' + esc(value) + '</span>'
    ).join('') + (variant.tdApplicable === false ? '<span><b>TD</b> Not applicable</span>' : '');
  }

  function matrixVariantMarkup(variant, sizeKey, blocked) {
    const sku = norm(variant.sku), line = state.matrixDraft.get(sku), invalid = line?.quantity === null;
    const label = 'Quantity for ' + [variant.code, variant.size || 'Standard', variant.color, variant.sku].filter(Boolean).join(' ');
    return '<div class="so-matrix-variant"><span class="so-matrix-sku">' + esc(variant.color ? variant.color + ' · ' + variant.sku : variant.sku) +
      '</span><div class="so-matrix-prices">' + matrixPriceMarkup(variant) + '</div><input type="text" name="matrixQuantity" ' +
      'class="so-quantity" inputmode="numeric" autocomplete="off" maxlength="' + (String(state.masters.limits.quantity).length + 1) +
      '" aria-label="' + esc(label) + '" data-sku="' + esc(variant.sku) + '" data-size-key="' + esc(sizeKey) +
      '" value="' + esc(line?.value || '') + '"' +
      (invalid ? ' aria-invalid="true"' : '') +
      (blocked ? ' disabled title="Clear the selected SKU quantity to choose this SKU."' : '') + '></div>';
  }

  function renderMatrixProducts() {
    const box = scoped('[data-so-product-results]');
    if (!box) return;
    const query = norm(state.query);
    const matching = [...state.catalogue.groups.values()].filter(group => !query || group.search.includes(query));
    const shown = matching.slice(0, 12), sizes = new Set();
    for (const group of shown) for (const size of group.sizes.keys()) sizes.add(size);
    const columns = Array.from(sizes).sort(compareSizes);
    if (!shown.length) { box.innerHTML = empty('No matching products', 'Try a product code, name, SKU or size.'); return; }
    box.innerHTML = '<div class="so-product-count so-note">' + count(matching.length) +
      (matching.length === 1 ? ' matching product' : ' matching products') +
      (matching.length > shown.length ? ' · Refine your search to see more.' : '') + '</div>' +
      '<div class="so-table-scroll so-matrix-scroll" role="region" tabindex="0" aria-label="Product size matrix">' +
      '<table class="so-table so-matrix" data-so-matrix><thead><tr><th scope="col">Product</th>' +
      columns.map(size => '<th scope="col">' + esc(state.catalogue.labels.get(size)) + '</th>').join('') +
      '</tr></thead><tbody>' + shown.map(group => {
        const current = state.matrixGroups.get(group.key);
        return '<tr data-product-code="' + esc(group.code) + '" data-so-product-key="' + esc(group.key) + '">' +
          '<th scope="row"><strong>' + esc(group.code) + '</strong><small>' + esc(group.name) + '</small>' +
          '<small data-so-product-qty>' + count(current?.quantity || 0) + ' selected</small><small data-so-product-slab>' +
          esc(matrixGroupSlabText(current)) + '</small></th>' + columns.map(size => {
            const variants = group.sizes.get(size);
            if (!variants) return '<td class="so-matrix-na" aria-label="Unavailable">—</td>';
            return '<td>' + variants.map(variant => matrixVariantMarkup(variant, size,
              variants.some(other => other !== variant && matrixSelected(other.sku)) && !matrixSelected(variant.sku)
            )).join('') + '</td>';
          }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function matrixSelected(sku) {
    const line = state.matrixDraft.get(norm(sku));
    return !!line && line.quantity !== 0;
  }

  function renderMatrixCart() {
    const box = scoped('[data-so-cart]');
    if (!box) return;
    const rows = matrixOrderLines(), notes = fieldSettings('lineNotes');
    if (!rows.length) { box.innerHTML = empty('Your order is empty','Enter quantities in the product matrix.'); return; }
    box.innerHTML = '<div class="so-table-scroll" role="region" tabindex="0" aria-label="Order items"><table class="so-table">' +
      '<thead><tr><th scope="col">Product / variant</th><th scope="col">Quantity</th><th scope="col">Line value</th>' +
      (notes.visible ? '<th scope="col">' + esc(notes.label || 'Line remarks') + '</th>' : '') + '<th scope="col">Action</th></tr></thead><tbody>' +
      rows.map(line => {
        const key = norm(line.sku), match = state.catalogue.variants.get(key), variant = match?.variant;
        const total = match && state.matrixGroups.get(match.group.key)?.lines.get(key);
        return '<tr data-so-matrix-line="' + esc(key) + '"><td><strong>' + esc(variant?.name || line.sku) +
          '</strong><small>' + esc(variant ? [variant.code,variant.size || 'Standard',variant.color,variant.sku].filter(Boolean).join(' · ') :
            'Product unavailable. Remove this SKU or refresh the masters.') + '</small></td><td data-so-draft-qty>' +
          esc(line.quantity == null ? 'Check quantity' : count(line.quantity)) + '</td><td data-so-draft-amount>' +
          (total ? paise(total.totalPaise) : '—') + '</td>' + (notes.visible ?
            '<td><input class="so-line-remarks" name="lineNotes" data-sku="' + esc(line.sku) + '" maxlength="300" value="' + esc(line.notes) +
            '" aria-label="' + esc(notes.label || 'Line remarks') + ' for ' + esc(line.sku) + '"' + (notes.mandatory && line.quantity > 0 ? ' required' : '') + '></td>' : '') +
          '<td>' + button('remove-product','Remove','data-sku="' + esc(line.sku) + '" aria-label="Remove ' + esc(line.sku) + '"') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function refreshMatrixProductRow(groupKey) {
    const row = [...root.querySelectorAll('[data-so-product-key]')].find(node => node.dataset.soProductKey === groupKey);
    if (!row) return;
    const group = state.catalogue.groups.get(groupKey), current = state.matrixGroups.get(groupKey);
    row.querySelector('[data-so-product-qty]').textContent = count(current?.quantity || 0) + ' selected';
    row.querySelector('[data-so-product-slab]').textContent = matrixGroupSlabText(current);
    for (const input of row.querySelectorAll('[name="matrixQuantity"]')) {
      const key = norm(input.dataset.sku), line = state.matrixDraft.get(key);
      const blocked = !matrixSelected(key) && group.sizes.get(input.dataset.sizeKey).some(variant => matrixSelected(variant.sku));
      input.disabled = blocked;
      if (blocked) input.title = 'Clear the selected SKU quantity to choose this SKU.';
      else input.removeAttribute('title');
      if (line?.quantity === null) input.setAttribute('aria-invalid','true');
      else input.removeAttribute('aria-invalid');
    }
  }

  function renderMatrixTotals(groupKey) {
    const { totals, error } = matrixTotals();
    const values = matrixSummaryValues(totals, customer()?.discountBp);
    for (const node of root.querySelectorAll('[data-so-summary] [data-so-total]')) {
      const value = error ? '—' : values[node.dataset.soTotal];
      if (node.textContent !== value) node.textContent = value;
    }
    const message = scoped('[data-so-matrix-error]');
    message.hidden = !error;
    if (message.textContent !== error) message.textContent = error;
    for (const row of root.querySelectorAll('[data-so-matrix-line]')) {
      const key = row.dataset.soMatrixLine, match = state.catalogue.variants.get(key);
      // CD allocation can affect other SKU lines; update every visible line.
      const line = state.matrixDraft.get(key), terms = match && state.matrixGroups.get(match.group.key)?.lines.get(key);
      row.querySelector('[data-so-draft-qty]').textContent = line?.quantity == null ? 'Check quantity' : count(line.quantity);
      row.querySelector('[data-so-draft-amount]').textContent = terms ? paise(terms.totalPaise) : '—';
    }
  }

  function changeMatrixQuantity(input) {
    const key = norm(input.dataset.sku), match = state.catalogue.variants.get(key);
    if (!match || input.disabled) return;
    const old = state.matrixDraft.get(key);
    const value = input.value;
    const notes = old?.notes ?? String(fieldSettings('lineNotes').defaultValue ?? '');
    state.matrixDraft.set(key, matrixDraftLine(match.variant, value, notes));
    state.editRevision++;
    updateMatrixGroup(match.group.key);
    refreshMatrixProductRow(match.group.key);
    if ((!old || old.quantity === 0) !== (state.matrixDraft.get(key).quantity === 0)) renderMatrixCart();
    renderMatrixTotals(match.group.key);
  }

  function removeMatrixLine(sku) {
    const key = norm(sku);
    const match = state.catalogue.variants.get(key);
    if (!state.matrixDraft.delete(key)) return;
    state.editRevision++;
    if (match) {
      updateMatrixGroup(match.group.key);
      const input = [...root.querySelectorAll('[name="matrixQuantity"]')].find(node => norm(node.dataset.sku) === key);
      if (input) input.value = '';
      refreshMatrixProductRow(match.group.key);
    }
    renderMatrixCart();
    renderMatrixTotals(match?.group.key);
  }

  function matrixInput() {
    const result = {};
    for (const [key,label,,mandatory] of matrixFields) {
      if (key === 'customerCode' || fieldSettings(key,label,mandatory).visible) result[key] = state.form[key] || '';
    }
    const notesVisible = fieldSettings('lineNotes').visible;
    result.items = matrixOrderLines().map(line => ({
      sku:state.catalogue.variants.get(norm(line.sku))?.variant.sku || line.sku, quantity:line.quantity, notes:notesVisible ? line.notes : ''
    }));
    return result;
  }

  function pricedTable(label, columns, rows) {
    return '<div class="so-table-scroll" role="region" tabindex="0" aria-label="' + esc(label) +
      '"><table class="so-table so-pricing-table"><thead><tr>' + columns.map(([title]) => '<th scope="col">' + esc(title) + '</th>').join('') +
      '</tr></thead><tbody>' + rows.map(row => '<tr>' + columns.map(([,value]) => '<td>' + value(row) + '</td>').join('') + '</tr>').join('') +
      '</tbody></table></div>';
  }

  const quotePaise = value => value == null || value === '' ? '—' : paise(value);
  const savedMoney = value => value == null || value === '' ? '—' : money(value);
  const savedPct = value => value == null || value === '' ? '—' : showBp(Number(value) * 100);

  function matrixQuoteBreakdown(quote) {
    const columns = [
      ['Product code', i => esc(i.code)],
      ['Product name', i => esc(i.name) + (i.notes ? '<small>' + esc(i.notes) + '</small>' : '')],
      ['Size / colour', i => esc([i.size || 'Standard',i.color].filter(Boolean).join(' · '))],
      ['SKU', i => esc(i.sku)],
      ['Quantity', i => count(i.quantity) + ' ' + esc(i.unit)]
    ];
    if (fieldSettings('mrp').visible) columns.push([fieldSettings('mrp').label, i => quotePaise(i.mrpPaise)]);
    if (fieldSettings('rate').visible) columns.push([fieldSettings('rate').label, i => quotePaise(i.unitPricePaise)]);
    columns.push(
      ...(Number(quote.version)<6 ? [['Standard discount %', i => showBp(i.standardDiscountBp)], ['Standard discount amount', i => quotePaise(i.standardDiscountPaise)]] : []),
      ['TD % / amount', i => showBp(i.tdDiscountBp) + ' · ' + quotePaise(i.tdDiscountPaise)],
      ['Complete shippers', i => count(i.shipperCount)],
      ['Eligible qty', i => count(i.eligibleQty)], ['Loose qty', i => count(i.looseQty)],
      ['Shipper discount %', i => showBp(i.additionalDiscountBp)],
      ['Shipper discount amount', i => quotePaise(i.additionalDiscountPaise)]
    );
    if (fieldSettings('gst').visible) columns.push([fieldSettings('gst').label, i => showBp(i.gstBp) + ' · ' + quotePaise(i.taxPaise)]);
    columns.push(['Net line amount', i => quotePaise(i.totalPaise)]);
    const groups = pricedTable('SKU-wise shipper discounts', [
      ['Product code', g => esc(g.productCode)], ['Product name', g => esc(g.productName)],
      ['SKU', g => esc(g.sku || '')], ['Size', g => esc(g.size || 'Standard')], ['SKU quantity', g => count(g.totalQty)], ['Applicable slab', g => esc(matrixSlabText(g.slab))], ['Complete shippers', g => count(g.shipperCount)], ['Eligible qty', g => count(g.eligibleQty)], ['Loose qty', g => count(g.looseQty)]
    ], quote.productGroups || []);
    return '<section class="so-matrix-review"><h4>SKU-wise shipper discounts</h4>' + groups +
      '<h4>Size-wise order lines</h4>' + pricedTable('Reviewed order items', columns, quote.items) + (Number(quote.version)>=5 ? '<p class="so-note">Net line amounts and GST already include the allocated bill-level discount, if applicable. CD is shown once in the order summary.</p>' : '') + '</section>';
  }

  function hasMatrixPricing(response) {
    return Number(response.order.pricingVersion) >= 2 || response.items.some(item =>
      item.additionalDiscountAmount !== '' && item.additionalDiscountAmount != null);
  }

  function savedMatrixBreakdown(items, version) {
    const shipper = Number(version) >= 3;
    return pricedTable('Saved order items', [
      ['Product code', i => esc(i.productCode)],
      ['Product name', i => esc(i.productName) + (i.notes ? '<small>' + esc(i.notes) + '</small>' : '')],
      ['Size / colour', i => esc([i.size || 'Standard',i.color].filter(Boolean).join(' · '))],
      ['SKU', i => esc(i.sku)],
      ['Quantity', i => count(i.quantity) + ' ' + esc(i.unit)],
      ['MRP', i => savedMoney(i.mrp)],
      ['Rate', i => savedMoney(i.unitPrice)],
      ...(Number(version)<6 ? [['Standard discount %', i => savedPct(i.standardDiscountPct)], ['Standard discount amount', i => savedMoney(i.standardDiscountAmount)]] : []),
      ...(Number(version)>=5 ? [['TD % / amount', i => savedPct(i.tdDiscountPct) + ' · ' + savedMoney(i.tdDiscountAmount)]] : []),
      [shipper ? 'Shipper discount %' : 'Additional discount %', i => savedPct(i.additionalDiscountPct)],
      [shipper ? 'Shipper discount amount' : 'Additional discount amount', i => savedMoney(i.additionalDiscountAmount)],
      [shipper ? 'SKU quantity' : 'Product quantity', i => esc(i.productTotalQty ?? '—')],
      ['Applicable slab', i => i.slabMinQty ? esc(count(i.slabMinQty) + (Number(version)>=4?' pcs/case · ':'+ units · ') + savedPct(i.additionalDiscountPct)) : '—'],
      ...(Number(version)>=4 ? [['Complete shippers', i => count(i.shipperCount)], ['Eligible qty', i => count(i.eligibleQty)], ['Loose qty', i => count(i.looseQty)]] : []),
      ['GST', i => savedPct(i.gstPct) + ' · ' + savedMoney(i.taxAmount)],
      ['Net line amount', i => savedMoney(i.lineTotal)]
    ], items) + (Number(version)>=5 ? '<p class="so-note">Net line amounts and GST already include the allocated bill-level discount, if applicable. CD is shown once in the order summary.</p>' : '');
  }

  function savedMatrixSummary(order) {
    const savedPaise = value => value == null || value === '' ? null : Math.round(Number(value) * 100);
    return matrixSummaryMarkup({
      grossPaise:savedPaise(order.grossAmount), standardDiscountPaise:savedPaise(order.standardDiscountAmount),
      tdDiscountPaise:savedPaise(order.tdDiscountAmount), cdDiscountPaise:savedPaise(order.cdDiscountAmount), cdEligiblePaise:savedPaise(order.cdEligibleAmount),
      additionalDiscountPaise:savedPaise(order.additionalDiscountAmount), discountPaise:savedPaise(order.discountAmount),
      taxablePaise:savedPaise(order.taxableAmount), taxPaise:savedPaise(order.taxAmount), totalPaise:savedPaise(order.totalAmount),
      totalQty:order.totalQty, lineCount:order.lineCount, combinedDiscountBp:savedPaise(order.combinedDiscountPct)
    }, undefined, Number(order.pricingVersion) < 3, Number(order.pricingVersion)<6);
  }

  function renderNew(){
    if(matrixMode()) return renderMatrixNew();
    const m=state.masters,f=state.form;
    root.innerHTML=header()+submittedNotice()+masterIssues()+emptyMasters()+`<form id="soOrderForm" autocomplete="off"><div class="so-order-layout"><div class="so-order-main"><section class="so-panel"><div class="so-panel-head"><h3>Distributor & delivery</h3><span class="so-pill">Primary order</span></div><div class="so-fields"><label>Distributor<select name="customerCode" required>${optionList(m.customers.map(c=>[c.code,c.code+' · '+c.name+' · '+c.state]),f.customerCode,'Select distributor')}</select></label><label>Punched by<input value="${esc(UMAuth.user?.name || UMAuth.user?.id)}" readonly aria-readonly="true"></label><div class="so-full" data-so-customer-info>${customerInfo()}</div><label>Customer PO reference<input name="poNumber" maxlength="120" value="${esc(f.poNumber)}" placeholder="Optional"></label><label>Requested delivery date<input name="deliveryDate" type="date" min="${esc(m.today)}" max="2099-12-31" value="${esc(f.deliveryDate)}"></label><label class="so-full">Delivery address<textarea name="shippingAddress" required maxlength="1000" rows="3" placeholder="Enter the delivery address">${esc(f.shippingAddress)}</textarea></label><label class="so-full">Order remarks<textarea name="remarks" maxlength="2000" rows="2" placeholder="Optional delivery or order instructions">${esc(f.remarks)}</textarea></label></div></section>
      <section class="so-panel"><div class="so-panel-head"><div><h3>Add products</h3><p class="so-note">Choose the required SKU, size and colour.</p></div></div><div class="so-product-search"><label>Find a product<input name="productSearch" type="search" value="${esc(state.query)}" placeholder="Product code, name, SKU, size or colour"></label><label>Quantity to add<input name="addQuantity" type="text" inputmode="numeric" maxlength="6" value="${state.addQuantity}"></label></div><div data-so-product-results></div></section>
      <section class="so-panel"><div class="so-panel-head"><h3>Order items</h3>${button('reset-order','Reset order')}</div><div data-so-cart></div></section></div>
      <aside class="so-summary so-panel"><h3>Order summary</h3><div data-so-summary></div><p class="so-note">Prices, discounts and GST come from the approved masters and are verified when you review.</p><button class="so-btn so-primary so-review-btn" type="submit" ${!m.customers.length || !m.products.length ? 'disabled' : ''}>Review order</button><p class="so-note">Submission records the primary order for processing. It does not confirm dispatch.</p></aside></div><div data-so-form-message></div></form>`;
    renderProducts();renderCart();
  }
  function renderProducts(){
    if(matrixMode()) return renderMatrixProducts();
    const box=scoped('[data-so-product-results]');if(!box)return;
    const q=norm(state.query),all=state.masters.products.filter(p=>!q || [p.sku,p.code,p.name,p.size,p.color].some(v=>norm(v).includes(q))),shown=all.slice(0,12);
    box.innerHTML=shown.length ? `<div class="so-product-count so-note">${count(all.length)} matching variants${all.length>shown.length ? ' · refine your search to see more' : ''}</div><div class="so-table-scroll" role="region" tabindex="0" aria-label="Product variants"><table class="so-table"><thead><tr><th>Product / SKU</th><th>Variant</th><th>Unit rate</th><th>GST</th><th>Action</th></tr></thead><tbody>${shown.map(p=>`<tr><td><strong>${esc(p.name)}</strong><small>${esc(p.code+' · '+p.sku)}</small></td><td>${esc([p.size,p.color].filter(Boolean).join(' · ') || 'Standard')}<small>${esc(p.unit)}</small></td><td class="so-number">${paise(p.unitPricePaise)}</td><td class="so-number">${count(p.gstBp/100)}%</td><td>${button('add-product','Add',`data-sku="${esc(p.sku)}" aria-label="Add ${esc(p.name+' '+p.size+' '+p.color+' '+p.sku)}"`)}</td></tr>`).join('')}</tbody></table></div>` : empty('No matching products','Try another product code, name or size.');
  }
  function renderCart(){
    const box=scoped('[data-so-cart]');if(!box)return;
    const t=totals();
    box.innerHTML=state.cart.length ? `<div class="so-table-scroll" role="region" tabindex="0" aria-label="Order items"><table class="so-table"><thead><tr><th>Product / variant</th><th>Quantity</th><th>Unit rate</th><th>Line value</th><th>Remarks</th><th>Action</th></tr></thead><tbody>${state.cart.map(item=>{
      const p=product(item.sku),line=t?.lines.find(i=>i.sku===item.sku);
      return `<tr data-so-cart-row="${esc(item.sku)}"><td><strong>${esc(p?.name || item.sku)}</strong><small>${esc(p ? p.code+' · '+[p.size,p.color].filter(Boolean).join(' · ')+' · '+item.sku : 'Product unavailable. Refresh the masters.')}</small></td><td><input class="so-quantity" type="number" name="quantity" data-sku="${esc(item.sku)}" min="1" max="${state.masters.limits.quantity}" step="1" value="${item.quantity}" required aria-label="Quantity for ${esc(item.sku)}"><small>${esc(p?.unit || '')}</small></td><td class="so-number">${p ? paise(p.unitPricePaise) : 'Unavailable'}</td><td class="so-number" data-so-line-total>${line ? paise(line.totalPaise) : 'Check quantity'}</td><td><input class="so-line-remarks" name="lineNotes" data-sku="${esc(item.sku)}" maxlength="300" value="${esc(item.notes)}" aria-label="Remarks for ${esc(item.sku)}" placeholder="Optional"></td><td>${button('remove-product','Remove',`data-sku="${esc(item.sku)}"`)}</td></tr>`;
    }).join('')}</tbody></table></div>` : empty('Your order is empty','Find a product above and select Add.');
    refreshTotals();
  }
  function refreshTotals(){
    const t=totals(),box=scoped('[data-so-summary]');if(box)box.innerHTML=summaryMarkup(t);
    root.querySelectorAll('[data-so-cart-row]').forEach(row=>{const line=t?.lines.find(i=>i.sku===row.dataset.soCartRow);row.querySelector('[data-so-line-total]').textContent=line ? paise(line.totalPaise) : 'Check quantity';});
  }
  function addProduct(sku){
    const quantity=Number(scoped('[name="addQuantity"]').value),p=product(sku);
    if(!p || !Number.isInteger(quantity) || quantity<1 || quantity>state.masters.limits.quantity){showToast('Enter a valid whole quantity to add.','error');return;}
    const item=state.cart.find(i=>i.sku===sku);
    if(item && item.quantity+quantity>state.masters.limits.quantity){showToast('This SKU exceeds the quantity limit.','error');return;}
    if(!item && state.cart.length>=state.masters.limits.lines){showToast('This order already has the maximum number of product lines.','error');return;}
    if(item)item.quantity+=quantity;else state.cart.push({sku,quantity,notes:''});state.success=null;renderCart();showToast(p.name+' added.','success');
  }
  function orderInput(){return {...state.form,items:state.cart.map(i=>({sku:i.sku,quantity:i.quantity,notes:i.notes}))};}
  function uuid(){return [...crypto.getRandomValues(new Uint8Array(16))].map(n=>n.toString(16).padStart(2,'0')).join('');}
  function quoteTable(quote){
    return `<div class="so-table-scroll" role="region" tabindex="0" aria-label="Reviewed order items"><table class="so-table"><thead><tr><th>SKU / Product</th><th>Size / colour</th><th>Qty</th><th>Rate</th><th>Discount</th><th>GST</th><th>Line total</th></tr></thead><tbody>${quote.items.map(i=>`<tr><td><strong>${esc(i.name)}</strong><small>${esc(i.sku)}</small>${i.notes ? '<small>'+esc(i.notes)+'</small>' : ''}</td><td>${esc([i.size,i.color].filter(Boolean).join(' · ') || 'Standard')}</td><td class="so-number">${count(i.quantity)} ${esc(i.unit)}</td><td class="so-number">${paise(i.unitPricePaise)}</td><td class="so-number">${count(i.discountBp/100)}%</td><td class="so-number">${count(i.gstBp/100)}%</td><td class="so-number">${paise(i.totalPaise)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  async function reviewOrder(){
    if(state.reviewing || state.submitting || state.pending?.uncertain)return;
    const form=scoped('#soOrderForm');if(!form || !form.reportValidity())return;
    const useMatrix=matrixMode(), items=useMatrix ? matrixOrderLines() : state.cart;
    if(!items.length){showToast('Add at least one product before reviewing.','error');return;}
    const message=scoped('[data-so-form-message]');
    const issue=useMatrix ? matrixTotals().error : (!totals() ? 'Check all product quantities and availability.' : '');
    if(issue){message.innerHTML=problem(issue);showToast(issue,'error');return;}
    const revision=state.editRevision;
    state.reviewing=true;const trigger=form.querySelector('button[type="submit"]');setButtonBusy(trigger,true);message.innerHTML=spinner('Verifying distributor, products and prices…');
    try{
      const response=await api('orderQuote',{input:useMatrix ? matrixInput() : orderInput()});
      if(state.view!=='new' || !active())return;
      if((Number(response.quote.version) >= 2) !== useMatrix || (useMatrix && Number(response.quote.version) !== 6)){
        state.reviewing=false;
        await refreshMasters();
        showToast('Order configuration changed. Review the current order again.','error');
        return;
      }
      if(useMatrix && revision!==state.editRevision){
        message.innerHTML=problem('The order changed during verification. Review it again to use the latest quantities and details.');
        return;
      }
      state.pending={payload:{input:response.input,quote:response.quote,proof:response.proof,expiresAt:response.expiresAt,requestId:uuid()},uncertain:false};
      const q=response.quote;
      bodyOf(review).innerHTML=`<section class="so-review-customer"><div><span class="so-eyebrow">Primary order · ${esc(date(q.orderDate))}</span><h4>${esc(q.customer.name)}</h4><p>${esc(q.customer.code+' · '+[q.customer.city,q.customer.state].filter(Boolean).join(', '))}</p></div><div><strong>Deliver to</strong><p class="so-prewrap">${esc(q.shippingAddress)}</p>${q.deliveryDate ? '<p>Requested: '+esc(date(q.deliveryDate))+'</p>' : ''}</div></section>${q.poNumber ? '<p>Customer PO: '+esc(q.poNumber)+'</p>' : ''}${useMatrix && Number(q.version) >= 2 ? matrixQuoteBreakdown(q) : quoteTable(q)}<div class="so-review-summary">${useMatrix && Number(q.version) >= 2 ? matrixSummaryMarkup(q.totals,0) : summaryMarkup(q.totals)}</div>${q.remarks ? '<div class="so-prewrap"><strong>Order remarks</strong><p>'+esc(q.remarks)+'</p></div>' : ''}<p class="so-note">These products, quantities and prices will be recorded with your order.</p><div data-so-review-message></div>`;
      footerOf(review).innerHTML=button('back-review','Back to edit')+button('submit-order','Submit order','',true);
      if(active() && !review.open)review.showModal();
    }catch(e){if(message.isConnected){message.innerHTML=problem(e.message);showToast(e.message,'error');}}
    finally{state.reviewing=false;setButtonBusy(trigger,false);if(message.querySelector('.so-loading'))message.replaceChildren();}
  }
  async function submitOrder(){
    const pending=state.pending;if(!pending || state.submitting)return;
    state.submitting=true;review.setAttribute('aria-busy','true');review.querySelectorAll('button').forEach(b=>b.disabled=true);review.querySelector('[data-so-review-message]').innerHTML=spinner('Saving your order…');
    try{
      const result=await api('orderSubmit',pending.payload);pending.uncertain=false;state.success=result;state.pending=null;review.close();clearOrderDraft();state.history.result=null;renderNew();showToast('Order '+result.orderNo+' submitted.','success');
    }catch(e){
      const definitive=['INVALID','QUOTE_EXPIRED','PRICE_CHANGED','CUSTOMER_UNAVAILABLE','PRODUCT_UNAVAILABLE','FORBIDDEN','ORDER_SETUP','MASTER_INVALID','SETTINGS_CHANGED','CONFLICT'].includes(e.code);
      pending.uncertain=!definitive;
      review.querySelector('[data-so-review-message]').innerHTML=problem(e.message)+(pending.uncertain ? '<p class="so-note">Submission is not yet confirmed. Retry this same request to check or finish saving it; do not create a second order.</p>' : '');
      footerOf(review).innerHTML=(pending.uncertain ? '' : button('back-review','Back to edit'))+(['QUOTE_EXPIRED','PRICE_CHANGED','CUSTOMER_UNAVAILABLE','PRODUCT_UNAVAILABLE','MASTER_INVALID','SETTINGS_CHANGED'].includes(e.code) ? button('review-again','Review again','',true) : button('submit-order',pending.uncertain ? 'Retry submission' : 'Submit order','',true));
    }finally{state.submitting=false;review.setAttribute('aria-busy','false');review.querySelectorAll('button').forEach(b=>b.disabled=false);if(state.pending?.uncertain)review.querySelector('.so-dialog-head button').disabled=true;}
  }
  review.addEventListener('cancel',event=>{if(state.submitting || state.pending?.uncertain)event.preventDefault();});
  review.addEventListener('close',()=>{if(!review.open && !state.submitting && !state.pending?.uncertain)state.pending=null;});

  async function refreshMasters(){
    if(state.loading || state.reviewing || state.submitting || state.pending?.uncertain)return;
    const run=++state.masterRun;state.loading=true;loadingSet(true);
    if(!state.ready)root.innerHTML=spinner('Loading approved distributors and products…');
    else root.querySelectorAll('[data-so-action="refresh-masters"]').forEach(b=>b.disabled=true);
    try{
      const result=await api('orderBootstrap');if(run!==state.masterRun || state.uid!==currentUser())return;
      const before=matrixMode();
      state.masters=result;
      if(matrixMode()){
        state.catalogue=buildMatrixCatalogue(result);
        const previous=state.ready ? (before ? state.form : Object.fromEntries(Object.entries(state.form).filter(([,value])=>value))) : {};
        state.form=matrixDefaults(previous);
        if(!before){
          for(const item of state.cart)state.matrixDraft.set(norm(item.sku),{...item,value:String(item.quantity)});
          state.cart=[];
        }
        updateAllMatrixGroups();
      }else{
        if(before)state.cart=matrixOrderLines().map(line=>({sku:line.sku,quantity:line.quantity ?? 0,notes:line.notes}));
        state.catalogue=null;state.matrixDraft.clear();state.matrixGroups.clear();
      }
      state.editRevision++;
      state.ready=true;
      if(state.view==='new')renderNew();else renderHistoryShell();
    }catch(e){
      if(!state.ready)root.innerHTML=problem(e.message)+button('refresh-masters','Retry');else showToast(e.message,'error');
    }finally{if(run===state.masterRun){state.loading=false;loadingSet(false);root.querySelectorAll('[data-so-action="refresh-masters"]').forEach(b=>b.disabled=false);}}
  }
  async function refreshDistributors(code=''){
    if(!state.ready || state.loading || state.reviewing || state.submitting || state.pending?.uncertain) {
      if(code)throw new Error('Please finish the current order review or refresh, then try again.');
      return;
    }
    const user=currentUser(), run=state.masterRun;
    let pending=state.distributorRefreshing;
    if(!pending){
      pending=api('orderApprovedDistributors',{}, {tries:1});
      state.distributorRefreshing=pending;
      pending.finally(()=>{if(state.distributorRefreshing===pending)state.distributorRefreshing=null;}).catch(()=>{});
    }
    const result=await pending;
    if(user!==currentUser()||run!==state.masterRun||state.loading||!state.ready||state.reviewing||state.submitting||state.pending?.uncertain){if(code)throw new Error('Refresh interrupted. Please try again.');return;}
    const hadCustomers=state.masters.customers.length>0;
    state.masters.customers=result.customers;
    state.masters.issues=state.masters.issues.filter(i=>i.sheet!=='Order Distributors').concat(result.issues||[]);
    if(state.catalogue)state.catalogue.customers=new Map(result.customers.map(c=>[c.code,c]));
    const selected=code?result.customers.find(c=>c.code===code):customer();
    if(code&&!selected)throw new Error('This approved distributor is not available within your assigned state. Contact Administration.');
    if(code){
      state.form.customerCode=code;state.form.shippingAddress=selected.shippingAddress||selected.billingAddress||'';
      state.view='new';state.history.run++;state.history.request?.abort();state.history.request=null;state.history.loading=false;
    } else if(!selected)state.form.customerCode='';
    state.editRevision++;
    if(matrixMode())updateAllMatrixGroups();
    // Avoid re-rendering the draft during a normal refresh. Update the dropdown
    // and pricing in place; full render only if the user chose a request to punch.
    if(state.view==='new'&&active()){
      if(code||hadCustomers!==!!result.customers.length){renderNew();return;}
      const el=scoped('[name="customerCode"]'), info=scoped('[data-so-customer-info]');
      if(el){el.innerHTML=optionList(result.customers.map(c=>[c.code,c.code+' · '+c.name+' · '+c.state]),state.form.customerCode,'Select distributor');if(info)info.innerHTML=customerInfo();if(matrixMode()){renderMatrixCart();renderMatrixTotals();}else refreshTotals();
        // If orderable customer availability changed, refresh the existing empty
        // state and review button without touching the saved draft.
        const submit=scoped('#soOrderForm button[type="submit"]');if(submit)submit.disabled=!result.customers.length||!state.masters.products.length;
      }
    }
  }
  const historyMoneyFields = new Set(['standardDiscountAmount','additionalDiscountAmount','tdDiscountAmount','cdDiscountAmount','totalAmount']);
  function historyColumns(items){
    const columns=[['orderNo','Order number'],['orderDate','Order date'],['customerCode','Distributor code'],['customerName','Distributor'],['state','State'],['createdByName','Punched by'],['poNumber','Customer PO'],['lineCount','Lines'],['totalQty','Quantity']];
    if(matrixMode() || items.some(order=>Number(order.pricingVersion)>=2))columns.push(
      ...(items.some(order=>Number(order.pricingVersion)<6 && Number(order.standardDiscountAmount)!==0 && order.standardDiscountAmount!=null && order.standardDiscountAmount!=='') ? [['standardDiscountAmount','Standard discount (INR)']] : []),['additionalDiscountAmount','Additional / shipper discount (INR)'],['combinedDiscountPct','Total discount (%)']
    );
    if(matrixMode() || items.some(order=>Number(order.pricingVersion)>=5))columns.push(['distributorType','Distributor type'],['tdDiscountAmount','TD (INR)'],['cdDiscountAmount','Bill-level CD (INR)']);
    return columns.concat([['totalAmount','Order value (INR)'],['status','Status']]);
  }
  function historyValue(order,key){
    const value=order[key];
    if(value == null || value==='')return '';
    if(key==='orderDate')return date(value);
    if(historyMoneyFields.has(key) || key==='combinedDiscountPct')return Number(value);
    return value;
  }
  function historyDisplayValue(order,key){
    const value=historyValue(order,key);
    if(value==='')return '—';
    if(historyMoneyFields.has(key))return money(value);
    if(key==='combinedDiscountPct')return showBp(value*100);
    return value;
  }
  function renderHistoryShell(refresh = false){
    const h=state.history;
    root.innerHTML=header()+`<form class="so-history-filters" id="soHistoryFilters"><label>Find an order<input name="q" type="search" maxlength="150" placeholder="Order no., distributor, or customer PO" value="${esc(h.filters.q || '')}"></label><label>From order date<input name="from" type="date" value="${esc(h.filters.from || '')}"></label><label>To order date<input name="to" type="date" value="${esc(h.filters.to || '')}"></label><label>State<select name="state">${optionList((h.result?.states || []).map(s=>[s,s]),h.filters.state || '','All permitted states')}</select></label><div class="so-actions"><button class="so-btn so-primary" type="submit">Apply</button>${button('clear-history','Clear')}</div></form><div data-so-history-message></div><div data-so-history-content></div>`;
    if(h.result)renderHistory();
    if(refresh || !h.result)loadHistory();
  }
  function renderHistory(){
    const h=state.history,r=h.result,box=scoped('[data-so-history-content]');if(!box || !r)return;
    const columns=historyColumns(r.items);
    box.innerHTML=`<div class="so-history-kpis"><article><span>Orders</span><strong>${count(r.summary.orders)}</strong></article><article><span>Order value</span><strong>${money(r.summary.totalAmount)}</strong></article><article><span>Quantity ordered</span><strong>${count(r.summary.totalQty)}</strong></article></div>`+(r.items.length ? `<section class="so-panel"><div class="so-panel-head"><h3>Submitted primary orders</h3><p class="so-note">${state.masters.canManage ? 'All orders within your permitted state scope.' : 'Orders submitted by your account.'}</p></div><div class="so-table-scroll" tabindex="0" role="region" aria-label="Primary order history"><table class="so-table"><thead><tr>${columns.map(([,label])=>'<th>'+esc(label)+'</th>').join('')}<th>Action</th></tr></thead><tbody>${r.items.map(o=>'<tr>'+columns.map(([key])=>'<td'+((historyMoneyFields.has(key) || ['totalQty','lineCount','combinedDiscountPct'].includes(key))?' class="so-number"':'')+'>'+(key==='status'?'<span class="so-pill">'+esc(o.status)+'</span>':esc(historyDisplayValue(o,key)))+'</td>').join('')+'<td>'+button('view-order','View order',`data-id="${esc(o.id)}"`)+'</td></tr>').join('')}</tbody></table></div><div class="so-pager"><span class="so-note">${count(r.total)} orders · Page ${r.page} of ${r.pages}</span><div class="so-actions">${button('history-page','Previous',`data-page="${r.page-1}"${r.page<=1?' disabled':''}`)}${button('history-page','Next',`data-page="${r.page+1}"${r.page>=r.pages?' disabled':''}`)}</div></div></section>` : '<section class="so-panel">'+empty('No orders found','Submit a primary order or change the history filters.')+'</section>');
  }
  async function loadHistory(){
    if(state.view!=='history')return;
    const h=state.history,run=++h.run,box=scoped('[data-so-history-content]');if(!box)return;
    h.request?.abort();
    const request=new AbortController();
    h.request=request;
    h.loading=true;box.innerHTML=spinner('Loading order history…');
    root.querySelectorAll('[data-so-action="export-history"],#soHistoryFilters button[type="submit"]').forEach(b=>b.disabled=true);
    try{
      const result=await api('orderList',{filters:h.filters,page:h.page,size:h.size},{signal:request.signal});if(run!==h.run || state.view!=='history')return;
      h.result=result;h.page=result.page;const select=scoped('#soHistoryFilters select');select.innerHTML=optionList(result.states.map(s=>[s,s]),h.filters.state || '','All permitted states');renderHistory();
    }catch(e){if(run===h.run && state.view==='history'){box.innerHTML=problem(e.message)+button('refresh-history','Retry');h.result=null;}}
    finally{if(run===h.run && state.view==='history'){h.loading=false;h.request=null;root.querySelectorAll('[data-so-action="export-history"],#soHistoryFilters button[type="submit"]').forEach(b=>b.disabled=false);}}
  }
  function detailMarkup(response){
    const o=response.order;
    const matrix=hasMatrixPricing(response);
    const lines=matrix ? savedMatrixBreakdown(response.items,o.pricingVersion) : `<div class="so-table-scroll" role="region" tabindex="0" aria-label="Saved order items"><table class="so-table"><thead><tr><th>SKU / Product</th><th>Variant</th><th>Qty</th><th>Rate</th><th>Discount %</th><th>GST %</th><th>Line total</th></tr></thead><tbody>${response.items.map(i=>`<tr><td><strong>${esc(i.productName)}</strong><small>${esc(i.sku)}</small>${i.notes ? '<small>'+esc(i.notes)+'</small>' : ''}</td><td>${esc([i.size,i.color].filter(Boolean).join(' · ') || 'Standard')}</td><td class="so-number">${count(i.quantity)} ${esc(i.unit)}</td><td class="so-number">${money(i.unitPrice)}</td><td class="so-number">${count(i.discountPct)}%</td><td class="so-number">${count(i.gstPct)}%</td><td class="so-number">${money(i.lineTotal)}</td></tr>`).join('')}</tbody></table></div>`;
    const totals=matrix ? savedMatrixSummary(o) : summaryMarkup({grossPaise:Math.round(o.grossAmount*100),discountPaise:Math.round(o.discountAmount*100),taxablePaise:Math.round(o.taxableAmount*100),taxPaise:Math.round(o.taxAmount*100),totalPaise:Math.round(o.totalAmount*100),totalQty:o.totalQty,lineCount:o.lineCount});
    return `<section class="so-review-customer"><div><span class="so-eyebrow">${esc(o.type)} order · ${esc(date(o.orderDate))}</span><h4>${esc(o.customerName)}</h4><p>${esc(o.customerCode+' · '+o.state)}</p><span class="so-pill">${esc(o.status)}</span></div><div><strong>Delivery address</strong><p class="so-prewrap">${esc(o.shippingAddress)}</p>${o.deliveryDate?'<p>Requested: '+esc(date(o.deliveryDate))+'</p>':''}</div></section><p class="so-note">Punched by ${esc(o.createdByName)} · Customer PO: ${esc(o.poNumber || '—')}</p>${lines}<div class="so-review-summary">${totals}</div>${o.remarks ? '<div class="so-prewrap"><strong>Order remarks</strong><p>'+esc(o.remarks)+'</p></div>' : ''}<section class="so-order-audit"><h4>Order activity</h4>${response.history.map(a=>'<p><strong>'+esc(a.activity)+'</strong> · '+esc(a.actorName)+' · '+esc(date(a.at))+'</p>').join('')}</section>`;
  }
  let detailResponse=null;
  async function showOrder(id){
    const run=++state.detailRun;detailResponse=null;detail.querySelector('h3').textContent='Order details';bodyOf(detail).innerHTML=spinner('Loading saved order…');footerOf(detail).innerHTML='';if(!detail.open)detail.showModal();
    try{const response=await api('orderGet',{id});if(run!==state.detailRun || !detail.open)return;detailResponse=response;detail.querySelector('h3').textContent=response.order.orderNo;bodyOf(detail).innerHTML=detailMarkup(response);footerOf(detail).innerHTML=button('download-order','Download order Excel')+button('close','Close');}
    catch(e){if(run===state.detailRun)bodyOf(detail).innerHTML=problem(e.message)+button('view-order','Retry',`data-id="${esc(id)}"`);}
  }
  detail.addEventListener('close',()=>{state.detailRun++;detailResponse=null;});
  async function workbook(name,sheetName,rows){
    await new Promise((resolve,reject)=>{
      const worker=new Worker('./lead-import-worker.js'),timer=setTimeout(()=>finish(new Error('Excel generation took too long. Try fewer orders.')),25000);
      function finish(error,result){clearTimeout(timer);worker.terminate();if(error){reject(error);return;}const url=URL.createObjectURL(new Blob([result.buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);resolve();}
      worker.onmessage=({data})=>data.ok ? finish(null,data) : finish(new Error(data.message));worker.onerror=event=>{event.preventDefault();finish(new Error('The Excel tool could not load. Check the workbook worker files.'));};
      try{worker.postMessage({op:'write',sheetName,rows});}catch(e){finish(e);}
    });
  }
  async function exportHistory(trigger){
    if(state.history.loading)return;setButtonBusy(trigger,true);
    try{const result=await api('orderExport',{filters:{...state.history.filters}});if(!result.items.length){showToast('No matching orders to export.');return;}
      const columns=historyColumns(result.items);await workbook('Primary-orders-'+state.masters.today+'.xlsx','Primary orders',[columns.map(c=>c[1]),...result.items.map(o=>columns.map(([key])=>historyValue(o,key)))]);showToast(count(result.items.length)+' orders exported.','success');
    }catch(e){showToast(e.message,'error');}finally{setButtonBusy(trigger,false);}
  }
  async function downloadOrder(trigger){
    if(!detailResponse)return;const response=detailResponse,o=response.order;setButtonBusy(trigger,true);
    try{
      const matrix=hasMatrixPricing(response);
      const columns=[['sku','SKU'],['productCode','Product code'],['productName','Product name'],['size','Size'],['color','Color'],['unit','Unit'],['quantity','Quantity']];
      const discounts=[];
      if(matrix){
        columns.push(['mrp','MRP (INR)'],['unitPrice','Rate (INR)'],
          ...(Number(o.pricingVersion)<6 ? [['standardDiscountPct','Standard discount %'],['standardDiscountAmount','Standard discount (INR)']] : []),
          ['additionalDiscountPct',Number(o.pricingVersion)>=3?'Shipper discount %':'Additional discount %'],['additionalDiscountAmount',Number(o.pricingVersion)>=3?'Shipper discount (INR)':'Additional discount (INR)'],
          ['combinedDiscountPct','Total discount %'],['productTotalQty',Number(o.pricingVersion)>=3?'SKU quantity':'Total product quantity'],['slabMinQty',Number(o.pricingVersion)>=4?'Pieces per shipper':'Slab minimum quantity']);
        if(Number(o.pricingVersion)>=5) columns.push(['tdDiscountPct','TD %'],['tdDiscountAmount','TD (INR)']);
        if(Number(o.pricingVersion)>=4) columns.push(['shipperCount','Complete shippers'],['eligibleQty','Discount eligible qty'],['looseQty','Loose qty']);
        if(Number(o.pricingVersion)>=5) discounts.push(['Distributor type',o.distributorType]);
        if(Number(o.pricingVersion)<6) discounts.push(['Standard discount (INR)',o.standardDiscountAmount]);
        if(Number(o.pricingVersion)>=5) discounts.push(['TD (INR)',o.tdDiscountAmount]);
        discounts.push([Number(o.pricingVersion)>=3?'Shipper discount (INR)':'Additional discount (INR)',o.additionalDiscountAmount]);
        if(Number(o.pricingVersion)>=5) {
          const subtotalPaise = Math.round(Number(o.taxableAmount)*100) + Math.round(Number(o.cdDiscountAmount)*100);
          discounts.push(['Subtotal before CD (INR)',subtotalPaise/100]);
          if(Number(o.pricingVersion)>=6 && o.cdEligibleAmount!=null) discounts.push(['CD eligible value (INR)',o.cdEligibleAmount]);
          discounts.push(['CD (Bill-level, INR)',o.cdDiscountAmount]);
        }
        discounts.push(['Total discount (INR)',o.discountAmount],['Total discount %',o.combinedDiscountPct]);
      }else{
        columns.push(['unitPrice','Unit rate (INR)'],['discountPct','Discount %']);
        discounts.push(['Discount (INR)',o.discountAmount]);
      }
      columns.push(['gstPct','GST %']);
      if(matrix)columns.push(['taxAmount','GST (INR)']);
      columns.push(['lineTotal','Line total (INR)'],['notes','Remarks']);
      await workbook(o.orderNo+'.xlsx','Order',[
        ['Primary sales order',o.orderNo,...Array(columns.length-2).fill('')],['Distributor',o.customerName],['Distributor code',o.customerCode],
        ['Order date',o.orderDate],['Punched by',o.createdByName],['Customer PO',o.poNumber],['Delivery address',o.shippingAddress],['Requested delivery',o.deliveryDate],
        [],columns.map(c=>c[1]),...response.items.map(item=>columns.map(([key])=>item[key] ?? '')),[],
        ['Gross amount (INR)',o.grossAmount],...discounts,['Taxable amount (INR)',o.taxableAmount],['GST (INR)',o.taxAmount],
        ['Order total (INR)',o.totalAmount],['Order remarks',o.remarks],
        ...(Number(o.pricingVersion)>=5 ? [['Note','Net line totals and GST already include any allocated bill-level discount. Do not subtract CD again.']] : [])
      ]);
      showToast('Order workbook downloaded.','success');
    }catch(e){showToast(e.message,'error');}finally{setButtonBusy(trigger,false);}
  }
  function clearOrderDraft(){
    state.cart=[];
    state.matrixDraft.clear();
    state.matrixGroups.clear();
    state.form=matrixMode() ? matrixDefaults() : initialForm();
    state.query='';
    state.editRevision++;
  }
  function onAction(event){
    const target=event.target.closest('button[data-so-action]');if(!target || target.disabled)return;const action=target.dataset.soAction;
    switch(action){
      case 'new-tab':state.view='new';state.history.run++;state.history.request?.abort();state.history.request=null;state.history.loading=false;renderNew();refreshDistributors().catch(()=>{});break;
      case 'history-tab':if(state.view!=='history'){state.view='history';renderHistoryShell();}break;
      case 'new-distributor':openDistributorRequests('new',refreshDistributors);break;
      case 'distributor-requests':openDistributorRequests('my',refreshDistributors);break;
      case 'refresh-masters':refreshMasters();break;
      case 'refresh-history':loadHistory();break;
      case 'add-product':addProduct(target.dataset.sku);break;
      case 'remove-product':if(matrixMode())removeMatrixLine(target.dataset.sku);else{state.cart=state.cart.filter(i=>i.sku!==target.dataset.sku);renderCart();}break;
      case 'reset-order':clearOrderDraft();state.success=null;renderNew();break;
      case 'back-review':case 'close':if(target.closest('dialog')===review && (state.submitting || state.pending?.uncertain))return;target.closest('dialog')?.close();break;
      case 'review-again':
        review.close();state.pending=null;
        if(matrixMode())refreshMasters().then(reviewOrder);else reviewOrder();
        break;
      case 'submit-order':submitOrder();break;
      case 'view-order':showOrder(target.dataset.id);break;
      case 'download-order':downloadOrder(target);break;
      case 'export-history':exportHistory(target);break;
      case 'history-page':state.history.page=Number(target.dataset.page);loadHistory();break;
      case 'clear-history':state.history.filters={};state.history.page=1;renderHistoryShell(true);break;
    }
  }
  root.addEventListener('click',onAction);review.addEventListener('click',onAction);detail.addEventListener('click',onAction);
  root.addEventListener('submit',event=>{
    event.preventDefault();
    if(event.target.id==='soOrderForm')reviewOrder();
    if(event.target.id==='soHistoryFilters'){state.history.filters=Object.fromEntries(new FormData(event.target));state.history.page=1;loadHistory();}
  });
  const searchProducts=debounceInput(renderProducts);
  root.addEventListener('input',event=>{
    const el=event.target,key=el.name;
    if(key==='productSearch'){state.query=el.value;searchProducts();return;}
    if(key==='matrixQuantity'){changeMatrixQuantity(el);return;}
    if(key==='quantity'){const row=state.cart.find(i=>i.sku===el.dataset.sku);if(row)row.quantity=Number(el.value);refreshTotals();return;}
    if(key==='lineNotes'){
      const row=matrixMode() ? state.matrixDraft.get(norm(el.dataset.sku)) : state.cart.find(i=>i.sku===el.dataset.sku);
      if(row){row.notes=el.value;state.editRevision++;}
      return;
    }
    if(key==='addQuantity'){state.addQuantity=Number(el.value);return;}
    if(Object.hasOwn(state.form,key) && key!=='customerCode'){state.form[key]=el.value;state.editRevision++;}

  });
  root.addEventListener('change',event=>{
    if(event.target.name!=='customerCode')return;
    state.form.customerCode=event.target.value;
    const c=customer();
    state.form.shippingAddress=c?.shippingAddress || c?.billingAddress ||
      (matrixMode() ? String(fieldSettings('shippingAddress').defaultValue ?? '') : '');
    const address=scoped('[name="shippingAddress"]');
    if(address)address.value=state.form.shippingAddress;
    scoped('[data-so-customer-info]').innerHTML=customerInfo();
    state.editRevision++;
    if(matrixMode()){updateAllMatrixGroups();renderMatrixTotals();}
    else refreshTotals();
  });
  root.addEventListener('keydown',event=>{
    if(event.key!=='Enter' || event.target.name!=='matrixQuantity')return;
    event.preventDefault();
    const quantities=[...root.querySelectorAll('[name="matrixQuantity"]:not(:disabled)')];
    quantities[quantities.indexOf(event.target) + (event.shiftKey ? -1 : 1)]?.focus();
  });
  async function open(entered = true){
    if(!UMAuth.can('orders.create') && !UMAuth.can('orders.manage'))return;
    if(state.uid && state.uid!==currentUser()){state.history.request?.abort();state.ready=false;state.masters=null;state.catalogue=null;clearOrderDraft();state.history={filters:{},page:1,size:25,result:null,run:state.history.run+1,loading:false};state.success=null;}
    state.uid=currentUser();if(!state.ready){await refreshMasters();return;}
    if(!entered)return;
    if(state.view==='new'){renderNew();refreshDistributors().catch(()=>{});}else renderHistoryShell(true);
  }
  window.UMPrimaryOrders={open};
})();
