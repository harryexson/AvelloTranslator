// Generation fencing prevents cancelled/late requests from rendering or playing audio.
export class TurnFence {
 generation=0;busy=false;
 begin(){if(this.busy)throw Error('A turn is already active.');this.busy=true;return ++this.generation;}
 current(id){return this.busy&&id===this.generation;}
 finish(id){if(this.current(id))this.busy=false;}
 cancel(){this.generation++;this.busy=false;}
}
export function validateTurn(value,pair){
 if(!value||typeof value.original!=='string'||!value.original.trim()||typeof value.translation!=='string'||!value.translation.trim()||!pair.includes(value.source)||!pair.includes(value.target)||value.source===value.target||value.original.length>4000||value.translation.length>6000)throw Error('The translation response could not be verified.');
 if(value.audio!==null&&(typeof value.audio!=='string'||value.audio.length>4000000||!/^[A-Za-z0-9+/]*={0,2}$/.test(value.audio)))throw Error('Invalid translated audio.');
 return value;
}
