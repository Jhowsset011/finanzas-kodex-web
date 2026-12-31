/* Control de capital — solo propietario; acceso protegido también por RLS. */
'use strict';
const FC_TYPES = {
  expense:['Gasto operativo',-1], withdrawal:['Retiro personal',-1],
  contribution:['Aporte de capital',1], collection:['Cobro de venta / cliente',1],
  inventory:['Compra de inventario',-1], seller_payment:['Pago a vendedor',-1],
  ads_payment:['Pago de publicidad',-1], debt_in:['Préstamo recibido',1],
  debt_out:['Pago de principal de deuda',-1], other_in:['Otra entrada / transferencia recibida',1],
  other_out:['Otra salida / transferencia enviada',-1]
};
const FC_FIELDS = ['bank','cash','inventory','receivable','other_assets','liabilities'];
const FC_LABELS = ['Banco (solo dinero del negocio)','Efectivo','Inventario al costo','Cuentas por cobrar','Otros activos','Deudas y obligaciones (incluye vendedores)'];
let fcRevision=0, fcEditing=null, fcMovementRows=[], fcFilters={};
const fcNum = v => Number(v)||0;
const fcSum = (rows, fn) => rows.reduce((a,r)=>a+fn(r),0);
const fcCapital = r => FC_FIELDS.reduce((a,k)=>a+(k==='liabilities'?-1:1)*fcNum(r[k+'_dop']),0);
function fcAmount(id,zero=false) {
  const el=$(id), raw=el.value, n=Number(raw);
  if(raw==='' || !Number.isFinite(n) || n<0 || (!zero&&n===0) || n>=1e12 || !el.checkValidity()) throw Error('Revisa los montos ingresados.');
  return n;
}
function fcStatus(message,error=false) {
  $('fc-status').textContent=message;
  $('fc-status').classList.toggle('error',error);
}
function fcReset() {
  kaReset();
  fcRevision++; fcEditing=null;fcMovementRows=[];fcFilters={};
  if(!$('fc-view')) return;
  $('fc-view').classList.add('hidden'); $('nav-capital').classList.add('hidden');
  $('fc-stats').innerHTML=''; $('fc-movements').innerHTML=''; $('fc-history').innerHTML='';
  $('fc-reconciliation').textContent=''; $('fc-budget-note').textContent='';
  $('fc-movement-form').reset(); $('fc-close-form').reset(); $('fc-budget-form').reset();
  $('fc-month').value=''; $('fc-status').textContent=''; $('fc-charts').replaceChildren();$('fc-filters').replaceChildren();fcToggleMovement(false);fcToggleClose(false);
  $('fc-save-movement').textContent='Guardar movimiento'; $('fc-cancel-edit').classList.add('hidden'); $('fc-movement-title').textContent='Nuevo movimiento';
}
function fcShow() {
  if(!isOwner()) return;
  showView('capital');
  if(!$('fc-month').value) $('fc-month').value=todayISO().slice(0,7);
  if(!$('fc-movement-date').value) $('fc-movement-date').value=todayISO();
  if(!$('fc-close-date').value) $('fc-close-date').value=todayISO();
  $('ka-month').value=$('fc-month').value;
  kaOpen();
  kaSetCollapsed(false);
}
function fcPeriod() {
  const m=$('fc-month').value, today=todayISO();
  if(!/^\d{4}-\d{2}$/.test(m)||m>today.slice(0,7)) throw Error('Elige un mes válido no futuro.');
  const from=m+'-01', last=addDays(shiftMonth(m,1)+'-01',-1);
  return {from,end:last>today?today:last,opening:addDays(from,-1)};
}
function fcTable(headers,rows) {
  return '<table class="data"><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table>';
}
function fcCells(values) { return '<tr>'+values.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>'; }
async function fcLoad() {
  if(!isOwner()) return;
  const revision=++fcRevision, owner=profile.id;
  $('fc-stats').innerHTML=''; $('fc-movements').innerHTML=''; $('fc-history').innerHTML='';
  $('fc-reconciliation').textContent=''; $('fc-budget-note').textContent='';$('fc-charts').replaceChildren();fcMovementRows=[];$('fc-filters').replaceChildren();
  fcStatus('Cargando datos…');
  try {
    const {from,end,opening}=fcPeriod();
    const [movements,closings,sales,ads,budgets]=await Promise.all([
      fetchAll(()=>sb.from('finance_movements').select('*').gte('movement_date',from).lte('movement_date',end).order('movement_date').order('id')),
      fetchAll(()=>sb.from('finance_closings').select('*').lte('closing_date',end).order('closing_date')),
      fetchAll(()=>sb.from('sales').select('*').gte('sale_date',from).lte('sale_date',end).order('id')),
      fetchAll(()=>sb.from('ad_spend').select('spend_date,amount_dop').gte('spend_date',from).lte('spend_date',end).order('spend_date')),
      fetchAll(()=>sb.from('finance_budgets').select('*').eq('month',from).order('month'))
    ]);
    if(revision!==fcRevision||!isOwner()||profile.id!==owner) return;
    const sumKind=k=>fcSum(movements,r=>r.kind===k?fcNum(r.amount_dop):0);
    const commercial=fcSum(sales,s=>s.seller_id===owner?marginOf(s):marginOf(s)/2);
    const pending=sales.filter(costPending).length, advertising=fcSum(ads,a=>fcNum(a.amount_dop));
    const expenses=sumKind('expense'), withdrawals=sumKind('withdrawal'), contributions=sumKind('contribution');
    const net=commercial-advertising-expenses, retained=net-withdrawals;
    const initial=closings.find(c=>c.closing_date===opening), final=closings.find(c=>c.closing_date===end);
    const latest=closings[closings.length-1];
    const tiles=[
      ['Margen comercial del dueño',commercial,'Después de la parte de vendedores'],
      ['Publicidad registrada',advertising,'Descontada una sola vez'],
      ['Otros gastos operativos',expenses,'No repetir publicidad, inventario ni pagos a vendedores'],
      ['Resultado neto estimado',net,pending?pending+' ventas con costo pendiente; resultado incompleto':'Según los gastos registrados'],
      ['Retiros personales',withdrawals,'No son gastos operativos'],
      ['Resultado retenido estimado',retained,'Antes de aportes y ajustes'],
      ['Último capital observado',latest?fcCapital(latest):null,latest?fmtDMY(latest.closing_date):'Registra un cierre'],
      ['Variación observada',initial&&final?fcCapital(final)-fcCapital(initial):null,'Requiere cierres exactos del período']
    ];
    $('fc-stats').replaceChildren(kaStats(tiles.map(([label,n,sub])=>[label,n===null?'—':fmtMoney(n),sub,n!==null&&n<0?'red':''])));
    const inflow=fcSum(movements,r=>FC_TYPES[r.kind]?.[1]===1?fcNum(r.amount_dop):0);
    const outflow=fcSum(movements,r=>FC_TYPES[r.kind]?.[1]===-1?fcNum(r.amount_dop):0);
    const lines=['Entradas registradas: '+fmtMoney(inflow)+' · Salidas registradas: '+fmtMoney(outflow)+' · Flujo registrado: '+fmtMoney(inflow-outflow)];
    if(initial&&final) {
      for(const [account,label] of [['bank','Banco'],['cash','Efectivo']]) {
        const expected=fcNum(initial[account+'_dop'])+fcSum(movements,r=>r.account===account?FC_TYPES[r.kind][1]*fcNum(r.amount_dop):0);
        lines.push(label+': esperado '+fmtMoney(expected)+' · real '+fmtMoney(final[account+'_dop'])+' · diferencia '+fmtMoney(fcNum(final[account+'_dop'])-expected));
      }
      if(!pending) {
        const expected=fcCapital(initial)+retained+contributions;
        lines.push('Capital esperado: '+fmtMoney(expected)+' · real: '+fmtMoney(fcCapital(final))+' · diferencia por explicar: '+fmtMoney(fcCapital(final)-expected)+'. Puede incluir ajustes, gastos omitidos o diferencias de inventario.');
      } else lines.push('Capital esperado no calculado: existen ventas con costo pendiente.');
    } else lines.push('Para conciliar, registra cierres al '+fmtDMY(opening)+' y '+fmtDMY(end)+'. Los cobros y pagos deben registrarse manualmente; una venta no implica cobro.');
    $('fc-reconciliation').replaceChildren(...lines.map(t=>{const p=document.createElement('p');p.textContent=t;return p;}));
    const limit=budgets.length?fcNum(budgets[0].personal_limit_dop):null;
    $('fc-limit').value=limit===null?'':limit;
    $('fc-budget-note').textContent=limit===null?'Sin presupuesto establecido.':'Retirado: '+fmtMoney(withdrawals)+' · disponible: '+fmtMoney(limit-withdrawals)+(withdrawals>limit?' · Límite excedido':'');
    fcMovementRows=movements;fcBuildFilters();fcRenderMovements();
    $('fc-charts').replaceChildren(kaChartPanel({sales,ads,movements,closings,from,end}));
    $('fc-history').innerHTML=fcTable(['Fecha','Banco','Efectivo','Inventario','Por cobrar','Otros activos','Deudas','Capital','Nota'],closings.slice().reverse().map(c=>fcCells([fmtDMY(c.closing_date),...FC_FIELDS.map(k=>fmtMoney(c[k+'_dop'])),fmtMoney(fcCapital(c)),c.note])));
    if(!closings.length) $('fc-history').insertAdjacentHTML('beforeend','<p class="ka-empty">Aún no has registrado cierres de capital.</p>');
    fcStatus(pending?'Hay ventas con costos pendientes; el resultado es estimado.':'');
  } catch(e) {
    if(revision!==fcRevision||!isOwner()) return;
    console.error(e); fcStatus('No se pudo cargar el control financiero. Verifica conexión y que se haya aplicado la migración SQL. '+(e instanceof Error?e.message:''),true);
  }
}
function fcEdit(r) {
  if(!isOwner()||!r||r.purchase_id||r.omega_invoice_id) return;
  fcEditing=r.id; $('fc-movement-date').value=r.movement_date; $('fc-kind').value=r.kind;
  $('fc-account').value=r.account; $('fc-amount').value=r.amount_dop; $('fc-description').value=r.description;
  $('fc-save-movement').textContent='Guardar cambios'; $('fc-cancel-edit').classList.remove('hidden');
  fcToggleMovement(true); $('fc-movement-title').textContent='Editar movimiento';
}
function fcDialog(id,button,open){
 const d=$(id);if(open&&!d.open)d.showModal();else if(!open&&d.open)d.close();
 $(button).setAttribute('aria-expanded',String(open));
}
function fcToggleMovement(open){fcDialog('fc-movement-panel','fc-new-movement',open);}
function fcToggleClose(open){fcDialog('fc-close-panel','fc-new-close',open);}
function fcRenderMovements(){
 const rows=fcMovementRows.filter(r=>(!fcFilters.kind||r.kind===fcFilters.kind)&&(!fcFilters.account||r.account===fcFilters.account)&&(!fcFilters.from||r.movement_date>=fcFilters.from)&&(!fcFilters.to||r.movement_date<=fcFilters.to)&&(!fcFilters.search||String(r.description||'').toLocaleLowerCase('es').includes(fcFilters.search.toLocaleLowerCase('es'))));
 $('fc-movements').innerHTML=fcTable(['Fecha','Tipo','Cuenta','Monto','Descripción','Acciones'],rows.slice().reverse().map(r=>
      fcCells([fmtDMY(r.movement_date),FC_TYPES[r.kind][0],r.account==='bank'?'Banco':'Efectivo',fmtMoney(r.amount_dop),r.description]).replace('</tr>',r.omega_invoice_id?'<td><span class="ka-chip ka-chip-good">Muse / Omega</span></td></tr>':r.purchase_id?'<td><span class="ka-chip ka-chip-good">Vinculado a compra</span></td></tr>':'<td><button type="button" class="link-green" data-edit="'+esc(r.id)+'">Editar</button> <button type="button" class="link-red" data-delete="'+esc(r.id)+'">Eliminar</button></td></tr>')));
 if(!rows.length)$('fc-movements').insertAdjacentHTML('beforeend','<p class="ka-empty">No hay movimientos que coincidan.</p>');
 $('fc-movements').querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>fcEdit(rows.find(r=>r.id===b.dataset.edit)));
 $('fc-movements').querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>fcDelete(b.dataset.delete,b));
}
function fcBuildFilters(){
 const root=$('fc-filters');root.replaceChildren();
 const add=(k,l,t,options=[])=>root.append(kaFilterField(l,t,options,fcFilters[k],v=>{fcFilters[k]=v;fcRenderMovements();}));
 add('kind','Tipo','select',Object.entries(FC_TYPES).map(([k,v])=>[k,v[0]]));add('account','Cuenta','select',[['bank','Banco'],['cash','Efectivo']]);add('from','Desde','date');add('to','Hasta','date');add('search','Descripción','search');
 root.append(kaButton('Limpiar filtros',()=>{fcFilters={};fcBuildFilters();fcRenderMovements();}));
}
function fcClearEdit() {
  fcEditing=null; $('fc-movement-form').reset(); $('fc-movement-date').value=todayISO();
  $('fc-save-movement').textContent='Guardar movimiento'; $('fc-cancel-edit').classList.add('hidden'); $('fc-movement-title').textContent='Nuevo movimiento';
}
async function fcDelete(id,b) {
  if(!isOwner()||!confirm('¿Eliminar este movimiento financiero?')) return;
  b.disabled=true;
  try { const {error}=await sb.from('finance_movements').delete().eq('id',id); if(error) throw error; if(fcEditing===id) {fcClearEdit();fcToggleMovement(false);} kaData=null; await fcLoad(); }
  catch(e){toast(dbError(e,'No se pudo eliminar.'),true);}
  finally{b.disabled=false;}
}
async function fcSave(e,button,action) {
  e.preventDefault(); if(!isOwner()||button.disabled) return;
  button.disabled=true;
  try { await action(); $('ka-month').value=$('fc-month').value; kaData=null; toast('Guardado.'); await fcLoad(); }
  catch(err){toast(dbError(err,err instanceof Error?err.message:'No se pudo guardar. Verifica la migración SQL.'),true);}
  finally{button.disabled=false;}
}
function fcDate(id) {const d=$(id).value; if(!d||d>todayISO()||!$(id).checkValidity()) throw Error('Fecha inválida o futura.'); return d;}
function fcBind() {
  kaBind();
  $('nav-capital').onclick=()=>{if(!isOwner())return;if($('fc-view').classList.contains('hidden'))fcShow();else kaSetCollapsed(!$('ka-admin-menu').classList.contains('hidden'));};
  $('fc-month').max=todayISO().slice(0,7);
  $('fc-month').onchange=()=>{fcFilters={};fcClearEdit();fcToggleMovement(false);fcToggleClose(false);$('ka-month').value=$('fc-month').value;kaData=null;kaRefreshActive();};
  $('fc-refresh').onclick=()=>{kaData=null;kaRefreshActive();};
  $('fc-logout').onclick=logout;
  $('fc-kind').innerHTML=Object.entries(FC_TYPES).map(([k,v])=>'<option value="'+k+'">'+esc(v[0])+'</option>').join('');
  $('fc-fields').innerHTML=FC_FIELDS.map((k,i)=>'<label class="field"><span>'+esc(FC_LABELS[i])+' (RD$)</span><input id="fc-'+k+'" type="number" min="0" step="0.01" required inputmode="decimal"></label>').join('');
  $('fc-cancel-edit').onclick=()=>{if(!$('fc-save-movement').disabled){fcClearEdit();fcToggleMovement(false);}};
  $('fc-new-movement').onclick=()=>{fcClearEdit();fcToggleMovement(true);$('fc-movement-date').focus();};
  $('fc-hide-movement').onclick=()=>{if(!$('fc-save-movement').disabled){fcClearEdit();fcToggleMovement(false);}};
  $('fc-movement-panel').oncancel=e=>{e.preventDefault();$('fc-hide-movement').onclick();};
  $('fc-new-close').onclick=()=>{fcToggleClose(true);$('fc-close-date').focus();};
  $('fc-hide-close').onclick=()=>{if(!$('fc-save-close').disabled)fcToggleClose(false);};
  $('fc-close-panel').oncancel=e=>{e.preventDefault();$('fc-hide-close').onclick();};
  $('fc-view').querySelectorAll('[data-ka-go]').forEach(b=>b.onclick=()=>{kaSelectTab(b.dataset.kaGo);if(b.dataset.kaGo==='closings'&&b.closest('[data-fc-page="cashflow"]'))fcToggleClose(true);});
  $('fc-movement-form').onsubmit=e=>fcSave(e,$('fc-save-movement'),async()=>{
    const description=$('fc-description').value.trim(); if(!description) throw Error('Escribe una descripción.');
    const row={movement_date:fcDate('fc-movement-date'),kind:$('fc-kind').value,account:$('fc-account').value,amount_dop:fcAmount('fc-amount'),description};
    const q=sb.from('finance_movements'); const {error}=await (fcEditing?q.update(row).eq('id',fcEditing):q.insert(row)); if(error) throw error;
    $('fc-month').value=row.movement_date.slice(0,7); fcClearEdit(); fcToggleMovement(false);
  });
  $('fc-close-form').onsubmit=e=>fcSave(e,$('fc-save-close'),async()=>{
    const row={closing_date:fcDate('fc-close-date'),note:$('fc-close-note').value.trim()};
    FC_FIELDS.forEach(k=>row[k+'_dop']=fcAmount('fc-'+k,true));
    const {data,error:readError}=await sb.from('finance_closings').select('closing_date').eq('closing_date',row.closing_date).maybeSingle();
    if(readError) throw readError; if(data&&!confirm('Ya existe un cierre en esa fecha. ¿Reemplazarlo?')) throw Error('Cierre sin cambios.');
    const {error}=await sb.from('finance_closings').upsert(row,{onConflict:'closing_date'});if(error) throw error;
    $('fc-close-form').reset();$('fc-close-date').value=todayISO();fcToggleClose(false);
  });
  $('fc-budget-form').onsubmit=e=>fcSave(e,$('fc-save-budget'),async()=>{
    const {from}=fcPeriod(); const {error}=await sb.from('finance_budgets').upsert({month:from,personal_limit_dop:fcAmount('fc-limit',true)},{onConflict:'month'});if(error) throw error;
  });
}
