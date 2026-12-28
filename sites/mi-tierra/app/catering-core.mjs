// Shared validation for the inquiry form and the verified Netlify Forms event.
export const FORM_NAME='wedding-catering';
export const SERVICE_OPTIONS=['Wedding taco bar','Reception dinner','Late-night tacos','Rehearsal dinner'];
const tidy=(v,max)=>typeof v==='string'?v.trim().replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,max):'';
export function validateInquiry(f){
 const error=message=>({ok:false,error:message});
 if(!f||typeof f!=='object'||f['bot-field']||f.kind!=='mi-tierra-wedding-v1')return error('Invalid inquiry.');
 const request_id=tidy(f.request_id,36),customer_name=tidy(f.name,80),customer_email=tidy(f.email,160),customer_phone=tidy(f.phone,30),venue=tidy(f.venue,150),service=tidy(f.service,60),notes=tidy(f.notes,800);
 const guests=Number(f.guests),event_date=tidy(f.date,10)||null;
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(request_id))return error('Invalid inquiry reference.');
 if(customer_name.length<2||!/^\S+@\S+\.\S+$/.test(customer_email)||/[,;<>]/.test(customer_email))return error('Enter your name and email.');
 if(customer_phone&&(!/^[+()\d .-]+$/.test(customer_phone)||customer_phone.replace(/\D/g,'').length<10))return error('Enter a valid phone number or leave it blank.');
 if(!Number.isInteger(guests)||guests<1||guests>2000||!SERVICE_OPTIONS.includes(service))return error('Check your guest count and service.');
 if(event_date&&(!/^\d{4}-\d{2}-\d{2}$/.test(event_date)||!Number.isFinite(Date.parse(event_date))||new Date(event_date).toISOString().slice(0,10)!==event_date))return error('Check the wedding date.');
 if(f.consent!=='yes')return error('Please confirm we can share this inquiry with Mi Tierra and Heart of Columbus.');
 return {ok:true,inquiry:{request_id,customer_name,customer_email,customer_phone:customer_phone||null,event_date,guests,venue,service,notes,crossroads:f.crossroads==='yes'}};
}
