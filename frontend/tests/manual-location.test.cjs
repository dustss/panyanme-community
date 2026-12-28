const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
function setup(extra={},userAgent='Browser') {
 const calls=[],effects=[],cache=new Map(),positionOptions=[];
 const globals={window:{location:{pathname:'/gyms',search:''},...extra},navigator:{userAgent,geolocation:{getCurrentPosition(success,fail,options){calls.push('GPS');positionOptions.push(options);success({coords:{latitude:30,longitude:120}});}}},localStorage:{getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)},URLSearchParams,Date,console};
 function load(file) {
  const source=fs.readFileSync(path.join(__dirname,'../src',file),'utf8'),module={exports:{}};
  const requireMock=id=>id==='react'?{useCallback:f=>f,useEffect:f=>effects.push(f),useState:init=>[typeof init==='function'?init():init,()=>{}]}:id.endsWith('resolveBaiduMapAk')?{resolveBaiduMapAk:()=>null}:id.endsWith('locationPolicy')?load('utils/locationPolicy.ts'):id.endsWith('/geo')?geo:(()=>{throw Error(id)})();
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{...globals,module,exports:module.exports,require:requireMock});return module.exports;
 }
 const geo=load('utils/geo.ts');return {geo,calls,effects,load,positionOptions};
}
test('default and forced programmatic calls never acquire location',async()=>{
 const s=setup();for(const opts of [{},{force:true},{userInitiated:false,force:true}])await assert.rejects(s.geo.requestUserPosition(opts),/点击定位按钮/);
 await assert.rejects(s.geo.requestUserPositionForApi({force:true}),/点击定位按钮/);assert.deepEqual(s.calls,[]);
});
test('explicit button request acquires once and cached reads acquire nothing',async()=>{
 const s=setup();const p=await s.geo.requestUserPositionForApi({userInitiated:true,force:true});assert.equal(p.latitude,30);s.geo.readCachedUserPositionForApi();await s.geo.ensureCachedUserPositionForApi(null);assert.deepEqual(s.calls,['GPS']);
});
test('mini-program restriction remains in force even for a manual request',async()=>{
 const s=setup({__wxjs_environment:'miniprogram'});await assert.rejects(s.geo.requestUserPosition({userInitiated:true}),/不使用定位/);assert.deepEqual(s.calls,[]);
});
test('default hook mounting and effect reruns never request GPS; refresh action does',async()=>{
 const s=setup();const hook=s.load('hooks/useUserPositionForApi.ts').useUserPositionForApi();for(const effect of s.effects){effect();effect();}await Promise.resolve();assert.deepEqual(s.calls,[]);await hook.refreshPosition(true);assert.deepEqual(s.calls,['GPS']);
});
test('daily visit mount is inert',()=>{const s=setup();assert.equal(s.load('components/DailyVisitOrchestrator.tsx').DailyVisitOrchestrator(),null);assert.deepEqual(s.calls,[]);assert.equal(s.effects.length,0);});

test('only explicit hall map paths allow mini-program location',async()=>{
 for(const pathname of ['/gyms','/nearby-gyms'])for(const partyMap of ['embedded','standalone']) {
  const s=setup({__wxjs_environment:'miniprogram',location:{pathname,search:`?view=map&partyMap=${partyMap}`}});
  assert.equal(s.load('utils/locationPolicy.ts').isClimbingMapEntry(),true);
  await s.geo.requestUserPosition({userInitiated:true,force:true});assert.deepEqual(s.calls,['GPS']);
 }
});

test('map entry accepts every supported mini-program detection signal',async()=>{
 for(const [extra,ua] of [[{__wxjs_environment:'miniprogram'},'Browser'],[{},'Android miniProgram'],[{},'Browser']]) {
  const s=setup({...extra,location:{pathname:'/gyms',search:'?view=map&partyMap=embedded&mp_shell=2'}},ua);
  await s.geo.requestUserPosition({userInitiated:true,force:true});assert.deepEqual(s.calls,['GPS']);
 }
});

test('map query parameters never enable location on games, login, other pages or old gym entries',async()=>{
 for(const [pathname,search] of [
  ['/party/','?view=map&partyMap=embedded'],['/party/uno','?partyMap=standalone'],
  ['/mp-bootstrap','?partyMap=embedded'],['/','?partyMap=embedded'],
  ['/routes','?partyMap=embedded'],['/gyms/old-gym','?partyMap=embedded'],
  ['/gyms','?view=map'],['/gyms','?partyMap=unknown'],['/gyms','?partyMap=embedded-extra']
 ]) {
  const s=setup({__wxjs_environment:'miniprogram',location:{pathname,search}});
  await assert.rejects(s.geo.requestUserPosition({userInitiated:true,force:true}),/不使用定位/);assert.deepEqual(s.calls,[]);
 }
});

test('even map entry cannot bypass the explicit request gate',async()=>{
 const s=setup({__wxjs_environment:'miniprogram',location:{pathname:'/gyms',search:'?view=map&partyMap=embedded'}});
 await assert.rejects(s.geo.requestUserPosition({force:true}),/点击定位按钮/);assert.deepEqual(s.calls,[]);
});

test('force refresh bypasses both application cache and browser cache',async()=>{
 const s=setup();await s.geo.requestUserPosition({userInitiated:true});await s.geo.requestUserPosition({userInitiated:true});
 assert.equal(s.calls.length,1);assert.equal(s.positionOptions[0].maximumAge,s.geo.USER_POSITION_MAX_AGE_MS);
 await s.geo.requestUserPosition({userInitiated:true,force:true});assert.equal(s.calls.length,2);assert.equal(s.positionOptions[1].maximumAge,0);
});
