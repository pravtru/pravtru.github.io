'use strict';

// Условия IF уже применены для выбранного исполнения и версии прибора.
function renderDeviceReference(root,content,nav) {
 const protocol=children(root,'PROTOCOL')[0], params=children(root,'PARAMETERS')[0];
 if(!protocol&&!params)return;
 for(const link of nav.querySelectorAll('[data-reference]'))link.remove();
 const attr=(n,key)=>n.getAttribute(key)||'';
 const headings={protocol:'Протокол и регистры',parameters:'Параметры настройки'};
 const modes={run:'В работе и при останове',stop:'Только при останове',read:'Только чтение',check:'Уточнить доступ',reserved:'Резерв',R:'Чтение',W:'Запись',RW:'Чтение и запись'};
 const groups=params?children(params,'GROUP'):[];
 const lists=new Map((params?children(params,'OPTIONS'):[]).map(n=>[attr(n,'id'),n]));
 const settings=groups.flatMap(group=>children(group,'PARAM').map(node=>({node,group})));
 const codes=new Set(settings.map(({node})=>attr(node,'code')));
 const normalize=s=>s.toLowerCase().replaceAll('ё','е').replace(/([a-z]\w)[-](\d\d)\b/g,'$1.$2').replace(/\b(?:0x)?([a-f\d]{4})h?\b/g,'$1');
 function section(id){
  const a=el('a',headings[id],nav);a.href='#'+id;a.dataset.reference=id;
  const s=el('section',null,content,'device-ref');s.id=id;
  el('h2',headings[id],s);
  return s;
 }
 function source(parent,doc,node){
  const url=attr(node,'source')||attr(doc,'source'),page=attr(node,'page');
  if(!page)return;
  const link=el(/^https?:\/\//i.test(url)?'a':'span','стр. '+page,parent,'ref-source');
  if(link.tagName==='A'){link.href=url.split('#')[0]+'#page='+encodeURIComponent(page);link.target='_blank';link.rel='noopener';}
 }
 function choices(parent,list){
  const d=el('details',null,parent);
  el('summary',attr(list,'name'),d);
  const dl=el('dl',null,d,'ref-codes');
  for(const item of children(list,'OPTION')){
   el('dt',attr(item,'value'),dl);
   el('dd',attr(item,'name'),dl);
  }
  source(d,params,list);
 }
 function select(bar,label,items){
  const box=el('select',null,el('label',label,bar),'form-select');
  for(const [key,name] of items)el('option',name,box).value=key;
  return box;
 }
 function note(parent,n,doc){
  const box=el('div',null,parent);
  el('strong',attr(n,'name'),box);
  source(box,doc,n);
  el('p',n.textContent.trim(),box);
 }
 // Основной адрес и адрес временной записи берутся из той же строки PARAM.
 let showParameter,showRegisters;
 const mappedCodes=new Set();
 function directory(s,isParams,rows){
  const bar=el('div',null,s,'ref-filters');
  const input=el('input',null,el('label','Поиск',bar),'form-control');
  input.type='search';input.placeholder=isParams?'Код, название или функция…':'Адрес HEX или DEC, название…';
  const categories=isParams?groups.map(g=>[attr(g,'id'),attr(g,'id')+' · '+attr(g,'name')]):
   [['R','Чтение'],['W','Запись'],['setting','Адреса параметров'],['check','Требуют сверки']];
  const filter=select(bar,isParams?'Группа':'Назначение',[['',isParams?'Все группы':'Все регистры'],...categories]);
  const variants=[...new Set(rows.map(r=>attr(r.node,'model')).filter(v=>v&&v!=='check'))];
  const model=variants.length?select(bar,'Исполнение',[['','Для этой модели'],['*','Все исполнения'],...variants.map(v=>[v,'Только '+v])]):null;
  const reset=el('button','Сбросить',bar,'btn btn-outline-secondary');reset.type='button';
  const hint=el('p',null,s,'ref-hint');
  const pager=el('div',null,s,'ref-pager');
  const count=el('span',null,pager);count.setAttribute('role','status');
  const prev=el('button','Назад',pager,'btn btn-sm btn-outline-primary');
  const next=el('button','Далее',pager,'btn btn-sm btn-outline-primary');
  const wrap=el('div',null,s,'ref-scroll');
  const t=el('table',null,wrap,'table ref-table');
  const tr=el('tr',null,el('thead',null,t));
  const labels=isParams?['Код','Параметр и описание','Диапазон','Заводское','Изменение']:['Адрес HEX','Назначение и описание','Доступ','Шаг / формат'];
  for(const h of labels)el('th',h,tr).scope='col';
  const body=el('tbody',null,t);
  const perPage=15;
  let page=0;
  for(const row of rows){
   const {node,group}=row;
   row.decimal=!isParams&&/^[a-f\d]{4}$/i.test(attr(node,'address'))?String(parseInt(attr(node,'address'),16)):'';
   row.links=!isParams&&!group?attr(node,'code').split(/,\s*/).filter(c=>c&&codes.has(c)):[];
   for(const code of row.links)mappedCodes.add(code);
   row.search=normalize([attr(node,'code'),attr(node,'name'),attr(node,'address'),attr(node,'ram'),node.textContent,
    group?attr(group,'name'):'',...[...(lists.get(attr(node,'options'))?.children||[])].map(o=>attr(o,'name'))].join(' '));
  }
  function update(){
   const terms=normalize(input.value.trim()).split(/\s+/);
   const id=filter.value;
   const number=!isParams&&input.value.trim().match(/^(\d+)(d)?$/);
   let found=rows.filter(({node,group,search,decimal,links})=>{
    const v=attr(node,'model'),access=attr(node,'access');
    if(model&&model.value!=='*'&&(model.value?v!==model.value:v&&v!=='check'))return false;
    if(id){
     if(isParams){if(attr(group,'id')!==id)return false;}
     else if(id==='setting'){if(!group&&!links.length)return false;}
     else if(id==='check'){if(!node.hasAttribute('check')&&access!=='check'&&v!=='check')return false;}
     else if(group?(id==='W'&&!['run','stop'].includes(access)):!access.includes(id))return false;
    }
    if(number&&number[2])return decimal===number[1];
    return (number&&decimal===number[1])||terms.every(q=>search.includes(q));
   });
   if(terms.length===1&&terms[0]){
    let exact=found.filter(({node,links})=>['code','address','ram'].some(k=>normalize(attr(node,k))===terms[0])||links.some(c=>normalize(c)===terms[0]));
    if(number&&!exact.length)exact=found.filter(r=>r.decimal===number[1]);
    // У некоторых приводов регистр букв различает настройки, например UL и uL.
    const sameCase=exact.filter(({node})=>attr(node,'code')===input.value.trim());
    if(exact.length)found=sameCase.length?sameCase:exact;
   }
   const first=page*perPage;
   count.textContent=found.length?(first+1)+'–'+Math.min(first+perPage,found.length)+' из '+found.length:
    model&&!model.value?'Совпадений нет. Проверьте фильтры или выберите «Все исполнения».':'Совпадений нет. Измените поиск или фильтры.';
   prev.disabled=!page;next.disabled=first+perPage>=found.length;
   hint.textContent=isParams&&id?attr(groups.find(g=>attr(g,'id')===id),'description'):'';
   hint.hidden=!hint.textContent;
   body.replaceChildren();wrap.hidden=!found.length;
   let last=null;
   for(const {node,group,decimal,links} of found.slice(first,first+perPage)){
    const get=key=>attr(node,key),code=get('code'),access=get('access');
    if(isParams&&group!==last){
     const th=el('th',attr(group,'id')+' · '+attr(group,'name'),el('tr',null,body,'ref-group'));
     th.colSpan=labels.length;
     if(!id)el('div',attr(group,'description'),th,'ref-help');
     last=group;
    }
    const row=el('tr',null,body);
    function cell(value){const td=el('td',value,row);td.dataset.label=labels[row.cells.length-1];return td;}
    const key=cell();
    el('b',isParams?code:get('address')||'—',key);
    if(decimal)el('small',decimal+' DEC',key);
    if(isParams&&get('address'))el('small',get('address')+'H',key);
    if(isParams&&mappedCodes.has(code)){
     const a=el('a','Регистры',key);a.href='#protocol';
     a.onclick=()=>showRegisters(code);
    }
    if(get('ram'))el('small','RAM '+get('ram')+'H',key);
    if(!isParams&&code){
     if(group||links.length){
      for(const target of group?[code]:links){
       const a=el('a',target,key);a.href='#parameters';
       a.onclick=()=>showParameter(target);
      }
     }else el('small',code,key);
    }
    const desc=cell();
    el('strong',get('name'),desc);
    source(desc,group?params:protocol,node);
    if(get('model')||get('check'))el('div',get('model')&&get('model')!=='check'?'Только '+get('model'):'Требуется сверка с исполнением или руководством',desc,'ref-warning');
    el('div',node.textContent.trim(),desc);
    if(lists.has(get('options')))choices(desc,lists.get(get('options')));
    if(isParams){cell(get('range'));cell(get('default'));}
    cell(modes[access]||access);
    if(!isParams)cell(group?get('range'):get('scale'));
   }
  }
  function refresh(){page=0;update();wrap.scrollTop=0;}
  function clear(value=''){input.value=value;filter.value='';if(model)model.value='';refresh();}
  if(isParams)showParameter=code=>{clear(code);input.focus({preventScroll:true});};
  else showRegisters=code=>{clear(code);input.focus({preventScroll:true});};
  reset.onclick=()=>clear();
  for(const pick of [filter,model])if(pick)pick.onchange=refresh;
  input.oninput=refresh;
  prev.onclick=()=>{page--;update();wrap.scrollTop=0;};next.onclick=()=>{page++;update();wrap.scrollTop=0;};
  update();
 }
 if(protocol){
  const s=section('protocol');
  el('h3',[attr(protocol,'name'),attr(protocol,'interface')].filter(Boolean).join(' · '),s);
  const notes=children(protocol,'NOTE');
  for(const n of notes.slice(0,3))note(s,n,protocol);
  if(notes.length>3){
   const more=el('details',null,s);el('summary','Формат обмена, примеры и правила адресации',more);
   for(const n of notes.slice(3))note(more,n,protocol);
  }
  const faults=children(protocol,'FAULT');
  if(faults.length){
   const d=el('details',null,s);el('summary','Коды ошибок и аварий (HEX)',d);
   const dl=el('dl',null,d,'ref-codes');
   for(const f of faults){el('dt',attr(f,'value'),dl);el('dd',attr(f,'name'),dl);}
  }
  el('h3','Карта регистров',s);
  el('p','Под адресом HEX указано десятичное значение. В поиске при совпадении приоритет у HEX. Для точного поиска добавьте H для HEX или d для DEC.'+
   (settings.some(r=>r.node.hasAttribute('ram'))?' RAM — временная запись.':''),s,'ref-help');
  directory(s,false,[...children(protocol,'REGISTER').map(node=>({node})),...settings.filter(r=>r.node.hasAttribute('address'))]);
 }
 if(params){
  const s=section('parameters');
  el('p','Справочник по руководству изготовителя. Заводские значения могут зависеть от исполнения. Раскройте списки функций в описании или найдите нужную функцию по названию. Прочерк означает отсутствие данных.',s,'ref-help');
  directory(s,true,settings);
 }
}
