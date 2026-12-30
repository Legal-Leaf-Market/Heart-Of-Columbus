// Real Square Sandbox API response fields, 2026-12-30, API 2026-12-16.
// Seller, location, order, payment, refund and line IDs replaced consistently.
// Synthetic $29 order; fake card; $1 sandbox refund. No credentials or customer data.
// Replays authenticated GET response shapes; does not make network calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readSquareCandidate} from '../netlify/lib/square-proof.mjs';
const {before:b,refundedPayment}={
  "before": {
    "binding": {
      "mode": "sandbox",
      "merchant": "practice-square",
      "squareMerchantId": "SANDBOX_MERCHANT",
      "locationId": "SANDBOX_LOCATION"
    },
    "quote": {
      "merchant_id": "practice-square",
      "code": "HOC-DEC30AB12345",
      "created_at": "2026-12-30T11:12:59Z",
      "expires_at": "2026-12-30T12:12:59Z",
      "distance_meters": 1000,
      "food_cents": 2000,
      "discount_cents": 0,
      "tax_cents": 0,
      "driver_fee_cents": 600,
      "hoc_fee_cents": 100,
      "tip_cents": 200,
      "total_cents": 2900
    },
    "location": {
      "id": "SANDBOX_LOCATION",
      "merchant_id": "SANDBOX_MERCHANT",
      "status": "ACTIVE",
      "country": "US",
      "currency": "USD"
    },
    "payment": {
      "id": "SANDBOX_PAYMENT",
      "order_id": "SANDBOX_ORDER",
      "location_id": "SANDBOX_LOCATION",
      "status": "COMPLETED",
      "source_type": "CARD",
      "amount_money": {
        "amount": 2900,
        "currency": "USD"
      },
      "total_money": {
        "amount": 2900,
        "currency": "USD"
      },
      "created_at": "2026-12-30T11:15:06.670Z",
      "updated_at": "2026-12-30T11:15:08.128Z",
      "card_details": {
        "status": "CAPTURED",
        "card_payment_timeline": {
          "authorized_at": "2026-12-30T11:15:06.791Z",
          "captured_at": "2026-12-30T11:15:06.899Z"
        }
      }
    },
    "order": {
      "id": "SANDBOX_ORDER",
      "location_id": "SANDBOX_LOCATION",
      "reference_id": "HOC-DEC30AB12345",
      "state": "COMPLETED",
      "created_at": "2026-12-30T11:14:14.781Z",
      "updated_at": "2026-12-30T11:15:06.911Z",
      "closed_at": "2026-12-30T11:15:06.924Z",
      "total_money": {
        "amount": 2900,
        "currency": "USD"
      },
      "total_tax_money": {
        "amount": 0,
        "currency": "USD"
      },
      "total_discount_money": {
        "amount": 0,
        "currency": "USD"
      },
      "total_tip_money": {
        "amount": 0,
        "currency": "USD"
      },
      "total_service_charge_money": {
        "amount": 0,
        "currency": "USD"
      },
      "net_amount_due_money": {
        "amount": 0,
        "currency": "USD"
      },
      "net_amounts": {
        "total_money": {
          "amount": 2900,
          "currency": "USD"
        },
        "tax_money": {
          "amount": 0,
          "currency": "USD"
        },
        "discount_money": {
          "amount": 0,
          "currency": "USD"
        },
        "tip_money": {
          "amount": 0,
          "currency": "USD"
        },
        "service_charge_money": {
          "amount": 0,
          "currency": "USD"
        },
        "card_surcharge_money": {
          "amount": 0,
          "currency": "USD"
        }
      },
      "line_items": [
        {
          "uid": "SANDBOX_LINE_0",
          "name": "HOC sandbox food fixture",
          "quantity": "1",
          "base_price_money": {
            "amount": 2000,
            "currency": "USD"
          },
          "gross_sales_money": {
            "amount": 2000,
            "currency": "USD"
          },
          "total_discount_money": {
            "amount": 0,
            "currency": "USD"
          },
          "total_tax_money": {
            "amount": 0,
            "currency": "USD"
          },
          "total_money": {
            "amount": 2000,
            "currency": "USD"
          },
          "total_service_charge_money": {
            "amount": 0,
            "currency": "USD"
          },
          "item_type": "ITEM"
        },
        {
          "uid": "SANDBOX_LINE_1",
          "name": "HOC driver delivery fee HOC-DEC30AB12345",
          "quantity": "1",
          "base_price_money": {
            "amount": 600,
            "currency": "USD"
          },
          "gross_sales_money": {
            "amount": 600,
            "currency": "USD"
          },
          "total_discount_money": {
            "amount": 0,
            "currency": "USD"
          },
          "total_tax_money": {
            "amount": 0,
            "currency": "USD"
          },
          "total_money": {
            "amount": 600,
            "currency": "USD"
          },
          "total_service_charge_money": {
            "amount": 0,
            "currency": "USD"
          },
          "item_type": "ITEM"
        },
        {
          "uid": "SANDBOX_LINE_2",
          "name": "HOC software fee HOC-DEC30AB12345",
          "quantity": "1",
          "base_price_money": {
            "amount": 100,
            "currency": "USD"
          },
          "gross_sales_money": {
            "amount": 100,
            "currency": "USD"
          },
          "total_discount_money": {
            "amount": 0,
            "currency": "USD"
          },
          "total_tax_money": {
            "amount": 0,
            "currency": "USD"
          },
          "total_money": {
            "amount": 100,
            "currency": "USD"
          },
          "total_service_charge_money": {
            "amount": 0,
            "currency": "USD"
          },
          "item_type": "ITEM"
        },
        {
          "uid": "SANDBOX_LINE_3",
          "name": "Driver tip HOC-DEC30AB12345",
          "quantity": "1",
          "base_price_money": {
            "amount": 200,
            "currency": "USD"
          },
          "gross_sales_money": {
            "amount": 200,
            "currency": "USD"
          },
          "total_discount_money": {
            "amount": 0,
            "currency": "USD"
          },
          "total_tax_money": {
            "amount": 0,
            "currency": "USD"
          },
          "total_money": {
            "amount": 200,
            "currency": "USD"
          },
          "total_service_charge_money": {
            "amount": 0,
            "currency": "USD"
          },
          "item_type": "ITEM"
        }
      ],
      "tenders": [
        {
          "payment_id": "SANDBOX_PAYMENT",
          "location_id": "SANDBOX_LOCATION",
          "type": "CARD",
          "amount_money": {
            "amount": 2900,
            "currency": "USD"
          }
        }
      ]
    }
  },
  "refundedPayment": {
    "id": "SANDBOX_PAYMENT",
    "order_id": "SANDBOX_ORDER",
    "location_id": "SANDBOX_LOCATION",
    "status": "COMPLETED",
    "source_type": "CARD",
    "amount_money": {
      "amount": 2900,
      "currency": "USD"
    },
    "total_money": {
      "amount": 2900,
      "currency": "USD"
    },
    "refunded_money": {
      "amount": 100,
      "currency": "USD"
    },
    "refund_ids": [
      "SANDBOX_REFUND"
    ],
    "created_at": "2026-12-30T11:15:06.670Z",
    "updated_at": "2026-12-30T11:17:12.682Z",
    "card_details": {
      "status": "CAPTURED",
      "card_payment_timeline": {
        "authorized_at": "2026-12-30T11:15:06.791Z",
        "captured_at": "2026-12-30T11:15:06.899Z"
      }
    }
  }
};
const run=async(payment,quote=b.quote)=>{
 const calls=[];
 const result=await readSquareCandidate({binding:b.binding,quote,paymentId:payment.id,accessToken:'not-a-credential',now:Date.parse('2026-12-30T11:18:00Z'),fetchImpl:async(url,options)=>{
   const path=new URL(url).pathname;calls.push([path,options.method]);
   assert.equal(new URL(url).origin,'https://connect.squareupsandbox.com');
   if(path==='/v2/locations/'+b.location.id)return Response.json({location:b.location});
   if(path==='/v2/payments/'+payment.id)return Response.json({payment});
   if(path==='/v2/orders/'+b.order.id)return Response.json({order:b.order});
   throw Error('unexpected request');
 }});
 assert.equal(calls.length,3);assert.ok(calls.every(([,method])=>method==='GET'));return result;
};
test('actual captured Square sandbox receipt shape reconciles exactly',async()=>{
 const x=await run(b.payment);assert.equal(x.kind,'verified_candidate');assert.equal(x.total_cents,2900);assert.equal(x.driver_fee_cents,600);assert.equal(x.hoc_fee_cents,100);assert.equal(x.tip_cents,200);assert.equal(x.test,true);assert.equal(x.dispatchAllowed,false);
});
test('actual post-refund Square GET still reports COMPLETED but is held',async()=>{
 assert.equal(refundedPayment.status,'COMPLETED');assert.equal(refundedPayment.refunded_money.amount,100);const x=await run(refundedPayment);assert.equal(x.reason,'refund_review');assert.equal(x.dispatchAllowed,false);
});
test('actual receipt cannot validate against an altered frozen quote',async()=>{
 const x=await run(b.payment,{...b.quote,total_cents:2901});assert.equal(x.reason,'invalid_quote');assert.equal(x.dispatchAllowed,false);
});
