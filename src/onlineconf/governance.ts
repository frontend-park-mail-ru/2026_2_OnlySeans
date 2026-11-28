import { runtimeKeys } from './builtins.js';
import { catalogScopeNames, loadResources, mergeResources } from './resources.js';
import { scopes, base, render, message, report, type View } from './ui.js';

type Policy = {id:number; name:string; steps:number[]; wait_seconds:number};
type Flag = {id:number; scope:string; key:string; enabled:boolean; rollout_percent:number; next_percent:number|null;
  due_at:string|null; approved_by:number|null; generation:number; policy_id:number; can_schedule:boolean; can_approve:boolean};
type Plans = { policies:Policy[]; flags:Flag[] };
const actions:Record<string,string> = {read:'Читать',create:'Создавать',update:'Изменять',delete:'Удалять',approve:'Подтверждать этап'};
const kinds:Record<string,string> = {'*':'Все ресурсы',scope:'Область',flag:'Флаг',config:'Параметр'};
const options = (items:Record<string,string>) => Object.entries(items).map(([value,label])=>({value,label}));

function command(view:View, name:string, body:Record<string,unknown>) {
  return view.api('/governance/'+name,{method:'POST',body,signal:view.signal});
}

export async function rollouts(view:View, superadmin:boolean, includeDefaults:boolean) {
  render(view.root,`<h1>Раскатка флагов</h1><p role="status"></p>
  <section class="oc-panel oc-govern"><label>Флаг<select data-flag></select></label>
  <div data-stage aria-live="polite"></div><a data-preset data-admin-link hidden>Создать флаг для раскатки</a><form data-schedule>
  <label>Регламент<select name="policy" required></select></label>
  <label>Начать по местному времени<input type="datetime-local" name="start"></label>
  <small>Оставьте время пустым, чтобы начать после подтверждения. Между этапами действует обязательная пауза.</small>
  <button class="cat-primary">Запланировать этап</button></form>
  <div class="oc-actions" data-stage-actions><button data-approve>Подтвердить этап</button> <button data-stop>Остановить план</button></div></section>
  {{#if superadmin}}<section class="oc-panel oc-govern"><h2>Новый регламент</h2><form data-policy>
  <label>Название<input name="name" maxlength="120" required></label>
  <label>Этапы в процентах<input name="steps" placeholder="5, 25, 50, 100" required></label>
  <label>Минимальная пауза между этапами, секунд<input type="number" name="seconds" min="1" max="2592000" value="60" required></label>
  <button class="cat-primary">Создать регламент</button></form></section>{{/if}}`,{superadmin});
  const root=view.root, status=root.querySelector('[role=status]');
  const selector=root.querySelector<HTMLSelectElement>('[data-flag]');
  const schedule=root.querySelector<HTMLFormElement>('[data-schedule]');
  const policies=schedule.querySelector('select');
  const approve=root.querySelector<HTMLButtonElement>('[data-approve]');
  const stop=root.querySelector<HTMLButtonElement>('[data-stop]');
  const presetLink=root.querySelector<HTMLAnchorElement>('[data-preset]');
  const stageActions=root.querySelector<HTMLElement>('[data-stage-actions]');
  const presets=includeDefaults ? runtimeKeys.filter(key=>key.kind==='flags') : [];
  let data:Plans, selected:Flag, seq=0, busy=false;
  async function refresh() {
    const request=++seq;
    const result=await view.api<Plans>('/governance/rollouts',{signal:view.signal});
    if(view.signal.aborted || request!==seq) return;
    data=result;
    const flagId=selector.value || view.url.searchParams.get('flag');
    const missing=presets.filter(p=>!data.flags.some(f=>f.scope+'.'+f.key===p.name));
    const choices=[
      ...data.flags.map(f=>new Option(f.scope+'.'+f.key,String(f.id))),
      ...missing.map(p=>new Option(p.name+' · по умолчанию',p.name)),
    ];
    selector.replaceChildren(...choices);
    const saved=data.flags.find(f=>f.scope+'.'+f.key===flagId);
    if(saved) selector.value=String(saved.id);
    else if(choices.some(option=>option.value===flagId)) selector.value=flagId;
    const preset=missing.find(p=>p.name===selector.value);
    presetLink.hidden=!preset;
    if(preset) presetLink.href=base+'/flags/new?'+new URLSearchParams({preset:preset.name,from:'rollouts'});
    stageActions.hidden=!!preset;
    const oldPolicy=policies.value, oldFlag=selected?.id;
    selected=data.flags.find(f=>String(f.id)===selector.value);
    policies.replaceChildren(...data.policies.map(p=>new Option(p.name+' · '+p.steps.join(' → ')+'% · '+p.wait_seconds+' с',String(p.id))));
    if(selected) policies.value=oldFlag===selected.id && oldPolicy ? oldPolicy : String(selected.policy_id);
    const panel=root.querySelector('[data-stage]');
    panel.textContent=selected ? 'Сейчас '+(selected.enabled?selected.rollout_percent:0)+'%. '+(selected.next_percent===null?'Регламент завершён.':'Следующий этап — '+selected.next_percent+'%. ')+(selected.due_at?'Назначен на '+new Date(selected.due_at).toLocaleString('ru-RU')+'. '+(selected.approved_by?'Подтвердил пользователь #'+selected.approved_by+'.':'Ожидает подтверждения.'):'') : preset ? preset.title+'. Сохраните флаг с начальным охватом 0%, затем выберите этап.' : 'Нет доступных флагов.';
    schedule.hidden=!selected?.can_schedule || selected.next_percent===null;
    approve.disabled=!selected?.can_approve || !selected.due_at || !!selected.approved_by;
    stop.disabled=!selected?.can_schedule || !selected.due_at;
  }
  async function run(name:string,body:Record<string,unknown>){
    if(busy) return;
    busy=true;
    try {await command(view,name,body); message(status,'Сохранено.');}
    catch(e){report(status,e,view.signal);}
    finally {busy=false; await reload();}
  }
  async function reload(){try{await refresh();}catch(e){report(status,e,view.signal);}}
  selector.onchange=()=>{const url=new URL(view.url);url.searchParams.set('flag',selector.value);view.replaceUrl(url);void reload();};
  const stage=()=>({id:selected.id,generation:selected.generation});
  approve.onclick=()=>void run('approve',stage());
  stop.onclick=()=>void run('stop',stage());
  schedule.onsubmit=e=>{e.preventDefault();const input=new FormData(schedule);const start=String(input.get('start'));
    void run('schedule',{...stage(),policy:Number(input.get('policy')),start:start?new Date(start).toISOString():null});};
  const form=root.querySelector<HTMLFormElement>('[data-policy]');
  if(form) form.onsubmit=e=>{e.preventDefault();const input=new FormData(form);
    const steps=String(input.get('steps')).split(',').map(Number);
    if(steps.length<2||steps.at(-1)!==100||steps.some((n,i)=>!Number.isInteger(n)||n<1||n>100||(i>0&&n<=steps[i-1]))) {
      message(status,'Введите возрастающие целые проценты через запятую. Последний этап — 100%.',true);return;}
    void run('policy',{name:input.get('name'),steps,seconds:Number(input.get('seconds'))});};
  await reload();
  if(view.signal.aborted)return;
  const timer=window.setInterval(()=>{if(!busy)void reload();},3000);
  view.signal.addEventListener('abort',()=>clearInterval(timer),{once:true});
}

