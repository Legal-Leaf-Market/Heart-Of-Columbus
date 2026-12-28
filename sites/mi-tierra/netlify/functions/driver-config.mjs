export const config={path:'/api/driver-config'};
const getEnv=k=>typeof Netlify!=='undefined'?Netlify.env.get(k):process.env[k];
export function handleDriverConfig(req,env=getEnv){
 const base=env('MT_SUPABASE_URL')?.replace(/\/+$/,''),anonKey=env('MT_SUPABASE_ANON_KEY');
 return Response.json(req.method==='GET'&&base&&anonKey?{enabled:true,supabaseUrl:base,anonKey}:{enabled:false},{status:req.method==='GET'?200:405,headers:{'cache-control':'no-store','x-robots-tag':'noindex, nofollow'}});
}
export default req=>handleDriverConfig(req);
