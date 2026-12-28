const getEnv=k=>typeof Netlify!=='undefined'?Netlify.env.get(k):process.env[k];
export function getCateringConfig(env=getEnv){
 const base=env('MT_SUPABASE_URL')?.replace(/\/+$/,''),key=env('MT_SUPABASE_SERVICE_KEY'),publicKey=env('MT_SUPABASE_ANON_KEY');
 const enabled=env('MT_CATERING_ENABLED')==='true'&&env('MT_CATERING_EMAIL_READY')==='true'&&!!(base&&key&&publicKey);
 return enabled?{enabled:true,supabaseUrl:base,anonKey:publicKey}:{enabled:false};
}
export const config={path:'/api/catering-config'};
export default ()=>new Response(JSON.stringify(getCateringConfig()),{headers:{'content-type':'application/json','cache-control':'no-store','x-robots-tag':'noindex, nofollow'}});
