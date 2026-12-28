const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.env.TEST_DIST||path.join(__dirname,'../dist'),live=process.env.TEST_LIVE==='1';
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});const results=[];try{
for(const item of [{path:'/gyms?view=map',width:390,button:'定位到我的位置'},{path:'/gyms?view=list',width:390,button:'获取我的位置'},{path:'/gyms?view=list',width:1280,button:'获取我的位置'},{path:'/routes',width:390},{path:'/plans',width:390},{path:'/gyms?view=map',width:390,lateBridge:true}]){
 const ctx=await browser.newContext({viewport:{width:item.width,height:844},userAgent:item.lateBridge?'Mozilla/5.0 (Linux; Android 14) MicroMessenger/8.0.60':'Mozilla/5.0 Chrome/120 Safari/537.36'});const calls=[],errors=[];
 await ctx.exposeFunction('recordLocation',x=>calls.push(x));
 await ctx.addInitScript(({lateBridge})=>{for(const method of ['getCurrentPosition','watchPosition'])Object.defineProperty(navigator.geolocation,method,{value:(ok,fail)=>{window.recordLocation({method,path:location.pathname});fail?.({code:1,PERMISSION_DENIED:1,TIMEOUT:3});return 0;}});if(lateBridge){window.WeixinJSBridge={invoke:(m,a,cb)=>cb?.({err_msg:'invokeMiniProgramAPI:ok'})};setTimeout(()=>{window.__wxjs_environment='miniprogram';document.dispatchEvent(new Event('WeixinJSBridgeReady'));},3500);}},item);
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.pathname.startsWith('/api/')){
 let json=[];if(u.pathname==='/api/auth/me')return route.fulfill({status:401,json:{detail:'fixture unauthenticated'}});
 if(u.pathname==='/api/routes/search')json={items:[],total:0,page:1,page_size:20};
 if(u.pathname.includes('nearby'))json={items:[],total:0};
 return route.fulfill({json});}
 if(live)return route.continue();
 if(u.origin!=='https://climbing.example.org')return route.fulfill({body:''});
 const file=u.pathname.startsWith('/assets/')||u.pathname.startsWith('/geo/')||u.pathname==='/party-entry-bridge.js'?path.join(root,u.pathname):path.join(root,'index.html');
 if(!fs.existsSync(file))return route.fulfill({status:404,body:''});
 return route.fulfill({path:file,contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.json')?'application/json':'text/html'});
 });
 await page.goto('https://climbing.example.org'+item.path,{waitUntil:'load'});
 if(item.button)await page.getByRole('button',{name:item.button,exact:true}).waitFor();
 else await page.waitForFunction(()=>document.getElementById('root')?.innerText.length>20);
 await page.waitForTimeout(item.lateBridge?5000:1500);assert.deepEqual(calls,[],'page mount '+JSON.stringify(item));
 if(item.button){await page.getByRole('button',{name:item.button,exact:true}).click();await page.waitForTimeout(500);assert.equal(calls.length,1,'button requests exactly once');}
 await page.reload({waitUntil:'load'});await page.waitForTimeout(item.lateBridge?5000:1000);assert.equal(calls.length,item.button?1:0,'reload never requests location');
 assert.deepEqual(errors,[],JSON.stringify(item));results.push({...item,autoCalls:0,manualCalls:item.button?1:0});console.log('PASS '+JSON.stringify(results.at(-1)));await ctx.close();
}
console.log(JSON.stringify({live,results,api:'mocked, no production writes'}));
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
