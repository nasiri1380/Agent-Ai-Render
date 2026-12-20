"use strict";
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const crypto=require("node:crypto");

// Keep each completed run independently available, with bounded lifetime and count.
// The runner owns the root, the sandbox can traverse only to its current run,
// and completed directories are sealed off from the shared sandbox UID.
class RunStore {
  constructor({maxRuns=8,ttl=600000,maxFileBytes=25*1024*1024,maxRunBytes=64*1024*1024}={}){
    this.root=fs.mkdtempSync(path.join(os.tmpdir(),"agent-runs-"));
    fs.chmodSync(this.root,0o711);
    this.maxRuns=maxRuns;this.ttl=ttl;this.maxFileBytes=maxFileBytes;this.maxRunBytes=maxRunBytes;this.runs=new Map();
  }
  create(){
    const id=crypto.randomBytes(16).toString("hex");
    const dir=path.join(this.root,id);
    fs.mkdirSync(dir,{mode:0o777});
    fs.chmodSync(dir,0o777);
    return {id,dir};
  }
  discard(dir){
    if(path.dirname(dir)!==this.root)return;
    try{fs.rmSync(dir,{recursive:true,force:true})}catch{}
  }
  drop(id){
    const r=this.runs.get(id);
    if(!r)return;
    clearTimeout(r.timer);this.runs.delete(id);this.discard(r.dir);
  }
  complete({id,dir},exclude=[]){
    if(path.dirname(dir)!==this.root||path.basename(dir)!==id)throw Error("invalid run directory");
    // After the child group is killed, bytes become inaccessible to later sandbox jobs.
    fs.chmodSync(dir,0o700);
    const files=new Map();let total=0;
    for(const ent of fs.readdirSync(dir,{withFileTypes:true})){
      if(files.size>=20)break;
      if(!ent.isFile()||ent.name.startsWith(".")||exclude.includes(ent.name))continue;
      const full=path.join(dir,ent.name);
      let fd;
      try{
        fd=fs.openSync(full,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
        const stat=fs.fstatSync(fd);
        if(!stat.isFile()||stat.nlink!==1||stat.size>this.maxFileBytes||total+stat.size>this.maxRunBytes)continue;
        total+=stat.size;files.set(ent.name,{size:stat.size,ino:stat.ino,dev:stat.dev});
      }catch{}finally{if(fd!==undefined)fs.closeSync(fd)}
    }
    // Remove temporary inputs and non-downloadable entries. Files exposed to the API remain.
    for(const ent of fs.readdirSync(dir,{withFileTypes:true}))if(!files.has(ent.name)){
      try{fs.rmSync(path.join(dir,ent.name),{recursive:true,force:true})}catch{}
    }
    while(this.runs.size>=this.maxRuns)this.drop(this.runs.keys().next().value);
    const timer=setTimeout(()=>this.drop(id),this.ttl);timer.unref();
    this.runs.set(id,{dir,files,timer});
    return [...files].map(([name,meta])=>({name,size:meta.size}));
  }
  open(id,name){
    const r=this.runs.get(id),meta=r?.files.get(name);
    if(!r||!meta||name!==path.basename(name))return null;
    let fd;
    try{
      fd=fs.openSync(path.join(r.dir,name),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
      const stat=fs.fstatSync(fd);
      if(!stat.isFile()||stat.nlink!==1||stat.ino!==meta.ino||stat.dev!==meta.dev||stat.size!==meta.size)throw Error("file changed");
      return {fd,size:stat.size};
    }catch{if(fd!==undefined)fs.closeSync(fd);return null}
  }
  close(){
    for(const id of [...this.runs.keys()])this.drop(id);
    try{fs.rmSync(this.root,{recursive:true,force:true})}catch{}
  }
}
module.exports={RunStore};
