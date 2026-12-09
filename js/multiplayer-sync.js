export class StateSync {
  constructor({broadcast,send,isHost,isConnected}) {
    Object.assign(this,{broadcast,send,isHost,isConnected});
    this.fields=new Map();this.baseline=new Map();
  }
  register(key,{read,apply,validate,equal=Object.is}) {
    if(this.fields.has(key))throw Error('Duplicate sync key: '+key);
    this.fields.set(key,{read,apply,validate,equal});
    return this;
  }
  reset(){this.baseline.clear();}
  snapshot(){for(const [key,f] of this.fields)this.baseline.set(key,f.read());}
  initial(connection){
    for(const [key,f] of this.fields)this.send(connection,{type:'sync-state',key,value:f.read()});
  }
  tick(){
    if(!this.isConnected())return;
    for(const [key,f] of this.fields){
      const value=f.read();
      if(this.baseline.has(key)&&!f.equal(value,this.baseline.get(key))&&f.validate(value))
        this.broadcast({type:this.isHost()?'sync-state':'sync-request',key,value});
      this.baseline.set(key,value);
    }
  }
  receive(message){
    if(message.type!=='sync-state'&&message.type!=='sync-request')return false;
    const host=this.isHost();
    if((host&&message.type!=='sync-request')||(!host&&message.type!=='sync-state'))return true;
    const f=this.fields.get(message.key);
    if(!f||!f.validate(message.value))return true;
    if(!f.equal(f.read(),message.value))f.apply(message.value);
    const value=f.read();this.baseline.set(message.key,value);
    if(host)this.broadcast({type:'sync-state',key:message.key,value});
    return true;
  }
}
