// The dashboard uses Manila civil days (UTC+8, no daylight saving).
export function demoDay(offset=0, instant=Date.now()){
 return new Date(instant+8*3600000+offset*86400000).toISOString().slice(0,10);
}
