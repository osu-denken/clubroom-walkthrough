export class StateSync {
  constructor({broadcast,send,isHost,isConnected,authorize=()=>true}) {
    Object.assign(this,{broadcast,send,isHost,isConnected,authorize});
    this.fields=new Map();this.baseline=new Map();this.revisions=new Map();this.pending=new Map();
  }
  register(key,{read,apply,validate,equal=Object.is}) {
    if(this.fields.has(key))throw Error('Duplicate sync key: '+key);
    this.fields.set(key,{read,apply,validate,equal});return this;
  }
  reset(){this.baseline.clear();this.revisions.clear();this.pending.clear();}
  snapshot(){for(const [key,f] of this.fields)if(!this.baseline.has(key))this.baseline.set(key,f.read());}
  async settled(key,timeout=3500){const end=performance.now()+timeout;while(this.pending.has(key)&&performance.now()<end)await new Promise(resolve=>setTimeout(resolve,25));return !this.pending.has(key);}
  revision(key){return this.revisions.get(key)||0;}
  state(key,value){return {type:'sync-state',key,value,revision:this.revision(key)};}
  commit(key,value){this.baseline.set(key,value);this.revisions.set(key,this.revision(key)+1);this.broadcast(this.state(key,value));}
  initial(connection){
    for(const [key,f] of this.fields){const value=f.read();if(this.baseline.has(key)&&!f.equal(value,this.baseline.get(key))&&f.validate(value))this.commit(key,value);this.baseline.set(key,value);this.send(connection,this.state(key,value));}
  }
  tick(){
    if(!this.isConnected())return;
    for(const [key,f] of this.fields){
      const value=f.read();
      if(!this.baseline.has(key)){this.baseline.set(key,value);continue;}
      if(!f.validate(value)||f.equal(value,this.baseline.get(key)))continue;
      if(this.isHost())this.commit(key,value);
      else if(this.revisions.has(key)&&(!this.pending.has(key)||performance.now()-this.pending.get(key)>3000)){
        this.pending.set(key,performance.now());this.baseline.set(key,value);
        this.broadcast({type:'sync-request',key,value,revision:this.revision(key)});
      }
    }
  }
  receive(message,sender){
    if(message.type!=='sync-state'&&message.type!=='sync-request')return false;
    const host=this.isHost(),key=message.key,f=this.fields.get(key);
    if((host&&message.type!=='sync-request')||(!host&&message.type!=='sync-state'))return true;
    if(!f||!f.validate(message.value)||!Number.isSafeInteger(message.revision)||message.revision<0)return true;
    if(host){
      if(!this.authorize(key,sender)){this.broadcast(this.state(key,f.read()));return true;}
      const current=f.read();
      if(this.baseline.has(key)&&!f.equal(current,this.baseline.get(key))&&f.validate(current))this.commit(key,current);
      if(message.revision!==this.revision(key)){this.broadcast(this.state(key,f.read()));return true;}
      if(!f.equal(f.read(),message.value))f.apply(message.value);
      this.commit(key,f.read());
    }else{
      if(message.revision<this.revision(key))return true;
      this.revisions.set(key,message.revision);this.pending.delete(key);
      if(!f.equal(f.read(),message.value))f.apply(message.value);
      this.baseline.set(key,f.read());
    }
    return true;
  }
}
