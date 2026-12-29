import {parseRecords,type ApplyResult,type Patch} from './model';
import type {CloudApi} from './sync';
export type User={id:string,email:string,release:number};
export async function request(route:string,body:object={},signal?:AbortSignal){
 const response=await fetch('/api/'+route,{method:'POST',cache:'no-store',
 headers:{'Content-Type':'application/json','X-Gym':'1'},body:JSON.stringify(body),
 signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
 const value=await response.json();
 if(response.status===401 && route!=='google')window.dispatchEvent(new Event('gym-expired'));
 if(!response.ok)throw new Error(value.error||'Ошибка сервера.');
 return value;
}
export function accountApi(account:string):CloudApi{
 return {
 async read(signal){return parseRecords(await request('read',{account},signal))},
 async apply(patch:Patch,signal):Promise<ApplyResult>{
 const result=await request('apply',{account,id:patch.id,records:patch.records},signal);
 if(result?.status==='applied')return {status:'applied'};
 if(result?.status==='conflict'&&Array.isArray(result.keys))return {status:'conflict',keys:result.keys};
 throw new Error('Некорректный ответ базы данных.');
 }
 };
}
