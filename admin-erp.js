/* KODEX ADMIN: independent owner-only modules. Existing sales/products/sellers are read-only. */
'use strict';
const kaField=(key,label,type='text',options={})=>({key,label,type,...options});
const kaChoice=(key,label,choices)=>kaField(key,label,'select',{choices});
const kaMoney=(key,label,options={})=>kaField(key,label,'number',{min:0,step:.01,...options});
const kaInt=(key,label,options={})=>kaField(key,label,'number',{min:0,step:1,...options});
const kaNote=kaField('note','Nota','textarea',{optional:true});
const kaDate=(key,label,optional=false)=>kaField(key,label,'date',{optional});
const kaRef=kaField('product_ref','Referencia del producto (ID o referencia del catálogo)','text');
const kaLink=(key,label,table)=>kaField(key,label,'link',{table,optional:true});
const KA_CONFIG={
 inventory:{title:'Inventario disponible',help:'Las compras recibidas suman unidades y las ventas nuevas las descuentan automáticamente. Registra un conteo físico para cuadrar cada producto.',fields:[kaRef,kaField('name','Producto'),kaInt('quantity','Cantidad física actual'),kaInt('min_quantity','Stock mínimo'),kaMoney('unit_cost','Costo unitario RD$'),kaDate('oldest_date','Fecha de la unidad más antigua'),kaDate('counted_date','Fecha del conteo'),kaNote]},
 suppliers:{title:'Proveedores',fields:[kaField('name','Proveedor'),kaField('contact','Contacto','text',{optional:true}),kaField('phone','Teléfono','tel',{optional:true}),kaField('terms','Condiciones / crédito','text',{optional:true}),kaNote]},
 purchases:{title:'Compras y órdenes',help:'Registra la compra una sola vez: los pagos se reflejan en Movimientos y las unidades recibidas se agregan al inventario. Puedes vincular pagos y conteos ya registrados para evitar duplicados.',fields:[kaLink('supplier_id','Proveedor','suppliers'),kaDate('purchase_date','Fecha'),kaField('reference','Orden / factura'),kaRef,kaInt('quantity','Cantidad',{min:1}),kaMoney('unit_cost','Costo unitario RD$'),kaMoney('extras','Costos adicionales RD$'),kaMoney('paid','Total pagado hasta hoy RD$'),kaDate('due_date','Vencimiento',true),kaChoice('status','Estado',{planned:'Planificada',ordered:'Ordenada',received:'Recibida',cancelled:'Cancelada'}),kaNote]},
 customers:{title:'Clientes y seguimiento CRM',fields:[kaField('name','Cliente'),kaField('phone','Teléfono','tel',{optional:true}),kaField('email','Correo','email',{optional:true}),kaChoice('stage','Etapa',{lead:'Interesado',contacted:'Contactado',quoted:'Cotizado',customer:'Cliente',lost:'No concretado'}),kaDate('next_contact','Próximo seguimiento',true),kaNote]},
 warranties:{title:'Garantías y servicio',fields:[kaLink('customer_id','Cliente','customers'),kaField('reference','Caso / número de serie'),kaRef,kaDate('opened_date','Fecha de apertura'),kaDate('expiration_date','Vencimiento de garantía',true),kaChoice('status','Estado',{open:'Abierto',diagnosis:'Diagnóstico',supplier:'Con proveedor',resolved:'Resuelto',rejected:'Rechazado'}),kaNote]},
 campaigns:{title:'Marketing y campañas',help:'Captura manual de Meta Ads. El margen atribuido debe estar después de comisiones y antes de publicidad. No se suma al gasto registrado en Capital.',fields:[kaDate('campaign_date','Fecha'),kaField('name','Campaña'),kaMoney('spend','Inversión RD$'),kaInt('messages','Mensajes'),kaInt('attributed_sales','Ventas atribuidas'),kaMoney('revenue','Ingresos atribuidos RD$'),kaMoney('commercial_margin','Margen atribuido RD$',{min:-999999999999}),kaNote]},
 competition:{title:'Precios de competencia',help:'Observaciones manuales por fecha y referencia; compara el precio más reciente de cada competidor.',fields:[kaDate('observed_date','Fecha observada'),kaRef,kaField('competitor','Competidor'),kaChoice('channel','Canal',{web:'Web',instagram:'Instagram',marketplace:'Marketplace',store:'Tienda',other:'Otro'}),kaMoney('price','Precio RD$',{min:.01}),kaField('source_url','URL de referencia','url',{optional:true}),kaNote]},
 goals:{title:'Metas mensuales',fields:[kaField('month','Mes','month'),kaChoice('metric','Indicador',{sales:'Ventas',net:'Resultado neto estimado',capital_growth:'Crecimiento de capital',withdrawals_max:'Límite de retiros'}),kaMoney('target','Meta RD$')]},
 documents:{title:'Documentos comerciales internos',help:'Cotizaciones, comprobantes internos y registro de devoluciones. No son NCF/e-CF ni alteran las ventas, comisiones, inventario o contabilidad existente.',fields:[kaDate('document_date','Fecha'),kaChoice('kind','Tipo',{quote:'Cotización',internal_invoice:'Comprobante interno NO FISCAL',return:'Registro de devolución',internal_credit:'Crédito interno NO FISCAL'}),kaField('reference','Número de documento'),kaLink('customer_id','Cliente','customers'),kaRef,kaInt('quantity','Cantidad',{min:1}),kaMoney('unit_price','Precio unitario RD$'),kaChoice('status','Estado',{draft:'Borrador',issued:'Emitido',cancelled:'Anulado'}),kaNote]}
};
const KA_TABS={overview:'Inicio',dailycash:'Cierre de caja',finance:'Resumen financiero',movements:'Movimientos',cashflow:'Flujo de caja',closings:'Cierres de capital',budget:'Presupuesto personal',accounting:'Contabilidad',inventory:'Inventario',suppliers:'Proveedores',purchases:'Compras',customers:'Clientes',warranties:'Garantías',documents:'Documentos',campaigns:'Marketing',pricing:'Calculadora de precios',competition:'Competencia',sellers:'Vendedores (consulta)',goals:'Metas',assistant:'Asistente',reports:'Reportes',audit:'Auditoría y seguridad'};
const KA_FINANCE_TABS=new Set(['finance','movements','cashflow','closings','budget']);
const KA_MAIN=['overview','movements','purchases','inventory','dailycash','reports'];
const KA_GROUPS=[['Administración avanzada',['finance','cashflow','closings','budget','accounting','suppliers','customers','warranties','documents','campaigns','pricing','competition','sellers','goals','assistant','audit']]];
const KA_SUBTITLES={overview:'Lo esencial para administrar tu negocio.',dailycash:'Compara los saldos reales con el dinero esperado.',finance:'Resultados del período, capital y retiros.',movements:'Gestiona los movimientos reales de dinero.',cashflow:'Entradas, salidas y diferencias por conciliar.',closings:'Registra los saldos reales del negocio al cierre.',budget:'Define y controla tus retiros personales.',inventory:'Existencias automáticas y conteo físico.',suppliers:'Contactos y condiciones de compra.',purchases:'Órdenes, abonos y cuentas pendientes.',customers:'Seguimiento comercial de clientes.',warranties:'Casos de servicio y seguimiento.',documents:'Documentos comerciales internos, no fiscales.',campaigns:'Inversión y rentabilidad de campañas registradas.',pricing:'Estima precios y ganancias sin alterar las ventas.',competition:'Consulta observaciones de precios del mercado.',sellers:'Solo consulta; las ventas, pagos y comisiones originales se mantienen intactos.',accounting:'Estado de resultados y balance administrativo estimados.',goals:'Define objetivos y revisa su cumplimiento.',assistant:'Identifica prioridades a partir de tus registros.',reports:'Descarga datos administrativos y reportes.',audit:'Consulta los cambios en las tablas administrativas.'};
const KA_TABLES=Object.keys(KA_CONFIG);
let kaTab='overview', kaData=null, kaEditId=null, kaVersion=0, kaCreateOpen=false, kaSearch='', kaDetailsId=null, kaFilters={}, kaChartMetric='capital', kaCashDate='';
const kaN=x=>Number(x)||0, kaM=x=>fmtMoney(x), kaSum=(a,f)=>a.reduce((s,r)=>s+f(r),0);
const kaMoneyField=k=>/cost|price|spend|revenue|margin|paid|extras|target/.test(k);
const kaMonth=()=> $('ka-month').value;
const kaInMonth=(s,m=kaMonth())=>String(s||'').slice(0,7)===m && String(s)<=todayISO();
const kaAge=d=>Math.floor((Date.parse(todayISO())-Date.parse(d))/86400000);
const kaDue=r=>Math.max(0,r.quantity*kaN(r.unit_cost)+kaN(r.extras)-kaN(r.paid));
const kaStatus=(msg,err=false)=>{$('ka-status').textContent=msg;$('ka-status').classList.toggle('error',err);};
function kaReset(){
 kaSetCollapsed(true);kaCloseEditor();kaVersion++;kaData=null;kaEditId=null;kaTab='overview';kaCreateOpen=false;kaDetailsId=null;kaSearch='';kaFilters={};kaChartMetric='capital';kaCashDate='';
 if($('ka-panel')){$('ka-content').replaceChildren();$('ka-status').textContent='';$('ka-month').value='';$('ka-panel').classList.remove('hidden');$('fc-pages').classList.add('hidden');}
}
function kaUpdateNav(){
 const group=KA_GROUPS.find(([,items])=>items.includes(kaTab));
 $('ka-title').textContent=KA_TABS[kaTab];$('ka-subtitle').textContent=KA_SUBTITLES[kaTab]||'';$('ka-breadcrumb').textContent=group?'Administración / '+group[0]:'Administración';
 $('ka-tabs').querySelectorAll('[data-tab]').forEach(b=>{const active=b.dataset.tab===kaTab;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
 $('ka-tabs').querySelectorAll('details').forEach(d=>d.open=!!d.querySelector('[data-tab="'+kaTab+'"]'));
 kaRenderGuide();
}
function kaRefreshActive(){
 if(!isOwner())return;
 if(KA_FINANCE_TABS.has(kaTab))fcLoad();else kaLoad();
}
function kaSelectTab(t){
 if(!isOwner()||!KA_TABS[t])return;
 kaCloseEditor();kaTab=t;kaEditId=null;kaCreateOpen=false;kaSearch='';kaDetailsId=null;kaFilters={};
 kaUpdateNav();
 if(kaIsMobile()&&!$('ka-admin-menu').classList.contains('hidden')){kaSetCollapsed(true);$('ka-title').focus({preventScroll:true});}
 const finance=KA_FINANCE_TABS.has(t);
 $('ka-panel').classList.toggle('hidden',finance);$('fc-pages').classList.toggle('hidden',!finance);
 $('ka-status').classList.toggle('hidden',finance);$('fc-status').classList.toggle('hidden',!finance);
 $('fc-view').querySelectorAll('[data-fc-page]').forEach(e=>e.classList.toggle('hidden',e.dataset.fcPage!==t));
 fcClearEdit();fcToggleMovement(false);fcToggleClose(false);
 if(finance)fcLoad();else if(t==='inventory'||t==='overview'||!kaData)kaLoad();else kaRender();
 window.scrollTo({top:0,behavior:'auto'});
}
function kaOpen(){
 if(!isOwner())return;
 $('ka-month').value=$('fc-month').value;
 kaData=null;kaSelectTab('overview');
}
async function kaStockSnapshot(){
 const {data,error}=await sb.rpc('kodex_inventory_snapshot_v8');
 if(error)throw error;
 if(!data||!Array.isArray(data.rows)||!Array.isArray(data.untracked))throw Error('Respuesta de inventario inválida');
 return data;
}
async function kaRefreshStock(){
 if(!isOwner()||!kaData||!['inventory','overview'].includes(kaTab)||$('fc-view').classList.contains('hidden')||kaCreateOpen||kaDetailsId||$('ka-content').contains(document.activeElement))return;
 const version=kaVersion,owner=profile.id,tab=kaTab;
 try{
  const next=await kaStockSnapshot();
  if(version!==kaVersion||!isOwner()||profile.id!==owner||kaTab!==tab||$('fc-view').classList.contains('hidden')||kaCreateOpen||kaDetailsId||$('ka-content').contains(document.activeElement))return;
  if(JSON.stringify(next)!==JSON.stringify(kaData.stockStatus)){kaData.stockStatus=next;kaData.inventory=next.rows;kaRender();}
 }catch(e){console.warn('No se pudo actualizar inventario',e);}
}
async function kaLoad(){
 if(!isOwner())return;
 const version=++kaVersion, owner=profile.id, month=kaMonth();
 kaData=null; $('ka-content').replaceChildren();
 if(!/^\d{4}-\d{2}$/.test(month)||month>todayISO().slice(0,7)){kaStatus('Selecciona un mes válido.',true);return;}
 kaStatus('Cargando administración…');
 const from=month+'-01',end=[todayISO(),addDays(shiftMonth(month,1)+'-01',-1)].sort()[0];
 try{
  const all=await Promise.all([
   ...KA_TABLES.map(k=>k==='inventory'?kaStockSnapshot():fetchAll(()=>sb.from('admin_'+k).select('*').order('id'))),
   fetchAll(()=>sb.from('sales').select('*').gte('sale_date',from).lte('sale_date',end).order('id')),
   fetchAll(()=>sb.from('ad_spend').select('spend_date,amount_dop').gte('spend_date',from).lte('spend_date',end).order('spend_date')),
   fetchAll(()=>sb.from('finance_movements').select('*').gte('movement_date',from).lte('movement_date',end).order('id')),
   fetchAll(()=>sb.from('finance_closings').select('*').lte('closing_date',end).order('closing_date')),
   fetchAll(()=>sb.from('finance_budgets').select('*').eq('month',from).order('month')),
   (async()=>{const {data,error}=await sb.from('admin_audit').select('id,happened_at,actor,table_name,operation,record_key').order('id',{ascending:false}).limit(1000);if(error)throw error;return data||[];})(),
   fetchAll(()=>sb.from('admin_cash_closings').select('*').lte('closing_date',end).order('closing_date'))
  ]);
  if(version!==kaVersion||!isOwner()||profile.id!==owner||month!==kaMonth())return;
  kaData=Object.fromEntries(KA_TABLES.map((k,i)=>[k,all[i]]));
  kaData.stockStatus=kaData.inventory;kaData.inventory=kaData.stockStatus.rows;
  Object.assign(kaData,{sales:all[KA_TABLES.length],ads:all[KA_TABLES.length+1],movements:all[KA_TABLES.length+2],closings:all[KA_TABLES.length+3],budgets:all[KA_TABLES.length+4],audit:all[KA_TABLES.length+5],cash_closings:all[KA_TABLES.length+6],from,end});
  kaStatus('');kaRender();
 }catch(e){if(version===kaVersion&&isOwner()){console.error(e);kaStatus('No se pudo cargar. Verifica la conexión y las migraciones de administración.',true);}}
}
function kaTotals(){
 const d=kaData, sales=kaSum(d.sales,s=>kaN(s.quantity)*kaN(s.unit_sale_price_dop)), commercial=kaSum(d.sales,s=>s.seller_id===profile.id?marginOf(s):marginOf(s)/2);
 const ad=kaSum(d.ads,r=>kaN(r.amount_dop)), expenses=kaSum(d.movements,r=>r.kind==='expense'?kaN(r.amount_dop):0), withdrawals=kaSum(d.movements,r=>r.kind==='withdrawal'?kaN(r.amount_dop):0);
 const initial=d.closings.find(c=>c.closing_date===addDays(d.from,-1)),final=d.closings.find(c=>c.closing_date===d.end),latest=d.closings.at(-1);
 const net=commercial-ad-expenses;
 return {sales,commercial,ad,expenses,withdrawals,net,retained:net-withdrawals,pending:d.sales.filter(costPending).length,initial,final,latest,growth:initial&&final?fcCapital(final)-fcCapital(initial):null};
}
const kaEl=(tag,text)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;return e;};
function kaHeading(text){const h=kaEl('h2',text);h.className='card-title';return h;}
function kaP(text){const p=kaEl('p',text);p.className='muted';return p;}
function kaButton(text,fn){const b=kaEl('button',text);b.type='button';b.className='btn btn-secondary';b.onclick=fn;return b;}
function kaTable(headers,rows){
 const wrap=kaEl('div');wrap.style.overflowX='auto';
 const table=kaEl('table');table.className='data';const head=kaEl('thead'),tr=kaEl('tr');
 headers.forEach(h=>tr.append(kaEl('th',h)));head.append(tr);table.append(head);
 const body=kaEl('tbody');rows.forEach(row=>{const tr=kaEl('tr');row.forEach(v=>{const td=kaEl('td');if(v instanceof Node)td.append(v);else td.textContent=v==null?'—':String(v);tr.append(td);});body.append(tr);});table.append(body);wrap.append(table);if(!rows.length)wrap.append(kaP('Sin registros.'));return wrap;
}
function kaStats(items){const div=kaEl('div');div.className='ka-stats';items.forEach(([label,value,sub,tone])=>{const s=kaEl('div');s.className='stat ka-stat';const l=kaEl('div',label);l.className='s-label';const v=kaEl('div',value);v.className='s-value'+(tone?' '+tone:'');s.append(l,v);if(sub){const p=kaEl('div',sub);p.className='s-sub';s.append(p);}div.append(s);});return div;}
function kaDisplay(f,r){let v=r[f.key];if(f.type==='select')return f.choices[v]||v;if(f.type==='link')return kaData[f.table].find(x=>x.id===v)?.name||'—';if(f.type==='number'&&kaMoneyField(f.key))return kaM(v);return v??'—';}
function kaFieldInput(f,r){
 const label=kaEl('label');label.className='field';label.append(kaEl('span',f.label));
 let el;
 if(f.type==='select'||f.type==='link'){
  el=kaEl('select');if(f.optional){const o=kaEl('option','Sin asignar');o.value='';el.append(o);}
  const choices=f.type==='select'?Object.entries(f.choices):kaData[f.table].map(x=>[x.id,x.name]);
  choices.forEach(([k,v])=>{const o=kaEl('option',v);o.value=k;el.append(o);});
 }else{
  el=kaEl(f.type==='textarea'?'textarea':'input');
  if(f.type!=='textarea')el.type=f.type;
  if(f.type==='number'){el.step=String(f.step);el.min=String(f.min);el.max='999999999999';el.inputMode=f.step===1?'numeric':'decimal';}
  else if(['text','textarea','tel','email','url'].includes(f.type))el.maxLength=f.type==='textarea'?1000:300;
 }
 el.name=f.key;el.required=!f.optional;
 let v=r?.[f.key];
 if(v==null&&!r){if(f.type==='number')v=f.min>0?f.min:0;else if(f.type==='date'&&!f.optional)v=todayISO();else if(f.type==='month')v=kaMonth();}
 if(v!=null)el.value=f.type==='month'?String(v).slice(0,7):String(v);
 label.append(el);
 if(f.key==='product_ref'&&f.type==='text'){
  const list=kaEl('datalist');list.id='ka-catalog-options';el.setAttribute('list',list.id);
  productsCache.forEach(p=>{const o=kaEl('option');o.value=String(p.reference||p.id);o.label=[p.name,p.category,p.subcategory].filter(Boolean).join(' · ');list.append(o);});label.append(list);el.addEventListener('change',()=>{const p=kaCatalogProduct(el.value);if(p)el.value=String(p.reference||p.id);});
 }
 return label;
}
function kaRecordFromForm(form,config){
 const row={};config.fields.forEach(f=>{const el=form.elements.namedItem(f.key);let v=el.value.trim();
 if(f.type==='number'){if(v===''||!Number.isFinite(Number(v))||!el.checkValidity())throw Error('Revisa '+f.label);v=Number(v);}
 else if(f.type==='month')v=v+'-01';
 else if((f.type==='link'||f.type==='date')&&!v)v=null;
 row[f.key]=v;});
 if('oldest_date' in row&&(row.oldest_date>row.counted_date||row.counted_date>todayISO()))throw Error('Revisa las fechas de conteo.');
 if('paid' in row&&row.paid>row.quantity*row.unit_cost+row.extras+.0001)throw Error('El abono supera el total.');
 return row;
}
function kaStockAlert(r){
 if(r.match_status!=='linked')return ({unmatched:'Vincular código del catálogo',ambiguous_catalog:'Código ambiguo',duplicate_inventory:'Referencia duplicada',no_baseline:'Revisar conteo'})[r.match_status]||'Revisar vínculo';
 if(kaN(r.raw_available)<0)return 'Faltan '+Math.abs(kaN(r.raw_available))+' unidades: cuadrar';
 return r.quantity<=r.min_quantity?'Revisar reposición':'Al día';
}
function kaExtras(key,r){
 if(key==='inventory')return [r.sales_deducted??0,kaM(r.quantity*kaN(r.unit_cost)),kaStockAlert(r)];
 if(key==='purchases')return [kaM(r.quantity*kaN(r.unit_cost)+kaN(r.extras)),r.status==='cancelled'?'—':kaM(kaDue(r)),r.receipt_processed?(r.receipt_mode==='counted'?'Ya contado':'Inventario actualizado'):'Por recibir / verificar',r.omega_invoice_id?'Muse / Omega':'Manual'];
 if(key==='campaigns')return [r.messages?kaM(r.spend/r.messages):'—',r.attributed_sales?kaM(r.spend/r.attributed_sales):'—',r.messages?(r.attributed_sales/r.messages*100).toFixed(1)+'%':'—',r.spend?(r.revenue/r.spend).toFixed(2)+'x':'—',kaM(kaN(r.commercial_margin)-kaN(r.spend))];
 if(key==='documents')return [kaM(r.quantity*kaN(r.unit_price))];
 if(key==='goals'){const t=kaTotals(),v=({sales:t.sales,net:t.net,capital_growth:t.growth,withdrawals_max:t.withdrawals})[r.metric];return [kaInMonth(r.month)&&v!==null?kaM(v):'—',kaInMonth(r.month)&&v!==null?(r.metric==='withdrawals_max'?v<=r.target:v>=r.target)?'Cumplida':'Pendiente':'—'];}
 return [];
}
const KA_EXTRAS={inventory:['Vendidas desde conteo','Valor al costo','Estado'],purchases:['Total','Pendiente','Recepción','Origen'],campaigns:['Costo/mensaje','Costo/venta','Ventas/mensajes','ROAS','Margen menos publicidad'],documents:['Total'],goals:['Actual (estimado)','Estado']};
const KA_NEW={inventory:'Registrar conteo físico',suppliers:'Nuevo proveedor',purchases:'Nueva compra',customers:'Nuevo cliente',warranties:'Nueva garantía',campaigns:'Nueva campaña',competition:'Nuevo precio observado',goals:'Nueva meta',documents:'Nuevo documento'};
const KA_LIST_FIELDS={inventory:['name','product_ref','quantity','unit_cost'],suppliers:['name','contact','phone','terms'],purchases:['reference','product_ref','quantity','purchase_date','status'],customers:['name','phone','stage','next_contact'],warranties:['reference','customer_id','product_ref','status'],campaigns:['name','campaign_date','spend','revenue'],competition:['product_ref','competitor','channel','price'],goals:['month','metric','target'],documents:['reference','kind','customer_id','status']};
function kaPanel(title,sub){const p=kaEl('section');p.className='card ka-section';if(title)p.append(kaHeading(title));if(sub)p.append(kaP(sub));return p;}
function kaGoButton(label,target,sub,after){const b=kaEl('button');b.type='button';b.className='ka-shortcut';b.append(kaEl('strong',label),kaEl('span',sub));b.onclick=()=>{kaSelectTab(target);if(after)after();};return b;}
function kaRenderCrud(root,key){
 const c=KA_CONFIG[key],rows=kaData[key],editing=rows.find(r=>r.id===kaEditId);
 const stats=kaModuleStats(key,rows);if(stats.length)root.append(kaStats(stats));
 if(key==='inventory'){
  const note=kaPanel('Inventario automático','El stock es actual, independientemente del mes seleccionado. Cuadra físicamente las existencias una vez por producto; el nuevo conteo reinicia su punto de partida. Luego registra solo compras y ventas como siempre.');
  const pending=kaData.stockStatus?.untracked||[];
  if(pending.length)note.append(kaHeading('Ventas sin inventario vinculado'),kaP('Agrega o corrige el código correspondiente con su cantidad física actual.'),kaTable(['Producto','Código','Unidades vendidas'],pending.map(r=>[r.name,r.reference,r.sold])));
  root.append(note);
 }
 const card=kaPanel(),head=kaEl('div');head.className='ka-section-head';
 const heading=kaEl('div');heading.append(kaHeading('Registros'),kaP(c.help||c.title));
 const add=kaEl('button','+ '+KA_NEW[key]);add.type='button';add.className='btn btn-primary';add.onclick=()=>{kaEditId=null;kaCreateOpen=true;kaDetailsId=null;kaRender();};head.append(heading,add);card.append(head);
 const toolbar=kaEl('div');toolbar.className='ka-list-toolbar';const search=kaEl('input');search.type='search';search.placeholder='Buscar registros…';search.setAttribute('aria-label','Buscar registros');search.value=kaSearch;
 const count=kaEl('span');count.className='muted';toolbar.append(search,count);card.append(toolbar);
 const filters=kaEl('div');filters.className='ka-filter-grid';card.append(filters);
 const list=kaEl('div');list.className='ka-list-container';card.append(list);
 const fields=KA_LIST_FIELDS[key].map(k=>c.fields.find(f=>f.key===k)).filter(Boolean);
 const actions=r=>{const div=kaEl('div');div.className='ka-actions';
  const view=kaButton('Ver',()=>{kaDetailsId=kaDetailsId===r.id?null:r.id;kaCreateOpen=false;kaEditId=null;kaRender();$('ka-details')?.scrollIntoView({block:'nearest',behavior:'smooth'});});
  div.append(view);if(key==='purchases'&&r.omega_invoice_id){div.append(kaEl('span','Sincronizada'));return div;}div.append(kaButton(key==='inventory'?'Cuadrar':'Editar',()=>{kaEditId=r.id;kaCreateOpen=true;kaDetailsId=null;kaRender();}));if(key==='purchases'&&(r.receipt_processed||kaN(r.paid)>0||r.status==='received'))return div;div.append(kaButton('Eliminar',async()=>{if(!isOwner()||!confirm('¿Eliminar este registro administrativo?'))return;try{const {error}=await sb.from('admin_'+key).delete().eq('id',r.id);if(error)throw error;kaEditId=null;kaDetailsId=null;kaCreateOpen=false;await kaLoad();}catch(e){toast(dbError(e,'No se pudo eliminar; puede tener registros vinculados.'),true);}}));return div;};
 const renderList=()=>{const q=kaSearch.trim().toLocaleLowerCase('es'),matches=rows.slice().reverse().filter(r=>kaMatches(key,r,q,kaFilters));count.textContent=matches.length+' de '+rows.length+' registros';
  if(!matches.length){const empty=kaEl('div');empty.className='ka-empty-state';empty.append(kaEl('strong',rows.length?'No hay coincidencias':'Todavía no hay registros'),kaP(rows.length?'Prueba con otros filtros.':'Usa el botón de arriba para agregar el primer registro.'));list.replaceChildren(empty);return;}
  list.replaceChildren(kaTable([...fields.map(f=>key==='inventory'&&f.key==='quantity'?'Disponibles':f.label),...(KA_EXTRAS[key]||[]),'Acciones'],matches.map(r=>[...fields.map(f=>kaCell(f,r)),...kaExtras(key,r),actions(r)])));};
 search.oninput=()=>{kaSearch=search.value;renderList();};kaBuildFilters(key,rows,filters,renderList,search);renderList();root.append(card);
 if(kaCreateOpen){
  const editor=kaEl('dialog');editor.id='ka-editor';editor.className='card ka-form-panel';editor.setAttribute('aria-labelledby','ka-editor-title');const dismiss=()=>{kaCreateOpen=false;kaEditId=null;kaCloseEditor();kaRender();};editor.oncancel=e=>{e.preventDefault();if(!save.disabled)dismiss();};const h=kaEl('div');h.className='ka-section-head';const title=kaHeading(editing?(key==='inventory'?'Cuadrar inventario':'Editar registro'):KA_NEW[key]);title.id='ka-editor-title';h.append(title,kaButton('Cerrar',()=>{if(!save.disabled)dismiss();}));editor.append(h);const form=kaEl('form');form.className='ka-form';
  c.fields.forEach(f=>form.append(kaFieldInput(f,editing)));
  if(key==='inventory'&&!editing){const ref=form.elements.namedItem('product_ref'),name=form.elements.namedItem('name'),cost=form.elements.namedItem('unit_cost');ref.addEventListener('change',()=>{const p=productsCache.find(p=>String(p.reference||p.id)===ref.value||String(p.id)===ref.value);if(p){if(!name.value)name.value=p.name||'';if(Number(cost.value)===0)cost.value=String(kaN(p.cost_dop));}});}
  if(key==='inventory'){
   const countDate=form.elements.namedItem('counted_date');countDate.value=todayISO();countDate.readOnly=true;
   const confirmLabel=kaEl('label');confirmLabel.className='ka-callout';const check=kaEl('input');check.type='checkbox';check.name='inventory_confirm';check.required=true;confirmLabel.append(check,kaEl('span',' Confirmo que esta cantidad corresponde a las unidades físicas que tengo ahora. Las ventas anteriores al conteo no se volverán a descontar.'));form.append(confirmLabel);
  }
  const purchase=key==='purchases'?kaPurchaseControls(form,editing):null;
  const save=kaEl('button',editing?'Guardar cambios':'Guardar registro');save.className='btn btn-primary';save.type='submit';const foot=kaEl('div');foot.className='ka-form-actions';foot.append(kaButton('Cancelar',()=>{if(!save.disabled)dismiss();}),save);form.append(foot);
  form.onsubmit=async e=>{e.preventDefault();if(!isOwner()||save.disabled)return;save.disabled=true;try{
    const row=kaRecordFromForm(form,c);
    if(key==='inventory'){
     if(!form.elements.namedItem('inventory_confirm').checked)throw Error('Confirma el conteo físico actual.');
     const prod=kaCatalogProduct(row.product_ref);
     if(prod){
      const ref=String(prod.reference||prod.id);
      if(kaData.inventory.some(r=>r.id!==editing?.id&&kaCatalogProduct(r.product_ref)?.id===prod.id))throw Error('Ya existe un conteo para ese producto. Cuadra la referencia existente.');
      row.product_ref=ref;
     }
    }
    if(purchase){const {error}=await sb.rpc('kodex_save_purchase_v5',purchase.args(row));if(error)throw error;}else{const query=sb.from('admin_'+key);const {error}=await (editing?query.update(row).eq('id',editing.id):query.insert(row));if(error)throw error;}
    kaEditId=null;kaCreateOpen=false;kaDetailsId=null;kaCloseEditor();await kaLoad();toast(purchase?'Compra, caja e inventario actualizados según corresponda.':'Guardado.');
   }catch(e){toast(dbError(e,e instanceof Error?e.message:'No se pudo guardar. Revisa valores y duplicados.'),true);}finally{save.disabled=false;}};
  editor.append(form);root.append(editor);editor.showModal();
 }
 const detail=rows.find(r=>r.id===kaDetailsId);
 if(detail){const box=kaPanel();box.id='ka-details';const h=kaEl('div');h.className='ka-section-head';h.append(kaHeading('Detalles del registro'),kaButton('Cerrar',()=>{kaDetailsId=null;kaRender();}));const dl=kaEl('dl');dl.className='ka-details-grid';[...c.fields.map(f=>[f.label,kaDisplay(f,detail)]),...(KA_EXTRAS[key]||[]).map((label,i)=>[label,kaExtras(key,detail)[i]])].forEach(([l,v])=>{const row=kaEl('div');row.append(kaEl('dt',l),kaEl('dd',v));dl.append(row);});box.append(h,dl);root.insertBefore(box,card);}
 if(key==='purchases'){
  const group=new Map();rows.filter(r=>r.status!=='cancelled').forEach(r=>{const name=kaData.suppliers.find(s=>s.id===r.supplier_id)?.name||'Sin proveedor',k=r.product_ref+' / '+name,g=group.get(k)||{cost:0,qty:0};g.cost+=r.quantity*kaN(r.unit_cost)+kaN(r.extras);g.qty+=r.quantity;group.set(k,g);});
  const extra=kaEl('details');extra.className='card ka-section ka-advanced-details';extra.append(kaEl('summary','Opciones avanzadas de compras'),kaHeading('Comparación de costos por proveedor'),kaTable(['Referencia / proveedor','Costo promedio con extras'],[...group].map(([k,v])=>[k,kaM(v.cost/v.qty)])));const omega=kaEl('div');extra.append(omega);extra.ontoggle=()=>{if(extra.open&&!omega.children.length)omega.append(kaOmegaPanel());};root.append(extra);
 }
 if(key==='competition'){
  const latest=new Map();rows.filter(r=>r.observed_date<=todayISO()).sort((a,b)=>a.observed_date.localeCompare(b.observed_date)||String(a.created_at).localeCompare(String(b.created_at))).forEach(r=>latest.set(r.product_ref+'|'+r.competitor+'|'+r.channel,r));
  root.append(kaHeading('Últimos precios registrados'),kaTable(['Referencia','Competidor','Canal','Precio','Fecha'],[...latest.values()].sort((a,b)=>a.product_ref.localeCompare(b.product_ref)||a.price-b.price).map(r=>[r.product_ref,r.competitor,r.channel,kaM(r.price),r.observed_date])));
 }
}
function kaAlerts(){
 const t=kaTotals(),d=kaData,alerts=[];
 if(t.pending)alerts.push(t.pending+' ventas con costo pendiente: el resultado no es definitivo.');
 if(t.expenses>0&&t.expenses>Math.max(0,t.commercial-t.ad))alerts.push('Gastos operativos superiores al margen disponible después de publicidad.');
 if(t.net<0)alerts.push('Resultado neto estimado negativo: '+kaM(t.net)+'.');
 if(t.growth!==null&&t.growth<=0)alerts.push('El capital no aumentó en el período.');
 if(d.budgets.length&&t.withdrawals>kaN(d.budgets[0].personal_limit_dop))alerts.push('Retiros por encima del presupuesto: '+kaM(t.withdrawals-d.budgets[0].personal_limit_dop)+'.');
 const slow=d.inventory.filter(r=>r.quantity>0&&kaAge(r.oldest_date)>=45),low=d.inventory.filter(r=>r.quantity<=r.min_quantity);
 if(slow.length)alerts.push(slow.length+' referencias tienen unidades antiguas (45+ días). Valor total de esas referencias: '+kaM(kaSum(slow,r=>r.quantity*kaN(r.unit_cost)))+'; no equivale al valor exacto de las unidades antiguas.');
 if(low.length)alerts.push(low.length+' referencias en o bajo stock mínimo.');
 const stockIssues=d.inventory.filter(r=>r.match_status!=='linked'||kaN(r.raw_available)<0).length;
 if(stockIssues)alerts.push(stockIssues+' referencias requieren cuadrar o vincular su código de inventario.');
 if(d.stockStatus?.untracked.length)alerts.push(d.stockStatus.untracked.length+' productos vendidos aún no tienen inventario vinculado.');
 const overdue=d.purchases.filter(r=>['ordered','received'].includes(r.status)&&r.due_date&&r.due_date<todayISO()&&kaDue(r)>0);
 if(overdue.length)alerts.push('Compras vencidas: '+kaM(kaSum(overdue,kaDue))+'.');
 const follow=d.customers.filter(r=>!['customer','lost'].includes(r.stage)&&r.next_contact&&r.next_contact<=todayISO());
 if(follow.length)alerts.push(follow.length+' seguimientos de clientes pendientes.');
 const bad=d.campaigns.filter(r=>kaInMonth(r.campaign_date)&&kaN(r.commercial_margin)<kaN(r.spend));
 if(bad.length)alerts.push(bad.length+' registros publicitarios con margen posterior a publicidad negativo.');
 return alerts;
}
function kaOverview(root){
 const t=kaTotals(),d=kaData,inv=kaSum(d.inventory,r=>r.quantity*kaN(r.unit_cost)),pending=kaSum(d.purchases.filter(r=>['ordered','received'].includes(r.status)),kaDue);
 const latestDaily=(d.cash_closings||[]).at(-1),last=latestDaily&&(!t.latest||latestDaily.closing_date>=t.latest.closing_date)?latestDaily:t.latest;
 const primary=kaStats([['Banco + efectivo',last?kaM(kaN(last.bank_dop)+kaN(last.cash_dop)):'—',last?'Saldo real al '+fmtDMY(last.closing_date):'Registra un cierre de caja'],['Ganancia estimada',kaM(t.net),t.pending?'Hay costos de venta pendientes':'Después de publicidad y gastos',t.net<0?'red':'green'],['Inventario al costo',kaM(inv),'Conteo + compras recibidas − ventas nuevas'],['Compras por pagar',kaM(pending),'Según pagos confirmados']]);primary.classList.add('ka-primary-stats');root.append(primary);
 const daily=kaPanel('Tu rutina de trabajo','Registra solo lo que falta; las compras pagadas y recibidas ya generan movimientos e inventario.');
 const quick=kaEl('div');quick.className='ka-daily-links';
 quick.append(kaGoButton('Registrar dinero','movements','Cobros, gastos y retiros que aún no estén registrados',()=>fcToggleMovement(true)),kaGoButton('Revisar compras','purchases','Muse registra cada factura una sola vez'),kaGoButton('Revisar inventario','inventory','Existencias actualizadas con compras y ventas'),kaGoButton('Cerrar caja','dailycash','Al terminar el día, compara banco y efectivo'));daily.append(quick);root.append(daily);
 const items=kaAlerts();if(items.length){const alerts=kaPanel('Por revisar');const ul=kaEl('ul');ul.className='ka-alert-list';items.forEach(m=>ul.append(kaEl('li',m)));alerts.append(ul);root.append(alerts);}
 const more=kaEl('details');more.className='card ka-section ka-advanced-details';more.append(kaEl('summary','Ver más indicadores del negocio'),kaStats([['Capital observado',t.latest?kaM(fcCapital(t.latest)):'—',t.latest?fmtDMY(t.latest.closing_date):'Registra un cierre de capital'],['Ventas del mes',kaM(t.sales),'Solo consulta'],['Retiros personales',kaM(t.withdrawals)],['Variación de capital',t.growth===null?'—':kaM(t.growth),'Requiere cierres de capital exactos']]),kaChartPanel(d),kaButton('Ver reportes',()=>kaSelectTab('reports')),kaButton('Cierres de capital',()=>kaSelectTab('closings')));root.append(more);
}
function kaPrice(root){
 root.append(kaHeading('Calculadora de precios y rentabilidad'),kaP('Comisiones del 50% sobre margen comercial cuando aplique. Publicidad y otros costos se asignan como estimación; no altera precios ni ventas.'));
 const form=kaEl('div');form.className='ka-form';
 const inputs={};[['cost','Costo'],['price','Precio de venta'],['shipping','Ayuda con envío'],['ads','Publicidad asignada'],['other','Otros gastos'],['target','Ganancia deseada']].forEach(([k,l])=>{const label=kaFieldInput(kaMoney(k,l),null);inputs[k]=label.querySelector('input');form.append(label);});
 const label=kaEl('label');const seller=kaEl('input');seller.type='checkbox';label.append(seller,document.createTextNode(' Venta de vendedor (50% del margen)'));form.append(label);
 const output=kaEl('div');function calc(){if(Object.values(inputs).some(e=>!e.checkValidity())){output.textContent='Revisa montos.';return;}const a=Object.fromEntries(Object.entries(inputs).map(([k,e])=>[k,kaN(e.value)])),share=seller.checked ? 0.5 : 1,margin=a.price-a.cost-a.shipping,net=margin*share-a.ads-a.other,min=a.cost+a.shipping+(a.target+a.ads+a.other)/share;output.replaceChildren(kaStats([['Ganancia estimada',kaM(net)],['Margen sobre precio',a.price?(net/a.price*100).toFixed(2)+'%':'—'],['Precio para meta',kaM(min)]]));}
 form.oninput=calc;root.append(form,output);calc();
}
function kaSellers(root){
 root.append(kaHeading('Rendimiento de vendedores · solo lectura'),kaP('Usa exactamente el margen y la comisión existentes; no cambia pagos ni registros.'));
 const map=new Map();kaData.sales.forEach(s=>{const id=s.seller_id,r=map.get(id)||{sales:0,units:0,share:0,paid:0,unpaid:0,pending:0};const m=marginOf(s);r.sales+=kaN(s.quantity)*kaN(s.unit_sale_price_dop);r.units+=kaN(s.quantity);if(id!==profile.id){r.share+=m/2;if(s.paid)r.paid+=m/2;else r.unpaid+=m/2;}if(costPending(s))r.pending++;map.set(id,r);});
 root.append(kaTable(['Vendedor','Ventas','Unidades','Comisión','Pagado','Pendiente','Costos pendientes'],[...map].map(([id,r])=>[sellerById(id)?.name||String(id),kaM(r.sales),r.units,id===profile.id?'—':kaM(r.share),id===profile.id?'—':kaM(r.paid),id===profile.id?'—':kaM(r.unpaid),r.pending])));
}
function kaAccounting(root){
 const t=kaTotals(),c=t.latest;root.append(kaHeading('Estado de resultados administrativo'),kaP('Estimación no fiscal. No sustituye contabilidad formal, impuestos ni conciliación de devengos; depende de costos y gastos registrados.'));
 root.append(kaTable(['Concepto','RD$'],[['Ventas',kaM(t.sales)],['Margen comercial del dueño',kaM(t.commercial)],['Publicidad',kaM(t.ad)],['Otros gastos operativos',kaM(t.expenses)],['Resultado neto estimado',kaM(t.net)],['Retiros (no son gasto)',kaM(t.withdrawals)],['Resultado retenido estimado',kaM(t.retained)],['Ventas con costo pendiente',t.pending]]));
 root.append(kaHeading('Balance administrativo · último cierre'));
 if(c)root.append(kaTable(['Concepto','RD$'],[...FC_FIELDS.map((k,i)=>[FC_LABELS[i],kaM(c[k+'_dop'])]),['Capital neto',kaM(fcCapital(c))]]));else root.append(kaP('Registra un cierre en Capital.'));
}
function kaAssistant(root){
 const t=kaTotals();root.append(kaHeading('Asistente administrativo'),kaP('Analítica local basada en reglas y registros. No usa un modelo de IA externo ni envía datos a terceros.'));
 const choice=kaEl('select');[['alerts','¿Qué requiere atención?'],['profit','¿Cuánto gané?'],['capital','¿Por qué no crece el capital?'],['stock','¿Qué debo revisar del inventario?']].forEach(([v,l])=>{const o=kaEl('option',l);o.value=v;choice.append(o);});
 const out=kaEl('div');function answer(){let a;switch(choice.value){case 'profit':a=['Resultado estimado '+kaM(t.net)+'; retenido tras retiros '+kaM(t.retained)+'.',t.pending+' ventas con costo pendiente.'];break;case 'capital':a=['Margen '+kaM(t.commercial)+' menos publicidad '+kaM(t.ad)+', gastos '+kaM(t.expenses)+' y retiros '+kaM(t.withdrawals)+'.',t.growth===null?'Faltan cierres exactos para verificar crecimiento.':'Variación observada '+kaM(t.growth)+'. Revisa conciliación en Capital.'];break;case 'stock':a=kaData.inventory.filter(r=>r.quantity<=r.min_quantity||kaAge(r.oldest_date)>=45).map(r=>r.name+': '+r.quantity+' unidades, antigüedad máxima '+kaAge(r.oldest_date)+' días.');break;default:a=kaAlerts();}out.replaceChildren(...(a.length?a:['Sin alertas en los datos registrados.']).map(kaP));}choice.onchange=answer;root.append(choice,out);answer();
}
function kaDownload(name,content,type){const u=URL.createObjectURL(new Blob([content],{type})),a=kaEl('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000);}
function kaCsv(rows){if(!rows.length)return '';const keys=Object.keys(rows[0]),cell=v=>{let s=String(v??'');if(/^[\s]*[=+@-]/.test(s)&&typeof v!=='number')s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};return [keys.map(cell).join(','),...rows.map(r=>keys.map(k=>cell(r[k])).join(','))].join('\r\n');}
function kaReports(root){
 const t=kaTotals(),d=kaData;
 root.append(kaHeading('Resultados del período'),kaStats([['Ventas',kaM(t.sales),'Solo consulta'],['Ganancia estimada',kaM(t.net),t.pending?'Costos pendientes':'Después de gastos y publicidad'],['Publicidad registrada',kaM(t.ad)],['Retiros personales',kaM(t.withdrawals)],['Otros gastos operativos',kaM(t.expenses)],['Resultado retenido estimado',kaM(t.retained)],['Capital observado',t.latest?kaM(fcCapital(t.latest)):'—',t.latest?fmtDMY(t.latest.closing_date):'Sin cierre de capital'],['Variación de capital',t.growth===null?'—':kaM(t.growth),'Requiere cierres de capital del período']]),kaChartPanel(d));
 root.append(kaButton('Ver detalle contable',()=>kaSelectTab('accounting')),kaButton('Ver cierres diarios',()=>kaSelectTab('dailycash')),kaHeading('Exportación'),kaP('Descarga registros para Excel o PDF. Los archivos contienen información privada. La copia JSON administrativa no es un respaldo completo de Supabase.'));
 const choose=kaEl('select');[...KA_TABLES,'movements','closings','budgets','cash_closings'].forEach(k=>{const o=kaEl('option',KA_CONFIG[k]?.title||({movements:'Movimientos',closings:'Cierres de capital',budgets:'Presupuesto',cash_closings:'Cierres diarios de caja'}[k]||k));o.value=k;choose.append(o);});
 root.append(choose,kaButton('Descargar CSV',()=>{if(isOwner())kaDownload('kodex-'+choose.value+'.csv','\ufeff'+kaCsv((kaData[choose.value]||[]).map(row=>choose.value==='cash_closings'?{fecha:row.closing_date,banco_real:row.bank_dop,efectivo_real:row.cash_dop,banco_esperado:row.snapshot?.accounts?.bank?.expected,efectivo_esperado:row.snapshot?.accounts?.cash?.expected,nota:row.note}:row)),'text/csv;charset=utf-8');}),kaButton('Exportar copia JSON',()=>{if(!isOwner()||!confirm('La copia contiene datos privados. ¿Descargar?'))return;const data=Object.fromEntries([...KA_TABLES,'movements','closings','budgets','cash_closings'].map(k=>[k,kaData[k]]));kaDownload('kodex-admin-'+kaMonth()+'.json',JSON.stringify({month:kaMonth(),exported_at:new Date().toISOString(),data},null,2),'application/json');}),kaButton('Imprimir reporte / PDF',()=>{if(!isOwner())return;kaSelectTab('accounting');window.print();}));
}
function kaAudit(root){
 root.append(kaHeading('Auditoría y seguridad'),kaP('Últimos 1,000 cambios: registro automático de altas, cambios y eliminaciones en tablas nuevas. Acceso exclusivo del propietario mediante RLS. No se agrega auditoría ni se alteran permisos en ventas históricas.'));
 root.append(kaTable(['Fecha','Tabla','Acción','Usuario','Registro'],kaData.audit.map(r=>[r.happened_at,r.table_name,r.operation,r.actor,r.record_key])));
}
function kaRender(){
 if(!isOwner()||!kaData||KA_FINANCE_TABS.has(kaTab))return;
 const root=$('ka-content');kaCloseEditor();root.replaceChildren();
 if(KA_CONFIG[kaTab])kaRenderCrud(root,kaTab);
 else if(kaTab==='overview')kaOverview(root);
 else if(kaTab==='dailycash')kaDailyCash(root);
 else{const panel=kaPanel();({pricing:kaPrice,sellers:kaSellers,accounting:kaAccounting,assistant:kaAssistant,reports:kaReports,audit:kaAudit}[kaTab]||kaOverview)(panel);root.append(panel);}
}
function kaBind(){
 const menu=$('ka-tabs');menu.replaceChildren();
 const icons={overview:'▦',dailycash:'▣',finance:'◈',movements:'⇄',cashflow:'↗',closings:'▣',budget:'◷',accounting:'▤',inventory:'▧',suppliers:'⊞',purchases:'▰',customers:'◎',warranties:'✓',documents:'▤',campaigns:'◉',pricing:'≋',competition:'↔',sellers:'♙',goals:'◈',assistant:'✦',reports:'▥',audit:'⊙'};
 const navButton=key=>{const b=kaEl('button');const icon=kaEl('span',icons[key]);icon.className='ka-nav-icon';icon.setAttribute('aria-hidden','true');const label=kaEl('span',KA_TABS[key]);label.className='ka-nav-label';b.append(icon,label);b.title=KA_TABS[key];b.setAttribute('aria-label',KA_TABS[key]);b.type='button';b.className='ka-nav-link';b.dataset.tab=key;b.onclick=()=>kaSelectTab(key);return b;};
 KA_MAIN.forEach(k=>menu.append(navButton(k)));
 KA_GROUPS.forEach(([label,items])=>{const group=kaEl('details'),summary=kaEl('summary'),list=kaEl('div');const icon=kaEl('span','⚙');icon.className='ka-nav-icon';icon.setAttribute('aria-hidden','true');const caption=kaEl('span',label);caption.className='ka-nav-label';summary.append(icon,caption);summary.title=label;summary.setAttribute('aria-label',label);list.className='ka-group-links';group.append(summary,list);items.forEach(k=>list.append(navButton(k)));menu.append(group);});
 $('ka-collapse').onclick=()=>{kaSetCollapsed(true);$('nav-capital').focus();};
 // Observe only the administrative screen; legacy navigation listeners remain unchanged.
 if(typeof MutationObserver!=='undefined'){new MutationObserver(()=>{if($('fc-view').classList.contains('hidden'))kaSetCollapsed(true);}).observe($('fc-view'),{attributes:true,attributeFilter:['class']});}
 document.addEventListener?.('keydown',e=>{if(e.key==='Escape'&&!$('ka-admin-menu').classList.contains('hidden')&&kaIsMobile()&&!document.querySelector('dialog[open]')){kaSetCollapsed(true);$('nav-capital').focus();}});
 document.addEventListener?.('pointerdown',e=>{if(kaIsMobile()&&!$('ka-admin-menu').classList.contains('hidden')&&!$('ka-admin-menu').contains(e.target)&&!$('nav-capital').contains(e.target))kaSetCollapsed(true);});
 if(typeof setInterval==='function')setInterval(kaRefreshStock,20000);
 kaUpdateNav();
}
/* V3: visual tools operate only on loaded data and independent admin rows. */
function kaCloseEditor(){const d=$('ka-editor');if(d?.open)d.close();}
function kaCatalogProduct(ref){
 const q=String(ref||'').trim().toLocaleLowerCase('es');if(!q)return null;
 const exact=productsCache.filter(p=>[p.id,p.reference,p.name].some(v=>String(v??'').toLocaleLowerCase('es')===q));
 return exact.length===1?exact[0]:null;
}
function kaCategory(r){return kaCatalogProduct(r.product_ref)?.category||'Sin categoría';}
function kaDateKey(key){return ({inventory:'counted_date',purchases:'purchase_date',customers:'next_contact',warranties:'opened_date',campaigns:'campaign_date',competition:'observed_date',goals:'month',documents:'document_date'})[key];}
function kaMatches(key,r,q,f){
 const c=KA_CONFIG[key],date=kaDateKey(key);
 if(q&&!c.fields.some(x=>String(kaDisplay(x,r)).toLocaleLowerCase('es').includes(q))&&!String(kaCatalogProduct(r.product_ref)?.name||'').toLocaleLowerCase('es').includes(q))return false;
 if(f.product&&String(r.product_ref)!==f.product)return false;
 if(f.category&&kaCategory(r)!==f.category)return false;
 if(date&&((f.from&&(!r[date]||r[date]<f.from))||(f.to&&(!r[date]||r[date]>f.to))))return false;
 return c.fields.filter(x=>x.type==='select').every(x=>!f[x.key]||r[x.key]===f[x.key]);
}
function kaFilterField(label,type,items,value,change,includeAll=true){
 const wrap=kaEl('label');wrap.className='field';wrap.append(kaEl('span',label));const el=kaEl(type==='select'?'select':'input');if(type==='select'){const all=kaEl('option','Todos');all.value='';if(includeAll)el.append(all);items.forEach(([v,l])=>{const o=kaEl('option',l);o.value=v;el.append(o);});}else el.type=type;
 el.value=value||'';el.onchange=()=>change(el.value);wrap.append(el);return wrap;
}
function kaBuildFilters(key,rows,root,render,search){
 const c=KA_CONFIG[key],controls=[];
 const add=(k,l,type,items=[])=>{const w=kaFilterField(l,type,items,kaFilters[k],v=>{kaFilters[k]=v;render();});controls.push(w);root.append(w);};
 c.fields.filter(f=>f.type==='select').forEach(f=>add(f.key,f.label,'select',Object.entries(f.choices)));
 if(c.fields.some(f=>f.key==='product_ref')){
  add('product','Producto','select',[...new Set(rows.map(r=>String(r.product_ref)))].sort().map(v=>[v,(kaCatalogProduct(v)?.name||v)+' · '+v]));
  add('category','Categoría','select',[...new Set(rows.map(kaCategory))].sort().map(v=>[v,v]));
 }
 const date=kaDateKey(key);if(date){const label=c.fields.find(f=>f.key===date)?.label||'Fecha';add('from',label+' desde','date');add('to','Hasta','date');}
 const b=kaButton('Limpiar filtros',()=>{kaFilters={};kaSearch='';search.value='';controls.forEach(w=>{const el=w.querySelector('select')||w.querySelector('input');if(el)el.value='';});render();});root.append(b);
}
function kaCell(f,r){
 const v=kaDisplay(f,r);if(!['status','stage'].includes(f.key))return v;
 const b=kaEl('span',v);b.className='ka-chip '+(['received','resolved','issued','customer'].includes(r[f.key])?'ka-chip-good':['cancelled','rejected','lost'].includes(r[f.key])?'ka-chip-bad':'ka-chip-warn');return b;
}
function kaModuleStats(key,rows){
 const count=(fn)=>String(rows.filter(fn).length),all=String(rows.length),pending=r=>['ordered','received'].includes(r.status)&&kaDue(r)>0;
 switch(key){
 case 'inventory':return [['Unidades disponibles',String(kaSum(rows,r=>kaN(r.quantity)))],['Valor disponible al costo',kaM(kaSum(rows,r=>r.quantity*kaN(r.unit_cost)))],['Vendidas desde conteos',String(kaSum(rows,r=>kaN(r.sales_deducted)))],['Reponer',count(r=>r.quantity<=r.min_quantity),'En o bajo mínimo']];
 case 'purchases':return [['Órdenes',all],['Saldo pendiente',kaM(kaSum(rows.filter(pending),kaDue))],['Vencidas',count(r=>pending(r)&&r.due_date&&r.due_date<todayISO())]];
 case 'customers':return [['Contactos',all],['Clientes',count(r=>r.stage==='customer')],['Seguimientos pendientes',count(r=>!['customer','lost'].includes(r.stage)&&r.next_contact&&r.next_contact<=todayISO())]];
 case 'warranties':return [['Casos',all],['En proceso',count(r=>!['resolved','rejected'].includes(r.status))],['Resueltos',count(r=>r.status==='resolved')]];
 case 'campaigns':{const m=rows.filter(r=>kaInMonth(r.campaign_date)),spend=kaSum(m,r=>kaN(r.spend)),margin=kaSum(m,r=>kaN(r.commercial_margin));return [['Inversión del mes',kaM(spend)],['Mensajes del mes',String(kaSum(m,r=>kaN(r.messages)))],['Ventas atribuidas',String(kaSum(m,r=>kaN(r.attributed_sales)))],['Margen tras publicidad',kaM(margin-spend),'Datos atribuidos manualmente',margin-spend<0?'red':'green']];}
 case 'suppliers':return [['Proveedores registrados',all]];
 case 'competition':return [['Observaciones',all],['Competidores',String(new Set(rows.map(r=>r.competitor)).size)],['Referencias observadas',String(new Set(rows.map(r=>r.product_ref)).size)]];
 case 'goals':return [['Metas del mes',count(r=>kaInMonth(r.month))],['Cumplidas',count(r=>kaExtras(key,r)[1]==='Cumplida')]];
 case 'documents':return [['Documentos',all],['Borradores',count(r=>r.status==='draft')],['Emitidos',count(r=>r.status==='issued')]];
 default:return [];
 }
}
const KA_CHARTS={capital:'Capital observado',net:'Ganancia estimada',expenses:'Gastos',profit:'Rentabilidad'};
function kaSeries(d,metric){
 if(metric==='capital')return d.closings.filter(c=>c.closing_date>=addDays(d.from,-1)&&c.closing_date<=d.end).map(c=>({date:c.closing_date,value:fcCapital(c)}));
 const dates=new Map();const day=k=>{if(!dates.has(k))dates.set(k,{date:k,sales:0,margin:0,ads:0,expenses:0,pending:0});return dates.get(k);};
 d.sales.forEach(s=>{const r=day(s.sale_date);r.sales+=kaN(s.quantity)*kaN(s.unit_sale_price_dop);r.margin+=s.seller_id===profile.id?marginOf(s):marginOf(s)/2;if(costPending(s))r.pending++;});
 d.ads.forEach(a=>day(a.spend_date).ads+=kaN(a.amount_dop));
 d.movements.filter(m=>m.kind==='expense').forEach(m=>day(m.movement_date).expenses+=kaN(m.amount_dop));
 return [...dates.values()].filter(r=>r.date>=d.from&&r.date<=d.end&&(metric!=='profit'||r.sales>0)).sort((a,b)=>a.date.localeCompare(b.date)).map(r=>{const net=r.margin-r.ads-r.expenses;return {...r,value:metric==='net'?net:metric==='expenses'?r.ads+r.expenses:net/r.sales*100};});
}
function kaChartPanel(d){
 const card=kaPanel('Evolución financiera'),tabs=kaEl('div'),chart=kaEl('div');tabs.className='ka-chart-tabs';card.append(tabs,chart);
 function render(metric){
  kaChartMetric=metric;tabs.replaceChildren();Object.entries(KA_CHARTS).forEach(([k,l])=>{const b=kaButton(l,()=>render(k));b.className='ka-chart-tab'+(k===metric?' active':'');b.setAttribute('aria-pressed',String(k===metric));tabs.append(b);});
  const points=kaSeries(d,metric),fmt=v=>metric==='profit'?v.toFixed(1)+'%':kaM(v),note=metric==='capital'?'Solo cierres registrados; sin interpolar ni estimar saldos.':metric==='net'?'Margen del dueño menos publicidad y otros gastos operativos.':metric==='expenses'?'Publicidad registrada + otros gastos operativos; no incluye retiros, compras ni pagos a vendedores.':'Resultado neto estimado / ventas del día; se omiten días sin ventas.';
  chart.replaceChildren(kaP(note));if(!points.length){const empty=kaEl('div','Sin datos para este gráfico en el período.');empty.className='ka-empty';chart.append(empty);return;}
  const max=Math.max(1,...points.map(p=>Math.abs(p.value))),plot=kaEl('div'),detail=kaEl('div'),choose=kaFilterField('Fecha del dato','select',points.map(p=>[p.date,fmtDMY(p.date)+' · '+fmt(p.value)]),points.at(-1).date,v=>{if(v)select(v);},false);plot.className='ka-chart-plot';detail.className='ka-chart-detail';detail.setAttribute('aria-live','polite');
  const bars=[];function select(date){const p=points.find(p=>p.date===date);if(!p)return;detail.textContent=fmtDMY(date)+' · '+KA_CHARTS[metric]+': '+fmt(p.value)+(p.pending?' · '+p.pending+' costos pendientes':'');const input=choose.querySelector('select');if(input)input.value=date;bars.forEach(b=>{b.classList.toggle('selected',b.dataset.date===date);b.setAttribute('aria-pressed',String(b.dataset.date===date));});}
  points.forEach(p=>{const col=kaEl('button'),bar=kaEl('span'),lab=kaEl('span',p.date.slice(8));col.type='button';col.className='ka-chart-point';col.dataset.date=p.date;col.title=fmtDMY(p.date)+': '+fmt(p.value);col.setAttribute('aria-label',col.title);bar.className='ka-chart-bar '+(p.value<0?'negative':'positive');bar.style.height=Math.max(2,Math.abs(p.value)/max*47)+'%';lab.className='ka-chart-day';col.append(bar,lab);col.onclick=()=>select(p.date);bars.push(col);plot.append(col);});
  chart.append(plot,choose,detail);select(points.at(-1).date);
 }
 render(kaChartMetric);return card;
}

function kaIsMobile(){return typeof window.matchMedia==='function'&&window.matchMedia('(max-width: 720px)').matches;}
function kaSetCollapsed(collapsed){const menu=$('ka-admin-menu');if(!menu)return;const hide=collapsed||!isOwner();menu.classList.toggle('hidden',hide);$('nav-capital').setAttribute('aria-expanded',String(!hide));}

/* V5: a single purchase form. Authoritative changes are atomic in Supabase. */
function kaPurchaseControls(form,editing){
 const id=editing?.id||crypto.randomUUID(), get=k=>form.elements.namedItem(k), paidBefore=kaN(editing?.paid);
 const box=kaEl('section');box.className='ka-purchase-sync';box.append(kaHeading('Pago y recepción'));
 const totals=kaEl('div');totals.className='ka-purchase-summary';totals.setAttribute('aria-live','polite');box.append(totals);
 const full=kaButton('Marcar pagada por completo',()=>{get('paid').value=String(Math.round((kaN(get('quantity').value)*kaN(get('unit_cost').value)+kaN(get('extras').value))*100)/100);refresh();});box.append(full);
 const pay=kaEl('div');pay.className='ka-purchase-fields';
 const link=kaEl('select');link.name='purchase_existing_movement';const ll=kaEl('label');ll.className='field';ll.append(kaEl('span','Movimiento de dinero'),link);pay.append(ll);
 const account=kaFieldInput(kaChoice('purchase_account','¿De qué cuenta salió el dinero?',{bank:'Banco',cash:'Efectivo'}),null);
 const ae=account.querySelector('select');const placeholder=kaEl('option','Seleccionar cuenta');placeholder.value='';ae.insertBefore(placeholder,ae.firstChild);ae.value='';
 const date=kaFieldInput(kaDate('purchase_payment_date','Fecha real del pago'),null);
 const de=date.querySelector('input');
 const confirmLabel=kaEl('label');confirmLabel.className='ka-confirm-distinct';const distinct=kaEl('input');distinct.type='checkbox';distinct.name='purchase_distinct';confirmLabel.append(distinct,document.createTextNode(' Confirmo que es otro pago distinto aunque coincida el monto, día y cuenta.'));
 const ph=kaP('Si ya anotaste la salida en Movimientos, vincúlala aquí. Solo se crea el abono nuevo, no el acumulado anterior. Se muestran movimientos sin vincular del período seleccionado.');
 pay.append(account,date,confirmLabel,ph);box.append(pay);
 const receive=kaEl('div');receive.className='ka-purchase-fields';
 const mode=kaFieldInput(kaChoice('purchase_receipt_mode','Inventario al recibir',{add:'Agregar unidades al inventario',counted:'Ya incluí estas unidades en mi conteo'}),{purchase_receipt_mode:editing?.status==='received'&&!editing.receipt_processed?'counted':'add'});
 const me=mode.querySelector('select');
 const rd=kaFieldInput(kaDate('purchase_receipt_date','Fecha de recepción'),{purchase_receipt_date:todayISO()});
 const re=rd.querySelector('input');
 receive.append(mode,rd,kaP('Si ya hay inventario de esta referencia, se sumará la cantidad y se calculará el costo promedio ponderado, incluyendo extras. Si las unidades ya estaban contadas, elige la segunda opción.'));
 box.append(receive);
 const done=kaP('Recepción ya procesada. No se sumarán unidades otra vez; solo puedes añadir pagos o editar información sin modificar producto, cantidad ni costos.');box.append(done);
 const locked=Boolean(editing?.receipt_processed);
 if(locked){['product_ref','quantity','unit_cost','extras','status'].forEach(k=>{get(k).disabled=true;});}
 get('paid').min=String(paidBefore);
 function delta(){return Math.round((kaN(get('paid').value)-paidBefore)*100)/100;}
 function candidates(){return (kaData.movements||[]).filter(m=>m.kind==='inventory'&&!m.purchase_id&&!m.omega_invoice_id&&Math.round(kaN(m.amount_dop)*100)===Math.round(delta()*100));}
 function refresh(){
  const newPayment=delta(),total=kaN(get('quantity').value)*kaN(get('unit_cost').value)+kaN(get('extras').value),status=get('status').value;
  const selected=link.value;link.replaceChildren();const first=kaEl('option','Registrar una salida nueva');first.value='';link.append(first);
  const possible=newPayment>0?candidates():[];
  possible.forEach(m=>{const o=kaEl('option',fmtDMY(m.movement_date)+' · '+(m.account==='bank'?'Banco':'Efectivo')+' · '+kaM(m.amount_dop)+' · '+m.description);o.value=m.id;link.append(o);});
  link.value=possible.some(m=>m.id===selected)?selected:'';
  const existing=possible.find(m=>m.id===link.value);
  if(existing){ae.value=existing.account;de.value=existing.movement_date;}
  pay.classList.toggle('hidden',newPayment<=0);link.disabled=newPayment<=0;ae.disabled=newPayment<=0||!!existing;de.disabled=newPayment<=0||!!existing;
  ae.required=newPayment>0&&!existing;de.required=newPayment>0&&!existing;
  const same=!existing&&newPayment>0&&possible.some(m=>m.account===ae.value&&m.movement_date===de.value);
  confirmLabel.classList.toggle('hidden',!same);distinct.disabled=!same;distinct.required=same;if(!same)distinct.checked=false;
  const getting=status==='received'&&!locked;receive.classList.toggle('hidden',!getting);me.disabled=!getting;re.disabled=!getting;me.required=getting;re.required=getting;
  done.classList.toggle('hidden',!locked);
  totals.replaceChildren(kaStats([['Total compra',kaM(total)],['Pago nuevo',kaM(newPayment)],['Por pagar',kaM(Math.max(0,total-kaN(get('paid').value)))]]));
  const impact=kaEl('p',newPayment>0?(existing?'Caja: se vinculará una salida existente.':'Caja: se registrará una salida por '+kaM(newPayment)+'.'):'Caja: no se creará otra salida.');
  const inventory=kaEl('p',getting?(me.value==='add'?'Inventario: se recibirán '+get('quantity').value+' unidades.':'Inventario: se marcará la recepción ya contada.'):(locked?'Inventario: recepción ya procesada.':'Inventario: sin cambios hasta recibir.'));
  impact.className=inventory.className='muted';totals.append(impact,inventory);
 }
 form.append(box);['quantity','unit_cost','extras','paid','status'].forEach(k=>{get(k).addEventListener('input',refresh);get(k).addEventListener('change',refresh);});
 [link,ae,de,me,re].forEach(el=>el.addEventListener('change',refresh));refresh();
 return {args(row){
  const product=kaCatalogProduct(row.product_ref);if(product&&!locked){const sameProduct=kaData.inventory.filter(r=>kaCatalogProduct(r.product_ref)?.id===product.id);if(sameProduct.length>1)throw Error('Hay más de un registro de este producto en inventario. Unifica el conteo antes de continuar.');row.product_ref=sameProduct[0]?.product_ref||String(product.reference||product.id);}
  if(delta()<0)throw Error('El pagado acumulado no puede reducirse automáticamente.');
  if(delta()>0&&(!ae.value||!de.value||de.value>todayISO()))throw Error('Selecciona cuenta y fecha del pago real.');
  if(row.status==='received'&&!locked&&(!re.value||re.value>todayISO()||re.value<row.purchase_date))throw Error('Revisa la fecha de recepción.');
  const existing=delta()>0&&link.value?link.value:null;
  return {p_id:id,p_expected_paid:editing?paidBefore:null,p_expected_status:editing?.status||null,p_row:row,
    p_account:delta()>0?ae.value:null,p_payment_date:delta()>0?de.value:null,p_existing_movement:existing,
    p_receipt_mode:row.status==='received'&&!locked?me.value:null,p_receipt_date:row.status==='received'&&!locked?re.value:null,
    p_product_name:product?.name||row.product_ref,p_confirm_distinct:!distinct.disabled&&distinct.checked};
 }};
}

/* V6: owner-only Muse connection management. The generated key is displayed once and never stored in the browser. */
function kaOmegaPanel(){
 const section=kaPanel('Sincronización de Omega');
 section.classList.add('ka-omega-panel');
 const status=kaEl('div');status.className='ka-omega-state';status.append(kaP('Consultando conexión…'));section.append(status);
 const details=kaEl('details');details.className='ka-omega-settings';const summary=kaEl('summary','Configurar conexión con Muse');details.append(summary);
 const form=kaEl('form');form.className='ka-form';
 const initialDate='2026-12-29';
 const date=kaFieldInput(kaDate('omega_start','Importar facturas desde'),{omega_start:initialDate});
 const start=date.querySelector('input');start.max=addDays(todayISO(),1);
 const mode=kaFieldInput(kaChoice('omega_account','Cómo identificar la cuenta',{verified:'Cuenta confirmada por comprobante',bank:'Banco por defecto, solo pagos confirmados'}),{omega_account:'verified'});
 const account=mode.querySelector('select');
 const create=kaEl('button','Generar clave de conexión');create.type='submit';create.className='btn btn-primary';
 const disable=kaButton('Desactivar conexión',async()=>{if(!isOwner()||!confirm('¿Desactivar la conexión? Los registros anteriores se conservarán.'))return;disable.disabled=true;try{const {error}=await sb.rpc('kodex_omega_configure_v6',{p_action:'disable',p_start_date:null,p_account_mode:null});if(error)throw error;secretBox.replaceChildren();secretBox.classList.add('hidden');await load();toast('Conexión revocada.');}catch(e){toast(dbError(e,'No se pudo revocar la conexión.'),true);}finally{disable.disabled=false;}});
 const actions=kaEl('div');actions.className='ka-form-actions';actions.append(disable,create);
 form.append(date,mode,kaP('La clave permite a Muse enviar únicamente facturas, pagos confirmados y recepciones de Omega. No concede acceso a ventas, vendedores ni lectura de tu base. Generar otra clave revoca la anterior.'),actions);details.append(form);section.append(details);
 const secretBox=kaEl('div');secretBox.className='ka-omega-secret hidden';section.append(secretBox);
 const log=kaEl('div');log.className='ka-omega-log';section.append(log);
 let active=false;
 const refresh=kaButton('Actualizar estado',()=>load());section.append(refresh);
 async function load(){
  if(!isOwner())return;
  try{
   const result=await sb.rpc('kodex_omega_status_v6');if(result.error)throw result.error;
   const data=result.data||{};active=Boolean(data.enabled);
   status.replaceChildren(kaEl('strong',active?'Conexión activa':'Conexión desactivada'),kaP(active?'Importación desde '+fmtDMY(data.start_date)+' · '+(data.account_mode==='bank'?'Banco por defecto para pagos confirmados':'Cuenta verificada por comprobante'):'Genera una clave cuando Muse esté listo para conectarse.'));
   start.value=data.start_date||initialDate;account.value=data.account_mode||'verified';create.textContent=active?'Renovar clave de conexión':'Generar clave de conexión';disable.disabled=!active;
   const recent=data.recent||[];
   log.replaceChildren(kaHeading('Últimas facturas de Muse'));
   if(recent.length)log.append(kaTable(['Factura','Fecha','Total','Pago confirmado','Recepción','Estado'],recent.map(r=>[r.invoice_number,fmtDMY(r.purchase_date),kaM(r.total_dop),kaM(r.paid_dop),r.receipt_date?fmtDMY(r.receipt_date):'Pendiente',r.last_note||'Sincronizada'])));
   else log.append(kaP('Todavía no hay facturas sincronizadas.'));
  }catch(e){status.replaceChildren(kaP('La conexión no está disponible. Verifica que la migración V6 esté aplicada.'));create.disabled=true;disable.disabled=true;}
 }
 form.onsubmit=async e=>{e.preventDefault();if(!isOwner()||create.disabled)return;if(active&&!confirm('¿Renovar la clave? Muse deberá usar la nueva.'))return;
  if(start.value<todayISO()&&!confirm('Esta fecha incluye facturas anteriores. Muse deberá comprobar que no estén registradas o contadas. ¿Continuar?'))return;
  create.disabled=true;secretBox.replaceChildren();secretBox.classList.add('hidden');
  try{
   const {data,error}=await sb.rpc('kodex_omega_configure_v6',{p_action:'rotate',p_start_date:start.value,p_account_mode:account.value});if(error)throw error;
   if(!data?.api_key)throw Error('No se recibió una clave');
   const key=kaEl('input');key.type='password';key.readOnly=true;key.autocomplete='off';key.value=data.api_key;key.setAttribute('aria-label','Clave privada de Muse');
   const reveal=kaButton('Mostrar',()=>{key.type=key.type==='password'?'text':'password';reveal.textContent=key.type==='password'?'Mostrar':'Ocultar';});
   const copy=kaButton('Copiar clave',async()=>{try{await navigator.clipboard.writeText(key.value);toast('Clave copiada. Compártela solo en la configuración privada de Muse.');}catch{toast('No se pudo copiar; muéstrala y selecciónala manualmente.',true);}});
   const hide=kaButton('Cerrar clave',()=>{key.value='';secretBox.replaceChildren();secretBox.classList.add('hidden');});
   secretBox.append(kaHeading('Clave privada — se muestra una sola vez'),kaP('Configúrala en Muse, no en un repositorio ni en un chat público.'),key,reveal,copy,hide);
   secretBox.classList.remove('hidden');await load();
  }catch(e){toast(dbError(e,'No se pudo generar la clave.'),true);}finally{create.disabled=false;}
 };
 load();return section;
}

/* V7: simplified daily workflow and independent cash reconciliation. */
const KA_GUIDE={
 overview:['Este es tu resumen: los importes provienen de los demás módulos. El banco y efectivo muestran el último saldo real registrado.', 'Durante el día, revisa compras, movimientos y existencias. Al terminar, entra a Cierre de caja.'],
 movements:['Aquí va el dinero que realmente entra o sale. Selecciona el tipo, la cuenta y el importe.','Las compras pagadas ya crean su salida. No repitas publicidad, comisiones ni pagos. Una venta no es un cobro: registra el dinero cuando lo recibas.'],
 purchases:['Muse registra cada factura en Compras con el código del producto, cantidad, costo, pago y recepción.','El sistema genera la salida de banco/efectivo al registrar el pago y suma las unidades al recibirlas. No registres esos datos de nuevo en Movimientos o Inventario.'],
 inventory:['Cuadra cada referencia con las unidades físicas que tienes ahora y confirma el conteo.','A partir de ese momento, las compras recibidas suman y las ventas registradas por ti o tus vendedores restan unidades automáticamente. Si el código no coincide, aparecerá una alerta.'],
 dailycash:['Al terminar el día, escribe el saldo real de banco (solo dinero del negocio) y efectivo.','El sistema compara con el último cierre y los movimientos reales registrados. Si falta un cobro o un gasto, regístralo antes de guardar. El cierre no mueve dinero ni modifica ventas.'],
 reports:['Consulta resultados estimados, capital observado y descarga registros.','Una ganancia estimada depende de los costos y gastos registrados. Los cierres de caja solo miden banco y efectivo; el capital completo requiere activos y deudas.']
};
function kaRenderGuide(){
 const root=$('ka-guide');if(!root)return;const lines=KA_GUIDE[kaTab];root.replaceChildren();root.classList.toggle('hidden',!lines);
 if(!lines)return;
 const detail=kaEl('details');detail.className='ka-help-details';detail.append(kaEl('summary','¿Cómo uso esta sección?'));lines.forEach(x=>detail.append(kaP(x)));root.append(detail);
}
function kaCashDiff(real,expected){return expected==null?null:Math.round((Number(real)-Number(expected))*100)/100;}
function kaCashValue(n){return n==null?'—':kaM(Number(n));}
function kaDailyCash(root){
 const d=kaData,history=(d.cash_closings||[]).slice().reverse();
 const date=kaEl('input');date.type='date';date.required=true;date.min=d.from;date.max=d.end;date.value=kaCashDate>=d.from&&kaCashDate<=d.end?kaCashDate:d.end;kaCashDate=date.value;
 const card=kaPanel('Cierre diario');const field=kaEl('label');field.className='field ka-cash-date';field.append(kaEl('span','Fecha del cierre'),date);card.append(field);
 const status=kaEl('p');status.className='muted';status.setAttribute('role','status');card.append(status);
 const form=kaEl('form');form.className='ka-cash-form';card.append(form);
 const detail=kaPanel('Historial de cierres diarios','Se conserva el cálculo registrado al cerrar. Si corriges movimientos anteriores, revisa los cierres afectados con Actualizar.');
 detail.append(kaTable(['Fecha','Banco real','Efectivo real','Diferencia banco','Diferencia efectivo','Acción'],history.filter(r=>r.closing_date>=d.from).map(r=>[fmtDMY(r.closing_date),kaCashValue(r.bank_dop),kaCashValue(r.cash_dop),kaCashValue(kaCashDiff(r.bank_dop,r.snapshot?.accounts?.bank?.expected)),kaCashValue(kaCashDiff(r.cash_dop,r.snapshot?.accounts?.cash?.expected)),kaButton('Ver cierre',()=>{date.value=r.closing_date;load();card.scrollIntoView({block:'start',behavior:'smooth'});})])));
 root.append(card,detail);let version=0;
 async function load(){
  const v=++version,selected=date.value;kaCashDate=selected;form.replaceChildren();status.textContent='Consultando movimientos registrados…';status.classList.remove('error');
  if(!selected||selected<d.from||selected>d.end){status.textContent='Selecciona una fecha del período.';return;}
  try{
   const {data:s,error}=await sb.rpc('kodex_cash_preview_v7',{p_date:selected});if(error)throw error;if(v!==version||kaTab!=='dailycash'||!isOwner()||!card.isConnected)return;
   const saved=history.find(r=>r.closing_date===selected);
   const gap=s.base_date&&s.base_date!==addDays(selected,-1);
   status.textContent=s.base_date?(gap?'Saldo inicial estimado desde el cierre del '+fmtDMY(s.base_date)+', más los movimientos registrados hasta ayer.':'Saldo inicial: cierre del '+fmtDMY(s.base_date)+'.'):'No hay un saldo inicial anterior: guarda el saldo real como punto de partida, sin diferencia calculada.';
   if(saved){const note=kaP('Ya existe un cierre guardado. Los saldos reales se muestran debajo; la comparación se recalcula con los movimientos actuales.');form.append(note);}
   const accounts=kaEl('div');accounts.className='ka-cash-accounts';const inputs={};
   for(const [key,label] of [['bank','Banco'],['cash','Efectivo']]){
    const a=s.accounts[key],box=kaEl('section');box.className='ka-cash-account';
    box.append(kaHeading(label),kaTable(['Concepto','RD$'],[['Saldo inicial',kaCashValue(a.opening)],['Entradas del día',kaCashValue(a.inflow)],['Salidas del día',kaCashValue(a.outflow)],['Saldo esperado',kaCashValue(a.expected)]]));
    if(a.unknown)box.append(kaP('Hay movimientos de tipo desconocido. Revisa antes de conciliar.'));
    const f=kaEl('label');f.className='field';f.append(kaEl('span','Saldo real de '+label.toLowerCase()+' (RD$)'));const input=kaEl('input');input.type='number';input.step='.01';input.min='0';input.max='999999999999.99';input.required=true;input.inputMode='decimal';input.value=saved?saved[key+'_dop']:'';f.append(input);box.append(f);inputs[key]=input;
    const diff=kaEl('div');diff.className='ka-cash-difference';diff.setAttribute('aria-live','polite');
    function update(){const valid=input.value!==''&&input.checkValidity(),n=valid?kaCashDiff(input.value,a.expected):null;diff.textContent=!valid?'Ingresa el saldo real':n===null?'Sin saldo inicial verificable':n===0?'Cuadra con lo registrado':'Diferencia: '+kaM(n);diff.className='ka-cash-difference '+(n===0?'good':n===null?'neutral':'warn');}
    input.oninput=update;update();box.append(diff);accounts.append(box);
   }
   form.append(accounts);
   const noteField=kaEl('label');noteField.className='field';const note=kaEl('textarea');note.maxLength=300;note.value=saved?.note||'';note.placeholder='Ej. diferencia por conciliar (opcional)';noteField.append(kaEl('span','Nota'),note);form.append(noteField);
   const help=kaEl('div');help.className='ka-callout';help.append(kaEl('strong','Antes de cerrar'),kaP('Confirma los cobros, gastos y pagos que faltan. No repitas salidas generadas por Compras. Si una diferencia persiste, guárdala para revisarla.'),kaButton('Ir a Movimientos',()=>kaSelectTab('movements')));form.append(help);
   const save=kaEl('button',saved?'Actualizar cierre':'Guardar cierre');save.type='submit';save.className='btn btn-primary';const actions=kaEl('div');actions.className='ka-form-actions';actions.append(save);form.append(actions);
   form.onsubmit=async e=>{e.preventDefault();if(!isOwner()||save.disabled||v!==version)return;if(saved&&!confirm('¿Actualizar el cierre de esta fecha? Si hay cierres posteriores, revísalos; conservarán su cálculo anterior.'))return;save.disabled=true;date.disabled=true;
    try{const {error}=await sb.rpc('kodex_cash_close_v7',{p_date:selected,p_bank:Number(inputs.bank.value),p_cash:Number(inputs.cash.value),p_note:note.value,p_preview:s,p_expected_updated_at:saved?.updated_at||null});if(error)throw error;toast('Cierre de caja guardado.');if(kaTab==='dailycash'&&isOwner())await kaLoad();}
    catch(e){const message=dbError(e,e.message||'No se pudo guardar el cierre. Actualiza y vuelve a intentar.');status.textContent=message;status.classList.add('error');toast(message,true);}finally{save.disabled=false;date.disabled=false;}
   };
  }catch(e){if(v===version&&card.isConnected){status.textContent='No se pudo consultar el cierre. '+(e.message||'Actualiza e inténtalo nuevamente.');status.classList.add('error');}}
 }
 date.onchange=load;load();
}
