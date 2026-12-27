export const channels=['telegram','viber','phone','instagram'] as const;
export type Channel=typeof channels[number];
export type Contacts=Record<Channel,{enabled:boolean;value:string}>;
export function normalizeContacts(raw:unknown):Contacts {
  const result={} as Contacts;
  for(const key of channels){
    const field=(raw as Contacts)?.[key];
    if(typeof field?.enabled!=='boolean'||typeof field.value!=='string'||field.value.length>100)throw Error(key);
    let value=field.value.trim();
    const numeric=key==='phone'||key==='viber'||(key==='telegram'&& (value.startsWith('+')||value.startsWith('380')));
    if(numeric){
      value=value.replace(/[\s()-]/g,'');
      if(/^380\d{9}$/.test(value))value='+'+value;
    }else value=value.replace(/^@/,'');
    const valid=numeric?/^\+[1-9]\d{7,14}$/.test(value):key==='telegram'
      ?/^[a-z][a-z0-9_]{4,31}$/i.test(value)&&!/bot$/i.test(value)
      :/^(?!\.)(?!.*\.\.)(?!.*\.$)[a-z0-9._]{1,30}$/i.test(value);
    if((field.enabled||value)&&!valid)throw Error(key);
    result[key]={enabled:field.enabled,value};
  }
  return result;
}
export function contactUrl(key:Channel,value:string){
  switch(key){
    case 'telegram':return 'https://t.me/'+value;
    case 'instagram':return 'https://www.instagram.com/'+value+'/';
    case 'phone':return 'tel:'+value;
    case 'viber':return 'viber://chat?number='+encodeURIComponent(value);
  }
}
