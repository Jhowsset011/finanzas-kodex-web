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
const KA_TABS={overview:'Resumen',inventory:'Inventario',suppliers:'Proveedores',purchases:'Compras',customers:'Clientes',warranties:'Garantías',campaigns:'Marketing',pricing:'Precios',competition:'Competencia',sellers:'Vendedores (consulta)',documents:'Documentos',goals:'Metas',accounting:'Contabilidad',assistant:'Asistente',reports:'Reportes',audit:'Auditoría y seguridad'};
const KA_TABLES=Object.keys(KA_CONFIG);
let kaTab='overview', kaData=null, kaEditId=null, kaVersion=0;
const kaN=x=>Number(x)||0, kaM=x=>fmtMoney(x), kaSum=(a,f)=>a.reduce((s,r)=>s+f(r),0);
const kaMoneyField=k=>/cost|price|spend|revenue|margin|paid|extras|target/.test(k);
const kaMonth=()=> $('ka-month').value;
const kaInMonth=(s,m=kaMonth())=>String(s||'').slice(0,7)===m && String(s)<=todayISO();
const kaAge=d=>Math.floor((Date.parse(todayISO())-Date.parse(d))/86400000);
const kaDue=r=>Math.max(0,r.quantity*kaN(r.unit_cost)+kaN(r.extras)-kaN(r.paid));
const kaStatus=(msg,err=false)=>{$('ka-status').textContent=msg;$('ka-status').classList.toggle('error',err);};
function kaReset(){
 kaVersion++;kaData=null;kaEditId=null;kaTab='overview';
 if($('ka-panel')){$('ka-tabs').querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.tab==='overview'));$('ka-panel').classList.add('hidden');$('ka-content').replaceChildren();$('ka-status').textContent='';$('ka-month').value='';}
}
function kaSelectTab(t){
 if(!isOwner()||!KA_TABS[t])return;
 kaTab=t;kaEditId=null;
 $('ka-tabs').querySelectorAll('button').forEach(b=>b.classList.toggle('active',b.dataset.tab===t));kaRender();
}
function kaOpen(){
 if(!isOwner())return;
 $('ka-panel').classList.remove('hidden');
 if(!$('ka-month').value)$('ka-month').value=todayISO().slice(0,7);
 kaLoad();
 $('ka-panel').scrollIntoView({behavior:'smooth'});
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
  if(version!==kaVersion||!isOwner()||profile.id!==owner)return;
  kaData=Object.fromEntries(KA_TABLES.map((k,i)=>[k,all[i]]));
  Object.assign(kaData,{sales:all[KA_TABLES.length],ads:all[KA_TABLES.length+1],movements:all[KA_TABLES.length+2],closings:all[KA_TABLES.length+3],budgets:all[KA_TABLES.length+4],audit:all[KA_TABLES.length+5],from,end});
  kaStatus('Datos cargados · '+fmtDMY(from)+' – '+fmtDMY(end));kaRender();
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
function kaStats(items){const div=kaEl('div');div.className='stats-row ka-stats';items.forEach(([label,value,sub])=>{const s=kaEl('div');s.className='stat';const l=kaEl('div',label);l.className='s-label';const v=kaEl('div',value);v.className='s-value';s.append(l,v);if(sub){const p=kaEl('div',sub);p.className='s-sub';s.append(p);}div.append(s);});return div;}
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
 label.append(el);return label;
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
function kaRenderCrud(root,key){
 const c=KA_CONFIG[key],rows=kaData[key];root.append(kaHeading(c.title));if(c.help)root.append(kaP(c.help));
 const editing=rows.find(r=>r.id===kaEditId),form=kaEl('form');form.className='ka-form';
 c.fields.forEach(f=>form.append(kaFieldInput(f,editing)));
 const save=kaEl('button',editing?'Guardar cambios':'Agregar registro');save.className='btn btn-primary';save.type='submit';form.append(save);
 if(editing)form.append(kaButton('Cancelar',()=>{kaEditId=null;kaRender();}));
 form.onsubmit=async e=>{e.preventDefault();if(!isOwner()||save.disabled)return;save.disabled=true;try{
   const row=kaRecordFromForm(form,c);const query=sb.from('admin_'+key);const {error}=await (editing?query.update(row).eq('id',editing.id):query.insert(row));if(error)throw error;
   kaEditId=null;await kaLoad();toast('Guardado.');
  }catch(e){toast(dbError(e,e instanceof Error?e.message:'No se pudo guardar. Revisa valores y duplicados.'),true);}finally{save.disabled=false;}};
 root.append(form);
 const actions=r=>{const div=kaEl('div');div.className='ka-actions';div.append(kaButton('Editar',()=>{kaEditId=r.id;kaRender();}),kaButton('Eliminar',async()=>{if(!isOwner()||!confirm('¿Eliminar este registro administrativo?'))return;try{const {error}=await sb.from('admin_'+key).delete().eq('id',r.id);if(error)throw error;kaEditId=null;await kaLoad();}catch(e){toast(dbError(e,'No se pudo eliminar; puede tener registros vinculados.'),true);}}));return div;};
 const ordered=rows.slice().reverse();
 root.append(kaTable([...c.fields.map(f=>f.label),...(KA_EXTRAS[key]||[]),'Acciones'],ordered.map(r=>[...c.fields.map(f=>kaDisplay(f,r)),...kaExtras(key,r),actions(r)])));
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
 const t=kaTotals(),d=kaData, inv=kaSum(d.inventory,r=>r.quantity*kaN(r.unit_cost));
 root.append(kaHeading('Dashboard ejecutivo'),kaStats([['Ventas',kaM(t.sales)],['Resultado neto estimado',kaM(t.net)],['Retiros',kaM(t.withdrawals)],['Capital observado',t.latest?kaM(fcCapital(t.latest)):'—',t.latest?.closing_date],['Banco + efectivo',t.latest?kaM(kaN(t.latest.bank_dop)+kaN(t.latest.cash_dop)):'—','Último cierre'],['Inventario contado',kaM(inv),'Conteo manual'],['Crecimiento observado',t.growth===null?'—':kaM(t.growth)],['Compras pendientes',kaM(kaSum(d.purchases.filter(r=>['ordered','received'].includes(r.status)),kaDue))]]));
 root.append(kaHeading('Alertas'),...((kaAlerts().length?kaAlerts():['No hay alertas según los registros disponibles.']).map(kaP)));
 root.append(kaHeading('Historial de capital'),kaTable(['Fecha','Capital'],d.closings.slice().reverse().map(c=>[c.closing_date,kaM(fcCapital(c))])));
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
 if(!isOwner()||!kaData)return;
 const root=$('ka-content');root.replaceChildren();
 if(KA_CONFIG[kaTab])kaRenderCrud(root,kaTab);else({overview:kaOverview,pricing:kaPrice,sellers:kaSellers,accounting:kaAccounting,assistant:kaAssistant,reports:kaReports,audit:kaAudit}[kaTab]||kaOverview)(root);
}
function kaBind(){
 $('ka-open').onclick=kaOpen;
 $('ka-month').max=todayISO().slice(0,7);$('ka-month').onchange=()=>{kaEditId=null;kaLoad();};
 $('ka-refresh').onclick=kaLoad;
 Object.entries(KA_TABS).forEach(([key,label])=>{const b=kaEl('button',label);b.type='button';b.className='pill'+(key==='overview'?' active':'');b.dataset.tab=key;b.onclick=()=>kaSelectTab(key);$('ka-tabs').append(b);});
}
