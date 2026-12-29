// TEST FIXTURE. Invented items, prices and tax, not any merchant's catalog. A real merchant
// needs its own adapter here that reads items, subtotal and tax from the merchant's system.
const CARTS={
 'sample-small':{items:[{id:'sample-item',name:'Sample item',qty:2}],subtotalCents:3000,taxCents:210},
 'sample-large':{items:[{id:'sample-item',name:'Sample item',qty:4}],subtotalCents:6000,taxCents:420}
};
export const testCart=id=>typeof id==='string'&&Object.hasOwn(CARTS,id)?structuredClone(CARTS[id]):null;
