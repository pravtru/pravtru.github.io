'use strict';
const groups = [
 ['general','Общие данные',null], ['SA','Схемы автоматизации','схема автоматизации'],
 ['SP','Принципиальные схемы','схема принципиальная'], ['SV','Схемы внешних соединений','схема внешних соединений'],
 ['PL','План цепей управления','план'], ['spec','Спецификация','спецификация оборудования']
];
const cache = new Map();
const children = (node, tag) => Array.from(node.children).filter(e => e.localName === tag);
const text = (node, tag) => children(node,tag)[0]?.textContent.trim() || '';
const xml = node => new XMLSerializer().serializeToString(node);
const el = (tag, value, parent, cls) => { const e=document.createElement(tag); if(value != null)e.textContent=value; if(cls)e.className=cls; if(parent)parent.append(e); return e; };
async function load(name) {
 if(!cache.has(name)) cache.set(name, fetch(encodeURIComponent(name)+'.xml').then(async r => {
  if(!r.ok)throw Error('Не удалось загрузить '+name+'.xml ('+r.status+')');
  const bytes=new Uint8Array(await r.arrayBuffer());
  const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
  const doc=new DOMParser().parseFromString(new TextDecoder(encoding).decode(bytes),'application/xml');
  if(doc.querySelector('parsererror'))throw Error('Некорректный XML: '+name);
  return doc.documentElement;
 }));
 return (await cache.get(name)).cloneNode(true);
}
function holds(condition, values) {
 return !condition || condition.split(/\s+/).every(term => {
  const m=term.match(/^(\w+)(!=|>=|<=|=|>|<)(.*)$/); if(!m)return false;
  let a=values[m[1]]??'',b=m[3]; if(a!==''&&b!==''&&Number.isFinite(Number(a))&&Number.isFinite(Number(b))){a=Number(a);b=Number(b);}
  return ({'=':a==b,'!=':a!=b,'>':a>b,'<':a<b,'>=':a>=b,'<=':a<=b})[m[2]];
 });
}
function expandRows(root, values, replace) {
 const scope={...values};
 for(const rows of root.querySelectorAll('Rows')){
  const source=replace(rows.getAttribute('source'));
  if(!Object.hasOwn(values,source))continue;
  const fields=rows.getAttribute('fields').trim().split(/\s+/);
  const records=values[source].split(/[,;\r\n]/).map(s=>s.trim()).filter(Boolean)
   .map(record=>record.split(':').map(value=>value.trim()));
  if(records.some(record=>record.length!==fields.length||record.some(value=>!value))){
   throw Error('Формат записи '+fields.join(':'));
  }
  scope[source+'_count']=records.length;
  fields.forEach((field,column)=>{
   scope[field+'_length']=records.reduce((max,record)=>Math.max(max,record[column].length),1);
  });
  const content=root.ownerDocument.createDocumentFragment();
  records.forEach((record,index)=>{
   const local={...scope,row_index:index};
   fields.forEach((field,column)=>local[field]=record[column]);
   const row=rows.cloneNode(true);
   apply(row,local);
   content.append(...row.children);
  });
  rows.replaceWith(content);
 }
 return scope;
}
function apply(root, values) {
 const replace = s => s.replace(/\{([^{}]+)\}/g,(all,key)=>{
  if(Object.hasOwn(values,key))return values[key];
  const expr=key.replace(/[A-Za-z_]\w*/g,name=>values[name]??name);
  if(!/^[\d.\s+*/-]+$/.test(expr))return all;
  let sum=0;
  for(const term of expr.replace(/\s/g,'').match(/[+-]?[^+-]+/g)||[]){
   const tokens=term.split(/([*/])/);let value=Number(tokens[0]);
   for(let i=1;i<tokens.length;i+=2)value=tokens[i]==='*'?value*Number(tokens[i+1]):value/Number(tokens[i+1]);
   sum+=value;
  }
  return Number.isFinite(sum)?String(sum):all;
 });
 if(root.querySelector('Rows'))values=expandRows(root,values,replace);
 for(const n of Array.from(root.querySelectorAll('[IF]'))){if(!holds(n.getAttribute('IF'),values))n.remove();else n.removeAttribute('IF');}
 for(const n of [root,...root.querySelectorAll('*')]){
  for(const a of Array.from(n.attributes))if(a.name!=='IF')n.setAttribute(a.name,replace(a.value));
  for(const t of Array.from(n.childNodes))if(t.nodeType===3)t.nodeValue=replace(t.nodeValue);
 }
}
function layoutDevices(svg) {
 const node=(tag,attrs={},value='')=>{
  const n=svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,v] of Object.entries(attrs))n.setAttribute(key,v);
  if(value)n.textContent=value;
  return n;
 };
 const pr=(bid,value,attrs={})=>node('Pr',{bid,...attrs},value);
 const words=value=>value.trim().split(/\s+/).filter(Boolean);
 for(const device of Array.from(svg.querySelectorAll('Device'))){
  const groups=children(device,'Group'),pins=groups.flatMap(g=>children(g,'Pin'));
  const byNumber=new Map(pins.map(p=>[p.getAttribute('n'),p]));
  const sourceBox=device.getAttribute('source-box');
  const requestedPins=device.getAttribute('pins');
  const selection=!requestedPins||requestedPins==='{pins}'?(sourceBox?'*':'auto'):requestedPins;
  const visible=new Set(selection==='*'?byNumber.keys():
   selection==='auto'?pins.filter(p=>p.parentElement.getAttribute('block')!=='Eth').map(p=>p.getAttribute('n')):words(selection));
  for(const number of visible){
   const pin=byNumber.get(number);
   if(!pin)throw Error('Неизвестная клемма цифрового устройства: '+number);
   for(const required of words(pin.getAttribute('requires')||''))visible.add(required);
  }
  const requestedLayout=device.getAttribute('layout');
  const layoutMode=!requestedLayout||requestedLayout==='{device_layout}'?(sourceBox?'source':'standard'):requestedLayout;
  if(sourceBox&&layoutMode==='source'){
   const layout=node('g');
   for(const item of Array.from(device.children)){
    if(item.localName!=='Group'){
     const copy=item.cloneNode(true);
     if(copy.getAttribute('Name')==='Dev'){
      const position=children(copy,'Pr').find(p=>p.getAttribute('bid')==='2');
      if(position?.textContent==='{POS}'){
       const pos=device.getAttribute('pos');
       position.textContent=!pos||pos==='{POS}'?'A1':pos;
      }
     }
     layout.append(copy);
     continue;
    }
    if(!children(item,'Pin').some(pin=>visible.has(pin.getAttribute('n'))))continue;
    for(const part of Array.from(item.children)){
     if(part.localName!=='Pin'){
      layout.append(part.cloneNode(true));
      continue;
     }
     const number=part.getAttribute('n');
     if(!visible.has(number))continue;
     const kind=part.getAttribute('source-block')||'Trm';
     if(kind==='point'){
      const point=node('circle',{cx:part.getAttribute('cx'),cy:part.getAttribute('cy'),r:0,PIN:number});
      if(part.hasAttribute('transform'))point.setAttribute('transform',part.getAttribute('transform'));
      layout.append(point);
     }else{
      const terminal=node('Bl',{Name:kind});
      if(part.hasAttribute('transform'))terminal.setAttribute('transform',part.getAttribute('transform'));
      for(const parameter of children(part,'Pr')){
       const copy=parameter.cloneNode(true);
       copy.removeAttribute('PIN');
       if(copy.getAttribute('bid')==='4')copy.setAttribute('PIN',number);
       terminal.append(copy);
      }
      if(!children(terminal,'Pr').some(p=>p.getAttribute('bid')==='4'))terminal.append(pr('4','',{PIN:number}));
      layout.append(terminal);
     }
     for(const decoration of Array.from(part.children).filter(e=>e.localName!=='Pr'))layout.append(decoration.cloneNode(true));
    }
   }
   svg.setAttribute(svg.localName==='svg'?'viewBox':'data-device-viewbox',sourceBox);
   device.replaceWith(layout);
   continue;
  }
  const compact=layoutMode==='compact';
  const width=compact?24:105,pitch=5,groupSpace=compact?3:8;
  const layout=node('g'),body=node('Bl',{Name:'Dev'});
  layout.append(body);
  let height=20;
  let leftMargin=1,rightMargin=1;
  for(const side of ['L','R']){
   const right=side==='R';
   let y=compact?2:12;
   for(const group of groups.filter(g=>g.getAttribute('side')===side)){
    const rows=children(group,'Pin').filter(p=>visible.has(p.getAttribute('n')));
    if(!rows.length)continue;
    const ref=node('Bl',{Name:group.getAttribute('block'),transform:'translate(0 '+y+')'});
    const contents=pr('2','');
    const heading=pr('1',group.getAttribute('title'),right?{x:width-1,'text-anchor':'end'}:{});
    if(compact)heading.setAttribute('display','none');
    ref.append(heading,contents);
    let rowY=0;
    rows.forEach(pin=>{
     const gap=pin.getAttribute('gap')||'';
     rowY+=pitch+(/^\d+$/.test(gap)?Number(gap):0);
     const number=pin.getAttribute('n');
     const shortDisplay=pin.getAttribute('text')||number;
     const qualified=sourceBox&&compact&&shortDisplay!==number;
     const display=qualified?number:shortDisplay;
     const ethernet=group.getAttribute('block')==='Eth';
     const specifiedWidth=Number(pin.getAttribute('width'));
     const terminalWidth=ethernet?pitch:qualified?Math.min(width,Math.max(9,Math.ceil(number.length*2.2+1),specifiedWidth||0)):
      specifiedWidth>0?specifiedWidth:display.length<=2?pitch:9;
     let x=right?width-terminalWidth:0;
     if(ethernet){
      x=right?width:-terminalWidth;
      if(right)rightMargin=terminalWidth+1;
      else leftMargin=terminalWidth+1;
     }
     const row=node('Bl',{Name:ethernet?'EthP':'Trm',transform:'translate('+x+' '+rowY+')'});
     const caption=pr('3',pin.getAttribute('label'),right?{x:-2,'text-anchor':'end'}:{x:terminalWidth+2,'text-anchor':'start'});
     if(compact&&!ethernet)caption.setAttribute('display','none');
     row.append(pr('1','',{width:terminalWidth}),pr('2',display,{x:terminalWidth/2}),caption,
      pr('4','',{PIN:number,cx:right?terminalWidth:0}));
     if(ethernet&&!right)row.append(pr('5','',{transform:'translate(5 0) scale(-1 1)'}));
     contents.append(row);
    });
    layout.append(ref);
    y+=groupSpace+rowY;
   }
   height=Math.max(height,y);
  }
  const pos=device.getAttribute('pos');
  body.append(pr('1','',{height,width}),pr('2',!pos||pos==='{POS}'?'A1':pos,{x:width/2}),
   pr('3',device.getAttribute('mark'),compact?{x:width/2,display:'none'}:{x:width/2}));
  svg.setAttribute(svg.localName==='svg'?'viewBox':'data-device-viewbox',`${-leftMargin} -7 ${width+leftMargin+rightMargin} ${height+8}`);
  device.replaceWith(layout);
 }
}
function deviceOptions(typical,scope) {
 const result={...scope};
 for(const parameter of children(typical,'var').filter(v=>v.getAttribute('device')==='true')){
  const id=parameter.getAttribute('id'),value=result[id]||parameter.getAttribute('default');
  const option=children(parameter,'opt').find(o=>o.getAttribute('value')===value);
  if(!option)throw Error('Неизвестное исполнение цифрового устройства: '+value);
  result[id]=value;
  for(const attr of Array.from(option.attributes)){
   if(attr.name.startsWith('data-'))result[attr.name.slice(5)]=attr.value;
  }
 }
 return result;
}
async function expand(svg, tip, depth=0) {
 if(depth>25)throw Error('Слишком глубокая вложенность изображений');
 layoutDevices(svg);
 for(const ref of Array.from(svg.querySelectorAll('Bl,Bl0,El,Mdl'))){
  if(!svg.contains(ref))continue;
  const name=ref.getAttribute('Name');
  if(ref.localName==='Bl0'||name==='Font'){ref.remove();continue;}
  const obj=await load(name),views=children(obj,'svg');
  const viewTip=ref.getAttribute('tip')||tip;
  const view=obj.localName==='Bl'?views[0]:views.find(v=>v.getAttribute('tip')===viewTip)||views[0];
  if(!view)throw Error('Нет изображения: '+name);
  const g=document.createElementNS('http://www.w3.org/2000/svg','g');
  if(ref.hasAttribute('transform'))g.setAttribute('transform',ref.getAttribute('transform'));
  for(const node of Array.from(view.children))g.append(node.cloneNode(true));
  const params=children(ref,'Pr');
  for(const n of g.querySelectorAll('[id]')){
   const id=n.getAttribute('id'); n.removeAttribute('id');
   for(const p of params.filter(p=>p.getAttribute('bid')===id)){
    for(const a of Array.from(p.attributes))if(a.name!=='bid')n.setAttribute(a.name,a.value);
    if(p.childNodes.length)n.replaceChildren(...Array.from(p.childNodes).map(c=>c.cloneNode(true)));
   }
  }
  const local={};
  for(const v of children(obj,'var')){
   const id=v.getAttribute('id'),override=params.filter(p=>p.getAttribute('bid')===id).at(-1);
   local[id]=override?override.textContent:v.getAttribute('default')||'';
  }
  if(Object.keys(local).length)apply(g,deviceOptions(obj,local));
  await expand(g,tip,depth+1);ref.replaceWith(g);
 }
}
function table(parent, heads, rows) {
 if(!rows.length){el('p','Данные в XML не заданы.',parent,'empty');return;}
 const wrap=el('div',null,parent,'table-wrap'),t=el('table',null,wrap,'table table-sm table-bordered');
 const header=el('tr',null,el('thead',null,t)); for(const h of heads)el('th',h,header);
 const body=el('tbody',null,t);for(const row of rows){const tr=el('tr',null,body);for(const value of row)el('td',value,tr);}
}
function specRow(o) {return [text(o,'POS'),text(o,'SNAME')||o.getAttribute('Name')||'',text(o,'MARK'),text(o,'MAKER'),text(o,'UNIT'),text(o,'QTY')];}
async function material(o) {
 const result=o.cloneNode(true),tpl=text(o,'TPL');
 if(tpl){const base=await load(tpl);for(const tag of ['TYPE','MARK','MAKER','UNIT','SNAME'])if(!text(result,tag)){
  const value=tag==='SNAME'?base.getAttribute('Name'):text(base,tag);if(value){const n=result.ownerDocument.createElement(tag);n.textContent=value;result.append(n);}
 }}
 if(text(result,'UNIT')&&!text(result,'QTY')){const n=result.ownerDocument.createElement('QTY');n.textContent='1';result.append(n);}
 return result;
}
async function layoutInstruments(svg) {
 const instruments=Array.from(svg.querySelectorAll('[data-pribor-sa]'));
 if(!instruments.length)return;
 await document.fonts.load('16px gost',instruments.map(node=>node.textContent).join(''));
 const context=document.createElement('canvas').getContext('2d');
 context.textAlign='center';
 const radius=5, innerRadius=4.6;
 let widened=false;
 for(const instrument of instruments){
  let offset=0;
  const labels=instrument.querySelectorAll('text');
  for(const [index,label] of Array.from(labels).entries()){
   if(!label.textContent.trim()||getComputedStyle(label).display==='none')continue;
   const style=getComputedStyle(label);
   const size=Number(label.getAttribute('font-size'));
   context.font=`${style.fontStyle} ${style.fontWeight} ${size*100}px ${style.fontFamily}`;
   const box=context.measureText(label.textContent.trim());
   const halfHeight=(box.actualBoundingBoxAscent+box.actualBoundingBoxDescent)/200;
   const center=index===0?-2.5:2.5;
   label.setAttribute('dominant-baseline','alphabetic');
   label.setAttribute('y',center+(box.actualBoundingBoxAscent-box.actualBoundingBoxDescent)/200);
   const x=Number(label.getAttribute('x'));
   const farX=Math.max(Math.abs(x-box.actualBoundingBoxLeft/100),Math.abs(x+box.actualBoundingBoxRight/100));
   const farY=Math.abs(center)+halfHeight;
   offset=Math.max(offset,farX-Math.sqrt(Math.max(0,innerRadius**2-farY**2)));
  }
  instrument.querySelector('[data-pribor-outline]').setAttribute('d',
   `M ${-offset} -5 H ${offset} A 5 5 0 0 1 ${offset} 5 H ${-offset} A 5 5 0 0 1 ${-offset} -5 Z`);
  const divider=instrument.querySelector('[data-pribor-divider]');
  divider.setAttribute('x1',-radius-offset);
  divider.setAttribute('x2',radius+offset);
  widened ||= offset>0;
 }
 if(widened&&svg.hasAttribute('viewBox')){
  const {x,y,width,height}=svg.viewBox.baseVal;
  const bounds=svg.getBBox();
  const left=Math.min(x,bounds.x-0.1);
  const right=Math.max(x+width,bounds.x+bounds.width+0.1);
  svg.setAttribute('viewBox',`${left} ${y} ${right-left} ${height}`);
 }
}
async function drawing(view, parent, label, tip, scope={}) {
 const card=el('article',null,parent,'view');el('h3',label,card);
 const area=el('div',null,card,'drawing');
 try{
  const svg=view.cloneNode(true);
  for(const device of svg.querySelectorAll('Device'))apply(device,scope);
  await expand(svg,tip);apply(svg,scope);
  // Как в PDGen, у вывода без связи номер цепи остаётся пустым.
  for(const label of svg.querySelectorAll('text,tspan')){
   for(const node of label.childNodes)if(node.nodeType===3)
    node.nodeValue=node.nodeValue.replace(/\{LNK_[^}]+\}/g,'');
  }

  area.innerHTML=xml(svg);
  const rendered=area.querySelector('svg');
  const height=Number(scope.SA_HEIGHT??values.SA_HEIGHT);
  if(tip==='SA'&&height>0&&Number.isFinite(height)){
   const {x,width}=rendered.viewBox.baseVal;
   rendered.setAttribute('viewBox',`${x} ${-height/2-6} ${width} ${height+7}`);
  }
  await layoutInstruments(rendered);
  const markup=xml(rendered);
  const details=el('details',null,card);el('summary','SVG',details);el('pre',markup,details);
 }catch(error){el('p',error.message,area,'text-danger');}
}
let original, values={};
async function render() {
 const root=original.cloneNode(true);apply(root,deviceOptions(original,values));
 const content=document.getElementById('content');content.replaceChildren();
 const sections={};for(const [id,title] of groups){const section=el('section',null,content);section.id=id;el('h2',title,section);sections[id]=section;}
 const general=sections.general;
 const vars=children(original,'var').filter(v=>holds(v.getAttribute('IF'),values));if(vars.length){el('h3','Параметры объекта',general);const form=el('div',null,general,'params');for(const v of vars){
  const label=el('label',v.getAttribute('name'),form);const opts=children(v,'opt');const isRows=v.getAttribute('type')==='rows';
  const input=el(opts.length?'select':isRows?'textarea':'input',null,label,'form-control');
  if(opts.length)for(const o of opts){const option=el('option',o.getAttribute('name'),input);option.value=o.getAttribute('value');}
  else if(isRows){input.rows=4;input.placeholder=v.getAttribute('placeholder')||'';}
  else {input.type=v.getAttribute('type')==='i'?'number':'text';for(const a of ['min','max'])if(v.hasAttribute(a))input.setAttribute(a,v.getAttribute(a));}
  if(v.getAttribute('id')==='SA_HEIGHT')input.step='any';
  const id=v.getAttribute('id');
  input.setAttribute('aria-label',v.getAttribute('name'));input.value=values[id];
  input.addEventListener('change',async()=>{
   const previous=values[id];
   values[id]=input.value;
   try{await render();}
   catch(error){values[id]=previous;input.setCustomValidity(error.message);input.reportValidity();}
  });
  if(isRows)input.addEventListener('input',()=>input.setCustomValidity(''));
 }}
 for(const v of vars.filter(v=>v.getAttribute('device')==='true')){
  const id=v.getAttribute('id'),details=el('details',null,general);
  el('summary','Все модификации',details);
  const list=el('ul',null,details);
  for(const option of children(v,'opt')){
   const url=new URL(location.href);
   url.searchParams.set(id,option.getAttribute('value'));
   for(const variable of vars){
    const key=variable.getAttribute('id');
    if(key!==id&&children(variable,'opt').length)url.searchParams.set(key,values[key]);
   }
   url.hash='SP';
   el('a',option.getAttribute('name'),el('li',null,list)).href=url.href;
  }
 }
 el('h3','Тексты и требования по вставке',general);
 const skip=new Set(['svg','var','DOCS','OBJS','LNKS','Elements','MARK','MAKER','UNIT','QTY','PROTOCOL','PARAMETERS']);
 const notes=Array.from(root.children).filter(n=>!skip.has(n.localName));
 const comments=Array.from(root.childNodes).filter(n=>n.nodeType===8&&n.textContent.trim());
 if(comments.length){const details=el('details',null,general);el('summary','Пояснения по графике и вставке из XML',details);for(const comment of comments)el('p',comment.textContent.trim(),details);}
 if(notes.length)table(general,['Свойство XML','Содержание'],notes.map(n=>[n.localName,n.children.length?xml(n):n.textContent.trim()]));
 const objects=root.localName==='El'?[root]:Array.from(root.querySelectorAll('OBJS OBJ')).filter(o=>!o.closest('DOC'));
 const docs=Array.from(root.querySelectorAll('DOCS > DOC'));
 for(const [id,,type] of groups){
  const section=sections[id];const images=el('div',null,section,'graphics');let count=0;
  for(const view of children(root,'svg')){
   const tip=view.getAttribute('tip');
   if((id===tip)||(id==='general'&&!groups.some(g=>g[0]===tip))){await drawing(view,images,view.getAttribute('PART')||tip||'Изображение',tip);count++;}
  }
  if(['SA','SP','SV','PL'].includes(id))for(const o of objects){
   if(!children(o,'VIEW').some(v=>text(v,'TYPE')===type)||!text(o,'TPL'))continue;
   const typical=await load(text(o,'TPL')),m=await material(o);
   const scope={...values,POS:text(o,'POS'),SNAME:text(m,'SNAME'),MARK:text(m,'MARK'),QTY:text(m,'QTY'),UNIT:text(m,'UNIT')};
   const height=children(typical,'var').find(v=>v.getAttribute('id')==='SA_HEIGHT');
   if(height)scope.SA_HEIGHT=text(o,'SA_HEIGHT')||height.getAttribute('default');
   if(text(o,'PINS'))scope.pins=text(o,'PINS');
   if(text(o,'LAYOUT'))scope.device_layout=text(o,'LAYOUT');
   const positions=new Set([o,...o.querySelectorAll('OBJ')].map(n=>text(n,'POS')).filter(Boolean));
   for(const link of root.querySelectorAll('LNKS > LNK'))for(const end of ['FROM','TO']){
    const endpoint=children(link,end)[0];if(endpoint&&positions.has(text(endpoint,'SNAME')))scope['LNK_'+text(endpoint,'PIN')]=text(link,'POS');
   }
   for(const view of children(typical,'svg').filter(v=>v.getAttribute('tip')===id)){
    const viewScope=deviceOptions(typical,scope);
    const prepared=view.cloneNode(true);
    const device=prepared.querySelector('Device');
    const sourceDevice=device?.hasAttribute('source-box');
    if(sourceDevice){
     for(const [key,fallback] of [['pins','*'],['device_layout','source']]){
      if(!viewScope[key])viewScope[key]=children(typical,'var').find(v=>v.getAttribute('id')===key)?.getAttribute('default')||fallback;
     }
    }
    if(device)apply(device,viewScope);
    if(device&&(sourceDevice?device.getAttribute('pins')==='auto':!viewScope.pins||viewScope.pins==='auto')){
     device.setAttribute('pins',children(device,'Group').flatMap(group=>children(group,'Pin')
      .map(pin=>pin.getAttribute('n')).filter(number=>group.getAttribute('block')!=='Eth'||Object.hasOwn(scope,'LNK_'+number))).join(' ')||'auto');
    }
    await drawing(prepared,images,[text(o,'POS'),text(m,'SNAME'),view.getAttribute('PART')].filter(Boolean).join(' — '),id,viewScope);count++;
   }
  }
  for(const doc of docs){for(const sheet of Array.from(doc.querySelectorAll('SHTS > SHT'))){
   const sheetType=text(sheet,'TYPE');if((id==='general'&&['текст','ведомость'].includes(sheetType))||sheetType===type){
    for(const view of children(sheet,'svg')){await drawing(view,images,text(sheet,'SNAME')||sheetType,id);count++;}
    if(!children(sheet,'svg').length)el('p',text(sheet,'SNAME')+' — лист собирается генератором по составу и связям XML.',section,'empty');
   }
  }}
  if(['SA','SP','SV','PL'].includes(id)&&!count)el('p','Графика этого вида в XML не задана.',section,'empty');
  if(['SP','SV'].includes(id)){
   el('h3','Угловая спецификация',section);
   const entries=[];
   for(const o of objects){const m=await material(o);const participates=children(o,'VIEW').some(v=>text(v,'TYPE')===type)||children(o,'svg').some(v=>v.getAttribute('tip')===id);
    if(participates&&text(m,'UNIT')&&(id!=='SV'||['кабель','труба'].includes(text(m,'TYPE'))))entries.push(specRow(m));
   }
   table(section,['Обозначение','Наименование','Количество','Примечание'],entries.map(r=>[r[0],[r[1],r[2]].filter(Boolean).join(', '),[r[5],r[4]].filter(Boolean).join(' '),'']));
  }
  if(id==='spec'){
   const specDocs=docs.filter(d=>text(d,'TYPE')===type);
   if(specDocs.length){
    const byId=new Map(objects.map(o=>[o.getAttribute("id"),o]));
    async function rows(parent){const result=[];for(const item of children(parent,'OBJ')){const ref=text(item,'REF'),source=byId.get(ref);
     if(ref&&!source)continue;
     const row=source?await material(source):item;
     const line=specRow(row);if(text(item,'SNAME'))line[1]=text(item,'SNAME');if(children(item,'OBJS').length){line[2]='';line[3]='';line[4]='';line[5]='';}
     result.push(line);for(const sub of children(item,'OBJS'))result.push(...await rows(sub));
    }return result;}
    for(const doc of specDocs)for(const list of children(doc,'OBJS'))table(section,['Позиция','Наименование','Марка','Изготовитель','Ед. изм.','Количество'],await rows(list));
   }else table(section,['Позиция','Наименование','Марка','Изготовитель','Ед. изм.','Количество'],await Promise.all(objects.map(async o=>specRow(await material(o)))));
  }
 }
 renderDeviceReference(root,content,document.getElementById('sections'));
 if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
(async()=>{try{
 const query=new URLSearchParams(location.search);
 const name=query.get('name');if(!name)throw Error('Выберите объект в каталоге.');
 original=await load(name);document.getElementById('title').textContent=original.getAttribute('Name')||name;
 document.title=(original.getAttribute('Name')||name)+' — pravtru';document.getElementById('file').textContent=name+'.xml';document.getElementById('source').textContent=xml(original);
 for(const v of children(original,'var')){
  const id=v.getAttribute('id'),requested=query.get(id),options=children(v,'opt');
  values[id]=requested!==null&&(id==='pins'&&!options.length||options.some(o=>o.getAttribute('value')===requested))
   ?requested:v.getAttribute('default')||'';
 }
 for(const [id,title] of groups){const a=el('a',title,document.getElementById('sections'));a.href='#'+id;}
 const font=await load('Font');
 if(!document.getElementById('gost-font')){const style=el('style',Array.from(font.querySelectorAll('style')).map(n=>n.textContent).join('\n'),document.head);style.id='gost-font';}
 await render();document.getElementById('status').remove();
}catch(error){document.getElementById('status').textContent=error.message;}})();
