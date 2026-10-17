export type PlanId = 'free'|'plus'|'pro'|'max'|'business_starter'|'business_growth'|'business_scale'|'enterprise';
export type Plan = {id:PlanId;name:string;audience:'consumer'|'business';currency:string;prices:{monthly:number|null;annual:number|null};minutes:number|null;seats:number|null;locations:number|null;features:readonly string[];status:'proposed';effectiveAt:null};
export const plans: readonly Plan[];
export const passes: readonly {id:string;days:number;amountMinor:number;currency:string;minutes:null;enabled:false;renewing:false}[];
export const addons: readonly {id:string;amountMinor:number;currency:string;enabled:false}[];
export function getPlan(id:string):Plan|undefined;
export function formatPrice(minor:number|null,currency?:string,locale?:string):string;
export function monthWindow(at?:number,anchorDay?:number):{start:string;end:string};
export function quotaSummary(usedSeconds:number,plan:Plan):{usedSeconds:number;limitSeconds:number;remainingSeconds:number;warning:number};
