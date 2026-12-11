/* Smart Discount Studio — Advanced Workspace
 * Twenty database-backed store-management modules.
 * Requires the original Flask session and sdsApi helper.
 */
(() => {
  'use strict';
  const MODULES = Object.create(null);
  const $ = (selector, root = document) => root.querySelector(selector);
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const money = value => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(value)||0);
  const today = () => new Date().toISOString().slice(0,10);
  const numberFields = new Set(['price','priority','rating','points','initial_value','balance','regular_price','bundle_price','discount','target_price','current_price','customer_count','budget','fee','free_threshold','estimated_days','rate','amount','lead_days','available','threshold','reorder_qty']);
  const dateFields = new Set(['start_date','end_date','expiry','requested_at','effective_from','due_date']);
  const labelize = key => key.replaceAll('_',' ').replace(/\b\w/g, c => c.toUpperCase());

  class StudioModule {
    constructor(config) { this.config = config; this.records = []; this.query = ''; this.editing = null; }
    get id() { return this.config.id; }
    get title() { return this.config.title; }
    get fields() { return this.config.fields; }
    endpoint() { return `/api/studio/${encodeURIComponent(this.id)}`; }
    normalize(input) {
      const result = { title: String(input.title || '').trim() };
      for (const field of this.fields) {
        let value = input[field] ?? '';
        if (numberFields.has(field) && value !== '') value = Number(value);
        result[field] = typeof value === 'string' ? value.trim() : value;
      }
      const workflow = window.SDS_WORKFLOWS?.[this.id];
      return workflow ? workflow.normalize(result) : result;
    }
    validate(data) {
      if (!data.title) return 'Please enter a title.';
      for (const field of this.fields) {
        if (numberFields.has(field) && data[field] !== '' && !Number.isFinite(data[field])) return `${labelize(field)} must be a valid number.`;
        if (typeof data[field] === 'string' && data[field].length > 2000) return `${labelize(field)} is too long.`;
      }
      const workflowError = window.SDS_WORKFLOWS?.[this.id]?.validate(data);
      return workflowError || this.validateSpecific(data);
    }
    validateSpecific() { return ''; }
    displayValue(record, field) {
      const value = record.data?.[field];
      if (value === undefined || value === null || value === '') return '—';
      if (['price','amount','fee','budget','target_price','current_price','initial_value','balance','regular_price','bundle_price'].includes(field)) return money(value);
      if (field === 'rating') return `${value}/5`;
      if (field === 'rate' || field === 'discount') return `${value}%`;
      return String(value);
    }
    summary() { const workflow=window.SDS_WORKFLOWS?.[this.id]; return workflow ? workflow.summary(this.records) : `${this.records.length} saved ${this.records.length === 1 ? 'record' : 'records'}`; }
    async load() {
      const data = await sdsApi(this.endpoint() + (this.query ? `?q=${encodeURIComponent(this.query)}` : ''));
      this.records = data.records || [];
      return this.records;
    }
    async save(data) {
      const body = this.normalize(data);
      const problem = this.validate(body);
      if (problem) throw new Error(problem);
      const editing = this.editing;
      const result = await sdsApi(editing ? `${this.endpoint()}/${editing}` : this.endpoint(), {
        method: editing ? 'PUT' : 'POST', body: JSON.stringify(body)
      });
      this.editing = null;
      await this.load();
      return result;
    }
    async remove(id) {
      await sdsApi(`${this.endpoint()}/${id}`, {method:'DELETE'});
      await this.load();
    }
    async export() {
      const data = await sdsApi(`/api/studio/export/${this.id}`);
      const blob = new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `sds-${this.id}-export.json`;
      anchor.click(); URL.revokeObjectURL(url);
    }
    formMarkup(record = null) {
      const values = record?.data || {};
      const title = record?.title || '';
      const controls = this.fields.map(field => {
        const type = dateFields.has(field) ? 'date' : numberFields.has(field) ? 'number' : 'text';
        const step = type === 'number' ? ' step="any"' : '';
        return `<label class="sds-field"><span>${escapeHTML(labelize(field))}</span><input name="${escapeHTML(field)}" type="${type}"${step} value="${escapeHTML(values[field] ?? '')}" placeholder="Enter ${escapeHTML(labelize(field).toLowerCase())}"></label>`;
      }).join('');
      return `<form class="sds-form" data-sds-form><label class="sds-field sds-field-wide"><span>Record title *</span><input name="title" required maxlength="180" value="${escapeHTML(title)}" placeholder="Give this record a clear title"></label>${controls}<div class="sds-form-actions"><button class="sds-btn sds-btn-primary" type="submit">${record?'Update record':'Save record'}</button><button class="sds-btn sds-btn-quiet" type="button" data-sds-cancel>Cancel</button></div></form>`;
    }
    rowMarkup(record) {
      const details = this.fields.slice(0,3).map(field => `<span><b>${escapeHTML(labelize(field))}:</b> ${escapeHTML(this.displayValue(record,field))}</span>`).join('');
      return `<article class="sds-record"><div class="sds-record-copy"><h4>${escapeHTML(record.title)}</h4><div class="sds-record-meta">${details}</div><small>Updated ${escapeHTML(new Date(record.updated_at).toLocaleString())}</small></div><div class="sds-record-actions"><button class="sds-icon-btn" data-edit="${record.id}" aria-label="Edit record">✎</button><button class="sds-icon-btn sds-danger" data-delete="${record.id}" aria-label="Delete record">×</button></div></article>`;
    }
    render() {
      return `<section class="sds-module-head"><div><span class="sds-eyebrow">STORE WORKSPACE</span><h2>${escapeHTML(this.title)}</h2><p>${escapeHTML(this.config.description)}</p></div><div class="sds-module-actions"><button class="sds-btn sds-btn-primary" data-new>＋ Add record</button><button class="sds-btn sds-btn-quiet" data-export>Export JSON</button></div></section><div class="sds-module-summary">${escapeHTML(this.summary())}</div><div class="sds-search"><input data-search placeholder="Search ${escapeHTML(this.title.toLowerCase())}..." value="${escapeHTML(this.query)}"><button class="sds-btn sds-btn-quiet" data-search-go>Search</button></div><div data-form-host></div><div class="sds-record-list">${this.records.length?this.records.map(record=>this.rowMarkup(record)).join(''):'<div class="sds-empty"><span>✦</span><h3>No records yet</h3><p>Create your first record to start using this workspace.</p></div>'}</div>`;
    }
  }

  class WishlistModule extends StudioModule {
    constructor() {
      super({ id: "wishlist", title: "Wishlist",
        description: "Heart products and organise saved items", fields: ["product", "sku", "price", "priority", "notes"] });
    }
    validateSpecific() { return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Wishlist`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-wishlist"');
    }
  }
  MODULES["wishlist"] = WishlistModule;

  class ReviewsModule extends StudioModule {
    constructor() {
      super({ id: "reviews", title: "Product Reviews",
        description: "Collect customer feedback and ratings", fields: ["product", "rating", "customer", "comment", "status"] });
    }
    validateSpecific(data) { if (data.rating !== '' && (data.rating < 1 || data.rating > 5)) return 'Rating must be between 1 and 5.'; return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Product Reviews`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-reviews"');
    }
  }
  MODULES["reviews"] = ReviewsModule;

  class SupportModule extends StudioModule {
    constructor() {
      super({ id: "support", title: "Support Tickets",
        description: "Track customer questions and resolutions", fields: ["customer", "email", "category", "priority", "status", "details"] });
    }
    validateSpecific(data) { if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return 'Enter a valid email address.'; return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Support Tickets`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-support"');
    }
  }
  MODULES["support"] = SupportModule;

  class AnnouncementsModule extends StudioModule {
    constructor() {
      super({ id: "announcements", title: "Announcements",
        description: "Publish store notices and updates", fields: ["audience", "start_date", "end_date", "status", "message"] });
    }
    validateSpecific() { return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Announcements`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-announcements"');
    }
  }
  MODULES["announcements"] = AnnouncementsModule;

  class LoyaltyModule extends StudioModule {
    constructor() {
      super({ id: "loyalty", title: "Loyalty Rewards",
        description: "Manage points and reward balances", fields: ["customer", "points", "reason", "expiry", "status"] });
    }
    validateSpecific(data) { if (data.points !== '' && data.points < 0) return 'Points cannot be negative.'; return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Loyalty Rewards`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-loyalty"');
    }
  }
  MODULES["loyalty"] = LoyaltyModule;

  class ReferralsModule extends StudioModule {
    constructor() {
      super({ id: "referrals", title: "Referral Program",
        description: "Track referral codes and rewards", fields: ["referrer", "friend", "code", "reward", "status"] });
    }
    validateSpecific(data) { if (data.code && !/^[A-Z0-9_-]{3,24}$/i.test(data.code)) return 'Use 3–24 letters, numbers, hyphens or underscores for the referral code.'; return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Referral Program`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-referrals"');
    }
  }
  MODULES["referrals"] = ReferralsModule;

  class GiftcardsModule extends StudioModule {
    constructor() {
      super({ id: "giftcards", title: "Gift Cards",
        description: "Record gift card values and balances", fields: ["code", "recipient", "initial_value", "balance", "expiry", "status"] });
    }
    validateSpecific(data) { if (data.initial_value !== '' && data.initial_value < 0) return 'Initial value cannot be negative.'; if (data.balance !== '' && data.balance < 0) return 'Balance cannot be negative.'; return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Gift Cards`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-giftcards"');
    }
  }
  MODULES["giftcards"] = GiftcardsModule;

  class BundlesModule extends StudioModule {
    constructor() {
      super({ id: "bundles", title: "Product Bundles",
        description: "Create product combinations and bundle pricing", fields: ["products", "regular_price", "bundle_price", "discount", "status"] });
    }
    validateSpecific(data) { if (data.regular_price !== '' && data.bundle_price !== '' && data.bundle_price > data.regular_price) return 'Bundle price should not exceed the regular price.'; return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Product Bundles`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-bundles"');
    }
  }
  MODULES["bundles"] = BundlesModule;

  class PricealertsModule extends StudioModule {
    constructor() {
      super({ id: "pricealerts", title: "Price Alerts",
        description: "Monitor target prices for products", fields: ["product", "target_price", "current_price", "email", "status"] });
    }
    validateSpecific(data) { if (data.target_price !== '' && data.target_price < 0) return 'Target price cannot be negative.'; return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Price Alerts`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-pricealerts"');
    }
  }
  MODULES["pricealerts"] = PricealertsModule;

  class RestockModule extends StudioModule {
    constructor() {
      super({ id: "restock", title: "Back-in-Stock Alerts",
        description: "Manage customer restock notifications", fields: ["product", "sku", "customer_email", "requested_at", "status"] });
    }
    validateSpecific() { return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Back-in-Stock Alerts`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-restock"');
    }
  }
  MODULES["restock"] = RestockModule;

  class SegmentsModule extends StudioModule {
    constructor() {
      super({ id: "segments", title: "Customer Segments",
        description: "Group customers for targeted offers", fields: ["segment", "criteria", "customer_count", "description", "status"] });
    }
    validateSpecific() { return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Customer Segments`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-segments"');
    }
  }
  MODULES["segments"] = SegmentsModule;

  class CampaignsModule extends StudioModule {
    constructor() {
      super({ id: "campaigns", title: "Marketing Campaigns",
        description: "Plan promotional campaigns", fields: ["campaign", "channel", "budget", "start_date", "end_date", "status"] });
    }
    validateSpecific(data) { if (data.budget !== '' && data.budget < 0) return 'Budget cannot be negative.'; if (data.start_date && data.end_date && data.end_date < data.start_date) return 'End date must be after the start date.'; return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Marketing Campaigns`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-campaigns"');
    }
  }
  MODULES["campaigns"] = CampaignsModule;

  class ShippingModule extends StudioModule {
    constructor() {
      super({ id: "shipping", title: "Shipping Zones",
        description: "Configure delivery regions and charges", fields: ["zone", "postal_codes", "fee", "free_threshold", "estimated_days", "status"] });
    }
    validateSpecific(data) { if (data.fee !== '' && data.fee < 0) return 'Shipping fee cannot be negative.'; return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Shipping Zones`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-shipping"');
    }
  }
  MODULES["shipping"] = ShippingModule;

  class TaxrulesModule extends StudioModule {
    constructor() {
      super({ id: "taxrules", title: "Tax Rules",
        description: "Maintain tax rates and product categories", fields: ["rule", "region", "category", "rate", "effective_from", "status"] });
    }
    validateSpecific(data) { if (data.rate !== '' && (data.rate < 0 || data.rate > 100)) return 'Tax rate must be between 0 and 100.'; return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Tax Rules`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-taxrules"');
    }
  }
  MODULES["taxrules"] = TaxrulesModule;

  class ReturnsModule extends StudioModule {
    constructor() {
      super({ id: "returns", title: "Returns & Refunds",
        description: "Track returns and refund decisions", fields: ["order_id", "customer", "reason", "amount", "decision", "status"] });
    }
    validateSpecific(data) { if (data.amount !== '' && data.amount < 0) return 'Refund amount cannot be negative.'; return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Returns & Refunds`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-returns"');
    }
  }
  MODULES["returns"] = ReturnsModule;

  class InvoicesModule extends StudioModule {
    constructor() {
      super({ id: "invoices", title: "Invoices",
        description: "Maintain invoice references and payment status", fields: ["invoice_no", "customer", "amount", "due_date", "payment_status", "notes"] });
    }
    validateSpecific(data) { if (data.amount !== '' && data.amount < 0) return 'Invoice amount cannot be negative.'; return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Invoices`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-invoices"');
    }
  }
  MODULES["invoices"] = InvoicesModule;

  class SuppliersModule extends StudioModule {
    constructor() {
      super({ id: "suppliers", title: "Supplier Directory",
        description: "Store supplier contacts and terms", fields: ["company", "contact", "email", "phone", "lead_days", "notes"] });
    }
    validateSpecific() { return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Supplier Directory`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-suppliers"');
    }
  }
  MODULES["suppliers"] = SuppliersModule;

  class StockalertsModule extends StudioModule {
    constructor() {
      super({ id: "stockalerts", title: "Stock Alerts",
        description: "Track low-stock thresholds", fields: ["product", "sku", "available", "threshold", "reorder_qty", "status"] });
    }
    validateSpecific(data) { if (data.threshold !== '' && data.threshold < 0) return 'Threshold cannot be negative.'; if (data.reorder_qty !== '' && data.reorder_qty < 0) return 'Reorder quantity cannot be negative.'; return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Stock Alerts`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-stockalerts"');
    }
  }
  MODULES["stockalerts"] = StockalertsModule;

  class ActivityModule extends StudioModule {
    constructor() {
      super({ id: "activity", title: "Activity Log",
        description: "Record important store operations", fields: ["event", "actor", "entity", "severity", "details"] });
    }
    validateSpecific() { return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Activity Log`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-activity"');
    }
  }
  MODULES["activity"] = ActivityModule;

  class TasksModule extends StudioModule {
    constructor() {
      super({ id: "tasks", title: "Store Tasks",
        description: "Assign and track operational work", fields: ["task", "assignee", "due_date", "priority", "status", "notes"] });
    }
    validateSpecific() { return ''; }
    summary() {
      const count = this.records.length;
      const noun = count === 1 ? 'record' : 'records';
      return `${count} ${noun} in Store Tasks`;
    }
    rowMarkup(record) {
      const base = super.rowMarkup(record);
      return base.replace('class="sds-record"', 'class="sds-record sds-record-tasks"');
    }
  }
  MODULES["tasks"] = TasksModule;

  const iconMap = {
    wishlist:'♡',reviews:'★',support:'☏',announcements:'▣',loyalty:'✧',referrals:'↗',
    giftcards:'▤',bundles:'▦',pricealerts:'⌁',restock:'↻',segments:'◎',campaigns:'◈',
    shipping:'⇢',taxrules:'%',returns:'↩',invoices:'▧',suppliers:'♧',stockalerts:'⚑',
    activity:'◷',tasks:'✓'
  };
  const state = { active: 'wishlist', module: null, features: [], summary: null };
  let root = null;
  function notify(message, type='success') {
    const toast = $('#sds-toast'); if (!toast) return;
    toast.textContent = message; toast.dataset.type = type; toast.classList.add('show');
    window.clearTimeout(notify.timer); notify.timer = window.setTimeout(()=>toast.classList.remove('show'), 2800);
  }
  function shellMarkup() {
    return `<div class="sds-launcher"><button id="sds-workspace-open" class="sds-launcher-button">✦ Advanced Workspace <span>20 tools</span></button></div>
      <div id="sds-workspace" class="sds-overlay" aria-hidden="true"><div class="sds-backdrop" data-close></div>
      <aside class="sds-drawer" role="dialog" aria-modal="true" aria-label="Advanced store workspace">
        <header class="sds-topbar"><div><span class="sds-eyebrow">SMART DISCOUNT STUDIO</span><h1>Store workspace</h1><p>20 practical tools for everyday store operations</p></div><button class="sds-close" data-close aria-label="Close workspace">×</button></header>
        <div class="sds-dashboard-stats" id="sds-stats"><div><b>—</b><span>Saved records</span></div><div><b>20</b><span>Available tools</span></div><div><b>SQLite</b><span>Data storage</span></div></div>
        <div class="sds-workspace-body"><nav class="sds-sidebar" id="sds-sidebar" aria-label="Workspace tools"></nav><main class="sds-content" id="sds-content"><div class="sds-loading">Loading your workspace…</div></main></div>
      </aside></div><div id="sds-toast" class="sds-toast" role="status" aria-live="polite"></div>`;
  }
  function renderNavigation() {
    const nav = $('#sds-sidebar');
    nav.innerHTML = state.features.map(item => `<button class="sds-nav-item ${item.id===state.active?'active':''}" data-feature="${escapeHTML(item.id)}"><span>${iconMap[item.id]||'•'}</span><span>${escapeHTML(item.name)}</span><small>${state.summary?.totals?.[item.id]||0}</small></button>`).join('');
  }
  async function openFeature(id) {
    if (!MODULES[id]) return;
    state.active = id;
    state.module = new MODULES[id]();
    renderNavigation();
    const content = $('#sds-content'); content.innerHTML = '<div class="sds-loading">Loading records…</div>';
    try { await state.module.load(); content.innerHTML = state.module.render(); }
    catch (error) { content.innerHTML = `<div class="sds-error">${escapeHTML(error.message)}<p>Please sign in and try again.</p></div>`; }
  }
  async function refreshSummary() {
    try {
      state.summary = await sdsApi('/api/studio/summary');
      const total = $('#sds-stats div:first-child b'); if (total) total.textContent = state.summary.total;
      renderNavigation();
    } catch (_) { /* Sign-in is handled by the existing account dialog. */ }
  }
  function closeWorkspace() { const panel=$('#sds-workspace'); panel?.classList.remove('open'); panel?.setAttribute('aria-hidden','true'); document.body.classList.remove('sds-no-scroll'); }
  async function openWorkspace() {
    const panel=$('#sds-workspace'); panel.classList.add('open'); panel.setAttribute('aria-hidden','false'); document.body.classList.add('sds-no-scroll');
    try {
      const response=await sdsApi('/api/studio/features'); state.features=response.features||[];
      await refreshSummary(); renderNavigation();
      await openFeature(state.active);
    } catch(error) { notify(error.message || 'Please sign in to use the workspace.','error'); }
  }
  function formData(form) { return Object.fromEntries(new FormData(form).entries()); }
  async function handleContentClick(event) {
    const target=event.target.closest('button'); if(!target) return;
    const module=state.module; if(!module) return;
    if(target.matches('[data-new]')) { module.editing=null; const host=$('[data-form-host]'); host.innerHTML=module.formMarkup(); host.querySelector('input[name="title"]')?.focus(); }
    if(target.matches('[data-cancel]')) { $('[data-form-host]').innerHTML=''; module.editing=null; }
    if(target.matches('[data-search-go]')) { module.query=$('[data-search]').value.trim(); await openFeature(module.id); }
    if(target.matches('[data-export]')) { try { await module.export(); notify('JSON export downloaded.'); } catch(e){notify(e.message,'error');} }
    if(target.matches('[data-edit]')) {
      const record=module.records.find(item=>item.id===Number(target.dataset.edit)); if(!record)return;
      module.editing=record.id; $('[data-form-host]').innerHTML=module.formMarkup(record); $('[data-form-host] input[name="title"]')?.focus();
    }
    if(target.matches('[data-delete]')) {
      const id=Number(target.dataset.delete); if(!window.confirm('Delete this record permanently?'))return;
      try { await module.remove(id); await openFeature(module.id); await refreshSummary(); notify('Record deleted.'); }
      catch(e){notify(e.message,'error');}
    }
  }
  async function handleContentSubmit(event) {
    if(!event.target.matches('[data-sds-form]'))return;
    event.preventDefault(); const module=state.module;
    const button=event.target.querySelector('[type="submit"]'); button.disabled=true; button.textContent='Saving…';
    try { await module.save(formData(event.target)); await openFeature(module.id); await refreshSummary(); notify('Record saved to the server database.'); }
    catch(error){notify(error.message,'error'); button.disabled=false; button.textContent=module.editing?'Update record':'Save record';}
  }
  function init() {
    if(typeof sdsApi!=='function') { console.warn('Smart Discount Studio API helper is unavailable.'); return; }
    document.body.insertAdjacentHTML('beforeend',shellMarkup());
    $('#sds-workspace-open').addEventListener('click',openWorkspace);
    $('#sds-workspace').addEventListener('click',event=>{if(event.target.closest('[data-close]'))closeWorkspace();});
    $('#sds-sidebar').addEventListener('click',event=>{const item=event.target.closest('[data-feature]');if(item)openFeature(item.dataset.feature);});
    $('#sds-content').addEventListener('click',handleContentClick);
    $('#sds-content').addEventListener('submit',handleContentSubmit);
    document.addEventListener('keydown',event=>{if(event.key==='Escape')closeWorkspace();});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
  window.SmartDiscountWorkspace={open:openWorkspace,close:closeWorkspace,modules:MODULES};
})();

/* MODULE OPERATIONS GUIDE: Wishlist
 * Purpose: Heart products and organise saved items.
 * Persistence: POST/GET/PUT/DELETE /api/studio/wishlist.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/wishlist returns JSON suitable for backup.
 * Fields: product, sku, price, priority, notes.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Product Reviews
 * Purpose: Collect customer feedback and ratings.
 * Persistence: POST/GET/PUT/DELETE /api/studio/reviews.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/reviews returns JSON suitable for backup.
 * Fields: product, rating, customer, comment, status.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Support Tickets
 * Purpose: Track customer questions and resolutions.
 * Persistence: POST/GET/PUT/DELETE /api/studio/support.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/support returns JSON suitable for backup.
 * Fields: customer, email, category, priority, status, details.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Announcements
 * Purpose: Publish store notices and updates.
 * Persistence: POST/GET/PUT/DELETE /api/studio/announcements.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/announcements returns JSON suitable for backup.
 * Fields: audience, start_date, end_date, status, message.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Loyalty Rewards
 * Purpose: Manage points and reward balances.
 * Persistence: POST/GET/PUT/DELETE /api/studio/loyalty.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/loyalty returns JSON suitable for backup.
 * Fields: customer, points, reason, expiry, status.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Referral Program
 * Purpose: Track referral codes and rewards.
 * Persistence: POST/GET/PUT/DELETE /api/studio/referrals.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/referrals returns JSON suitable for backup.
 * Fields: referrer, friend, code, reward, status.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Gift Cards
 * Purpose: Record gift card values and balances.
 * Persistence: POST/GET/PUT/DELETE /api/studio/giftcards.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/giftcards returns JSON suitable for backup.
 * Fields: code, recipient, initial_value, balance, expiry, status.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Product Bundles
 * Purpose: Create product combinations and bundle pricing.
 * Persistence: POST/GET/PUT/DELETE /api/studio/bundles.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/bundles returns JSON suitable for backup.
 * Fields: products, regular_price, bundle_price, discount, status.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Price Alerts
 * Purpose: Monitor target prices for products.
 * Persistence: POST/GET/PUT/DELETE /api/studio/pricealerts.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/pricealerts returns JSON suitable for backup.
 * Fields: product, target_price, current_price, email, status.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Back-in-Stock Alerts
 * Purpose: Manage customer restock notifications.
 * Persistence: POST/GET/PUT/DELETE /api/studio/restock.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/restock returns JSON suitable for backup.
 * Fields: product, sku, customer_email, requested_at, status.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Customer Segments
 * Purpose: Group customers for targeted offers.
 * Persistence: POST/GET/PUT/DELETE /api/studio/segments.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/segments returns JSON suitable for backup.
 * Fields: segment, criteria, customer_count, description, status.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Marketing Campaigns
 * Purpose: Plan promotional campaigns.
 * Persistence: POST/GET/PUT/DELETE /api/studio/campaigns.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/campaigns returns JSON suitable for backup.
 * Fields: campaign, channel, budget, start_date, end_date, status.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Shipping Zones
 * Purpose: Configure delivery regions and charges.
 * Persistence: POST/GET/PUT/DELETE /api/studio/shipping.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/shipping returns JSON suitable for backup.
 * Fields: zone, postal_codes, fee, free_threshold, estimated_days, status.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Tax Rules
 * Purpose: Maintain tax rates and product categories.
 * Persistence: POST/GET/PUT/DELETE /api/studio/taxrules.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/taxrules returns JSON suitable for backup.
 * Fields: rule, region, category, rate, effective_from, status.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Returns & Refunds
 * Purpose: Track returns and refund decisions.
 * Persistence: POST/GET/PUT/DELETE /api/studio/returns.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/returns returns JSON suitable for backup.
 * Fields: order_id, customer, reason, amount, decision, status.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Invoices
 * Purpose: Maintain invoice references and payment status.
 * Persistence: POST/GET/PUT/DELETE /api/studio/invoices.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/invoices returns JSON suitable for backup.
 * Fields: invoice_no, customer, amount, due_date, payment_status, notes.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Supplier Directory
 * Purpose: Store supplier contacts and terms.
 * Persistence: POST/GET/PUT/DELETE /api/studio/suppliers.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/suppliers returns JSON suitable for backup.
 * Fields: company, contact, email, phone, lead_days, notes.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Stock Alerts
 * Purpose: Track low-stock thresholds.
 * Persistence: POST/GET/PUT/DELETE /api/studio/stockalerts.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/stockalerts returns JSON suitable for backup.
 * Fields: product, sku, available, threshold, reorder_qty, status.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Activity Log
 * Purpose: Record important store operations.
 * Persistence: POST/GET/PUT/DELETE /api/studio/activity.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/activity returns JSON suitable for backup.
 * Fields: event, actor, entity, severity, details.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */

/* MODULE OPERATIONS GUIDE: Store Tasks
 * Purpose: Assign and track operational work.
 * Persistence: POST/GET/PUT/DELETE /api/studio/tasks.
 * Ownership: the Flask session user can access only their own records.
 * Export: GET /api/studio/export/tasks returns JSON suitable for backup.
 * Fields: task, assignee, due_date, priority, status, notes.
 * Suggested workflow: create a record, review the saved row, edit it when details change,
 * and export the feature data periodically for local backup.
 */
