import {getDatabase} from '@netlify/database';
import {makePractice} from '../../src/server.mjs';
export const config={path:['/api/driver-config','/api/practice/host','/api/practice/cookie','/api/merchant-delivery','/rest/v1/mi_tierra_orders','/auth/v1/*','/rest/v1/rpc/*'],rateLimit:{action:'rate_limit',aggregateBy:'ip',windowSize:60,windowLimit:900}};
let handle;
// PRACTICE_LOGINS holds salted password hashes only. Without it, nobody can sign in.
export default req=>{let logins={};try{logins=JSON.parse(Netlify.env.get('PRACTICE_LOGINS')||'{}')}catch{}handle??=makePractice({pool:getDatabase().pool,logins});return handle(req)};
