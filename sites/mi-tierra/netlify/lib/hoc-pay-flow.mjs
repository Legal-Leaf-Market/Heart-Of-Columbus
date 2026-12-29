// Joins the database records and the provider adapter. Server-only and not routed.
// store(name,args) calls the matching service RPC in supabase/hoc-pay.sql. Rule: the
// database commits an intention before the provider is asked, and the answer after.
import {PayError} from './hoc-pay.mjs';
export const REVERSAL_EVENTS=new Set(['charge.refunded','charge.refund.updated','refund.created','refund.updated','refund.failed','charge.dispute.created','charge.dispute.updated','charge.dispute.closed','charge.dispute.funds_withdrawn','charge.dispute.funds_reinstated']);

export function makePayFlow({store,stripe}){
 const flow={
  async startCard({userId,consentId,termsVersion}){
   let {customer}=await store('hoc_pay_customer',{p_user:userId});
   if(!customer){const made=await stripe.createCustomer({userId});({customer}=await store('hoc_pay_customer',{p_user:userId,p_customer:made.customerId}))}
   const consent=await store('hoc_pay_start_consent',{p_user:userId,p_consent:consentId,p_terms:termsVersion});
   const setup=await stripe.createCardSetup({customerId:consent.customer,consentId});
   await store('hoc_pay_attach_setup',{p_user:userId,p_consent:consentId,p_setup:setup.setupIntentId});
   return setup;
  },
  async finishCard({userId,consentId}){
   const c=await store('hoc_pay_consent',{p_user:userId,p_consent:consentId});
   const card=await stripe.verifyCardSetup({setupIntentId:c.setup,customerId:c.customer,consentId});
   return store('hoc_pay_activate_consent',{p_user:userId,p_consent:consentId,p_setup:c.setup,p_customer:c.customer,p_method:card.methodId,p_brand:card.brand,p_last4:card.last4,p_exp_month:card.expMonth,p_exp_year:card.expYear});
  },
  // The database revokes first. Provider cleanup can fail and be repeated safely.
  async removeCard({userId,consentId}){
   const r=await store('hoc_pay_revoke_consent',{p_user:userId,p_consent:consentId}),pending=[];
   for(const x of r.cancel){if(!x.intent){pending.push(x.attempt_id);continue}
    try{await flow.settleCancel(await store('hoc_pay_find',{p_account:x.account,p_intent:x.intent}))}catch{pending.push(x.attempt_id)}}
   if(r.method)await stripe.detachCard({methodId:r.method});
   return {removed:true,pending};
  },
  // Returns what the browser needs to confirm on session in the merchant account.
  async pay({userId,orderId,consentId,totalCents}){
   const claimed=await store('hoc_pay_claim',{p_user:userId,p_order:orderId,p_consent:consentId});
   // The amount on the customer's button must be the amount that will be charged.
   if(claimed.total_cents!==totalCents){if(claimed.state==='created')await store('hoc_pay_request_cancel',{p_user:userId,p_attempt:claimed.attempt_id});throw new PayError('The total changed. Review the order again.','changed')}
   let a=await store('hoc_pay_begin',{p_user:userId,p_attempt:claimed.attempt_id});
   if(a.action==='review')throw new PayError('An earlier payment needs review','review');
   let p;
   if(a.action==='resume')p=await stripe.readIntent({attempt:a});
   else{
    if(!a.clone){const {cloneId}=await stripe.cloneCard({attempt:a,customerId:a.customer,methodId:a.method});a=await store('hoc_pay_attach',{p_attempt:a.attempt_id,p_account:a.account,p_clone:cloneId,p_intent:null})}
    p=await stripe.createIntent({attempt:a});
    a=await store('hoc_pay_attach',{p_attempt:a.attempt_id,p_account:a.account,p_clone:null,p_intent:p.intentId});
   }
   // The card may have been removed while the provider was answering.
   if(a.cancel_requested){await flow.settleCancel(a);throw new PayError('Payment was canceled','rejected')}
   if(p.status==='succeeded'){await flow.confirm(a);return {status:'succeeded',attemptId:a.attempt_id}}
   if(p.status==='canceled'){await store('hoc_pay_canceled',{p_attempt:a.attempt_id,p_account:a.account,p_intent:a.intent});throw new PayError('Payment was canceled','rejected')}
   return {status:p.status,attemptId:a.attempt_id,accountId:a.account,clientSecret:p.clientSecret};
  },
  // What really happened, asked of the provider. The browser's own answer is never used.
  async check({userId,orderId}){
   let a=await store('hoc_pay_current',{p_user:userId,p_order:orderId});
   if(!a)return {status:'none'};
   if(a.state==='intent_ready'){
    const p=await stripe.readIntent({attempt:a});
    if(p.status==='succeeded'){try{a=await flow.confirm(a)}catch(e){if(e.kind==='retry')return {status:'processing'};throw e}}
    else if(p.status==='canceled'){await store('hoc_pay_canceled',{p_attempt:a.attempt_id,p_account:a.account,p_intent:a.intent});return {status:'canceled'}}
    // A refused card ends this attempt, so the next try is a new one with its own record.
    else if(p.status==='requires_payment_method'){const done=await flow.settleCancel(a);if(done.state!=='canceled')return flow.check({userId,orderId});return {status:'declined'}}
    else return {status:p.status==='processing'?'processing':'unfinished',attemptId:a.attempt_id};
   }
   if(a.state==='succeeded')return {status:a.hold?'held':'paid'};
   return {status:a.state==='review'?'review':'unfinished',attemptId:a.attempt_id};
  },
  async cancel({userId,attemptId}){
   const a=await store('hoc_pay_request_cancel',{p_user:userId,p_attempt:attemptId});
   if(a.state==='canceled')return a;
   if(!a.intent)throw new PayError('An earlier payment needs review','review');
   return flow.settleCancel(a);
  },
  async settleCancel(a){
   if(a.state==='succeeded'||a.state==='canceled')return a;
   const {status}=await stripe.cancelIntent({attempt:a});
   if(status==='succeeded')return flow.confirm(a);
   if(status!=='canceled')throw new PayError('Payment is still finishing','retry');
   return store('hoc_pay_canceled',{p_attempt:a.attempt_id,p_account:a.account,p_intent:a.intent});
  },
  async confirm(a){
   const r=await stripe.verifyReceipt({attempt:a,intentId:a.intent});
   const saved=await store('hoc_pay_receipt',{p_attempt:a.attempt_id,p_account:a.account,p_intent:r.intentId,p_charge:r.chargeId,p_total_cents:r.totalCents,p_fee_cents:r.feeCents,p_reversed:r.reversed});
   return r.reversed?{...await flow.sync({...a,charge:r.chargeId}),confirmed:false}:saved;
  },
  async sync(a){
   const r=await stripe.readReversals({attempt:a,intentId:a.intent});
   return store('hoc_pay_sync',{p_attempt:a.attempt_id,p_account:a.account,p_intent:a.intent,p_observed_at:r.observedAt,p_refunded_cents:r.refundedCents,p_fee_refunded_cents:r.feeRefundedCents,p_dispute:r.dispute,p_tip_refunded_cents:r.tipRefundedCents});
  },
  // Server side only, for an approved tip refund. The order is held for merchant review after it.
  async refundTip(a){await stripe.refundTip({attempt:a});return flow.sync(a)},
  // For a parked attempt: adopt the one payment that exists, or close when none does.
  async reconcile(a){
   const found=await stripe.findIntent({attempt:a});
   if(!found)return store('hoc_pay_resolve_absent',{p_attempt:a.attempt_id,p_account:a.account});
   const adopted=await store('hoc_pay_attach',{p_attempt:a.attempt_id,p_account:a.account,p_clone:null,p_intent:found.intentId});
   return flow.settleCancel(adopted);
  },
  // Input must already have passed verifyStripeSandboxEvent. An error leaves the event
  // unfinished, so the provider's next delivery tries again.
  async handleEvent(event){
   if(!event.objectId)return {outcome:'ignored'};
   const seen=await store('hoc_pay_receive_event',{p_account:event.account,p_event:event.id,p_type:event.type,p_object:event.objectId,p_hash:event.bodyHash});
   if(seen==='duplicate')return {outcome:'duplicate'};
   let outcome='ignored';
   if(event.connected&&event.type==='account.application.deauthorized'){await store('hoc_pay_unbind_account',{p_account:event.account});outcome='applied'}
   else if(event.connected&&event.intentId){
    let a=await store('hoc_pay_find',{p_account:event.account,p_intent:event.intentId});
    // A real payment can be announced before its id is stored. Ask for redelivery.
    if(!a&&event.type==='payment_intent.succeeded')throw new PayError('Payment is not recorded yet','retry');
    if(a&&event.type==='payment_intent.succeeded'&&a.state!=='succeeded'){a=await flow.confirm(a);outcome=a.confirmed?'applied':'held'}
    else if(a&&event.type==='payment_intent.canceled'&&a.state==='intent_ready'){await flow.settleCancel(a);outcome='applied'}
    else if(a&&REVERSAL_EVENTS.has(event.type)){
     // A refund notice can beat the success notice, so record the payment first.
     if(a.state!=='succeeded')a=await flow.confirm(a);
     const s=await flow.sync(a);
     outcome=s.hold?'held':'applied';
    }
   }
   await store('hoc_pay_finish_event',{p_account:event.account,p_event:event.id,p_outcome:outcome});
   return {outcome};
  }
 };
 return Object.freeze(flow);
}
