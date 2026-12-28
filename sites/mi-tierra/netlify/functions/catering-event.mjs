import {validateInquiry} from '../../app/catering-core.mjs';
import {getCateringConfig} from './catering-config.mjs';
const getEnv=k=>typeof Netlify!=='undefined'?Netlify.env.get(k):process.env[k];
// Called only by Netlify's signed verified form submission event, not a public web endpoint.
export async function mirrorInquiry(event,{env=getEnv,fetchImpl=fetch}={}){
 if(event?.data?.kind!=='mi-tierra-wedding-v1')return;
 const config=getCateringConfig(env);if(!config.enabled)return;
 const checked=validateInquiry(event.data);if(!checked.ok)throw Error('Invalid wedding inquiry fields');
 const key=env('MT_SUPABASE_SERVICE_KEY'),headers={apikey:key,'content-type':'application/json','Prefer':'resolution=ignore-duplicates,return=minimal'};
 if(key.startsWith('eyJ'))headers.authorization='Bearer '+key;
 const res=await fetchImpl(config.supabaseUrl+'/rest/v1/mi_tierra_catering?on_conflict=request_id',{method:'POST',headers,body:JSON.stringify(checked.inquiry)});
 if(!res.ok)throw Error('Catering mirror failed; recover from verified Netlify Forms submission.');
}
export default {formSubmitted:mirrorInquiry};
