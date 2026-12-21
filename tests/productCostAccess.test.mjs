import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staffProductJson, purchasePatch } from '../src/lib/productCostAccess.ts';

const data = {
  product: { purchase_price: 120, retail_price: 300, markup_percent: 150 },
  product_variants: [{ purchasePrice: '120', stock_qty: 2 }],
  private: { draft_meta: { basePurchaseCost: '120', purchasePriceDirty: true, arSourceMode: 'technical' } },
  pendingRevision: { payload: { variants: [{purchase_price: 120, variant_size: '17'}] } },
  revision_payload: { grossMarginUah: 180, supplierCost: 120, fitOffsetX: 0.02 }
};
test('manager sees retail, size, calibration and stock without nested costs', () => {
  assert.deepEqual(staffProductJson('manager', data), {
    product: {retail_price: 300}, product_variants: [{stock_qty: 2}],
    private: {draft_meta: {arSourceMode: 'technical'}},
    pendingRevision: {payload: {variants: [{variant_size: '17'}]}},
    revision_payload: {fitOffsetX: 0.02}
  });
});
test('admin retains values and source is unchanged', () => {
  staffProductJson('manager', data);
  assert.equal(staffProductJson('admin',data).product.purchase_price,120);
});
test('only administrators can set or explicitly clear a cost', () => {
  for (const role of ['manager','customer','']) {
    for (const fresh of [true,false]) assert.deepEqual(purchasePatch(role,fresh,true,55),{});
    assert.deepEqual(staffProductJson(role,{purchasePriceDirty:true, purchasePrice:55,role:'admin'}),{role:'admin'});
  }
  assert.deepEqual(purchasePatch('admin',false,false,55),{});
  assert.deepEqual(purchasePatch('admin',false,true,null),{purchase_price:null});
  assert.deepEqual(purchasePatch('admin',true,false,55),{purchase_price:55});
});
