export function columbusDate(date=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Indiana/Indianapolis',year:'numeric',month:'2-digit',day:'2-digit'}).format(date)}
// Delivery fee plus tip. Records from before tips were shown have no tip_cents.
export const payWithTip=x=>x.driver_cents+(x.tip_cents??0);
export function mileageTotals(entries,earnings,{gas=3.5,mpg=17,reserve=.2}={}){
 const miles=entries.reduce((sum,x)=>sum+(x.end_tenths-x.start_tenths)/10,0),valid=Number.isFinite(gas)&&gas>=0&&gas<=20&&Number.isFinite(mpg)&&mpg>=1&&mpg<=150&&Number.isFinite(reserve)&&reserve>=0&&reserve<=5;
 const cost=valid?Math.round(miles*(gas/mpg+reserve)*100):null;
 return {miles,cost,net:cost===null?null:payWithTip(earnings)-cost};
}
export function odometerTenths(value){const n=Number(value),r=Math.round(n*10);if(String(value).trim()===''||!Number.isFinite(n)||n<0||n>999999||Math.abs(n*10-r)>1e-6)throw Error('Enter an odometer reading to one decimal place.');return r}
export function routeUrl(jobs){if(!jobs.length)return null;const address=x=>[x.delivery.address,x.delivery.city,'IN',x.delivery.zip].join(', ');const p=new URLSearchParams({api:'1',travelmode:'driving',destination:address(jobs.at(-1))});if(jobs.length>1)p.set('waypoints',jobs.slice(0,-1).map(address).join('|'));return 'https://www.google.com/maps/dir/?'+p}
export function moveStop(ids,index,delta){const dest=index+delta;if(dest<0||dest>=ids.length)return [...ids];const next=[...ids];[next[index],next[dest]]=[next[dest],next[index]];return next}
// Cash-basis expense view and normalized economic view: never double-count posted fuel/maintenance and mileage reserves.
export const EXPENSE_CATEGORIES={fuel:'Fuel',maintenance:'Maintenance / repairs',insurance:'Delivery insurance',parking:'Parking / tolls',processing:'Payment processing',other:'Other overhead'};
// Entries saved before the app asked "real or test" are in p.unclassified. Any figure that would
// need them is null, shown as Unknown. Test work is never in p itself.
export function driverPnl(p,{gas=3.5,mpg=17,reserve=.2,target=20}={}){
 const buckets=Object.fromEntries(Object.keys(EXPENSE_CATEGORIES).map(k=>[k,0]));
 for(const x of p.expenses)if(Object.hasOwn(buckets,x.category))buckets[x.category]+=x.cents;
 const actual=Object.values(buckets).reduce((a,b)=>a+b,0),tips=p.earnings.tip_cents??0,gross=payWithTip(p.earnings),miles=p.miles_tenths/10,hours=p.minutes/60,orders=p.earnings.orders;
 const est=mileageTotals([{start_tenths:0,end_tenths:p.miles_tenths}],p.earnings,{gas,mpg,reserve}).cost;
 const u=p.unclassified,unmarked={miles:!!u?.miles_tenths,hours:!!u?.minutes,expenses:!!u?.expenses?.length},noTime=unmarked.hours||hours<=0;
 const other=actual-buckets.fuel-buckets.maintenance;
 const normalized=est===null||unmarked.miles||unmarked.expenses?null:est+other,profit=normalized===null?null:gross-normalized;
 return {buckets,actual,gross,tips,miles,hours,orders,other,normalized,profit,unmarked,cashMargin:unmarked.expenses?null:gross-actual,profitPerHour:profit===null||noTime?null:Math.round(profit/hours),profitPerOrder:profit===null||orders<=0?null:Math.round(profit/orders),ordersPerHour:noTime?null:orders/hours,requiredPerOrder:normalized===null||noTime||orders<=0||!Number.isFinite(target)||target<0?null:Math.ceil((normalized+target*100*hours)/orders)};
}
export function reportStart(day,period){if(period==='day')return day;const d=new Date(day+'T12:00:00Z');if(period==='week')d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));else d.setUTCDate(1);return d.toISOString().slice(0,10)}
