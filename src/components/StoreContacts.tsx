import React,{useEffect,useState} from 'react';
import {channels,contactUrl,normalizeContacts,type Contacts} from '../lib/storeContacts';
import {buildStaffAuthHeaders} from '../lib/adminSession';
import type {AppLanguage} from '../types/jewelry';
const labels={telegram:'Telegram',viber:'Viber',phone:'Телефон',instagram:'Instagram'};
const changed='lovelook-contacts';
type Props={lang:AppLanguage};
export function ContactLinks({lang}:Props){
 const [data,set]=useState<Contacts|null>(null);
 useEffect(()=>{
   let version=0;
   async function refresh(){
     const id=++version;
     try{
       const res=await fetch('/api/shop/contacts',{cache:'no-store'});
       if(!res.ok)throw Error();
       const contacts=normalizeContacts((await res.json()).contacts);
       if(version===id)set(contacts);
     }catch{if(version===id)set(null);}
   }
   void refresh();
   window.addEventListener(changed,refresh); window.addEventListener('focus',refresh);
   return ()=>{version++;window.removeEventListener(changed,refresh);window.removeEventListener('focus',refresh)};
 },[]);
 if(!data||!channels.some(k=>data[k].enabled))return null;
 return <nav className="my-3 flex items-center justify-center flex-wrap gap-2 text-sm">
 <span className="font-medium">{lang==='UA'?'Зв’язатися з магазином':'Связаться с магазином'}</span>
 {channels.map(k=>data[k].enabled&&<a key={k} className="rounded-full border border-[#C7A756] px-4 py-3 font-medium" href={contactUrl(k,data[k].value)} target={k==='telegram'||k==='instagram'?'_blank':undefined} rel="noopener noreferrer">{labels[k]}</a>)}</nav>
}
export function StoreContacts({lang}:Props){
 const ua=lang==='UA';
 const [draft,set]=useState<{settings:Contacts;revision:number}|null>(null);
 const [busy,lock]=useState(false),[msg,say]=useState('');
 async function request(save:boolean){
   lock(true);say('');
   try{
     let body;
     if(save&&draft){
       try{body=JSON.stringify({...draft,settings:normalizeContacts(draft.settings)})}
       catch(e){say((ua?'Перевірте поле ':'Проверьте поле ')+(e as Error).message);return}
     }
     const r=await fetch('/api/admin/contacts',{method:save?'PUT':'GET',headers:await buildStaffAuthHeaders(),cache:'no-store',body});
     if(r.status===409){say(ua?'Дані змінилися. Оновіть форму.':'Данные изменились. Обновите форму.');return}
     if(!r.ok)throw Error();
     const result=await r.json();
     set({revision:result.revision,settings:normalizeContacts(result.settings)});
     if(save){say(ua?'Збережено':'Сохранено');window.dispatchEvent(new Event(changed))}
   }catch{say(ua?'Помилка. Перевірте вхід в адмінпанель.':'Ошибка. Проверьте вход в админку.')}
   finally{lock(false)}
 }
 return <details onToggle={e=>{if(e.currentTarget.open&&!draft&&!busy)void request(false)}} className="my-3 rounded-2xl bg-[#18181e] p-4 text-sm text-white">
 <summary className="cursor-pointer text-[#E5C158] font-semibold">{ua?'Налаштування · Контакти магазину':'Настройки · Контакты магазина'}</summary>
 <p className="my-3 text-neutral-300">{ua?'Увімкнені контакти видно всім. Для Telegram вкажіть @username або номер телефону продавця.':'Включённые контакты видны всем. Для Telegram укажите @username или номер телефона продавца.'}</p>
 {draft&&<fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">{channels.map(k=>{
 const field=draft.settings[k];
 const patch=(p:Partial<typeof field>)=>{say('');set({...draft,settings:{...draft.settings,[k]:{...field,...p}}})};
 return <div key={k}><label className="flex items-center gap-2"><input type="checkbox" checked={field.enabled} onChange={e=>patch({enabled:e.target.checked})}/>{labels[k]}</label>
 <input aria-label={labels[k]} autoCapitalize="none" placeholder={k==='phone'||k==='viber'?'+380XXXXXXXXX':k==='telegram'?'@username, +380XXXXXXXXX':'@username'} value={field.value} onChange={e=>patch({value:e.target.value})} className="mt-1 w-full rounded-lg bg-black p-3 text-white"/></div>
 })}</fieldset>}
 {draft&&<button type="button" disabled={busy} onClick={()=>request(true)} className="mt-4 rounded-full px-5 py-3 bg-[#E5C158] text-black">{ua?'Зберегти':'Сохранить'}</button>}
 <button type="button" disabled={busy} onClick={()=>request(false)} className="px-4 py-3">{ua?'Оновити форму':'Обновить форму'}</button>
 <span role="status">{busy?'…':msg}</span></details>
}
