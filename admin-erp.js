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
 inventory:{title:'Inventario físico',help:'Una fila por referencia. Actualiza el conteo físico; no modifica existencias ni ventas originales. La antigüedad corresponde a la unidad más antigua.',fields:[kaRef,kaField('name','Producto'),kaInt('quantity','Unidades contadas'),kaInt('min_quantity','Stock mínimo'),kaMoney('unit_cost','Costo unitario RD$'),kaDate('oldest_date','Fecha de la unidad más antigua'),kaDate('counted_date','Fecha del conteo'),kaNote]},
 suppliers:{title:'Proveedores',fields:[kaField('name','Proveedor'),kaField('contact','Contacto','text',{optional:true}),kaField('phone','Teléfono','tel',{optional:true}),kaField('terms','Condiciones / crédito','text',{optional:true}),kaNote]},
 purchases:{title:'Compras y órdenes',help:'Registra compras, abonos y vencimientos. Una orden no cambia el inventario ni crea movimientos de caja automáticamente; actualiza el conteo y registra pagos en Capital para evitar duplicados.',fields:[kaLink('supplier_id','Proveedor','suppliers'),kaDate('purchase_date','Fecha'),kaField('reference','Orden / factura'),kaRef,kaInt('quantity','Cantidad',{min:1}),kaMoney('unit_cost','Costo unitario RD$'),kaMoney('extras','Costos adicionales RD$'),kaMoney('paid','Pagado acumulado RD$'),kaDate('due_date','Vencimiento',true),kaChoice('status','Estado',{planned:'Planificada',ordered:'Ordenada',received:'Recibida',cancelled:'Cancelada'}),kaNote]},
 customers:{title:'Clientes y seguimiento CRM',fields:[kaField('name','Cliente'),kaField('phone','Teléfono','tel',{optional:true}),kaField('email','Correo','email',{optional:true}),kaChoice('stage','Etapa',{lead:'Interesado',contacted:'Contactado',quoted:'Cotizado',customer:'Cliente',lost:'No concretado'}),kaDate('next_contact','Próximo seguimiento',true),kaNote]},
 warranties:{title:'Garantías y servicio',fields:[kaLink('customer_id','Cliente','customers'),kaField('reference','Caso / número de serie'),kaRef,kaDate('opened_date','Fecha de apertura'),kaDate('expiration_date','Vencimiento de garantía',true),kaChoice('status','Estado',{open:'Abierto',diagnosis:'Diagnóstico',supplier:'Con proveedor',resolved:'Resuelto',rejected:'Rechazado'}),kaNote]},
 campaigns:{title:'Marketing y campañas',help:'Captura manual de Meta Ads. El margen atribuido debe estar después de comisiones y antes de publicidad. No se suma al gasto registrado en Capital.',fields:[kaDate('campaign_date','Fecha'),kaField('name','Campaña'),kaMoney('spend','Inversión RD$'),kaInt('messages','Mensajes'),kaInt('attributed_sales','Ventas atribuidas'),kaMoney('revenue','Ingresos atribuidos RD$'),kaMoney('commercial_margin','Margen atribuido RD$',{min:-999999999999}),kaNote]},
 competition:{title:'Precios de competencia',help:'Observaciones manuales por fecha y referencia; compara el precio más reciente de cada competidor.',fields:[kaDate('observed_date','Fecha observada'),kaRef,kaField('competitor','Competidor'),kaChoice('channel','Canal',{web:'Web',instagram:'Instagram',marketplace:'Marketplace',store:'Tienda',other:'Otro'}),kaMoney('price','Precio RD$',{min:.01}),kaField('source_url','URL de referencia','url',{optional:true}),kaNote]},
 goals:{title:'Metas mensuales',fields:[kaField('month','Mes','month'),kaChoice('metric','Indicador',{sales:'Ventas',net:'Resultado neto estimado',capital_growth:'Crecimiento de capital',withdrawals_max:'Límite de retiros'}),kaMoney('target','Meta RD$')]},
 documents:{title:'Documentos comerciales internos',help:'Cotizaciones, comprobantes internos y registro de devoluciones. No son NCF/e-CF ni alteran las ventas, comisiones, inventario o contabilidad existente.',fields:[kaDate('document_date','Fecha'),kaChoice('kind','Tipo',{quote:'Cotización',internal_invoice:'Comprobante interno NO FISCAL',return:'Registro de devolución',internal_credit:'Crédito interno NO FISCAL'}),kaField('reference','Número de documento'),kaLink('customer_id','Cliente','customers'),kaRef,kaInt('quantity','Cantidad',{min:1}),kaMoney('unit_price','Precio unitario RD$'),kaChoice('status','Estado',{draft:'Borrador',issued:'Emitido',cancelled:'Anulado'}),kaNote]}
};
const KA_TABS={overview:'Resumen ejecutivo',finance:'Resumen financiero',movements:'Movimientos',cashflow:'Flujo de caja',closings:'Cierres de capital',budget:'Presupuesto personal',accounting:'Contabilidad',inventory:'Inventario',suppliers:'Proveedores',purchases:'Compras',customers:'Clientes',warranties:'Garantías',documents:'Documentos',campaigns:'Marketing',pricing:'Calculadora de precios',competition:'Competencia',sellers:'Vendedores (consulta)',goals:'Metas',assistant:'Asistente',reports:'Reportes',audit:'Auditoría y seguridad'};
const KA_FINANCE_TABS=new Set(['finance','movements','cashflow','closings','budget']);
const KA_GROUPS=[
 ['Finanzas',['finance','movements','cashflow','closings','budget','accounting']],
 ['Operaciones',['inventory','suppliers','purchases','customers','warranties','documents']],
 ['Comercial',['campaigns','pricing','competition','sellers']],
 ['Gestión',['goals','assistant','reports','audit']]
];
const KA_SUBTITLES={overview:'Indicadores, alertas y decisiones del negocio.',finance:'Resultados del período, capital y retiros.',movements:'Gestiona los movimientos reales de dinero.',cashflow:'Entradas, salidas y diferencias por conciliar.',closings:'Registra los saldos reales del negocio al cierre.',budget:'Define y controla tus retiros personales.',inventory:'Control del inventario físico y necesidades de reposición.',suppliers:'Contactos y condiciones de compra.',purchases:'Órdenes, abonos y cuentas pendientes.',customers:'Seguimiento comercial de clientes.',warranties:'Casos de servicio y seguimiento.',documents:'Documentos comerciales internos, no fiscales.',campaigns:'Inversión y rentabilidad de campañas registradas.',pricing:'Estima precios y ganancias sin alterar las ventas.',competition:'Consulta observaciones de precios del mercado.',sellers:'Solo consulta; las ventas, pagos y comisiones originales se mantienen intactos.',accounting:'Estado de resultados y balance administrativo estimados.',goals:'Define objetivos y revisa su cumplimiento.',assistant:'Identifica prioridades a partir de tus registros.',reports:'Descarga datos administrativos y reportes.',audit:'Consulta los cambios en las tablas administrativas.'};
const KA_TABLES=Object.keys(KA_CONFIG);
let kaTab='overview', kaData=null, kaEditId=null, kaVersion=0, kaCreateOpen=false, kaSearch='', kaDetailsId=null;
const kaN=x=>Number(x)||0, kaM=x=>fmtMoney(x), kaSum=(a,f)=>a.reduce((s,r)=>s+f(r),0);
const kaMoneyField=k=>/cost|price|spend|revenue|margin|paid|extras|target/.test(k);
const kaMonth=()=> $('ka-month').value;
const kaInMonth=(s,m=kaMonth())=>String(s||'').slice(0,7)===m && String(s)<=todayISO();
const kaAge=d=>Math.floor((Date.parse(todayISO())-Date.parse(d))/86400000);
const kaDue=r=>Math.max(0,r.quantity*kaN(r.unit_cost)+kaN(r.extras)-kaN(r.paid));
const kaStatus=(msg,err=false)=>{$('ka-status').textContent=msg;$('ka-status').classList.toggle('error',err);};
function kaReset(){
 kaVersion++;kaData=null;kaEditId=null;kaTab='overview';kaCreateOpen=false;kaDetailsId=null;kaSearch='';
 if($('ka-panel')){$('ka-content').replaceChildren();$('ka-status').textContent='';$('ka-month').value='';$('ka-panel').classList.remove('hidden');$('fc-pages').classList.add('hidden');}
}
function kaUpdateNav(){
 const group=KA_GROUPS.find(([,items])=>items.includes(kaTab));
 $('ka-title').textContent=KA_TABS[kaTab];$('ka-subtitle').textContent=KA_SUBTITLES[kaTab]||'';$('ka-breadcrumb').textContent=group?'Administración / '+group[0]:'Administración';
 $('ka-tabs').querySelectorAll('[data-tab]').forEach(b=>{const active=b.dataset.tab===kaTab;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
 $('ka-tabs').querySelectorAll('details').forEach(d=>d.open=!!d.querySelector('[data-tab="'+kaTab+'"]'));
 $('ka-mobile-nav').value=kaTab;
}
function kaRefreshActive(){
 if(!isOwner())return;
 if(KA_FINANCE_TABS.has(kaTab))fcLoad();else kaLoad();
}
function kaSelectTab(t){
 if(!isOwner()||!KA_TABS[t])return;
 kaTab=t;kaEditId=null;kaCreateOpen=false;kaSearch='';kaDetailsId=null;
 kaUpdateNav();
 const finance=KA_FINANCE_TABS.has(t);
 $('ka-panel').classList.toggle('hidden',finance);$('fc-pages').classList.toggle('hidden',!finance);
 $('ka-status').classList.toggle('hidden',finance);$('fc-status').classList.toggle('hidden',!finance);
 $('fc-view').querySelectorAll('[data-fc-page]').forEach(e=>e.classList.toggle('hidden',e.dataset.fcPage!==t));
 fcClearEdit();fcToggleMovement(false);fcToggleClose(false);
 if(finance)fcLoad();else if(kaData)kaRender();else kaLoad();
 window.scrollTo({top:0,behavior:'auto'});
}
function kaOpen(){
 if(!isOwner())return;
 $('ka-month').value=$('fc-month').value;
 kaData=null;kaSelectTab('overview');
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
   ...KA_TABLES.map(k=>fetchAll(()=>sb.from('admin_'+k).select('*').order('id'))),
   fetchAll(()=>sb.from('sales').select('*').gte('sale_date',from).lte('sale_date',end).order('id')),
   fetchAll(()=>sb.from('ad_spend').select('spend_date,amount_dop').gte('spend_date',from).lte('spend_date',end).order('spend_date')),
   fetchAll(()=>sb.from('finance_movements').select('*').gte('movement_date',from).lte('movement_date',end).order('id')),
   fetchAll(()=>sb.from('finance_closings').select('*').lte('closing_date',end).order('closing_date')),
   fetchAll(()=>sb.from('finance_budgets').select('*').eq('month',from).order('month')),
   (async()=>{const {data,error}=await sb.from('admin_audit').select('id,happened_at,actor,table_name,operation,record_key').order('id',{ascending:false}).limit(1000);if(error)throw error;return data||[];})()
  ]);
  if(version!==kaVersion||!isOwner()||profile.id!==owner||month!==kaMonth())return;
  kaData=Object.fromEntries(KA_TABLES.map((k,i)=>[k,all[i]]));
  Object.assign(kaData,{sales:all[KA_TABLES.length],ads:all[KA_TABLES.length+1],movements:all[KA_TABLES.length+2],closings:all[KA_TABLES.length+3],budgets:all[KA_TABLES.length+4],audit:all[KA_TABLES.length+5],from,end});
  kaStatus('');kaRender();
 }catch(e){if(version===kaVersion&&isOwner()){console.error(e);kaStatus('No se pudo cargar. Verifica ambas migraciones SQL y conexión.',true);}}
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
  productsCache.forEach(p=>{const o=kaEl('option');o.value=String(p.reference||p.id);o.label=p.name;list.append(o);});label.append(list);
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
function kaExtras(key,r){
 if(key==='inventory')return [kaM(r.quantity*kaN(r.unit_cost)),String(kaAge(r.oldest_date))+' días',r.quantity<=r.min_quantity?'Revisar reposición':'OK'];
 if(key==='purchases')return [kaM(r.quantity*kaN(r.unit_cost)+kaN(r.extras)),r.status==='cancelled'?'—':kaM(kaDue(r))];
 if(key==='campaigns')return [r.messages?kaM(r.spend/r.messages):'—',r.attributed_sales?kaM(r.spend/r.attributed_sales):'—',r.messages?(r.attributed_sales/r.messages*100).toFixed(1)+'%':'—',r.spend?(r.revenue/r.spend).toFixed(2)+'x':'—',kaM(kaN(r.commercial_margin)-kaN(r.spend))];
 if(key==='documents')return [kaM(r.quantity*kaN(r.unit_price))];
 if(key==='goals'){const t=kaTotals(),v=({sales:t.sales,net:t.net,capital_growth:t.growth,withdrawals_max:t.withdrawals})[r.metric];return [kaInMonth(r.month)&&v!==null?kaM(v):'—',kaInMonth(r.month)&&v!==null?(r.metric==='withdrawals_max'?v<=r.target:v>=r.target)?'Cumplida':'Pendiente':'—'];}
 return [];
}
const KA_EXTRAS={inventory:['Valor al costo','Antigüedad máxima','Alerta'],purchases:['Total','Pendiente'],campaigns:['Costo/mensaje','Costo/venta','Ventas/mensajes','ROAS','Margen menos publicidad'],documents:['Total'],goals:['Actual (estimado)','Estado']};
const KA_NEW={inventory:'Nuevo conteo',suppliers:'Nuevo proveedor',purchases:'Nueva compra',customers:'Nuevo cliente',warranties:'Nueva garantía',campaigns:'Nueva campaña',competition:'Nuevo precio observado',goals:'Nueva meta',documents:'Nuevo documento'};
const KA_LIST_FIELDS={inventory:['name','product_ref','quantity','unit_cost'],suppliers:['name','contact','phone','terms'],purchases:['reference','supplier_id','purchase_date','status'],customers:['name','phone','stage','next_contact'],warranties:['reference','customer_id','product_ref','status'],campaigns:['name','campaign_date','spend','revenue'],competition:['product_ref','competitor','channel','price'],goals:['month','metric','target'],documents:['reference','kind','customer_id','status']};
function kaPanel(title,sub){const p=kaEl('section');p.className='card ka-section';if(title)p.append(kaHeading(title));if(sub)p.append(kaP(sub));return p;}
function kaGoButton(label,target,sub,after){const b=kaEl('button');b.type='button';b.className='ka-shortcut';b.append(kaEl('strong',label),kaEl('span',sub));b.onclick=()=>{kaSelectTab(target);if(after)after();};return b;}
function kaRenderCrud(root,key){
 const c=KA_CONFIG[key],rows=kaData[key],editing=rows.find(r=>r.id===kaEditId);
 const card=kaPanel(),head=kaEl('div');head.className='ka-section-head';
 const heading=kaEl('div');heading.append(kaHeading('Registros'),kaP(c.help||c.title));
 const add=kaEl('button','+ '+KA_NEW[key]);add.type='button';add.className='btn btn-primary';add.onclick=()=>{kaEditId=null;kaCreateOpen=true;kaDetailsId=null;kaRender();$('ka-editor')?.scrollIntoView({block:'nearest',behavior:'smooth'});};head.append(heading,add);card.append(head);
 const toolbar=kaEl('div');toolbar.className='ka-list-toolbar';const search=kaEl('input');search.type='search';search.placeholder='Buscar registros…';search.setAttribute('aria-label','Buscar registros');search.value=kaSearch;
 const count=kaEl('span');count.className='muted';toolbar.append(search,count);card.append(toolbar);
 const list=kaEl('div');list.className='ka-list-container';card.append(list);
 const fields=KA_LIST_FIELDS[key].map(k=>c.fields.find(f=>f.key===k)).filter(Boolean);
 const actions=r=>{const div=kaEl('div');div.className='ka-actions';
  const view=kaButton('Ver',()=>{kaDetailsId=kaDetailsId===r.id?null:r.id;kaCreateOpen=false;kaEditId=null;kaRender();$('ka-details')?.scrollIntoView({block:'nearest',behavior:'smooth'});});
  div.append(view,kaButton('Editar',()=>{kaEditId=r.id;kaCreateOpen=true;kaDetailsId=null;kaRender();$('ka-editor')?.scrollIntoView({block:'nearest',behavior:'smooth'});}),kaButton('Eliminar',async()=>{if(!isOwner()||!confirm('¿Eliminar este registro administrativo?'))return;try{const {error}=await sb.from('admin_'+key).delete().eq('id',r.id);if(error)throw error;kaEditId=null;kaDetailsId=null;kaCreateOpen=false;await kaLoad();}catch(e){toast(dbError(e,'No se pudo eliminar; puede tener registros vinculados.'),true);}}));return div;};
 const renderList=()=>{const q=kaSearch.trim().toLocaleLowerCase('es'),matches=rows.slice().reverse().filter(r=>!q||c.fields.some(f=>String(kaDisplay(f,r)).toLocaleLowerCase('es').includes(q)));count.textContent=matches.length+' de '+rows.length+' registros';
  if(!matches.length){const empty=kaEl('div');empty.className='ka-empty-state';empty.append(kaEl('strong',q?'No hay coincidencias':'Todavía no hay registros'),kaP(q?'Prueba con otra búsqueda.':'Usa el botón de arriba para agregar el primer registro.'));list.replaceChildren(empty);return;}
  list.replaceChildren(kaTable([...fields.map(f=>f.label),...(KA_EXTRAS[key]||[]),'Acciones'],matches.map(r=>[...fields.map(f=>kaDisplay(f,r)),...kaExtras(key,r),actions(r)])));};
 search.oninput=()=>{kaSearch=search.value;renderList();};renderList();root.append(card);
 if(kaCreateOpen){
  const editor=kaPanel();editor.id='ka-editor';editor.classList.add('ka-form-panel');const h=kaEl('div');h.className='ka-section-head';h.append(kaHeading(editing?'Editar registro':KA_NEW[key]),kaButton('Cerrar',()=>{kaCreateOpen=false;kaEditId=null;kaRender();}));editor.append(h);const form=kaEl('form');form.className='ka-form';
  c.fields.forEach(f=>form.append(kaFieldInput(f,editing)));
  if(key==='inventory'&&!editing){const ref=form.elements.namedItem('product_ref'),name=form.elements.namedItem('name'),cost=form.elements.namedItem('unit_cost');ref.addEventListener('change',()=>{const p=productsCache.find(p=>String(p.reference||p.id)===ref.value||String(p.id)===ref.value);if(p){if(!name.value)name.value=p.name||'';if(Number(cost.value)===0)cost.value=String(kaN(p.cost_dop));}});}
  const save=kaEl('button',editing?'Guardar cambios':'Guardar registro');save.className='btn btn-primary';save.type='submit';const foot=kaEl('div');foot.className='ka-form-actions';foot.append(kaButton('Cancelar',()=>{kaCreateOpen=false;kaEditId=null;kaRender();}),save);form.append(foot);
  form.onsubmit=async e=>{e.preventDefault();if(!isOwner()||save.disabled)return;save.disabled=true;try{
    const row=kaRecordFromForm(form,c);const query=sb.from('admin_'+key);const {error}=await (editing?query.update(row).eq('id',editing.id):query.insert(row));if(error)throw error;
    kaEditId=null;kaCreateOpen=false;kaDetailsId=null;await kaLoad();toast('Guardado.');
   }catch(e){toast(dbError(e,e instanceof Error?e.message:'No se pudo guardar. Revisa valores y duplicados.'),true);}finally{save.disabled=false;}};
  editor.append(form);root.insertBefore(editor,card);
 }
 const detail=rows.find(r=>r.id===kaDetailsId);
 if(detail){const box=kaPanel();box.id='ka-details';const h=kaEl('div');h.className='ka-section-head';h.append(kaHeading('Detalles del registro'),kaButton('Cerrar',()=>{kaDetailsId=null;kaRender();}));const dl=kaEl('dl');dl.className='ka-details-grid';[...c.fields.map(f=>[f.label,kaDisplay(f,detail)]),...(KA_EXTRAS[key]||[]).map((label,i)=>[label,kaExtras(key,detail)[i]])].forEach(([l,v])=>{const row=kaEl('div');row.append(kaEl('dt',l),kaEl('dd',v));dl.append(row);});box.append(h,dl);root.insertBefore(box,card);}
 if(key==='inventory'){
  root.append(kaHeading('Unidades vendidas por referencia · mes seleccionado'));
  const counts=new Map();kaData.sales.forEach(s=>{const p=productById(s.product_id),k=String(p?.reference||s.product_id),g=counts.get(k)||{units:0,margin:0,pending:0};g.units+=kaN(s.quantity);g.margin+=s.seller_id===profile.id?marginOf(s):marginOf(s)/2;if(costPending(s))g.pending++;counts.set(k,g);});
  root.append(kaTable(['Referencia','Unidades','Margen comercial','Costos pendientes'],[...counts].sort((a,b)=>b[1].units-a[1].units).map(([k,g])=>[k,g.units,kaM(g.margin),g.pending])));
  if(kaMonth()===todayISO().slice(0,7)){
   const days=Number(todayISO().slice(-2));root.append(kaHeading('Cobertura aproximada de inventario'),kaTable(['Producto','Conteo físico','Ventas del mes','Días de cobertura estimados'],rows.map(r=>{const p=productsCache.find(p=>String(p.id)===r.product_ref||String(p.reference)===r.product_ref),g=counts.get(String(p?.reference||p?.id||r.product_ref)),u=g?.units||0;return [r.name,r.quantity,u,u?Math.round(r.quantity*days/u):'Sin ventas en el mes'];})));
   root.append(kaP('Cobertura aproximada basada en las ventas del mes y el último conteo manual, no en existencias sincronizadas en tiempo real.'));
  }
  root.append(kaP('El conteo es manual. Las ventas del mes no se restan automáticamente del conteo físico, para no duplicar movimientos.'));
 }
 if(key==='purchases'){
  const group=new Map();rows.filter(r=>r.status!=='cancelled').forEach(r=>{const name=kaData.suppliers.find(s=>s.id===r.supplier_id)?.name||'Sin proveedor',k=r.product_ref+' / '+name,g=group.get(k)||{cost:0,qty:0};g.cost+=r.quantity*kaN(r.unit_cost)+kaN(r.extras);g.qty+=r.quantity;group.set(k,g);});
  root.append(kaHeading('Comparación de costos por proveedor'),kaTable(['Referencia / proveedor','Costo promedio con extras'],[...group].map(([k,v])=>[k,kaM(v.cost/v.qty)])));
 }
 if(key==='competition'){
  const latest=new Map();rows.filter(r=>r.observed_date<=todayISO()).sort((a,b)=>a.observed_date.localeCompare(b.observed_date)||String(a.created_at).localeCompare(String(b.created_at))).forEach(r=>latest.set(r.product_ref+'|'+r.competitor+'|'+r.channel,r));
  root.append(kaHeading('Últimos precios registrados'),kaTable(['Referencia','Competidor','Canal','Precio','Fecha'],[...latest.values()].sort((a,b)=>a.product_ref.localeCompare(b.product_ref)||a.price-b.price).map(r=>[r.product_ref,r.competitor,r.channel,kaM(r.price),r.observed_date])));
 }
}
function kaAlerts(){
 const t=kaTotals(),d=kaData,alerts=[];
 if(t.pending)alerts.push(t.pending+' ventas con costo pendiente: el resultado no es definitivo.');
 if(t.net<0)alerts.push('Resultado neto estimado negativo: '+kaM(t.net)+'.');
 if(t.growth!==null&&t.growth<=0)alerts.push('El capital no aumentó en el período.');
 if(d.budgets.length&&t.withdrawals>kaN(d.budgets[0].personal_limit_dop))alerts.push('Retiros por encima del presupuesto: '+kaM(t.withdrawals-d.budgets[0].personal_limit_dop)+'.');
 const slow=d.inventory.filter(r=>r.quantity>0&&kaAge(r.oldest_date)>=45),low=d.inventory.filter(r=>r.quantity<=r.min_quantity);
 if(slow.length)alerts.push(slow.length+' referencias tienen unidades antiguas (45+ días). Valor total de esas referencias: '+kaM(kaSum(slow,r=>r.quantity*kaN(r.unit_cost)))+'; no equivale al valor exacto de las unidades antiguas.');
 if(low.length)alerts.push(low.length+' referencias en o bajo stock mínimo.');
 const overdue=d.purchases.filter(r=>['ordered','received'].includes(r.status)&&r.due_date&&r.due_date<todayISO()&&kaDue(r)>0);
 if(overdue.length)alerts.push('Compras vencidas: '+kaM(kaSum(overdue,kaDue))+'.');
 const follow=d.customers.filter(r=>!['customer','lost'].includes(r.stage)&&r.next_contact&&r.next_contact<=todayISO());
 if(follow.length)alerts.push(follow.length+' seguimientos de clientes pendientes.');
 const bad=d.campaigns.filter(r=>kaInMonth(r.campaign_date)&&kaN(r.commercial_margin)<kaN(r.spend));
 if(bad.length)alerts.push(bad.length+' registros publicitarios con margen posterior a publicidad negativo.');
 return alerts;
}
function kaOverview(root){
 const t=kaTotals(),d=kaData,inv=kaSum(d.inventory,r=>r.quantity*kaN(r.unit_cost));
 const pending=kaSum(d.purchases.filter(r=>['ordered','received'].includes(r.status)),kaDue);
 const primary=kaStats([['Ventas del período',kaM(t.sales),'Lectura de ventas existentes'],['Resultado neto estimado',kaM(t.net),t.pending?'Costos pendientes':'Después de publicidad y gastos',t.net<0?'red':'green'],['Capital observado',t.latest?kaM(fcCapital(t.latest)):'—',t.latest?fmtDMY(t.latest.closing_date):'Falta registrar un cierre'],['Banco + efectivo',t.latest?kaM(kaN(t.latest.bank_dop)+kaN(t.latest.cash_dop)):'—','Último cierre registrado']]);primary.classList.add('ka-primary-stats');root.append(primary);
 const secondary=kaStats([['Retiros personales',kaM(t.withdrawals)],['Inventario contado',kaM(inv),'Conteo físico'],['Compras pendientes',kaM(pending)],['Variación de capital',t.growth===null?'—':kaM(t.growth),'Requiere cierres exactos']]);secondary.classList.add('ka-secondary-stats');root.append(secondary);
 const lower=kaEl('div');lower.className='ka-overview-grid';
 const tasks=kaPanel('Acciones rápidas');const quick=kaEl('div');quick.className='ka-quick-links';
 quick.append(kaGoButton('Registrar movimiento','movements','Gastos, cobros y pagos',()=>fcToggleMovement(true)),kaGoButton('Cerrar capital','closings','Actualizar saldos reales',()=>fcToggleClose(true)),kaGoButton('Inventario','inventory','Conteo y reposición'),kaGoButton('Compras','purchases','Órdenes y abonos'));tasks.append(quick);
 const alerts=kaPanel('Por revisar'),items=kaAlerts();if(items.length){const ul=kaEl('ul');ul.className='ka-alert-list';items.forEach(m=>ul.append(kaEl('li',m)));alerts.append(ul);}else{const empty=kaEl('div','No hay alertas según los registros disponibles.');empty.className='ka-empty';alerts.append(empty);}
 if(!t.latest){alerts.append(kaP('Registra un cierre para conocer tu capital real.'),kaButton('Ir a cierres',()=>kaSelectTab('closings')));}
 lower.append(tasks,alerts);root.append(lower);
 const history=kaPanel('Últimos cierres de capital');history.append(kaTable(['Fecha','Capital'],d.closings.slice().reverse().slice(0,5).map(c=>[fmtDMY(c.closing_date),kaM(fcCapital(c))])),kaButton('Ver todos los cierres',()=>kaSelectTab('closings')));root.append(history);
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
 root.append(kaHeading('Reportes y exportación'),kaP('Los archivos pueden contener información privada. Guárdalos en un lugar seguro. CSV compatible con Excel; imprimir permite guardar PDF. La copia JSON incluye módulos administrativos y movimientos/cierres hasta el período consultado, no es un respaldo completo de Supabase.'));
 const choose=kaEl('select');[...KA_TABLES,'movements','closings','budgets'].forEach(k=>{const o=kaEl('option',KA_CONFIG[k]?.title||k);o.value=k;choose.append(o);});
 root.append(choose,kaButton('Descargar CSV',()=>{if(isOwner())kaDownload('kodex-'+choose.value+'.csv','\ufeff'+kaCsv(kaData[choose.value]),'text/csv;charset=utf-8');}),kaButton('Exportar copia JSON',()=>{if(!isOwner()||!confirm('La copia contiene datos privados. ¿Descargar?'))return;const data=Object.fromEntries([...KA_TABLES,'movements','closings','budgets'].map(k=>[k,kaData[k]]));kaDownload('kodex-admin-'+kaMonth()+'.json',JSON.stringify({month:kaMonth(),exported_at:new Date().toISOString(),data},null,2),'application/json');}),kaButton('Imprimir reporte / PDF',()=>{if(!isOwner())return;kaSelectTab('accounting');window.print();}));
}
function kaAudit(root){
 root.append(kaHeading('Auditoría y seguridad'),kaP('Últimos 1,000 cambios: registro automático de altas, cambios y eliminaciones en tablas nuevas. Acceso exclusivo del propietario mediante RLS. No se agrega auditoría ni se alteran permisos en ventas históricas.'));
 root.append(kaTable(['Fecha','Tabla','Acción','Usuario','Registro'],kaData.audit.map(r=>[r.happened_at,r.table_name,r.operation,r.actor,r.record_key])));
}
function kaRender(){
 if(!isOwner()||!kaData||KA_FINANCE_TABS.has(kaTab))return;
 const root=$('ka-content');root.replaceChildren();
 if(KA_CONFIG[kaTab])kaRenderCrud(root,kaTab);
 else if(kaTab==='overview')kaOverview(root);
 else{const panel=kaPanel();({pricing:kaPrice,sellers:kaSellers,accounting:kaAccounting,assistant:kaAssistant,reports:kaReports,audit:kaAudit}[kaTab]||kaOverview)(panel);root.append(panel);}
}
function kaBind(){
 const menu=$('ka-tabs'),mobile=$('ka-mobile-nav');menu.replaceChildren();mobile.replaceChildren();
 const navButton=key=>{const b=kaEl('button',KA_TABS[key]);b.type='button';b.className='ka-nav-link';b.dataset.tab=key;b.onclick=()=>kaSelectTab(key);return b;};
 const option=key=>{const o=kaEl('option',KA_TABS[key]);o.value=key;return o;};
 menu.append(navButton('overview'));mobile.append(option('overview'));
 KA_GROUPS.forEach(([label,items])=>{const group=kaEl('details'),summary=kaEl('summary',label),list=kaEl('div');list.className='ka-group-links';group.append(summary,list);items.forEach(k=>list.append(navButton(k)));menu.append(group);const optgroup=kaEl('optgroup');optgroup.label=label;items.forEach(k=>optgroup.append(option(k)));mobile.append(optgroup);});
 mobile.onchange=()=>kaSelectTab(mobile.value);kaUpdateNav();
}
