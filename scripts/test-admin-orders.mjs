import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {validateOrderPatch, allowedOrderStatuses} from '../src/lib/adminOrderState.ts';
const db=new PGlite();
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema ll_alerts;
create table public.orders(id uuid primary key, order_number integer, created_at timestamptz default now(), customer_name text, customer_phone text, delivery_type text, delivery_address text, total_amount numeric, set_discount_amount numeric, status text);
create table public.ll_order_history(id uuid primary key, owner_uid text, source_number text, snapshot jsonb, revision int, order_id uuid unique references public.orders(id));
create table public.products(id uuid primary key, name_ua text, name_ru text, our_sku text);
create table public.product_variants(id uuid primary key, product_id uuid, variant_size text, variant_sku text, stock_qty integer, reserved_qty integer);
create table public.order_items(id uuid primary key, order_id uuid, variant_id uuid, qty int, unit_price numeric);
create table ll_alerts.shipments(order_id uuid primary key);
`);
await db.exec(readFileSync('supabase/migrations/20261223151500_admin_order_writeback.sql','utf8'));
await db.exec('create trigger ll_receipt_sync after update of snapshot on public.ll_order_history for each row execute function public.ll_sync_receipt_v1();');
const addOrder=(n,status,delivery='nova_poshta')=>db.query('insert into public.orders(id,order_number,customer_name,customer_phone,delivery_type,delivery_address,total_amount,set_discount_amount,status) values ($1,$2,$3,$4,$5,$6,100,0,$7)',[id(n),n,'Fixture','0000000000',delivery,'Test | [PSTAT:UNPAID] | [TOK:ABC123]',status]);
const addReceipt=(n,orderId,status)=>db.query('insert into public.ll_order_history(id,owner_uid,source_number,snapshot,revision,order_id) values ($1,$2,$3,$4,0,$5)',[id(n),'test',String(n),JSON.stringify({status,paymentStatus:'UNPAID',createdAt:1798000000000}),orderId]);
await addOrder(1,'cancelled'); await addOrder(2,'cancelled'); await addReceipt(21,id(2),'CANCELLED');await addReceipt(22,null,'CONFIRMED');
let list=(await db.query('select * from public.ll_admin_orders_v1()')).rows.map(r=>r.ll_admin_orders_v1);
assert.equal(list.length,3); assert.equal(new Set(list.map(o=>o.id)).size,3);
assert.equal(list.filter(o=>o.status==='CANCELLED').length,2);
assert.equal(list.find(o=>o.id===id(1)).admin_revision,null);
assert.equal(list.find(o=>o.id===id(2)).admin_revision,0);
assert.equal(list.find(o=>o.id===id(22)).admin_archived,true);
assert.equal((await db.query("select has_function_privilege('anon','public.ll_admin_orders_v1()','EXECUTE') allowed")).rows[0].allowed,false);
assert.equal((await db.query("select has_function_privilege('service_role','public.ll_admin_orders_v1()','EXECUTE') allowed")).rows[0].allowed,true);
assert.equal(validateOrderPatch({orderStatus:'CONFIRMED'},'CANCELLED','pickup').ok,false);
assert.equal(validateOrderPatch({orderStatus:'NEW'},'SHIPPED','nova_poshta').ok,false);
assert.equal(validateOrderPatch({isNonPickup:'false'},'NEW','pickup').ok,false);
assert.equal(validateOrderPatch({arbitrary:1},'NEW','pickup').ok,false);
assert.deepEqual(allowedOrderStatuses('CONFIRMED','pickup'),['CONFIRMED','DELIVERED','CANCELLED']);
assert.deepEqual(allowedOrderStatuses('CONFIRMED','nova_poshta'),['CONFIRMED','SHIPPED','CANCELLED']);
assert.equal(validateOrderPatch({paymentStatus:'PAID'},'NEW','pickup').ok,true);
await addOrder(3,'new');await addReceipt(23,id(3),'NEW');
await db.query("insert into products values($1,'Test','Test','BP999')",[id(101)]);
await db.query("insert into product_variants values($1,$2,'17','BP999-1',5,2)",[id(102),id(101)]);
await db.query("insert into order_items values($1,$2,$3,2,50)",[id(103),id(3),id(102)]);
async function edit(n,rev,patch){
 const x=(await db.query('select snapshot from ll_order_history where order_id=$1',[id(n)])).rows[0];
 const v=validateOrderPatch(patch,x.snapshot.status,'nova_poshta');
 if(!v.ok)return false;
 return (await db.query('update ll_order_history set snapshot=$1,revision=revision+1 where order_id=$2 and revision=$3 returning id',[JSON.stringify({...x.snapshot,...v.changes}),id(n),rev])).rows.length===1;
}
assert.equal(await edit(3,0,{paymentStatus:'PAID',isNonPickup:true}),true);
let o=(await db.query('select status,delivery_address from orders where id=$1',[id(3)])).rows[0];assert.match(o.delivery_address,/\[PSTAT:PAID\]/);assert.ok(o.delivery_address.endsWith('[TOK:ABC123]'));
assert.equal(await edit(3,0,{orderStatus:'CONFIRMED'}),false);
assert.equal(await edit(3,1,{orderStatus:'CONFIRMED'}),true);
assert.equal(await edit(3,2,{orderStatus:'CANCELLED'}),true);
assert.equal(await edit(3,2,{orderStatus:'CANCELLED'}),false);
assert.deepEqual((await db.query('select stock_qty,reserved_qty from product_variants')).rows[0],{stock_qty:5,reserved_qty:0});
assert.equal((await db.query('select status from orders where id=$1',[id(3)])).rows[0].status,'cancelled');
await addOrder(4,'new'); await addReceipt(24,id(4),'NEW');
await db.query('update product_variants set reserved_qty=2 where id=$1',[id(102)]);
await db.query('insert into order_items values($1,$2,$3,2,50)',[id(104),id(4),id(102)]);
assert.equal(await edit(4,0,{orderStatus:'CONFIRMED'}),true);
assert.equal(await edit(4,1,{orderStatus:'SHIPPED'}),true);
assert.equal((await db.query('select count(*)::int n from ll_alerts.shipments where order_id=$1',[id(4)])).rows[0].n,1);
assert.equal(await edit(4,2,{orderStatus:'DELIVERED'}),true);
assert.equal(await edit(4,2,{orderStatus:'DELIVERED'}),false);
assert.deepEqual((await db.query('select stock_qty,reserved_qty from product_variants')).rows[0],{stock_qty:3,reserved_qty:0});
console.log('ORDER_TESTS_OK: list dedupe, archive/legacy markers, public privilege, stale revision, payment metadata, Telegram-style receipt trigger, cancellation release once, shipping/completion stock once');

// Exercise the actual server route against this local database, with an explicit test
// auth stub and a minimal Supabase query adapter. No production credentials or rows.
const {stripTypeScriptTypes}=await import('node:module');
const text=readFileSync('server.ts','utf8');
const start=text.indexOf("  app.patch('/api/admin/orders/:id'");
const end=text.indexOf("  app.all('/api/shop/history'",start);
assert.ok(start>=0 && end>start);
let handler;
const fakeApp={patch(_path,h){handler=h;}};
function adapter() {
 return {from(table){
  let cols='*',where=[],values=[],patch=null;
  const b={select(c){cols=c;return b;},eq(k,v){values.push(v);where.push(k+'=$'+values.length);return b;},update(p){patch=p;return b;},
   async maybeSingle(){
    try {
     const args=[...values];let sql;
     if(patch){const set=Object.keys(patch).map(k=>{args.push(k==='snapshot'?JSON.stringify(patch[k]):patch[k]);return k+'=$'+args.length;});sql='update public.'+table+' set '+set.join(',')+' where '+where.join(' and ')+' returning '+cols;}
     else sql='select '+cols+' from public.'+table+' where '+where.join(' and ');
     const rows=(await db.query(sql,args)).rows;
     if(rows.length>1)return {error:{code:'PGRST116'}};
     return {data:rows[0]??null,error:null};
    }catch(e){return {data:null,error:{code:e.code??'P0001'}};}
   }};
  return b;
 }};
}
const js=stripTypeScriptTypes(text.slice(start,end));
new Function('app','verifyStaffCaller','getSupabaseAdminClient','validateOrderPatch',js)(fakeApp,async req=>req.isAdmin?{ok:true}:{ok:false,status:req.signedIn?403:401},adapter,validateOrderPatch);
async function request(orderId,revision,patch,isAdmin=true,signedIn=true){
 const result={status:200,body:null};
 const res={set(){},sendStatus(s){result.status=s;return this;},json(body){result.body=body;return this;}};
 await handler({params:{id:orderId},body:{revision,patch},isAdmin,signedIn},res);
 return result;
}
assert.equal((await request(id(3),3,{paymentStatus:'UNPAID'},false,false)).status,401);
assert.equal((await request(id(3),3,{paymentStatus:'UNPAID'},false,true)).status,403);
assert.equal((await request(id(22),0,{paymentStatus:'PAID'})).status,409);
assert.equal((await request(id(1),0,{paymentStatus:'PAID'})).status,409);
assert.equal((await request(id(3),0,{paymentStatus:'UNPAID'})).status,409);
assert.equal((await request(id(3),3,{orderStatus:'NEW'})).status,409);
const saved=await request(id(3),3,{paymentStatus:'PREPAID_PARTIAL'});
assert.equal(saved.status,200); assert.equal(saved.body.revision,4);
assert.equal((await db.query("select snapshot->>'paymentStatus' p from ll_order_history where order_id=$1",[id(3)])).rows[0].p,'PREPAID_PARTIAL');
assert.equal((await request(id(3),3,{paymentStatus:'UNPAID'})).status,409);
console.log('ADMIN_ENDPOINT_OK: owner-only, read-only history, conflict, final statuses, persisted payment');

await db.close();