import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const {RunStore}=require("../run-store.js");
function create(store,text){
  const work=store.create();
  fs.writeFileSync(path.join(work.dir,"out.txt"),text);
  assert.equal(store.complete(work).length,1);
  return work;
}
function read(store,id,name="out.txt"){
  const file=store.open(id,name);
  if(!file)return null;
  try{return fs.readFileSync(file.fd,"utf8")}finally{fs.closeSync(file.fd)}
}
test("new runs no longer delete earlier files; completed run dir is private",()=>{
  const store=new RunStore();
  try{
    const a=create(store,"first"),b=create(store,"second");
    assert.equal(read(store,a.id),"first");assert.equal(read(store,b.id),"second");
    assert.equal(fs.statSync(a.dir).mode&0o777,0o700);
    assert.equal(fs.statSync(store.root).mode&0o777,0o711);
  }finally{store.close()}
});
test("bounded retention evicts oldest run, not most recent",()=>{
  const store=new RunStore({maxRuns:2});
  try{
    const a=create(store,"first"),b=create(store,"second"),c=create(store,"third");
    assert.equal(read(store,a.id),null);
    assert.equal(read(store,b.id),"second");assert.equal(read(store,c.id),"third");
  }finally{store.close()}
});
test("expired outputs are deleted independently",async()=>{
  const store=new RunStore({ttl:25});
  try{
    const a=create(store,"first");
    await new Promise(r=>setTimeout(r,75));
    assert.equal(read(store,a.id),null);assert.equal(fs.existsSync(a.dir),false);
  }finally{store.close()}
});
test("symlinks, hardlinks, unlisted files, traversal and oversized results are excluded",()=>{
  const store=new RunStore({maxFileBytes:100});
  try{
    const a=store.create(),outside=path.join(store.root,"private");
    fs.writeFileSync(outside,"not an approved output");fs.symlinkSync(outside,path.join(a.dir,"symlink"));
    fs.linkSync(outside,path.join(a.dir,"hardlink"));
    fs.writeFileSync(path.join(a.dir,"long"),"a".repeat(101));
    fs.writeFileSync(path.join(a.dir,"out.txt"),"ok");
    fs.writeFileSync(path.join(a.dir,"main.py"),"source");
    assert.deepEqual(store.complete(a,["main.py"]),[{name:"out.txt",size:2}]);
    assert.equal(read(store,a.id,"../private"),null);assert.equal(read(store,a.id,"symlink"),null);
    assert.equal(read(store,a.id,"hardlink"),null);assert.equal(read(store,a.id,"long"),null);
    assert.equal(read(store,a.id,"main.py"),null);assert.equal(read(store,a.id),"ok");
  }finally{store.close()}
});
