import type { TransactionFilter } from '@/lib/engine/search';
import type { TransactionSortOrder } from './transaction-time';
export interface TransactionView {range:'month'|'quarter'|'year'|'all';sortOrder:TransactionSortOrder;filter:TransactionFilter}
export function readTransactionView(raw:string|null):TransactionView|null{
  try{
    const v=JSON.parse(raw??'null');
    if(!v||v.version!==1||!['month','quarter','year','all'].includes(v.range)||!['newest','oldest'].includes(v.sortOrder))return null;
    const filter:TransactionFilter={};
    for(const key of ['accountIds','groupIds','contexts'] as const){
      const values=v.filter?.[key];
      if(Array.isArray(values)&&values.length<=20&&values.every(x=>typeof x==='string'&&x.length<=150))filter[key]=values;
    }
    const types=v.filter?.types;
    if(Array.isArray(types)&&types.length<=4&&types.every(x=>['EXPENSE','INCOME','TRANSFER','INVESTMENT'].includes(x)))filter.types=types;
    if(v.filter?.needsReview===true)filter.needsReview=true;
    return {range:v.range,sortOrder:v.sortOrder,filter};
  }catch{return null;}
}
