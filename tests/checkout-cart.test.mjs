import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {stripTypeScriptTypes} from 'node:module'

const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8')
const visible=app.slice(app.indexOf('const effectiveCartItems ='),app.indexOf('const favoriteIds ='))
const handler=app.split('onPlaceOrder={')[1].split('}\n                  onGoToCatalog')[0]
async function run(mixed=false) {
 const writes=[]
 const ctx={
   cartItems:['bp','stale','other'].map(id=>({id,productId:id,quantity:1})),
   productsById:new Map([['bp',{source:'supabase',published:true,variants:[{variant_id:'v',retail_price:380}]}],
     ['other',{source:'firestore',published:mixed,priceUah:120}]]),
   authState:{uid:'test'},guestCart:[],lang:'RU',userProfile:null,useMemo:f=>f(),
   generateGuestAccessCode:()=> 'test',findMatchingVariant:v=>v?.[0],formatProductName:()=> 'item',
   removeCartItem:async()=>{throw Error('Missing or insufficient permissions.')},
   refreshSupabaseCatalog:()=>{}, setCartItems:()=>{},
   submitOrderWithReserve:async p=>{writes.push(p);return {order_number:'3'}},
   placeOrderStrict:async()=>{throw Error('Unexpected second checkout')}
 }
 const submit=Function(...Object.keys(ctx),stripTypeScriptTypes(visible+';const submit='+handler)+';return submit')
 return [await submit(...Object.values(ctx))({}),writes]
}
test('only visible lines are submitted and cleanup cannot fail checkout',async()=>{
 const [r,writes]=await run()
 assert.equal(r.orderNumber,'3')
 assert.equal(writes.length,1)
 assert.equal(writes[0].items.length,1)
 assert.equal(writes[0].item_snapshots.length,1)
})
test('mixed carts are stopped before reserving',async()=>{
 const [r,writes]=await run(true)
 assert.equal(r.ok,false)
 assert.equal(writes.length,0)
})