type AccessData={accounts:{id:number;username:string}[];groups:{id:number;name:string}[];members:{group_id:number;account_id:number;username:string}[];
  grants:{id:number;account_id:number;group_id:number;scope:string;kind:string;key:string;action:string;username:string}[]};
export async function permissions(view:View){
  render(view.root,`<h1>Группы и права</h1><p>Пользователь получает личные права и все права своих групп. Полные администраторы сохраняют доступ ко всем ресурсам.</p><p role="status"></p><div data-content></div>
  <dialog class="modal" data-confirm-remove aria-labelledby="oc-remove-heading" aria-describedby="oc-remove-detail">
    <h2 id="oc-remove-heading"></h2><p id="oc-remove-detail"></p>
    <div class="oc-actions"><button type="button" data-cancel autofocus>Отмена</button><button type="button" data-confirm></button></div>
  </dialog>
  <dialog class="modal" data-new-target aria-labelledby="oc-new-target-title"><form>
    <h2 id="oc-new-target-title"></h2><label>Имя<input name="name" required pattern="[a-z][a-z0-9_]{0,63}" maxlength="64" autofocus></label>
    <p>Строчные латинские буквы, цифры и подчёркивания. Первый символ — буква.</p>
    <div class="oc-actions"><button type="button" data-cancel>Отмена</button><button>Выбрать</button></div>
  </form></dialog>`);
  const status=view.root.querySelector('[role=status]'), content=view.root.querySelector<HTMLElement>('[data-content]');
  async function refresh(){
    const [data,areas,scopeNames,configs,flags]=await Promise.all([
      view.api<AccessData>('/governance/access',{signal:view.signal}), scopes(view), catalogScopeNames(view,true),
      loadResources(view,'configs'), loadResources(view,'flags'),
    ]);
    if(view.signal.aborted)return;
    const groupNames=new Map(data.groups.map(g=>[g.id,g.name]));
    const resources=[...mergeResources(configs,flags,runtimeKeys).values()];
    for(const area of areas)scopeNames.set(area.name,area.title);
    for(const item of data.grants)if(!scopeNames.has(item.scope))scopeNames.set(item.scope,item.scope);
    const areaOptions=[...scopeNames].filter(([name])=>/^[a-z][a-z0-9_]{0,63}$/.test(name))
      .map(([name,title])=>({name,title})).sort((a,b)=>a.title.localeCompare(b.title,'ru'));
    render(content,`<section class="oc-panel oc-govern"><h2>Группы</h2><form data-cmd="group"><label>Название новой группы<input name="name" maxlength="120" required></label><button>Создать группу</button></form>
    {{#each groups}}<div>{{name}} <button type="button" data-remove="delete-group" data-id="{{id}}" data-name="{{name}}">Удалить группу</button></div>{{/each}}
    {{#if groups.length}}<h3>Участники</h3><form data-cmd="member"><label>Группа<select name="group">{{#each groups}}<option value="{{id}}">{{name}}</option>{{/each}}</select></label><label>ID пользователя Frame<input name="user" type="number" min="1" required></label><button>Добавить в группу</button></form>{{/if}}
    {{#each members}}<div>{{groupName}} · {{username}} (#{{account_id}}) <button type="button" data-name="{{username}}" data-remove="remove-member" data-group="{{group_id}}" data-user="{{account_id}}">Исключить</button></div>{{/each}}</section>
    <section class="oc-panel oc-govern"><h2>Выдать право</h2><form data-cmd="grant">
    <label>Получатель<select name="recipient"><option value="">Пользователь</option>{{#each groups}}<option value="{{id}}">Группа · {{name}}</option>{{/each}}</select></label>
    <label data-user-field>Пользователь Frame<select name="user" required><option value="">Выберите пользователя</option>{{#each accounts}}<option value="{{id}}">{{username}} · #{{id}}</option>{{/each}}</select></label>
    <label>Область<select name="scope" required><option value="">Выберите область</option>{{#each areaOptions}}<option value="{{name}}">{{title}} · {{name}}</option>{{/each}}<option value="#new">Другая область…</option></select></label>
    <label>Ресурс<select name="kind">{{#each kinds}}<option value="{{value}}">{{label}}</option>{{/each}}</select></label>
    <label>Ключ ресурса<select name="key" disabled><option value="">Все ключи</option></select></label>
    <label>Действие<select name="action">{{#each actions}}<option value="{{value}}">{{label}}</option>{{/each}}</select></label><button>Выдать право</button></form>
    <h3>Назначенные права</h3>{{#each grants}}<div>{{recipient}} · {{scope}} · {{resource}} {{key}} · {{verb}} <button type="button" data-name="{{recipient}}" data-remove="revoke" data-id="{{id}}">Отозвать</button></div>{{else}}<p>Пока нет назначений.</p>{{/each}}</section>`,{
    ...data, areaOptions, kinds:options(kinds),actions:options(actions),members:data.members.map(m=>({...m,groupName:groupNames.get(m.group_id)})),
    grants:data.grants.map(g=>({...g,recipient:g.group_id?groupNames.get(g.group_id):g.username,resource:kinds[g.kind],verb:actions[g.action]}))});
    const form=content.querySelector<HTMLFormElement>('[data-cmd=grant]');
    const select=(name:string)=>form.querySelector<HTMLSelectElement>(`select[name="${name}"]`);
    const area=select('scope'),kind=select('kind'),key=select('key'),action=select('action');
    const resetKeys=()=>{
      const enabled=!!area.value && ['config','flag'].includes(kind.value);
      key.disabled=!enabled;
      key.replaceChildren(new Option('Все ключи',''));
      if(!enabled)return;
      const keys=new Map<string,string>();
      for(const grant of data.grants)if(grant.scope===area.value && grant.kind===kind.value && grant.key)keys.set(grant.key,grant.key);
      const type=kind.value==='config'?'configs':'flags';
      for(const row of resources)if(row.scope===area.value && row.kind===type)keys.set(row.key,row.title || row.key);
      for(const [value,title] of [...keys].sort(([a],[b])=>a.localeCompare(b)))key.add(new Option(title===value?value:title+' · '+value,value));
      key.add(new Option('Другой ключ…','#new'));
    };
    const dialog=view.root.querySelector<HTMLDialogElement>('[data-new-target]');
    const newForm=dialog.querySelector('form'), input=newForm.querySelector('input');
    let customTarget:HTMLSelectElement;
    newForm.querySelector<HTMLButtonElement>('[data-cancel]').onclick=()=>dialog.close();
    newForm.onsubmit=e=>{
      e.preventDefault();
      const value=input.value.trim();
      if(!Array.from(customTarget.options).some(o=>o.value===value))customTarget.add(new Option(value,value),customTarget.options.length-1);
      customTarget.value=value;
      if(customTarget===area)resetKeys();
      dialog.close();
    };
    form.onchange=e=>{
      const field=e.target as HTMLSelectElement;
      if(field===area || field===key){
        if(field.value==='#new'){
          field.value='';customTarget=field;input.value='';
          dialog.querySelector('h2').textContent=field===area?'Другая область':'Другой ключ';
          dialog.showModal();
        }
      }
      if(field===area || field===kind)resetKeys();
      if(field===kind){
        const approveOption=action.querySelector<HTMLOptionElement>('[value=approve]');
        approveOption.disabled=!['*','flag'].includes(kind.value);
        if(approveOption.disabled && action.value==='approve')action.value='read';
      }
      const byGroup=!!select('recipient').value;
      form.querySelector<HTMLElement>('[data-user-field]').hidden=byGroup;
      select('user').disabled=byGroup;
    };
  }
  let busy=false;
  async function save(cmd:string, body:Record<string,unknown>, success="Сохранено."){
    if(busy)return; busy=true;
    try{await command(view,cmd,body);await refresh();message(status,success);}
    catch(e){report(status,e,view.signal);}finally{busy=false;}
  }
  content.onsubmit=e=>{e.preventDefault();const form=e.target as HTMLFormElement;
    const body:Record<string,unknown>={};
    new FormData(form).forEach((value,key)=>{if(key==='recipient'){if(value)body.group=Number(value);}
      else body[key]=['user','group'].includes(key)?Number(value):String(value).trim();});
    void save(form.dataset.cmd,body);};
  const dialog=view.root.querySelector<HTMLDialogElement>('[data-confirm-remove]');
  const confirmButton=dialog.querySelector<HTMLButtonElement>('[data-confirm]');
  const descriptions: Record<string,string> = {
    'delete-group':'Участники потеряют права этой группы. Их аккаунты, личные права и членство в других группах сохранятся.',
    'remove-member':'Пользователь потеряет права, полученные через эту группу.',
    revoke:'Назначение права будет удалено.',
  };
  let pending: {cmd:string;body:Record<string,number>;success:string} | undefined;
  dialog.querySelector<HTMLButtonElement>('[data-cancel]').onclick=()=>dialog.close();
  dialog.onclose=()=>{pending=undefined;};
  content.onclick=e=>{
    const btn=(e.target as Element).closest<HTMLButtonElement>('[data-remove]');
    if(!btn || busy || dialog.open)return;
    const cmd=btn.dataset.remove;
    const body:Record<string,number>={};
    for(const key of ['id','group','user'])if(btn.dataset[key])body[key]=Number(btn.dataset[key]);
    const name=btn.dataset.name;
    const action=btn.textContent.trim();
    dialog.querySelector('#oc-remove-heading').textContent=action+' · '+name+'?';
    dialog.querySelector('#oc-remove-detail').textContent=descriptions[cmd];
    confirmButton.textContent=action;
    pending={cmd,body,success:cmd==='delete-group'?'Группа «'+name+'» удалена.':'Сохранено.'};
    dialog.showModal();
  };
  confirmButton.onclick=()=>{
    const target=pending;
    if(!target || busy)return;
    pending=undefined;
    dialog.close();
    void save(target.cmd,target.body,target.success);
  };
  try{await refresh();}catch(e){report(status,e,view.signal);}
}
