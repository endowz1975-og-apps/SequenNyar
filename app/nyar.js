/* Nyar: the shared save format of Ore's apps (Ore-Apps). Every app uses an identical copy of this file
 * (the original lives in ProMa-C.A.T); when it changes, copy it to the other apps.
 *
 * A Nyar file is a ZIP holding:
 *   mimetype       the label saying which app the data belongs to, e.g. application/vnd.oreapps.promacat.nyar
 *   manifest.json  the app's own data
 *   anything else  files the app adds, such as images/<hash>.jpg
 * It is written uncompressed (photos are already compressed); stored and deflated entries are both read.
 * Each app has its own extension, two letters + "nyar", so a double-click opens the right app.
 * A file of another app is not opened: the app says whose data it is and offers to open that app. */
const Nyar=(()=>{
 const apps={
  promacat:{name:'ProMa-C.A.T',ext:'.pmnyar',url:'https://promacat.endowz1975.workers.dev/'},
  sketnyar:{name:'SketNyar',ext:'.sknyar',url:'https://sketnyar.endowz1975.workers.dev/'},
  sequennyar:{name:'SequenNyar',ext:'.sqnyar',url:'https://sequennyar.endowz1975.workers.dev/'},
  tpennyar:{name:'T-PenNyar',ext:'.tpnyar',url:'https://t-pennyar.endowz1975.workers.dev/'},
  bolcalq:{name:'BolCalQ',ext:'.bqnyar',url:'https://bolcalq.endowz1975.workers.dev/'},
  marqlator:{name:'MarQlator',ext:'.mqnyar',url:'https://marqlator.endowz1975.workers.dev/'},
  orescad:{name:"Ore's-CADw",ext:'.cdnyar',url:'https://orescad.endowz1975.workers.dev/'},
  shimcat:{name:'Shim-C.A.T',ext:'.scnyar',url:'https://shimcat.endowz1975.workers.dev/'}
 }
 // Labels written before the shared format, and the app they belong to.
 const legacy={'application/vnd.tejun-note.nyar':'promacat'}
 const type=key=>'application/vnd.oreapps.'+key+'.nyar'
 const keyOf=label=>{
  if(legacy[label])return legacy[label]
  let m=/^application\/vnd\.oreapps\.([a-z0-9-]+)\.nyar$/.exec(label)
  return m&&apps[m[1]]?m[1]:null
 }
 const fail=test=>{if(!test)throw Error('format')}

 const crcTable=(()=>{let t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})()
 function crc32(bytes){let c=0xffffffff;for(let j=0;j<bytes.length;j++)c=crcTable[(c^bytes[j])&255]^(c>>>8);return (c^0xffffffff)>>>0}

 // entries: [{name, data: Uint8Array | Blob | string}] in order. UTF-8 names, no compression.
 async function zip(entries){
  const parts=[],central=[],enc=new TextEncoder(),now=new Date()
  const time=now.getHours()<<11|now.getMinutes()<<5|now.getSeconds()>>1,date=(now.getFullYear()-1980)<<9|(now.getMonth()+1)<<5|now.getDate()
  let offset=0
  for(let {name,data} of entries){
   let bytes=typeof data==='string'?enc.encode(data):data instanceof Uint8Array?data:new Uint8Array(await data.arrayBuffer())
   let file=enc.encode(name),crc=crc32(bytes)
   let head=new DataView(new ArrayBuffer(30))
   head.setUint32(0,0x04034b50,true);head.setUint16(4,20,true);head.setUint16(6,0x0800,true);head.setUint16(8,0,true)
   head.setUint16(10,time,true);head.setUint16(12,date,true);head.setUint32(14,crc,true);head.setUint32(18,bytes.length,true);head.setUint32(22,bytes.length,true)
   head.setUint16(26,file.length,true);head.setUint16(28,0,true)
   let dir=new DataView(new ArrayBuffer(46))
   dir.setUint32(0,0x02014b50,true);dir.setUint16(4,20,true);dir.setUint16(6,20,true);dir.setUint16(8,0x0800,true);dir.setUint16(10,0,true)
   dir.setUint16(12,time,true);dir.setUint16(14,date,true);dir.setUint32(16,crc,true);dir.setUint32(20,bytes.length,true);dir.setUint32(24,bytes.length,true)
   dir.setUint16(28,file.length,true);dir.setUint32(42,offset,true)
   parts.push(head.buffer,file,bytes);central.push(dir.buffer,file)
   offset+=30+file.length+bytes.length
   if(offset>0xfffffff0)throw Error('too large')
  }
  let size=central.reduce((n,p)=>n+p.byteLength,0),end=new DataView(new ArrayBuffer(22))
  end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.length,true);end.setUint16(10,entries.length,true)
  end.setUint32(12,size,true);end.setUint32(16,offset,true)
  return new Blob([...parts,...central,end.buffer],{type:'application/octet-stream'})
 }

 // Returns Map(name -> Uint8Array). Rejects encrypted, ZIP64, damaged (CRC) or oversized archives.
 async function unzip(buffer){
  const view=new DataView(buffer),u8=new Uint8Array(buffer),files=new Map(),dec=new TextDecoder()
  let eocd=-1
  for(let p=buffer.byteLength-22;p>=Math.max(0,buffer.byteLength-65557);p--)if(view.getUint32(p,true)===0x06054b50){eocd=p;break}
  fail(eocd>=0)
  let count=view.getUint16(eocd+10,true),pos=view.getUint32(eocd+16,true),total=0
  fail(count>0&&count<=20000&&pos<eocd)
  for(let k=0;k<count;k++){
   fail(pos+46<=buffer.byteLength&&view.getUint32(pos,true)===0x02014b50)
   let flags=view.getUint16(pos+8,true),method=view.getUint16(pos+10,true),crc=view.getUint32(pos+16,true)
   let csize=view.getUint32(pos+20,true),size=view.getUint32(pos+24,true),nlen=view.getUint16(pos+28,true),xlen=view.getUint16(pos+30,true),clen=view.getUint16(pos+32,true),local=view.getUint32(pos+42,true)
   let name=dec.decode(u8.subarray(pos+46,pos+46+nlen))
   pos+=46+nlen+xlen+clen
   if(name.endsWith('/'))continue
   fail(!(flags&1)&&(method===0||method===8)&&csize!==0xffffffff&&size!==0xffffffff)
   total+=size;fail(total<=1024*1024*1024)
   fail(local+30<=buffer.byteLength&&view.getUint32(local,true)===0x04034b50)
   let start=local+30+view.getUint16(local+26,true)+view.getUint16(local+28,true)
   fail(start+csize<=buffer.byteLength)
   let raw=u8.subarray(start,start+csize),data
   if(method===0)data=raw
   else{
    fail(typeof DecompressionStream==='function')
    data=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())
   }
   fail(data.length===size&&crc32(data)===crc)
   files.set(name,data)
  }
  return files
 }

 // The file of another app: err.app is that app's key.
 class OtherApp extends Error{constructor(key,fileName){super('other app');this.name='NyarOtherApp';this.app=key;this.fileName=fileName}}

 return {
  apps,type,
  ext:key=>apps[key].ext,
  // For <input type=file accept>: this app's files first, then the other apps' (so picking one shows whose it is).
  accept:(key,...extra)=>[apps[key].ext,...extra,...Object.keys(apps).filter(k=>k!==key).map(k=>apps[k].ext)].join(','),
  // manifest: the app's data (an object, saved as JSON); files: Map or [[path, Blob | Uint8Array | string]].
  async build(key,manifest,files=[]){
   fail(apps[key])
   let entries=[{name:'mimetype',data:type(key)},{name:'manifest.json',data:JSON.stringify(manifest)}]
   for(let [name,data] of files)entries.push({name,data})
   return zip(entries)
  },
  save(fileName,blob){
   let url=URL.createObjectURL(blob),link=document.createElement('a')
   link.href=url;link.download=fileName
   document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)
  },
  // Returns null when the file is not a ZIP (an older JSON file, for the app to read itself).
  // Otherwise {app, manifest (text), files: Map(path -> Uint8Array)}. `keys` are the labels this app reads.
  // A file of another app throws Nyar.OtherApp; anything else that is not a Nyar file throws Error('format').
  async read(file,keys){
   fail(file.size<=1024*1024*1024)
   let buffer=await file.arrayBuffer(),head=new Uint8Array(buffer,0,Math.min(2,buffer.byteLength))
   if(head[0]!==0x50||head[1]!==0x4b)return null
   let all=await unzip(buffer)
   // A file unzipped and zipped again may sit inside one folder: use the folder that holds manifest.json.
   let manifests=[...all.keys()].filter(k=>k==='manifest.json'||/^[^/]+\/manifest\.json$/.test(k))
   fail(manifests.length===1)
   let base=manifests[0].slice(0,-'manifest.json'.length),files=new Map()
   for(let [k,v] of all)if(k.startsWith(base))files.set(k.slice(base.length),v)
   let label=files.has('mimetype')?new TextDecoder().decode(files.get('mimetype')).trim():null
   let app=label===null?keys[0]:keyOf(label)
   fail(app)
   if(!keys.includes(app))throw new OtherApp(app,file.name)
   return {app,manifest:new TextDecoder().decode(files.get('manifest.json')).replace(/^\uFEFF/,''),files}
  },
  OtherApp,
  isOtherApp:e=>e instanceof OtherApp,
  // Tells the user whose data the file is, with a button that opens that app in a new tab.
  showOtherApp(e){
   let info=apps[e.app],box=document.createElement('dialog')
   box.style.cssText='max-width:min(420px,calc(100vw - 32px));border:0;border-radius:12px;padding:22px 22px 16px;font:15px/1.7 system-ui,sans-serif;color:#1d2b36;box-shadow:0 12px 40px #0004'
   let p=document.createElement('p'),b=document.createElement('b'),note=document.createElement('p'),bar=document.createElement('div')
   p.style.margin='0 0 6px';b.textContent=info.name
   p.append((e.fileName?'「'+e.fileName+'」は、':'このファイルは、'),b,' 用のデータです。')
   note.style.cssText='margin:0 0 16px;font-size:13px;color:#5b6b78'
   note.textContent=info.name+' を開いて、そこから読み込んでください。'
   bar.style.cssText='display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap'
   let open=document.createElement('a'),close=document.createElement('button')
   open.href=info.url;open.target='_blank';open.rel='noopener';open.textContent=info.name+' を開く ↗'
   open.style.cssText='padding:8px 14px;border-radius:8px;background:#087e73;color:#fff;text-decoration:none;font-weight:600'
   close.type='button';close.textContent='閉じる'
   close.style.cssText='padding:8px 14px;border-radius:8px;border:1px solid #c9d3da;background:#fff;font:inherit;cursor:pointer'
   open.onclick=()=>box.close();close.onclick=()=>box.close()
   bar.append(close,open);box.append(p,note,bar)
   box.onclose=()=>box.remove()
   document.body.append(box);box.showModal()
  }
 }
})()
