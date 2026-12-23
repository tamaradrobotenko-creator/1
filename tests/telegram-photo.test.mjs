import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import express from 'express'

test('Telegram photo route only serves linked draft JPEGs to staff',async t=>{
 const source=readFileSync(new URL('../server.ts',import.meta.url),'utf8')
 const start=source.indexOf("  app.get('/api/admin/products/:id/telegram-photo'")
 const route=source.slice(start,source.indexOf("  app.get('/api/admin/products/:id/studio'",start))
 const app=express()
 const id='12345678-1234-1234-1234-123456789012'
 const key='a'.repeat(64)+'/photos/'+'b'.repeat(64)+'.jpg'
 let access={ok:false,status:403},photo=null,reads=0
 const client={
   from(table){
    assert.equal(table,'ll_telegram_imports')
    return {select(fields){assert.match(fields,/products!inner/);return this},
      eq(k,v){assert.equal(v,{'product_id':id,'products.publication_status':'draft'}[k]);return this},
      maybeSingle(){return {data:photo?{photo}:null}}}
   },
   storage:{from(bucket){
    assert.equal(bucket,'lovelook-tg-drafts-v1')
    return {download(path){reads++;assert.equal(path,key);return {data:new Blob(['test'],{type:'image/jpeg'})}}}
   }}
 }
 Function('app','verifyStaffCaller','resolveSupabaseAdminClient','UUID_RE',stripTypeScriptTypes(route))(
  app,()=>access,()=>({ok:true,client}),new RegExp('^'+id+'$'))
 const server=app.listen(0,'127.0.0.1')
 t.after(()=>server.close())
 await new Promise(resolve=>server.once('listening',resolve))
 const run=(sku=id)=>fetch('http://127.0.0.1:'+server.address().port+'/api/admin/products/'+sku+'/telegram-photo')
 assert.equal((await run()).status,403)
 access={ok:true}
 assert.equal((await run('bad')).status,400)
 assert.equal((await run()).status,204)
 photo='../cards/27.json'
 assert.equal((await run()).status,404)
 assert.equal(reads,0)
 photo=key
 const response=await run()
 assert.equal(response.headers.get('cache-control'),'private, no-store')
 assert.equal(response.headers.get('content-type'),'image/jpeg')
 assert.equal(await response.text(),'test')
})
