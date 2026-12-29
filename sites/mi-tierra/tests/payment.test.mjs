import test from 'node:test';import assert from 'node:assert/strict';
import {confirmation,cents,paid,PROVIDERS} from '../app/merchant-payment.mjs';
const args=['POS-123','other-pos','29.50','8.50',850,2000,true];
test('POS-neutral payment assertion sends cents, exact fee and merchant receipt only',()=>{assert.deepEqual(confirmation(...args),{p_action:'confirm',p_provider:'other-pos',p_reference:'POS-123',p_total_cents:2950,p_delivery_cents:850});assert.equal(PROVIDERS.length,7);assert.equal(cents('8.5'),850)});
test('underpayment, incorrect fee, missing attestation, card-like references and links blocked',()=>{for(const [i,value] of [[2,'28.49'],[3,'8.49'],[6,false],[0,'4111111111111111'],[0,'https://example.test/pay'],[1,'unknown'],[2,'20.001']]){const x=[...args];x[i]=value;assert.throws(()=>confirmation(...x))}});
test('dispatch fails closed for missing, pending and legacy payment status',()=>{for(const d of [null,{}, {payment_status:'awaiting'},{payment_status:'link_sent'},{payment_status:'legacy_unverified'}])assert.equal(paid(d),false);assert.equal(paid({payment_status:'confirmed'}),true)});
