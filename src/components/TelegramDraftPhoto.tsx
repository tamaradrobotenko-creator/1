import React, {useEffect, useState} from 'react';
import {buildStaffAuthHeaders} from '../lib/adminSession';

type Props = {id:string; isUa:boolean; busy?:boolean; prepare?:(url:string)=>void};

export function TelegramDraftPhoto({id,isUa,busy,prepare}:Props){
  const [photo,setPhoto]=useState<{id:string;url:string}>();
  const [failed,setFailed]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true, url='';
    setFailed(false);
    setPhoto(undefined);
    const release=()=>{
      active=false;
      if(url) URL.revokeObjectURL(url);
    };
    const controller=new AbortController();
    void buildStaffAuthHeaders().then(async headers=>{
      const uuid=encodeURIComponent(id.replace(/^sb_/,''));
      const res=await fetch('/api/admin/products/'+uuid+'/telegram-photo',{
        headers, signal:controller.signal, cache:'no-store', redirect:'error'
      });
      if(res.status===204) return;
      if(!res.ok || res.headers.get('Content-Type')?.split(';')[0]!=='image/jpeg') throw Error();
      const data=await res.blob();
      if(!active) return;
      url=URL.createObjectURL(data);
      setPhoto({id,url});
    }).catch(()=>{if(active)setFailed(true)});
    return ()=>{release();controller.abort()};
  },[id,retry]);
  if(failed) return <button type="button" className="text-xs text-amber-300" onClick={()=>setRetry(n=>n+1)}>
    {isUa?'Повторити завантаження фото':'Повторить загрузку фото'}
  </button>;
  if(!photo || photo.id!==id) return null;
  const alt=isUa?'Приватне фото з Telegram':'Закрытое фото из Telegram';
  if(!prepare) return <img src={photo.url} alt={alt} className="w-full h-full object-cover"/>;
  return <section className="space-y-3 rounded-xl border border-neutral-700 p-3">
    <h4>{alt}</h4>
    <img className="max-h-72 w-full object-contain" alt={alt} src={photo.url}/>
    <p className="text-sm text-neutral-300">{isUa
      ?'Для примірки оберіть фото без руки й написів. Перевірте контур після видалення фону.'
      :'Для примерки выберите фото без руки и надписей. Проверьте контур после удаления фона.'}</p>
    <button type="button" className="rounded-lg bg-amber-200 text-black px-4 py-2 disabled:opacity-50"
      disabled={busy} onClick={()=>prepare(photo.url)}>
      {isUa?'Підготувати примірку з фото':'Подготовить примерку по фото'}
    </button>
  </section>;
}
