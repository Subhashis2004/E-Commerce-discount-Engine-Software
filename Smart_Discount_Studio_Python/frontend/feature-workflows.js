/* Feature-specific workflows used by the Advanced Workspace.
 * These helpers keep data rules close to the feature that owns the records.
 */
(() => {
  'use strict';
  const workflows = Object.create(null);
  const text = value => String(value ?? '').trim();
  const numeric = value => value === '' || value === null || value === undefined ? null : Number(value);
  const dateValue = value => { const parsed = Date.parse(value); return Number.isFinite(parsed) ? parsed : null; };
  const safeStatus = value => text(value).toLowerCase().replace(/[^a-z0-9 _-]/g, '').slice(0,40);
  const clone = value => JSON.parse(JSON.stringify(value ?? {}));
  class FeatureWorkflow {
    constructor(id, fields) { this.id=id; this.fields=fields; }
    normalize(input) {
      const result={...input};
      for(const field of this.fields) {
        if(typeof result[field]==='string') result[field]=text(result[field]);
      }
      if(result.status) result.status=safeStatus(result.status);
      return result;
    }
    validate(input) {
      for(const field of this.fields) {
        const value=input[field];
        if(typeof value==='number' && !Number.isFinite(value)) return `${field} must be numeric.`;
      }
      return this.validateFeature(input);
    }
    validateFeature() { return ''; }
    defaults() {
      const result={title:'New '+this.id+' record'};
      for(const field of this.fields) result[field]='';
      return result;
    }
    searchText(record) {
      const data=record.data||{};
      return [record.title,...this.fields.map(field=>data[field])].join(' ').toLowerCase();
    }
    matches(record, query) { return this.searchText(record).includes(text(query).toLowerCase()); }
    sort(records) { return [...records].sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at))); }
    group(records, field) {
      return records.reduce((groups,record)=>{
        const key=text(record.data?.[field])||'Unspecified';
        (groups[key] ||= []).push(record);
        return groups;
      },{});
    }
    count(records) { return records.length; }
    newest(records) { return this.sort(records)[0]||null; }
    oldest(records) { return [...records].sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)))[0]||null; }
    recent(records, days=7) {
      const cutoff=Date.now()-days*86400000;
      return records.filter(record=>Date.parse(record.created_at)>=cutoff);
    }
    exportRow(record) { return {title:record.title,...clone(record.data),created_at:record.created_at,updated_at:record.updated_at}; }
    importRow(row) { return this.normalize({title:text(row.title),...clone(row)}); }
    duplicateKey(record) { return text(record.title).toLowerCase(); }
    findDuplicate(records, candidate) { const key=this.duplicateKey(candidate); return records.find(item=>this.duplicateKey(item)===key)||null; }
    isOverdue(record) {
      const due=record.data?.due_date||record.data?.expiry||record.data?.end_date;
      return !!due && dateValue(due)!==null && dateValue(due)<Date.now();
    }
    isOpen(record) { return !['closed','complete','completed','delivered','paid','resolved','inactive'].includes(safeStatus(record.data?.status)); }
    statusCounts(records) {
      return records.reduce((counts,record)=>{
        const key=safeStatus(record.data?.status)||'unspecified';
        counts[key]=(counts[key]||0)+1;
        return counts;
      },{});
    }
    metric(records) { return {total:this.count(records),recent:this.recent(records).length,open:records.filter(r=>this.isOpen(r)).length}; }
    compare(left,right) { return this.duplicateKey(left).localeCompare(this.duplicateKey(right)); }
    summary(records) { const stats=this.metric(records); return `${stats.total} records · ${stats.open} active · ${stats.recent} added in 7 days`; }
    validateImport(rows) {
      const accepted=[]; const rejected=[];
      for(const [index,row] of rows.entries()) {
        const normalized=this.normalize(row); const error=!normalized.title?'A title is required.':this.validate(normalized);
        if(error) rejected.push({row:index+1,error}); else accepted.push(normalized);
      }
      return {accepted,rejected};
    }
    filter(records, predicate) { return records.filter(predicate); }
    fieldValues(records, field) { return records.map(record=>record.data?.[field]).filter(value=>value!==undefined&&value!==''); }
    uniqueValues(records, field) { return [...new Set(this.fieldValues(records,field).map(text))].sort(); }
    average(records, field) {
      const values=this.fieldValues(records,field).map(Number).filter(Number.isFinite);
      return values.length?values.reduce((sum,value)=>sum+value,0)/values.length:0;
    }
    maximum(records, field) { return Math.max(0,...this.fieldValues(records,field).map(Number).filter(Number.isFinite)); }
    minimum(records, field) { const values=this.fieldValues(records,field).map(Number).filter(Number.isFinite); return values.length?Math.min(...values):0; }
    hasField(field) { return this.fields.includes(field); }
    fieldSummary(records) { return this.fields.map(field=>({field,filled:records.filter(r=>text(r.data?.[field])).length})); }
    checklist() { return ['Create a record with a clear title','Review the saved record','Update details when the business state changes','Export JSON for a backup']; }
  }
  class WishlistWorkflow extends FeatureWorkflow {
    constructor() { super("wishlist", ["product", "sku", "price", "priority", "notes"]); }
    totalWishlistValue(records) { return records.reduce((sum,r)=>sum+Math.max(0,Number(r.data?.price)||0),0); }
    highPriority(records) { return records.filter(r=>Number(r.data?.priority)>=4); }
    products(records) { return this.uniqueValues(records,'product'); }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["wishlist"] = new WishlistWorkflow();
  class ReviewsWorkflow extends FeatureWorkflow {
    constructor() { super("reviews", ["product", "rating", "customer", "comment", "status"]); }
    validateFeature(input) { const rating=numeric(input.rating); return rating!==null&&(rating<1||rating>5)?'Rating must be from 1 to 5.':''; }
    averageRating(records) { return this.average(records,'rating'); }
    ratingDistribution(records) { return [1,2,3,4,5].map(rating=>({rating,count:records.filter(r=>Number(r.data?.rating)===rating).length})); }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["reviews"] = new ReviewsWorkflow();
  class SupportWorkflow extends FeatureWorkflow {
    constructor() { super("support", ["customer", "email", "category", "priority", "status", "details"]); }
    highPriority(records) { return records.filter(r=>['high','urgent','critical'].includes(safeStatus(r.data?.priority))); }
    resolved(records) { return records.filter(r=>['resolved','closed'].includes(safeStatus(r.data?.status))); }
    resolutionRate(records) { return records.length?this.resolved(records).length/records.length*100:0; }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["support"] = new SupportWorkflow();
  class AnnouncementsWorkflow extends FeatureWorkflow {
    constructor() { super("announcements", ["audience", "start_date", "end_date", "status", "message"]); }
    currentlyVisible(records) { const now=Date.now(); return records.filter(r=>(!r.data?.start_date||dateValue(r.data.start_date)<=now)&&(!r.data?.end_date||dateValue(r.data.end_date)>=now)); }
    scheduled(records) { return records.filter(r=>dateValue(r.data?.start_date)>Date.now()); }
    expired(records) { return records.filter(r=>r.data?.end_date&&dateValue(r.data.end_date)<Date.now()); }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["announcements"] = new AnnouncementsWorkflow();
  class LoyaltyWorkflow extends FeatureWorkflow {
    constructor() { super("loyalty", ["customer", "points", "reason", "expiry", "status"]); }
    totalPoints(records) { return records.reduce((sum,r)=>sum+Math.max(0,Number(r.data?.points)||0),0); }
    expiringSoon(records, days=30) { const limit=Date.now()+days*86400000; return records.filter(r=>dateValue(r.data?.expiry)!==null&&dateValue(r.data.expiry)<=limit); }
    validateFeature(input) { return Number(input.points)<0?'Points cannot be negative.':''; }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["loyalty"] = new LoyaltyWorkflow();
  class ReferralsWorkflow extends FeatureWorkflow {
    constructor() { super("referrals", ["referrer", "friend", "code", "reward", "status"]); }
    uniqueCodes(records) { return new Set(this.fieldValues(records,'code').map(text).map(value=>value.toUpperCase())).size; }
    validateFeature(input) { return input.code&&!/^[A-Z0-9_-]{3,24}$/i.test(input.code)?'Referral code must be 3–24 simple characters.':''; }
    activeReferrals(records) { return records.filter(r=>this.isOpen(r)); }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["referrals"] = new ReferralsWorkflow();
  class GiftcardsWorkflow extends FeatureWorkflow {
    constructor() { super("giftcards", ["code", "recipient", "initial_value", "balance", "expiry", "status"]); }
    remainingValue(records) { return records.reduce((sum,r)=>sum+Math.max(0,Number(r.data?.balance)||0),0); }
    validateFeature(input) { return Number(input.balance)<0||Number(input.initial_value)<0?'Gift card values cannot be negative.':''; }
    expired(records) { return records.filter(r=>this.isOverdue(r)); }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["giftcards"] = new GiftcardsWorkflow();
  class BundlesWorkflow extends FeatureWorkflow {
    constructor() { super("bundles", ["products", "regular_price", "bundle_price", "discount", "status"]); }
    validateFeature(input) { return Number(input.bundle_price)>Number(input.regular_price)&&input.regular_price!==''?'Bundle price cannot exceed regular price.':''; }
    savings(input) { return Math.max(0,(Number(input.regular_price)||0)-(Number(input.bundle_price)||0)); }
    savingsPercent(input) { const base=Number(input.regular_price)||0; return base?this.savings(input)/base*100:0; }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["bundles"] = new BundlesWorkflow();
  class PricealertsWorkflow extends FeatureWorkflow {
    constructor() { super("pricealerts", ["product", "target_price", "current_price", "email", "status"]); }
    triggered(records) { return records.filter(r=>Number(r.data?.current_price)<=Number(r.data?.target_price)); }
    potentialSavings(record) { return Math.max(0,(Number(record.data?.current_price)||0)-(Number(record.data?.target_price)||0)); }
    validateFeature(input) { return Number(input.target_price)<0?'Target price cannot be negative.':''; }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["pricealerts"] = new PricealertsWorkflow();
  class RestockWorkflow extends FeatureWorkflow {
    constructor() { super("restock", ["product", "sku", "customer_email", "requested_at", "status"]); }
    waitingCustomers(records) { return records.filter(r=>!['notified','cancelled','fulfilled'].includes(safeStatus(r.data?.status))); }
    productDemand(records) { return this.group(records,'product'); }
    validateFeature(input) { return input.customer_email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.customer_email)?'Enter a valid customer email.':''; }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["restock"] = new RestockWorkflow();
  class SegmentsWorkflow extends FeatureWorkflow {
    constructor() { super("segments", ["segment", "criteria", "customer_count", "description", "status"]); }
    totalAudience(records) { return records.reduce((sum,r)=>sum+Math.max(0,Number(r.data?.customer_count)||0),0); }
    largestSegment(records) { return [...records].sort((a,b)=>(Number(b.data?.customer_count)||0)-(Number(a.data?.customer_count)||0))[0]||null; }
    averageSegmentSize(records) { return this.average(records,'customer_count'); }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["segments"] = new SegmentsWorkflow();
  class CampaignsWorkflow extends FeatureWorkflow {
    constructor() { super("campaigns", ["campaign", "channel", "budget", "start_date", "end_date", "status"]); }
    validateFeature(input) { return input.start_date&&input.end_date&&input.end_date<input.start_date?'Campaign end date precedes its start date.':''; }
    totalBudget(records) { return records.reduce((sum,r)=>sum+Math.max(0,Number(r.data?.budget)||0),0); }
    scheduled(records) { return records.filter(r=>dateValue(r.data?.start_date)>Date.now()); }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["campaigns"] = new CampaignsWorkflow();
  class ShippingWorkflow extends FeatureWorkflow {
    constructor() { super("shipping", ["zone", "postal_codes", "fee", "free_threshold", "estimated_days", "status"]); }
    validateFeature(input) { return Number(input.fee)<0?'Shipping fee cannot be negative.':''; }
    freeShippingZones(records) { return records.filter(r=>Number(r.data?.free_threshold)>0); }
    averageFee(records) { return this.average(records,'fee'); }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["shipping"] = new ShippingWorkflow();
  class TaxrulesWorkflow extends FeatureWorkflow {
    constructor() { super("taxrules", ["rule", "region", "category", "rate", "effective_from", "status"]); }
    validateFeature(input) { const rate=numeric(input.rate); return rate!==null&&(rate<0||rate>100)?'Tax rate must be between 0 and 100.':''; }
    highestRate(records) { return this.maximum(records,'rate'); }
    effectiveRules(records) { return records.filter(r=>!r.data?.effective_from||dateValue(r.data.effective_from)<=Date.now()); }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["taxrules"] = new TaxrulesWorkflow();
  class ReturnsWorkflow extends FeatureWorkflow {
    constructor() { super("returns", ["order_id", "customer", "reason", "amount", "decision", "status"]); }
    totalRefundValue(records) { return records.reduce((sum,r)=>sum+Math.max(0,Number(r.data?.amount)||0),0); }
    pending(records) { return records.filter(r=>!['approved','rejected','refunded','closed'].includes(safeStatus(r.data?.status))); }
    validateFeature(input) { return Number(input.amount)<0?'Refund amount cannot be negative.':''; }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["returns"] = new ReturnsWorkflow();
  class InvoicesWorkflow extends FeatureWorkflow {
    constructor() { super("invoices", ["invoice_no", "customer", "amount", "due_date", "payment_status", "notes"]); }
    outstanding(records) { return records.filter(r=>!['paid','complete'].includes(safeStatus(r.data?.payment_status))); }
    outstandingValue(records) { return this.outstanding(records).reduce((sum,r)=>sum+Math.max(0,Number(r.data?.amount)||0),0); }
    overdueInvoices(records) { return records.filter(r=>r.data?.due_date&&dateValue(r.data.due_date)<Date.now()&&safeStatus(r.data.payment_status)!=='paid'); }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["invoices"] = new InvoicesWorkflow();
  class SuppliersWorkflow extends FeatureWorkflow {
    constructor() { super("suppliers", ["company", "contact", "email", "phone", "lead_days", "notes"]); }
    supplierCount(records) { return this.uniqueValues(records,'company').length; }
    averageLeadDays(records) { return this.average(records,'lead_days'); }
    longestLeadSupplier(records) { return [...records].sort((a,b)=>(Number(b.data?.lead_days)||0)-(Number(a.data?.lead_days)||0))[0]||null; }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["suppliers"] = new SuppliersWorkflow();
  class StockalertsWorkflow extends FeatureWorkflow {
    constructor() { super("stockalerts", ["product", "sku", "available", "threshold", "reorder_qty", "status"]); }
    lowStock(records) { return records.filter(r=>Number(r.data?.available)<=Number(r.data?.threshold)); }
    reorderUnits(records) { return this.lowStock(records).reduce((sum,r)=>sum+Math.max(0,Number(r.data?.reorder_qty)||0),0); }
    validateFeature(input) { return Number(input.threshold)<0||Number(input.reorder_qty)<0?'Stock quantities cannot be negative.':''; }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["stockalerts"] = new StockalertsWorkflow();
  class ActivityWorkflow extends FeatureWorkflow {
    constructor() { super("activity", ["event", "actor", "entity", "severity", "details"]); }
    criticalEvents(records) { return records.filter(r=>['critical','high','error'].includes(safeStatus(r.data?.severity))); }
    eventsByActor(records) { return this.group(records,'actor'); }
    recentEvents(records, hours=24) { const cutoff=Date.now()-hours*3600000; return records.filter(r=>dateValue(r.created_at)>=cutoff); }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["activity"] = new ActivityWorkflow();
  class TasksWorkflow extends FeatureWorkflow {
    constructor() { super("tasks", ["task", "assignee", "due_date", "priority", "status", "notes"]); }
    overdueTasks(records) { return records.filter(r=>this.isOverdue(r)&&!['done','complete','completed'].includes(safeStatus(r.data?.status))); }
    byAssignee(records) { return this.group(records,'assignee'); }
    completionRate(records) { return records.length?records.filter(r=>['done','complete','completed'].includes(safeStatus(r.data?.status))).length/records.length*100:0; }
    validateRequiredFields(input, required = []) {
      const missing = required.filter(field => !text(input[field]));
      return missing.length ? `Required fields missing: ${missing.join(", ")}.` : "";
    }
    findByField(records, field, value) {
      const expected = text(value).toLowerCase();
      return records.filter(record => text(record.data?.[field]).toLowerCase() === expected);
    }
    topValues(records, field, limit = 5) {
      const counts = {};
      for (const value of this.fieldValues(records, field)) {
        const key = text(value) || "Unspecified";
        counts[key] = (counts[key] || 0) + 1;
      }
      return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
    }
    groupByStatus(records) {
      return this.group(records, "status");
    }
    groupByMonth(records) {
      return records.reduce((groups, record) => {
        const date = new Date(record.created_at);
        const key = Number.isNaN(date.getTime()) ? "Unknown" : date.toISOString().slice(0, 7);
        (groups[key] ||= []).push(record);
        return groups;
      }, {});
    }
    toCSV(records) {
      const columns = ["title", ...this.fields];
      const quote = value => `"${String(value ?? "").replaceAll('"', '""')}"`;
      return [columns.map(quote).join(","), ...records.map(record => columns.map(key => quote(key === "title" ? record.title : record.data?.[key])).join(","))].join("\n");
    }
    toJSON(records) {
      return JSON.stringify({feature:this.id, exported_at:new Date().toISOString(), records:records.map(record=>this.exportRow(record))}, null, 2);
    }
    deduplicate(records) {
      const seen = new Set();
      return records.filter(record => {
        const key = this.duplicateKey(record);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    paginate(records, page = 1, pageSize = 20) {
      const safeSize = Math.max(1, Math.min(100, Number(pageSize) || 20));
      const safePage = Math.max(1, Number(page) || 1);
      return {page:safePage,pageSize:safeSize,total:records.length,pages:Math.ceil(records.length/safeSize),items:records.slice((safePage-1)*safeSize,safePage*safeSize)};
    }
    filterDateRange(records, field, start, end) {
      const from = dateValue(start);
      const to = dateValue(end);
      return records.filter(record => {
        const stamp = dateValue(record.data?.[field]);
        return stamp !== null && (from === null || stamp >= from) && (to === null || stamp <= to);
      });
    }
    updatedSince(records, timestamp) {
      const cutoff = dateValue(timestamp);
      return cutoff === null ? [] : records.filter(record => dateValue(record.updated_at) >= cutoff);
    }
    summaryText(records) {
      const stats = this.metric(records);
      return `${this.id}: ${stats.total} total, ${stats.open} active, ${stats.recent} recent`;
    }
    recommendNextAction(record) {
      if (this.isOverdue(record)) return "Review the overdue record";
      if (this.isOpen(record)) return "Review progress and update its status";
      return "Archive or retain for reference";
    }
    createImportPreview(rows) {
      const result = this.validateImport(rows);
      return {feature:this.id, accepted:result.accepted.length, rejected:result.rejected.length, errors:result.rejected};
    }
    getWarnings(record) {
      const warnings = [];
      if (!text(record.title)) warnings.push("Record title is missing");
      if (this.isOverdue(record)) warnings.push("Date field is in the past");
      if (this.isOpen(record)) warnings.push("Record may need follow-up");
      return warnings;
    }
    compareFieldValues(left, right, field) {
      return text(left.data?.[field]).localeCompare(text(right.data?.[field]), undefined, {numeric:true,sensitivity:"base"});
    }
    sortByField(records, field, direction = "asc") {
      const factor = direction === "desc" ? -1 : 1;
      return [...records].sort((a,b)=>factor*this.compareFieldValues(a,b,field));
    }
    recentHistory(records, limit = 10) {
      return this.sort(records).slice(0, Math.max(1, Math.min(100, limit))).map(record=>this.auditRecord(record));
    }
    emptyState() {
      return {title:`No ${this.id} records yet`, action:"Create your first record", description:"Saved records will appear here after you add them."};
    }
    recordHealth(record) {
      const warnings = this.getWarnings(record);
      return {healthy:warnings.length===0,warningCount:warnings.length,warnings};
    }
    applyDefaults(input) {
      return {...this.defaults(),...this.normalize(input)};
    }
    buildBulkPayload(rows) {
      const checked = this.validateImport(rows);
      return {records:checked.accepted, rejected:checked.rejected, canSubmit:checked.accepted.length>0};
    }
    getDateFields() {
      return this.fields.filter(field=>/(date|expiry|due|requested)/i.test(field));
    }
    getNumericFields() {
      return this.fields.filter(field=>/(price|amount|value|rate|points|budget|fee|days|count|qty|stock|rating|priority)/i.test(field));
    }
    getTextFields() {
      return this.fields.filter(field=>!this.getDateFields().includes(field)&&!this.getNumericFields().includes(field));
    }
    fieldCompletion(record) {
      const filled=this.fields.filter(field=>text(record.data?.[field])).length;
      return this.fields.length?Math.round(filled/this.fields.length*100):100;
    }
    buildReport(records) {
      return {feature:this.id, generated_at:new Date().toISOString(), metrics:this.metric(records), statuses:this.statusCounts(records), fields:this.fieldSummary(records), latest:this.newest(records)};
    }
    toSelectOptions(records, field) {
      return this.uniqueValues(records,field).map(value=>({label:value,value}));
    }
    hasPotentialDuplicate(records, record) {
      return Boolean(this.findDuplicate(records,record));
    }
    normalizeBatch(rows) {
      return rows.map(row=>this.normalize(row));
    }
    fieldStatistics(records, field) {
      const values=this.fieldValues(records,field);
      return {field,filled:values.length,unique:this.uniqueValues(records,field).length,average:this.average(records,field),minimum:this.minimum(records,field),maximum:this.maximum(records,field)};
    }
    getRecordAgeDays(record) {
      const stamp=dateValue(record.created_at);
      return stamp===null?null:Math.max(0,Math.floor((Date.now()-stamp)/86400000));
    }
    shouldReview(record) {
      return this.isOverdue(record)||this.isOpen(record)||this.getWarnings(record).length>0;
    }
    prepareArchive(records) {
      return records.filter(record=>!this.shouldReview(record)).map(record=>this.exportRow(record));
    }
    createAuditSummary(records) {
      return {feature:this.id,total:records.length,created:records.length,latest:this.newest(records)?.updated_at||null,oldest:this.oldest(records)?.created_at||null};
    }
    operationalReport(records) {
      const stats=this.metric(records);
      const statuses=this.statusCounts(records);
      return {feature:this.id,...stats,statuses,fields:this.fieldSummary(records)};
    }
    actionQueue(records) {
      return records.filter(record=>this.isOpen(record)||this.isOverdue(record));
    }
    auditRecord(record) {
      return {feature:this.id,id:record.id,title:record.title,created_at:record.created_at,updated_at:record.updated_at};
    }
    validateForSave(input, existing=[]) {
      const normalized=this.normalize(input);
      if(!normalized.title) return {ok:false,error:"A title is required."};
      const error=this.validate(normalized);
      if(error) return {ok:false,error};
      const duplicate=this.findDuplicate(existing,normalized);
      return duplicate?{ok:true,warning:"A record with this title already exists."}:{ok:true};
    }
    tableRows(records) {
      return this.sort(records).map(record=>this.exportRow(record));
    }
    filterActive(records) {
      return records.filter(record=>this.isOpen(record));
    }
    filterOverdue(records) {
      return records.filter(record=>this.isOverdue(record));
    }
    getFieldOptions(records, field) {
      if(!this.hasField(field)) return [];
      return this.uniqueValues(records,field);
    }
    dashboardCard(records) {
      const report=this.operationalReport(records);
      return {title:this.id,total:report.total,active:report.open,recent:report.recent};
    }
    compareByUpdate(a,b) {
      return String(b.updated_at).localeCompare(String(a.updated_at));
    }
    cloneRecord(record) {
      return this.normalize({title:`${record.title} copy`,...(record.data||{})});
    }
    getWorkflowSteps() {
      return this.checklist().map((label,index)=>({step:index+1,label,feature:this.id}));
    }
    describeRecord(record) {
      return `${record.title} · ${this.isOpen(record)?"active":"inactive"} · updated ${record.updated_at}`;
    }
  }
  workflows["tasks"] = new TasksWorkflow();
  window.SDS_WORKFLOWS = workflows;
})();
