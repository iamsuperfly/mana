const StellarSdk=window.StellarSdk;
const ISSUER="GDSAAANA337M2MZ6OGBJHZAACWQHK7ZVPTJH5RZGIZ2NKLNBCGVLLRSO";
const ASSET=new StellarSdk.Asset("MANAUSD",ISSUER);
const HORIZON="https://horizon-testnet.stellar.org";
const FUND_URL="https://regcmnrlrohjnwquatgd.supabase.co/functions/v1/mana-fund";
const FACTORY="CBCOBOIH32P36NCFLUQFC2DMBDQ7L7S4K4PWRRB32VT7JPWAIKJNACYP";
const FACTORIES=[FACTORY,"CBBDSLS5GIBDR6BFUMJ2UOZ73WDVNU6NYLLKVY3GNA425KUUWEMARE72","CA2WHSXUL3PJQGWXTUX62DXKUDHJNG4W3ZUI7SEDKU6VH3RKVQH5XWGI","CA7VWBSMOYXSNJ4SOJIQWHYKNXX3OEJ7AJ6WXHJ3V5UGL66R5T7UKEPF","CCEW4IIM3IGYJULNEYLB3BA3D4H3JZV7SHG54GKKBOHPEPLDYJL6KJWD","CBEXC3L7YZXHXMXCGKJTYZQB5FMKQTX6RJ47NSU7U4ZICJRMDOX5Z3R4"];
const ARBITER="CBHSYXVNLTMHYFRKG4Z3E2D7PDL4E5VOTMYZGFTTA2RF6SIJPWFEUFCV";
const SAC="CDSR64XMIJJKYDPQ7ZDGSY4J3NDBWV77RRPZ2EQIAEYBHBLXZOJEZ2RR";
const USDC_ISSUER="GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const USDC_SAC="CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const USDC_ASSET=new StellarSdk.Asset("USDC",USDC_ISSUER);
const ASSETS={
 MANAUSD:{code:"MANAUSD",issuer:ISSUER,sac:SAC,defaultAmount:"100",note:"MANAUSD has clawback on. The issuer can claw money back, and Mana gives the deal a cure path."},
 USDC:{code:"USDC",issuer:USDC_ISSUER,sac:USDC_SAC,defaultAmount:"1",note:"Testnet USDC has clawback off. Escrow still works. Clawback demo runs on MANAUSD only."}
};
let pickedAsset="MANAUSD";
const dealAsset=d=>ASSETS[d&&d.assetCode]||ASSETS.MANAUSD;
const assetBalance=code=>code==="USDC"?(wallet&&wallet.usdcBalance||"0"):(wallet&&wallet.balance||"0");
const fmtBal=v=>Number(v||0).toLocaleString(undefined,{maximumFractionDigits:7});
const RECEPTIONIST="CCGDWBXCOPLR5TEVSQWIDBINCNHX4QUS2ISOUHBPB2LWQLXUY5IKPLAG";
const server=new StellarSdk.Horizon.Server(HORIZON);
const rpc=new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
const $=id=>document.getElementById(id);
const load=(k,f)=>{try{return JSON.parse(localStorage.getItem(k)||"null")??f}catch{return f}};
let wallet=load("mana-wallet",null), recipientWallet=load("mana-recipient",null), deals=load("mana-deals",[]);
const short=a=>a?a.slice(0,6)+"..."+a.slice(-6):"";
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const EXPLORER="https://stellar.expert/explorer/testnet";
const explorerContract=a=>EXPLORER+"/contract/"+a;
const explorerAccount=a=>EXPLORER+"/account/"+a;
const explorerTx=h=>EXPLORER+"/tx/"+h;
const addrLink=a=>a&&/^[GC][A-Z2-7]{55}$/.test(a)?`<a class="xlink mono" target="_blank" rel="noopener" href="${a.startsWith("C")?explorerContract(a):explorerAccount(a)}">${esc(short(a))}</a>`:esc(short(a));
const fullAddrLink=a=>a&&/^[GC][A-Z2-7]{55}$/.test(a)?`<a class="xlink" target="_blank" rel="noopener" href="${a.startsWith("C")?explorerContract(a):explorerAccount(a)}"><code>${esc(a)}</code></a>`:esc(a);
const hashLink=h=>h&&/^[0-9a-f]{64}$/i.test(h)?`<a class="xlink" target="_blank" rel="noopener" href="${explorerTx(h)}"><code>${esc(h)}</code></a>`:esc(h);
const save=()=>{localStorage.setItem("mana-wallet",JSON.stringify(wallet));localStorage.setItem("mana-deals",JSON.stringify(deals));if(recipientWallet)localStorage.setItem("mana-recipient",JSON.stringify(recipientWallet))};
const myAddresses=()=>[wallet&&wallet.publicKey,recipientWallet&&recipientWallet.publicKey].filter(Boolean);
const signerForAddress=a=>{if(wallet&&wallet.publicKey===a)return StellarSdk.Keypair.fromSecret(wallet.secret);if(recipientWallet&&recipientWallet.publicKey===a)return StellarSdk.Keypair.fromSecret(recipientWallet.secret);return null};
const isWaiting=d=>d.state==="Proposed"&&myAddresses().includes(d.recipient);
const stateLabel=d=>d.state==="Funded"?"Locked":d.state==="Cancelled"?(d.rejectHash||d.cancelledBy==="recipient"?"Rejected":"Cancelled"):(d.state||"Proposed");

async function copyText(text,btn){
 try{await navigator.clipboard.writeText(text)}catch{
  const ta=document.createElement("textarea");ta.value=text;document.body.appendChild(ta);ta.select();document.execCommand("copy");ta.remove();}
 if(btn){const old=btn.textContent;btn.textContent="Copied";setTimeout(()=>{btn.textContent=old},1600)}
}
document.addEventListener("click",e=>{
 const b=e.target.closest("[data-copy]"); if(b)copyText(b.dataset.copy,b);
});
function renderSettings(){
 if(!wallet)return;
 $("settings-sender").textContent=short(wallet.publicKey);$("settings-sender").href=explorerAccount(wallet.publicKey);
 const hasRecipient=!!(recipientWallet&&recipientWallet.publicKey);
 $("settings-recipient-row").hidden=!hasRecipient;
 if(hasRecipient){$("settings-recipient").textContent=short(recipientWallet.publicKey);$("settings-recipient").href=explorerAccount(recipientWallet.publicKey)}
 if(wallet.balance)$("settings-balance").textContent=fmtBal(wallet.balance);
 $("settings-balance-usdc").textContent=fmtBal(wallet.usdcBalance);
 renderUsdcAction();
 $("settings-deals-count").textContent=String(deals.length);
}
function showView(name){
 document.querySelectorAll(".view").forEach(v=>v.hidden=v.id!=="view-"+name);
 document.querySelectorAll(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.view===name));
 window.scrollTo(0,0);
 if((name==="home"||name==="deals")&&wallet)scanDeals();
}
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.go)));
// role switcher handled in deal detail below

function dealHtml(d,i){return `<article class="deal"><div><strong>${esc(d.amount)} ${esc(dealAsset(d).code)}</strong><span class="state">${esc(stateLabel(d))}</span>${isWaiting(d)?`<span class="state waiting-badge">Waiting for you</span>`:""}<p>Sender address ${addrLink(d.sender||(wallet&&wallet.publicKey))}</p><p>Recipient address ${addrLink(d.recipient)} <button class="ghost copy-chip" type="button" data-copy="${esc(d.recipient)}">Copy</button></p><p>Escrow contract address ${addrLink(d.escrow)} <button class="ghost copy-chip" type="button" data-copy="${esc(d.escrow)}">Copy</button></p><button class="ghost open-deal" data-deal="${i}">${isWaiting(d)?"Open deal, accept or reject":"Open deal"}</button></div></article>`}
function dealsSectionsHtml(){
 const waiting=deals.map((d,i)=>[d,i]).filter(([d])=>isWaiting(d));
 const mine=deals.map((d,i)=>[d,i]).filter(([d])=>!isWaiting(d));
 const empty=`<div class="empty"><h3>No deals yet</h3><p>Create your first escrow, or wait for a deal sent to your address. It will show here, no link needed.</p><button class="primary small-btn" onclick="document.querySelector('[data-view=new]').click()">New escrow</button></div>`;
 if(!deals.length)return empty;
 let html="";
 if(waiting.length)html+=`<h3 class="deals-section">Waiting for you</h3>`+waiting.map(([d,i])=>dealHtml(d,i)).join("");
 if(mine.length)html+=`<h3 class="deals-section">Your deals</h3>`+mine.map(([d,i])=>dealHtml(d,i)).join("");
 return html;
}
function renderDeals(){
 const html=dealsSectionsHtml();
 $("deals-list").innerHTML=html;$("deals-list-2").innerHTML=html;
 $("activity-list").innerHTML=deals.length?deals.map(d=>`<p>Deal ${esc(d.amount)} ${esc(dealAsset(d).code)}, ${esc(stateLabel(d))}${d.hash?`<br>Created<br>${hashLink(d.hash)}`:""}${d.acceptHash?`<br>Recipient accepted<br>${hashLink(d.acceptHash)}`:""}${d.rejectHash?`<br>Recipient rejected<br>${hashLink(d.rejectHash)}`:""}${d.depositHash?`<br>Sender deposited, money locked<br>${hashLink(d.depositHash)}`:""}${d.clawbackHash?`<br>Issuer clawed back ${esc(d.clawbackAmount)} ${esc(dealAsset(d).code)}<br>${hashLink(d.clawbackHash)}`:""}${d.releaseRefusedHash?`<br>Release refused, shortfall ${esc(d.shortfall)} ${esc(dealAsset(d).code)}, paid 0<br>${hashLink(d.releaseRefusedHash)}`:""}${d.cureHash?`<br>Sender cured shortfall ${esc(d.cureAmount)} ${esc(dealAsset(d).code)}<br>${hashLink(d.cureHash)}`:""}${d.releaseHash?`<br>Released ${esc(d.amount)} ${esc(dealAsset(d).code)} to recipient<br>${hashLink(d.releaseHash)}`:""}${d.disputeHash?`<br>Dispute opened<br>${hashLink(d.disputeHash)}`:""}${(d.votes||[]).map(v=>`<br>Referee ${esc(v.referee)} voted recipient ${esc(v.bps/100)}%<br>${hashLink(v.hash)}`).join("")}${d.settleHash?`<br>Settled, recipient ${esc(d.settleOutcome?d.settleOutcome.recipientPaid:"")} sender ${esc(d.settleOutcome?d.settleOutcome.senderPaid:"")} ${esc(dealAsset(d).code)}, referees 0<br>${hashLink(d.settleHash)}`:""}${d.timeoutHash?`<br>Referees silent, timeout rule settled<br>${hashLink(d.timeoutHash)}`:""}${d.sweepHash?`<br>Swept surplus ${esc(d.sweepAmount)} ${esc(dealAsset(d).code)} back to sender<br>${hashLink(d.sweepHash)}`:""}</p>`).join(""):`<p class="muted">No activity yet.</p>`;
 renderSettings();
 document.querySelectorAll(".open-deal").forEach(b=>b.addEventListener("click",()=>openDeal(Number(b.dataset.deal))));
}
let scanning=false;
async function scanDeals(){
 if(!wallet||scanning)return; scanning=true;
 const setStatus=t=>{["scan-status","scan-status-2"].forEach(id=>{const el=$(id);if(el)el.textContent=t})};
 setStatus("Checking Stellar testnet for deals waiting for you...");
 try{
  const mine=myAddresses();
  const lists=await Promise.all(FACTORIES.map(async f=>{
   try{
    const count=Number(await readContract(f,"get_escrow_count"));
    const pages=[];
    for(let start=0;start<count;start+=100)pages.push(await readContractArgs(f,"get_escrows_page",[start,100]));
    return pages.flat();
   }catch{
    return readContract(f,"get_escrows").catch(()=>null);
   }
  }));
  if(lists.every(l=>l===null))throw new Error("scan failed");
  const escrows=[...new Set(lists.filter(Boolean).flat())];
  for(let i=0;i<escrows.length;i+=8){
   await Promise.all(escrows.slice(i,i+8).map(async escrow=>{
    try{
     const [terms,st]=await Promise.all([readContract(escrow,"get_terms"),readContract(escrow,"get_state")]);
     if(!mine.includes(terms.sender)&&!mine.includes(terms.recipient))return;
     const asset=Object.values(ASSETS).find(a=>a.sac===terms.token)||ASSETS.MANAUSD;
     const found={escrow,sender:terms.sender,recipient:terms.recipient,arbiter:terms.arbiter,amount:unitsText(terms.amount),assetCode:asset.code,assetIssuer:asset.issuer,assetContract:terms.token,state:stateNames[Number(st)]||"Proposed",cure:fmtWindow(terms.cure_window_secs),dispute:fmtWindow(terms.dispute_window_secs),timeoutRule:timeoutNames[Number(terms.timeout_rule)]||"Split 50/50",deadline:Number(terms.deadline),discovered:true};
     const idx=deals.findIndex(d=>d.escrow===escrow);
     if(idx>=0)deals[idx]={...deals[idx],...found};
     else deals.push(found);
    }catch{}
   }));
  }
  const arbiterCache={};
  await Promise.all([...new Set(deals.map(d=>d.arbiter).filter(Boolean))].map(async a=>{try{arbiterCache[a]=await readContract(a,"get_referees")}catch{}}));
  deals.forEach(d=>{if(d.arbiter&&arbiterCache[d.arbiter])d.referees=arbiterCache[d.arbiter]});
  save(); renderDeals();
  const n=deals.filter(isWaiting).length;
  setStatus(n?`Checked just now. ${n} deal${n===1?"":"s"} waiting for you.`:"Checked just now. No deals waiting for you.");
 }catch{ setStatus("Could not check Stellar testnet just now. Saved deals still show."); }
 scanning=false;
}
const fmtWindow=secs=>{secs=Number(secs);if(secs>=86400)return Math.round(secs/86400)+" day"+(secs>=172800?"s":"");if(secs>=3600)return Math.round(secs/3600)+" hour"+(secs>=7200?"s":"");return Math.max(1,Math.round(secs/60))+" minutes"};
let usdcActionBusy=false;
const poolIncluded=()=>!!wallet&&(Number(wallet.usdcBalance||0)>=4||wallet.poolClaimed===true||!!wallet.poolHash);
function renderUsdcAction(){
 if(!wallet)return;
 const included=poolIncluded();
 const label=wallet.hasUsdcTrustline===false?"Add USDC and claim 4 test USDC":"Claim 4 test USDC";
 if(!usdcActionBusy){
  $("usdc-trustline-note").hidden=included;
  $("add-usdc-home").textContent=label;
  $("settings-usdc-trustline-row").hidden=included;
  $("add-usdc-settings").textContent=label;
  $("settings-usdc-action-text").textContent=wallet.hasUsdcTrustline===false?"Not added yet. One tap adds it and claims 4 test USDC.":"Trustline added. Claim your 4 test USDC here.";
 }
 $("pool-included").hidden=!included;
}
function renderPoolClaim(){renderUsdcAction()}
function setUsdcStatus(text){
 ["usdc-action-status","settings-status"].forEach(id=>{const el=$(id);if(el)el.textContent=text});
}
function showHome(){
 $("judge").hidden=true;$("welcome").hidden=true;$("shell").hidden=false;
 renderSettings();
 if(wallet.balance)$("balance").textContent=fmtBal(wallet.balance);
 $("balance-usdc").textContent=fmtBal(wallet.usdcBalance);
 renderPoolClaim();
 if(recipientWallet&&recipientWallet.publicKey){$("recipient").value=recipientWallet.publicKey;$("recipient-status").textContent="Recipient wallet ready, funded 1,000 MANAUSD and 4 test USDC while pool lasts, USDC trustline added."}
 $("fund-note").hidden=localStorage.getItem("mana-funded-seen")==="1";
 renderDeals();summary();refresh();scanDeals();
}
async function refresh(){
 if(!wallet)return;
 try{
  const acct=await server.loadAccount(wallet.publicKey);
  const m=acct.balances.find(b=>b.asset_code==="MANAUSD"&&b.asset_issuer===ISSUER);
  const u=acct.balances.find(b=>b.asset_code==="USDC"&&b.asset_issuer===USDC_ISSUER);
  wallet.balance=m?m.balance:"0";
  wallet.usdcBalance=u?u.balance:"0";
  wallet.hasUsdcTrustline=!!u;
  save();
  $("balance").textContent=fmtBal(wallet.balance);
  $("balance-usdc").textContent=fmtBal(wallet.usdcBalance);
  renderPoolClaim();
  renderSettings();
 }catch{}
}
function step(name,state){document.querySelectorAll("#steps li").forEach(li=>{if(li.dataset.step===name)li.className=state})}
async function claimPool(address){
 const res=await fetch(FUND_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"pool-claim",address})});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||"USDC pool claim failed.");
 return data;
}
async function ensureAccountAndTrustlines(kp,onStep){
 let acct=await server.loadAccount(kp.publicKey()).catch(()=>null);
 if(!acct){
  onStep&&onStep("friendbot");
  const fb=await fetch("https://friendbot.stellar.org/?addr="+encodeURIComponent(kp.publicKey()));
  if(!fb.ok){
   acct=await server.loadAccount(kp.publicKey()).catch(()=>null);
   if(!acct)throw new Error("Friendbot funding failed. Try again.");
  }else{
   acct=await server.loadAccount(kp.publicKey());
  }
 }
 onStep&&onStep("trustline");
 const hasMana=acct.balances.some(b=>b.asset_code==="MANAUSD"&&b.asset_issuer===ISSUER);
 const hasUsdc=acct.balances.some(b=>b.asset_code==="USDC"&&b.asset_issuer===USDC_ISSUER);
 if(!hasMana||!hasUsdc){
  const tb=new StellarSdk.TransactionBuilder(acct,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET});
  if(!hasMana)tb.addOperation(StellarSdk.Operation.changeTrust({asset:ASSET}));
  if(!hasUsdc)tb.addOperation(StellarSdk.Operation.changeTrust({asset:USDC_ASSET}));
  const tx=tb.setTimeout(60).build();
  tx.sign(kp);await server.submitTransaction(tx);
 }
}
async function fundWallet(kp,onStep,claimUsdc=false){
 await ensureAccountAndTrustlines(kp,onStep);
 onStep&&onStep("fund");
 const res=await fetch(FUND_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({address:kp.publicKey()})});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||"Test money funding failed.");
 let pool=null,poolError=null;
 if(claimUsdc){onStep&&onStep("pool");try{pool=await claimPool(kp.publicKey())}catch(e){poolError=e.message||"USDC pool claim failed."}}
 return {hash:data.hash||null,poolHash:pool&&pool.hash||null,poolAlready:!!(pool&&pool.already),poolError};
}
async function create(){
 const btn=$("create");btn.disabled=true;$("welcome").classList.add("creating");$("progress").hidden=false;
 try{
  step("wallet","active");$("status").textContent="Creating your test wallet...";
  const kp=StellarSdk.Keypair.random();
  wallet={publicKey:kp.publicKey(),secret:kp.secret(),balance:"1000",usdcBalance:"0",hasUsdcTrustline:true};save();step("wallet","done");
  const stages=["friendbot","trustline","fund","pool"];let i=0;
  const funded=await fundWallet(kp,s=>{step(s,"active");$("status").textContent={friendbot:"Funding test XLM...",trustline:"Adding MANAUSD and USDC to your wallet...",fund:"Sending 1,000 MANAUSD test money...",pool:"Sending 4 test USDC from the pool..."}[s];if(i>0)step(stages[i-1],"done");i++},true);
  wallet.fundingHash=funded.hash;wallet.poolHash=funded.poolHash;wallet.poolError=funded.poolError;wallet.poolClaimed=!!(funded.poolHash||funded.poolAlready);wallet.funded=true;
  if(funded.poolHash)wallet.usdcBalance="4";
  step("pool","done");save();$("status").textContent=funded.poolError?"Wallet ready. "+funded.poolError:"Wallet ready.";showHome();
  if(funded.poolError)setUsdcStatus(funded.poolError);
 }catch(e){$("status").textContent=e.message||"Something failed. Try again.";btn.disabled=false;$("welcome").classList.remove("creating")}
}
$("create").addEventListener("click",create);
$("refresh").addEventListener("click",refresh);
$("settings-copy-sender").addEventListener("click",e=>copyText(wallet.publicKey,e.currentTarget));
$("settings-copy-recipient").addEventListener("click",e=>{if(recipientWallet)copyText(recipientWallet.publicKey,e.currentTarget)});
$("settings-refresh").addEventListener("click",async e=>{const b=e.currentTarget;b.textContent="Refreshing...";await refresh();b.textContent="Refresh balance"});
$("settings-proof").addEventListener("click",()=>{showView("home");setTimeout(()=>$("proof-panel").scrollIntoView({behavior:"smooth",block:"start"}),60)});
let clearArmed=false,resetArmed=false;
$("clear-deals").addEventListener("click",e=>{
 const b=e.currentTarget;
 if(!clearArmed){clearArmed=true;b.textContent="Tap again to clear";b.classList.add("armed");
  $("settings-status").textContent="This clears the saved deal list from this browser only. Deals on Stellar testnet stay on chain.";
  setTimeout(()=>{clearArmed=false;b.textContent="Clear saved deals";b.classList.remove("armed")},5000);return;}
 clearArmed=false;deals=[];save();renderDeals();renderSettings();
 b.textContent="Clear saved deals";b.classList.remove("armed");
 $("settings-status").textContent="Saved deals cleared from this browser.";
});
$("reset-wallet").addEventListener("click",e=>{
 const b=e.currentTarget;
 if(!resetArmed){resetArmed=true;b.textContent="Tap again to reset";b.classList.add("armed");
  $("settings-status").textContent="Reset deletes the test wallet, recipient wallet and saved deals from this browser. Test money only, nothing real is lost.";
  setTimeout(()=>{resetArmed=false;b.textContent="Reset test wallet";b.classList.remove("armed")},5000);return;}
 resetArmed=false;
 ["mana-wallet","mana-recipient","mana-deals","mana-funded-seen"].forEach(k=>localStorage.removeItem(k));
 wallet=null;recipientWallet=null;deals=[];ownWalletExisted=false;
 $("shell").hidden=true;$("welcome").hidden=true;$("judge").hidden=false;$("welcome").classList.remove("creating");renderJudge();prepareJudge().catch(()=>{});
 $("progress").hidden=true;$("status").textContent="";$("create").disabled=false;
 document.querySelectorAll("#steps li").forEach(li=>li.className="");
 showView("home");window.scrollTo(0,0);
});
$("fund-dismiss").addEventListener("click",()=>{localStorage.setItem("mana-funded-seen","1");$("fund-note").hidden=true});

async function addUsdcAndClaim(btn){
 if(!wallet||usdcActionBusy)return;
 usdcActionBusy=true;
 const buttons=[$("add-usdc-home"),$("add-usdc-settings")];
 buttons.forEach(b=>b.disabled=true);
 let trustlineAdded=false;
 try{
  if(poolIncluded()){
   setUsdcStatus("4 test USDC already included. Refreshing balance...");
   await refresh();
   setUsdcStatus("4 test USDC included. Balance: "+fmtBal(wallet.usdcBalance)+" USDC.");
   return;
  }
  if(wallet.hasUsdcTrustline===false){
   btn.textContent="Adding USDC...";
   setUsdcStatus("Adding USDC to your wallet...");
   const kp=StellarSdk.Keypair.fromSecret(wallet.secret);
   const acct=await server.loadAccount(kp.publicKey());
   const tx=new StellarSdk.TransactionBuilder(acct,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
    .addOperation(StellarSdk.Operation.changeTrust({asset:USDC_ASSET})).setTimeout(60).build();
   tx.sign(kp); await server.submitTransaction(tx);
   wallet.hasUsdcTrustline=true; trustlineAdded=true; save();
  }
  btn.textContent="Claiming 4 test USDC...";
  setUsdcStatus((trustlineAdded?"USDC added. ":"")+"Claiming 4 test USDC from the pool...");
  const data=await claimPool(wallet.publicKey);
  wallet.poolClaimed=true;
  if(data.hash)wallet.poolHash=data.hash;
  save();
  btn.textContent="Refreshing balance...";
  setUsdcStatus("4 test USDC sent. Refreshing balance...");
  await refresh();
  setUsdcStatus(data.already?"4 test USDC already included. Balance: "+fmtBal(wallet.usdcBalance)+" USDC.":"Done. 4 test USDC claimed. Balance: "+fmtBal(wallet.usdcBalance)+" USDC."+(data.hash?" Hash "+data.hash:""));
 }catch(e){
  if(/already/i.test(e.message||"")){
   wallet.poolClaimed=true; save(); await refresh();
   setUsdcStatus("4 test USDC already included. Balance: "+fmtBal(wallet.usdcBalance)+" USDC.");
  }else{
   const detail=e.message||"Something failed. Try again.";
   setUsdcStatus(trustlineAdded?"USDC added, but the pool claim failed: "+detail+" Tap Claim 4 test USDC here to try again.":detail);
   await refresh();
  }
 }finally{
  usdcActionBusy=false;
  buttons.forEach(b=>b.disabled=false);
  renderUsdcAction();
 }
}
$("add-usdc-home").addEventListener("click",e=>addUsdcAndClaim(e.currentTarget));
$("add-usdc-settings").addEventListener("click",e=>addUsdcAndClaim(e.currentTarget));

$("create-recipient").addEventListener("click",async()=>{
 const btn=$("create-recipient");btn.disabled=true;
 try{
  $("recipient-status").textContent="Creating recipient wallet, adding MANAUSD and USDC trustlines, funding 1,000 MANAUSD and 4 test USDC...";
  const kp=StellarSdk.Keypair.random();
  recipientWallet={publicKey:kp.publicKey(),secret:kp.secret(),balance:"1000",usdcBalance:"0",hasUsdcTrustline:true};save();
  const funded=await fundWallet(kp,null,true);recipientWallet.fundingHash=funded.hash;recipientWallet.poolHash=funded.poolHash;recipientWallet.poolError=funded.poolError;recipientWallet.poolClaimed=!!(funded.poolHash||funded.poolAlready);if(funded.poolHash)recipientWallet.usdcBalance="4";save();
  $("recipient").value=kp.publicKey();
  $("recipient-status").textContent="Recipient wallet ready, funded 1,000 MANAUSD and 4 test USDC while pool lasts, USDC trustline added. Address filled in.";
  renderSettings();summary();
 }catch(e){$("recipient-status").textContent=e.message||"Recipient wallet failed. Try again."}
 btn.disabled=false;
});

/* Custom dark pickers: bottom sheet mobile, dropdown desktop, no native menu */
function pickerLabel(id){const el=document.querySelector(`[data-picker="${id}"] .picker-value`);return el?el.textContent:""}
function closePickers(except){document.querySelectorAll(".picker.open").forEach(p=>{if(p===except)return;p.classList.remove("open");p.querySelector(".picker-btn").setAttribute("aria-expanded","false");p.querySelector(".picker-menu").hidden=true});if(!except)$("picker-backdrop").hidden=true}
document.querySelectorAll(".picker").forEach(picker=>{
 const btn=picker.querySelector(".picker-btn"),menu=picker.querySelector(".picker-menu"),input=picker.querySelector("input[type=hidden]"),value=picker.querySelector(".picker-value"),options=[...picker.querySelectorAll(".picker-option")];
 function open(){closePickers(picker);picker.classList.add("open");btn.setAttribute("aria-expanded","true");menu.hidden=false;$("picker-backdrop").hidden=false;const sel=picker.querySelector(".picker-option.selected");if(sel)sel.focus({preventScroll:true})}
 function close(focusBtn){picker.classList.remove("open");btn.setAttribute("aria-expanded","false");menu.hidden=true;$("picker-backdrop").hidden=true;if(focusBtn)btn.focus()}
 btn.addEventListener("click",()=>picker.classList.contains("open")?close(false):open());
 options.forEach((opt,i)=>{
  opt.addEventListener("click",()=>{options.forEach(o=>{const on=o===opt;o.classList.toggle("selected",on);o.setAttribute("aria-selected",on?"true":"false")});input.value=opt.dataset.value;value.textContent=opt.querySelector("span").textContent;input.dispatchEvent(new Event("input",{bubbles:true}));input.dispatchEvent(new Event("change",{bubbles:true}));close(true)});
  opt.addEventListener("keydown",e=>{
   if(e.key==="Escape"){e.preventDefault();close(true)}
   else if(e.key==="ArrowDown"){e.preventDefault();(options[i+1]||options[0]).focus()}
   else if(e.key==="ArrowUp"){e.preventDefault();(options[i-1]||options[options.length-1]).focus()}
   else if(e.key==="Home"){e.preventDefault();options[0].focus()}
   else if(e.key==="End"){e.preventDefault();options[options.length-1].focus()}
  });
 });
 btn.addEventListener("keydown",e=>{if(e.key==="Escape"&&picker.classList.contains("open")){e.preventDefault();close(true)}if((e.key==="ArrowDown"||e.key==="ArrowUp")&&!picker.classList.contains("open")){e.preventDefault();open()}});
});
document.addEventListener("click",e=>{if(!e.target.closest(".picker"))closePickers()});
$("picker-backdrop").addEventListener("click",()=>closePickers());
document.addEventListener("keydown",e=>{if(e.key==="Escape")closePickers()});
const timeoutNames=["Refund sender","Release recipient","Split 50/50"];
function summary(){
 const r=$("recipient").value.trim(),amt=$("amount").value||"0",asset=ASSETS[pickedAsset];
 const bal=Number(assetBalance(asset.code)),amtNum=Number(amt);
 const balLine=isNaN(amtNum)?"":(amtNum>bal?`Your ${esc(asset.code)} balance is ${fmtBal(bal)}. Deposit will be blocked until you hold at least ${amt} ${esc(asset.code)}.`:`Your ${esc(asset.code)} balance is ${fmtBal(bal)}. Enough to deposit.`);
 $("summary").innerHTML=`<p><span>Sender address</span><strong>${wallet?addrLink(wallet.publicKey):""}</strong></p>
 <p><span>Recipient address</span><strong>${r&&/^[GC][A-Z2-7]{55}$/.test(r)?addrLink(r):(r?short(r):"Not set")}</strong></p>
 <p><span>Asset</span><strong>${esc(asset.code)}</strong></p>
 <p><span>Amount</span><strong>${esc(amt)} ${esc(asset.code)}</strong></p>
 <p><span>Cure window</span><strong>${pickerLabel("cure")}</strong></p>
 <p><span>Dispute window</span><strong>${pickerLabel("dispute")}</strong></p>
 <p><span>Referees silent</span><strong>${timeoutNames[Number($("timeout-rule").value)]}</strong></p>
 <p><span>Your balance</span><strong>${esc(balLine)}</strong></p>`;
}
["recipient","amount","cure","dispute","timeout-rule"].forEach(id=>$(id).addEventListener("input",summary));

document.querySelectorAll(".asset-option").forEach(b=>b.addEventListener("click",()=>{
 pickedAsset=b.dataset.asset;
 document.querySelectorAll(".asset-option").forEach(x=>{const on=x.dataset.asset===pickedAsset;x.classList.toggle("active",on);x.setAttribute("aria-checked",on?"true":"false")});
 $("amount-label").textContent="Amount in "+pickedAsset;
 $("amount").value=ASSETS[pickedAsset].defaultAmount;
 $("asset-note").textContent=ASSETS[pickedAsset].note;
 summary();
}));
function parseUnits(v){const [w,f=""]=String(v).trim().split(".");if(!/^\d+$/.test(w)||!/^\d*$/.test(f)||f.length>7)throw new Error("Amount is not valid.");return BigInt(w)*10000000n+BigInt(f.padEnd(7,"0")||"0")}
async function invoke(contractId,method,args,kp,onStage){
 if(!kp)throw new Error("Wallet for this role is not in this browser.");
 const account=await rpc.getAccount(kp.publicKey());
 const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
  .addOperation(new StellarSdk.Contract(contractId).call(method,...args)).setTimeout(120).build();
 const sim=await rpc.simulateTransaction(tx);
 if(StellarSdk.rpc.Api.isSimulationError(sim))throw new Error(sim.error);
 const assembled=StellarSdk.rpc.assembleTransaction(tx,sim).build();
 const op=assembled.operations[0];
 if(op.auth&&op.auth.length){
  const validUntil=(await rpc.getLatestLedger()).sequence+100;
  for(let i=0;i<op.auth.length;i++){
   const entry=op.auth[i],cred=typeof entry.credentials==="function"?entry.credentials():entry.credentials;
   const name=cred&&cred.switch?cred.switch().name:cred&&cred.type;
   if(name==="sorobanCredentialsSourceAccount")continue;
   op.auth[i]=await StellarSdk.authorizeEntry(entry,kp,validUntil,StellarSdk.Networks.TESTNET);
  }
 }
 onStage&&onStage("sign");
 assembled.sign(kp); onStage&&onStage("send");
 const sent=await rpc.sendTransaction(assembled);
 if(sent.status==="ERROR")throw new Error("Send failed. Try again.");
 onStage&&onStage("confirm");
 let got=await rpc.getTransaction(sent.hash);
 const pollDeadline=Date.now()+120000;
 while(got.status==="NOT_FOUND"){
  if(Date.now()>=pollDeadline)throw new Error("Transaction was not confirmed within 120 seconds. Hash "+sent.hash);
  await new Promise(r=>setTimeout(r,2000));got=await rpc.getTransaction(sent.hash);
 }
 if(got.status!=="SUCCESS")throw new Error("Transaction failed: "+got.status);
 return {hash:sent.hash,value:got.returnValue?StellarSdk.scValToNative(got.returnValue):null};
}
$("new-form").addEventListener("submit",async e=>{
 e.preventDefault();
 const btn=$("create-escrow");btn.disabled=true;
 try{
  const recipient=$("recipient").value.trim();
  if(!StellarSdk.StrKey.isValidEd25519PublicKey(recipient))throw new Error("Recipient address is not a valid Stellar address.");
  if(recipient===wallet.publicKey)throw new Error("Recipient address must be different from sender address.");
  const amount=$("amount").value,units=parseUnits(amount);
  if(units<=0n)throw new Error("Amount must be above zero.");
  const asset=ASSETS[pickedAsset];
  $("new-status").textContent="Creating "+asset.code+" escrow on Stellar testnet...";
  const addr=a=>StellarSdk.nativeToScVal(a,{type:"address"});
  const salt=crypto.getRandomValues(new Uint8Array(32));
  const out=await invoke(FACTORY,"create_escrow",[
   addr(wallet.publicKey),addr(recipient),addr(ARBITER),addr(asset.sac),
   StellarSdk.nativeToScVal(units,{type:"i128"}),
   StellarSdk.nativeToScVal(BigInt($("cure").value),{type:"u64"}),
   StellarSdk.nativeToScVal(BigInt(Math.floor(Date.now()/1000)+7*86400),{type:"u64"}),
   StellarSdk.nativeToScVal(0,{type:"u32"}),
   StellarSdk.nativeToScVal(BigInt($("dispute").value),{type:"u64"}),
   StellarSdk.nativeToScVal(Number($("timeout-rule").value),{type:"u32"}),
   StellarSdk.xdr.ScVal.scvBytes(salt)
  ],StellarSdk.Keypair.fromSecret(wallet.secret));
  const deal={escrow:String(out.value),hash:out.hash,recipient,sender:wallet.publicKey,arbiter:ARBITER,referees:REFEREES,amount,assetCode:asset.code,assetIssuer:asset.issuer,assetContract:asset.sac,state:"Proposed",cure:pickerLabel("cure"),dispute:pickerLabel("dispute"),timeoutRule:timeoutNames[Number($("timeout-rule").value)],createdAt:Date.now(),deadline:Math.floor(Date.now()/1000)+7*86400};
  deals.unshift(deal);currentDeal=0;currentEscrow=deal.escrow;save();renderDeals();
  $("success-escrow").textContent=deal.escrow;$("success-escrow-link").href=explorerContract(deal.escrow);$("success-hash").textContent=deal.hash;$("success-hash-link").href=explorerTx(deal.hash);
  $("success-deal").textContent=deal.amount+" "+deal.assetCode+" to recipient "+short(deal.recipient);
  $("new-status").textContent="";showView("success");
 }catch(err){$("new-status").textContent=err.message||"Create escrow failed. Try again."}
 btn.disabled=false;
});
/* Funded judge proof is the first screen. Full app opens the saved own wallet. */

$("amount").addEventListener("wheel",e=>{if(document.activeElement===e.target)e.target.blur()},{passive:true});

// Step 3 deal detail
let currentDeal=0, currentEscrow=null, currentRole="sender";
let votePick={escrow:null,referee:1,pct:60};
const REFEREES=["GC334CANC7QQ2KMHR3ROSHRTRR6JPZNTK6QTCGWDLHPN46LXSR5FKLZW","GA2ORXRD7ETDRSXZEPWOCUB6GQP36HWVTSEGED637XYC4XEWFHZ23A55","GBSYNHJQZBRJW3WESHUA3TKNMFACMW4TKC3XB6QP7HFHTFJL3QRIN7NC"];
const stateNames=["Proposed","Accepted","Funded","Cure","Disputed","Released","Refunded","Settled","Cancelled"];
const fmtUnits=u=>{try{return (Number(BigInt(u))/1e7).toLocaleString(undefined,{maximumFractionDigits:7})}catch{return "0"}};
const unitsText=u=>{const v=BigInt(u);const w=v/10000000n,f=String(v%10000000n).padStart(7,"0").replace(/0+$/,"");return f?w+"."+f:String(w)};
const fmtCountdown=secs=>{secs=Math.max(0,Math.floor(secs));const d=Math.floor(secs/86400),h=Math.floor(secs%86400/3600),m=Math.floor(secs%3600/60),x=secs%60;return d?d+"d "+h+"h "+m+"m":h?h+"h "+m+"m "+x+"s":m+"m "+x+"s"};
const fmtDate=ts=>ts?new Date(Number(ts)*1000).toLocaleString():"7 days after creation";
async function readContract(contractId,method){
 const account=await rpc.getAccount(wallet.publicKey);
 const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
  .addOperation(new StellarSdk.Contract(contractId).call(method)).setTimeout(60).build();
 const sim=await rpc.simulateTransaction(tx);
 if(StellarSdk.rpc.Api.isSimulationError(sim))throw new Error(sim.error);
 return StellarSdk.scValToNative(sim.result.retval);
}
async function readContractArgs(contractId,method,args){
 const account=await rpc.getAccount(wallet.publicKey);
 const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
  .addOperation(new StellarSdk.Contract(contractId).call(method,...args.map(a=>StellarSdk.nativeToScVal(a,{type:"u32"})))).setTimeout(60).build();
 const sim=await rpc.simulateTransaction(tx);
 if(StellarSdk.rpc.Api.isSimulationError(sim))throw new Error(sim.error);
 return StellarSdk.scValToNative(sim.result.retval);
}
let deadlineTimer=null;
function startDeadlineTimer(){
 if(deadlineTimer)return;
 deadlineTimer=setInterval(()=>{
  document.querySelectorAll("[data-deadline]").forEach(el=>{
   const left=Number(el.dataset.deadline)-Math.floor(Date.now()/1000);
   el.textContent=fmtCountdown(left);
   if(left<=0&&!el.dataset.expiredRefresh&&!$("view-deal").hidden){
    el.dataset.expiredRefresh="1";
    refreshDealOnchain();
   }
  });
 },1000);
}
startDeadlineTimer();
function openDeal(i){currentDeal=i;currentEscrow=deals[i]&&deals[i].escrow;const d=deals[i];currentRole=d&&myAddresses().includes(d.recipient)&&!(wallet&&wallet.publicKey===d.sender)?"recipient":"sender";renderDeal();showView("deal");refreshDealOnchain();}
function hashRow(label,hash){return hash?`<p class="addr-label">${esc(label)}</p><p>${hashLink(hash)} <button class="ghost copy-chip" type="button" data-copy="${esc(hash)}">Copy hash</button></p>`:""}
// Step 5 dispute, referee votes, timeout, sweep
async function openDispute(){
 const d=deals[currentDeal]; const btn=$("dispute-btn"); if(btn)btn.disabled=true;
 try{
  const caller=currentRole==="recipient"?d.recipient:(d.sender||wallet.publicKey);
  const kp=currentRole==="recipient"?signerForAddress(d.recipient):signerForAddress(d.sender||wallet.publicKey);
  if(!kp)throw new Error("Wallet for this role is not in this browser.");
  dealStage("sign","Opening dispute...");
  const out=await invoke(d.escrow,"dispute",[StellarSdk.nativeToScVal(caller,{type:"address"})],kp,s=>dealStage(s,{sign:"Signing dispute...",send:"Sending dispute to Stellar testnet...",confirm:"Confirming dispute..."}[s]));
  const disputeCode=Number(out.value||0);
  if(disputeCode===1){
   d.state="Cure"; save();
   dealStage("done","Clawback shortfall found. Cure window open before any dispute.");
  }else if(disputeCode===2){
   save();
   dealStage("done","Cure window had expired. Agreed refund rule closed the deal.");
  }else{
   d.disputeHash=out.hash; d.state="Disputed"; save();
   dealStage("done","Dispute open. Referee panel decides the split. Switch to Referee role to vote.");
  }
  renderDeals(); renderDeal(); refreshDealOnchain(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Open dispute failed. Try again."); if(btn)btn.disabled=false;}
}
async function voteDeal(referee,bps){
 const d=deals[currentDeal]; const asset=dealAsset(d); const btn=$("vote-btn"); if(btn)btn.disabled=true;
 try{
  dealStage("sign","Referee "+referee+" voting recipient "+(bps/100)+"%...");
  const res=await fetch(FUND_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"vote",escrow:d.escrow,referee,recipientBps:bps})});
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error(data.error||"Vote failed. Try again.");
  d.votes=(d.votes||[]).filter(v=>v.referee!==referee);
  d.votes.push({referee,bps,hash:data.hash}); d.votes.sort((a,b)=>(Number(a.referee)||99)-(Number(b.referee)||99));
  if(data.decided){
   const total=parseUnits(d.amount), toR=total*BigInt(bps)/10000n;
   d.settleHash=data.hash; d.settleOutcome={recipientPaid:unitsText(toR),senderPaid:unitsText(total-toR),via:"panel",bps};
   d.state=bps===10000?"Released":bps===0?"Refunded":"Settled"; d.escrowBalance="0"; d.surplus="0";
   dealStage("done","Two matching votes. Settled: recipient "+unitsText(toR)+" "+asset.code+", sender back "+unitsText(total-toR)+" "+asset.code+", referees 0.");
  }else{
   dealStage("done","Referee "+referee+" voted recipient "+(bps/100)+"%. One more matching vote settles the deal.");
  }
  save(); await refresh(); renderDeals(); renderDeal(); refreshDealOnchain(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Vote failed. Try again."); if(btn)btn.disabled=false;}
}
async function expireDispute(){
 const d=deals[currentDeal]; const asset=dealAsset(d); const btn=$("expire-btn"); if(btn)btn.disabled=true;
 try{
  dealStage("sign","Settling by timeout rule, "+(d.timeoutRule||"Split 50/50")+"...");
  const out=await invoke(d.escrow,"expire_dispute",[],StellarSdk.Keypair.fromSecret(wallet.secret),s=>dealStage(s,{sign:"Signing timeout settlement...",send:"Sending to Stellar testnet...",confirm:"Confirming settlement..."}[s]));
  const total=parseUnits(d.amount), toR=BigInt(out.value||0);
  d.timeoutHash=out.hash; d.settleHash=out.hash;
  d.settleOutcome={recipientPaid:unitsText(toR),senderPaid:unitsText(total-toR),via:"timeout"};
  d.state=toR===total?"Released":toR===0n?"Refunded":"Settled"; d.escrowBalance="0"; d.surplus="0"; save();
  dealStage("done","Referees stayed silent. Timeout rule settled: recipient "+unitsText(toR)+" "+asset.code+", sender back "+unitsText(total-toR)+" "+asset.code+", referees 0.");
  await refresh(); renderDeals(); renderDeal(); refreshDealOnchain(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Timeout settlement failed. Try again."); if(btn)btn.disabled=false;}
}
async function sendExtra(){
 const d=deals[currentDeal]; const asset=dealAsset(d); const btn=$("extra-btn"); if(btn)btn.disabled=true;
 try{
  await refresh();
  if(Number(assetBalance(asset.code))<25)throw new Error("Balance too low to send extra 25 "+asset.code+".");
  dealStage("sign","Sending extra 25 "+asset.code+" to escrow by mistake, demo...");
  const addr=a=>StellarSdk.nativeToScVal(a,{type:"address"});
  const senderKp=signerForAddress(d.sender||wallet.publicKey); if(!senderKp)throw new Error("Sender wallet is not in this browser.");
  const out=await invoke(asset.sac,"transfer",[addr(d.sender||wallet.publicKey),addr(d.escrow),StellarSdk.nativeToScVal(parseUnits("25"),{type:"i128"})],senderKp,s=>dealStage(s,{sign:"Signing extra send...",send:"Sending to Stellar testnet...",confirm:"Confirming extra send..."}[s]));
  d.extraHash=out.hash; d.surplus=unitsText(parseUnits(d.surplus||"0")+parseUnits("25"));
  d.escrowBalance=unitsText(parseUnits(d.escrowBalance||d.amount)+parseUnits("25")); save();
  dealStage("done","Extra 25 "+asset.code+" sits in escrow as surplus. Sweep returns it to sender. Locked "+d.amount+" "+asset.code+" untouched.");
  await refresh(); renderDeals(); renderDeal(); refreshDealOnchain(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Extra send failed. Try again."); if(btn)btn.disabled=false;}
}
async function claimPending(){
 const d=deals[currentDeal]; const asset=dealAsset(d); const btn=$("claim-pending-btn"); if(btn)btn.disabled=true;
 try{
  dealStage("sign","Claiming pending split share...");
  const out=await invoke(d.escrow,"claim_pending",[],StellarSdk.Keypair.fromSecret(wallet.secret),s=>dealStage(s,{sign:"Signing pending claim...",send:"Sending pending claim to Stellar testnet...",confirm:"Confirming pending claim..."}[s]));
  d.claimPendingHash=out.hash; save();
  dealStage("done",Number(unitsText(out.value||0))>0?"Pending share paid "+unitsText(out.value||0)+" "+asset.code+".":"Pending share still frozen by issuer. Paid 0, share stays reserved.");
  await refresh(); renderDeals(); renderDeal(); refreshDealOnchain(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Pending claim failed. Try again."); if(btn)btn.disabled=false;}
}
async function sweepDeal(other){
 const d=deals[currentDeal]; const asset=dealAsset(d);
 const otherAsset=asset.code==="MANAUSD"?ASSETS.USDC:ASSETS.MANAUSD;
 const btn=$(other?"sweep-other-btn":"sweep-btn"); if(btn)btn.disabled=true;
 try{
  dealStage("sign",other?"Sweeping wrong asset "+otherAsset.code+" back to sender...":"Sweeping surplus back to sender...");
  const args=other?[StellarSdk.nativeToScVal(otherAsset.sac,{type:"address"})]:[];
  const out=await invoke(d.escrow,other?"sweep_other":"sweep",args,StellarSdk.Keypair.fromSecret(wallet.secret),s=>dealStage(s,{sign:"Signing sweep...",send:"Sending sweep to Stellar testnet...",confirm:"Confirming sweep..."}[s]));
  const swept=unitsText(out.value||0);
  if(other){d.sweepOtherHash=out.hash;}else{d.sweepHash=out.hash;d.sweepAmount=swept;d.surplus="0";}
  save();
  dealStage("done",Number(swept)>0?"Swept "+swept+" "+(other?otherAsset.code:asset.code)+" back to sender. Nothing stuck.":"No "+(other?otherAsset.code+" held in this escrow":"surplus to sweep")+". Nothing stuck.");
  await refresh(); renderDeals(); renderDeal(); refreshDealOnchain(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Sweep failed. Try again."); if(btn)btn.disabled=false;}
}
function renderDeal(){
 const d=deals[currentDeal]; if(!d)return;
document.querySelectorAll("#view-deal .role").forEach(b=>b.classList.toggle("active",b.dataset.role===currentRole));
 $("role-note").textContent={sender:"Viewing as Sender. You proposed this deal. Deposit after recipient accepts.",recipient:"Viewing as Recipient. Accept or reject this deal. Sender can deposit only after you accept.",referee:"Viewing as Referee. Vote the split if a dispute is open. Two matching votes settle the deal. Referees get 0."}[currentRole];
 const asset=dealAsset(d);
 $("deal-amount").textContent=d.amount; $("deal-asset").textContent=asset.code;
 const shown=stateLabel(d);
 $("deal-state").textContent=shown;
 const order=["Proposed","Accepted","Funded","Released"]; const idx=(d.state==="Cure"||d.state==="Disputed")?2:["Released","Refunded","Settled"].includes(d.state)?3:Math.max(0,order.indexOf(d.state||"Proposed"));
 document.querySelectorAll("#deal-steps li").forEach((li,j)=>{li.className=j<idx?"done":(j===idx?"active":"")});
 $("deal-escrow-balance").textContent=(d.escrowBalance|| (d.state==="Funded"?d.amount:"0"))+" "+asset.code;
 $("deal-sender-balance").textContent=fmtBal(assetBalance(asset.code))+" "+asset.code;
 const terms=[
  ["Sender address",d.sender||wallet.publicKey],["Recipient address",d.recipient],
  ["Escrow contract address",d.escrow],["Asset",asset.code],["Asset contract address",asset.sac],["Asset issuer address",asset.issuer],["Amount",d.amount+" "+asset.code],
  ["Cure window",d.cure||"1 day"],["Dispute window",d.dispute||"1 day"],
  ["If referees stay silent",d.timeoutRule||"Split 50/50"],
  ["Referee 1 address",(d.referees||REFEREES)[0]],["Referee 2 address",(d.referees||REFEREES)[1]],["Referee 3 address",(d.referees||REFEREES)[2]],
  ["Arbiter contract address",d.arbiter||ARBITER]];
 $("deal-terms").innerHTML=terms.map(([k,v])=>`<p><span>${esc(k)}</span><strong>${/^[GC][A-Z2-7]{55}$/.test(v)?`<a class="xlink" target="_blank" rel="noopener" href="${v.startsWith("C")?explorerContract(v):explorerAccount(v)}"><code>${esc(v)}</code></a> <button class="ghost copy-chip" type="button" data-copy="${esc(v)}">Copy</button>`:`<code>${esc(v)}</code>`}</strong></p>`).join("")+`<p class="muted">Arbiter contract counts referee votes. It holds no money.</p>`;
 let action="";
 const hasRecipientKey=!!signerForAddress(d.recipient); const hasSenderKey=!!signerForAddress(d.sender||wallet.publicKey); const senderNote=hasSenderKey?"":`<p class="muted">Sender wallet is not in this browser, so sender actions cannot sign here.</p>`;
 const clawUnits=parseUnits(d.amount)*30n/100n, clawAmt=unitsText(clawUnits);
 const shortfall=d.shortfall||"0";
 const cureLeft=d.cureDeadline?Number(d.cureDeadline)-Math.floor(Date.now()/1000):null;
 if(currentRole==="recipient"&&d.state==="Proposed"){
  action=hasRecipientKey?`<div class="action-stack"><button id="accept-btn" class="primary form-btn">Accept deal</button><button id="reject-btn" class="ghost form-btn danger-btn">Reject deal</button><p class="muted">Accept signs silently with your wallet in this browser. No money moves yet. Reject cancels the deal and sender can never deposit.</p></div>`
   :`<button class="primary form-btn" disabled>Accept deal</button><p class="muted">Recipient wallet is not in this browser, so this page cannot sign for recipient.</p>`;
 }else if(currentRole==="sender"&&d.state==="Proposed"){
  action=`<button class="primary form-btn" disabled>Deposit ${esc(d.amount)} ${esc(asset.code)}</button><p class="muted">Waiting for recipient to accept or reject. Deposit is locked until recipient accepts.</p>${senderNote}`;
 }else if(currentRole==="sender"&&d.state==="Accepted"){
  const cctp=asset.code==="USDC"?`<div class="clawback-panel"><h3>Fund cross chain with CCTP</h3><p class="muted">Sender burns USDC on Base Sepolia through Circle CCTP. Circle attests the burn, USDC mints on Stellar testnet, and the Mana receptionist contract forwards the mint into this escrow and records funding in the same transaction. Full arrival funds the deal. Short arrival opens the cure window.</p><p>Receptionist contract address <a class="xlink mono" target="_blank" rel="noopener" href="${explorerContract(RECEPTIONIST)}">${short(RECEPTIONIST)}</a> <button class="ghost copy-chip" type="button" data-copy="${esc(RECEPTIONIST)}">Copy</button></p><p class="muted">Proven end to end: Base Sepolia burn <a class="xlink" target="_blank" rel="noopener" href="https://sepolia.basescan.org/tx/0x6bce16fa785762bf5a786ce39670af90547d15beb03dd04952f27e5b7cd3cbbf"><code>0x6bce16fa785762bf5a786ce39670af90547d15beb03dd04952f27e5b7cd3cbbf</code></a>, Stellar receive ${hashLink("dfa09e4ba24ea18c70d78052bfe0b9511fbe5a30ee9791662e8d9d67dad934be")}, release ${hashLink("58decf334e0af765e561aaa8c367dad647d43c33297ed3d5ab7ed9163496d51c")}.</p><p class="muted">Developer route, no fake button here: SDK <code>mana.cctpHook({escrow})</code> builds the burn hook naming the receptionist and this escrow, <code>mana.receiveCctp({message, attestation})</code> finishes delivery. Repo script <code>scripts/cctp.mjs</code> runs the proven flow. Or deposit USDC already on Stellar below.</p></div>`:"";
  action=`<div class="action-stack"><button id="deposit-btn" class="primary form-btn" ${hasSenderKey?"":"disabled"}>Deposit ${esc(d.amount)} ${esc(asset.code)}</button><p class="muted">Recipient accepted. Deposit locks the money in the escrow contract.</p>${senderNote}${cctp}</div>`;
 }else if(d.state==="Funded"&&currentRole==="sender"){
  const clawed=d.clawbackHash?`<div class="banner warn">Issuer clawed back ${esc(d.clawbackAmount)} ${esc(asset.code)}. Escrow now holds ${esc(d.escrowBalance)} ${esc(asset.code)}, deal needs ${esc(d.amount)} ${esc(asset.code)}. Try release and Mana will refuse with the exact shortfall.</div>`:"";
  const demo=asset.code==="MANAUSD"&&!d.clawbackHash?`<div class="clawback-panel"><h3>Clawback demo</h3><p class="muted">Simulate the issuer taking back 30% of the locked money. For this deal that is ${esc(clawAmt)} MANAUSD. Test money only, issuer signs on Stellar testnet.</p><button id="clawback-btn" class="ghost" ${hasSenderKey?"":"disabled"}>Simulate issuer clawback ${esc(clawAmt)} MANAUSD</button></div>`
   :asset.code==="USDC"?`<p class="muted">No clawback demo for USDC. Testnet USDC has clawback off, so it cannot be clawed back.</p>`:"";
  action=`<div class="action-stack">${clawed}${senderNote}<button id="release-btn" class="primary form-btn" ${hasSenderKey?"":"disabled"}>Release ${esc(d.amount)} ${esc(asset.code)} to recipient</button><button id="dispute-btn" class="ghost form-btn danger-btn" ${hasSenderKey?"":"disabled"}>Open dispute</button><p class="muted">Dispute sends the deal to the referee panel. Two matching votes split the money. Referees get 0.</p><p class="muted">Release checks the real escrow balance first. If the issuer clawed money back, release pays 0 and opens the cure window.</p>${demo}</div>`;
 }else if(d.state==="Funded"&&currentRole==="recipient"){
  const passed=d.deadline&&Math.floor(Date.now()/1000)>=Number(d.deadline);
  action=passed&&hasRecipientKey?`<div class="action-stack"><div class="banner warn">Deadline passed and sender has not released. Recipient can claim now.</div><button id="claim-btn" class="primary form-btn">Claim ${esc(d.amount)} ${esc(asset.code)}</button></div>`
   :`<div class="action-stack"><p class="locked-note">Money locked. Waiting for sender to release.</p><p class="muted">If sender stays silent, recipient can claim after the deadline: ${esc(fmtDate(d.deadline))}.</p>${hasRecipientKey?`<button id="dispute-btn" class="ghost form-btn danger-btn">Open dispute</button><p class="muted">Dispute sends the deal to the referee panel.</p>`:""}</div>`;
 }else if(d.state==="Cure"&&currentRole==="sender"){
  action=`<div class="action-stack"><div class="banner bad">Release refused. Issuer clawback shortfall is ${esc(shortfall)} ${esc(asset.code)}. Paid 0. Cure window is open.</div>${cureLeft!==null?`<p>Cure time left <span class="countdown">${esc(fmtCountdown(cureLeft))}</span></p>`:""}<button id="cure-btn" class="primary form-btn" ${hasSenderKey?"":"disabled"}>Cure top up ${esc(shortfall)} ${esc(asset.code)}</button>${senderNote}<p class="muted">Top up the exact shortfall. Deal returns to Locked, then release pays the full ${esc(d.amount)} ${esc(asset.code)}.</p></div>`;
 }else if(d.state==="Cure"&&currentRole==="recipient"){
  action=`<div class="action-stack"><div class="banner bad">Release refused. Shortfall is ${esc(shortfall)} ${esc(asset.code)}. Paid 0.</div><p class="muted">Waiting for sender to cure${cureLeft!==null?" within "+fmtCountdown(cureLeft):""}. Nothing was underpaid.</p></div>`;
 }else if(d.state==="Disputed"){
  const left=d.disputeDeadline?Number(d.disputeDeadline)-Math.floor(Date.now()/1000):null;
  const votes=(d.votes||[]).map(v=>`<div class="vote-line"><span>Referee ${esc(v.referee)} voted</span><strong>Recipient ${esc(v.bps/100)}%, sender ${esc(100-v.bps/100)}%</strong></div>`).join("");
  const banner=`<div class="banner warn">Dispute open. Referee panel decides the split. Two matching votes settle it. Referees get 0.</div>${left!==null&&left>0?`<p>Referees have <span class="countdown" data-deadline="${esc(d.disputeDeadline)}">${esc(fmtCountdown(left))}</span> left to vote.</p>`:`<p>Dispute window closed.</p>`}<p class="muted">If referees stay silent: ${esc(d.timeoutRule||"Split 50/50")}.</p>${votes||`<p class="muted">No votes yet.</p>`}`;
  if(currentRole==="referee"&&left!==null&&left>0){
   if(votePick.escrow!==d.escrow)votePick={escrow:d.escrow,referee:1,pct:60};
   action=`<div class="action-stack">${banner}<h3>Vote the split</h3><p>Recipient gets <strong id="split-recipient">${votePick.pct}%</strong>, sender gets back <strong id="split-sender">${100-votePick.pct}%</strong></p><p class="muted" id="split-amounts"></p><input id="split-slider" class="split-slider" type="range" min="0" max="100" step="5" value="${votePick.pct}" aria-label="Recipient percent"><div class="referee-row">${[1,2,3].map(n=>`<button type="button" class="referee-pick${n===votePick.referee?" active":""}" data-referee="${n}">Referee ${n}</button>`).join("")}</div><button id="vote-btn" class="primary form-btn">Vote as referee ${votePick.referee}, recipient ${votePick.pct}%</button><p class="muted">Demo panel: referee keys sign server side on Stellar testnet. Vote again as another referee with the same split to settle.</p></div>`;
  }else if(left!==null&&left<=0){
   action=`<div class="action-stack">${banner}<button id="expire-btn" class="primary form-btn">Settle by timeout rule, ${esc(d.timeoutRule||"Split 50/50")}</button><p class="muted">Referees stayed silent. Anyone can trigger the agreed rule. Money goes only to sender and recipient.</p></div>`;
  }else{
   action=`<div class="action-stack">${banner}<p class="muted">Switch to Referee role to vote, or wait for the panel.</p></div>`;
  }
 }else if(d.state==="Settled"||d.state==="Refunded"){
  const o=d.settleOutcome||{};
  const pendingTotal=Number(d.pendingRecipient||0)+Number(d.pendingSender||0);
  action=`<p class="banner good">${d.state==="Refunded"?"Refunded. Sender got the money back.":"Settled by "+(o.via==="timeout"?"timeout rule, referees stayed silent":"referee panel")+"."} Recipient ${esc(o.recipientPaid??"")} ${esc(asset.code)}, sender ${esc(o.senderPaid??"")} ${esc(asset.code)}, referees 0. Escrow balance is ${esc(d.escrowBalance||"0")} ${esc(asset.code)}.</p>${pendingTotal>0?`<div class="banner warn">Frozen split share pending: recipient ${esc(d.pendingRecipient||"0")} ${esc(asset.code)}, sender ${esc(d.pendingSender||"0")} ${esc(asset.code)}. It stays reserved and cannot be swept.</div><button id="claim-pending-btn" class="primary form-btn">Claim pending share</button>`:""}`;
 }else if(d.state==="Cancelled"){
  action=`<div class="action-stack"><div class="banner bad">${d.rejectHash||d.cancelledBy==="recipient"?(myAddresses().includes(d.recipient)?"You rejected this deal.":"Recipient rejected this deal."):d.cancelHash||d.cancelledBy==="sender"?"Sender cancelled this deal.":"This deal was cancelled."} No money moved and deposit is blocked.</div></div>`;
 }else if(d.state==="Released"){
  action=`<p class="banner good">Released. Recipient was paid ${esc(d.releaseOutcome?d.releaseOutcome.paid:d.amount)} ${esc(asset.code)}. Escrow balance is 0 ${esc(asset.code)}.</p>`;
 }else if(currentRole==="referee"){
  action=`<p class="muted">No dispute is open. Referees vote only when sender or recipient opens a dispute on a locked deal.</p>`;
 }else{
  action=`<p class="muted">Nothing for ${esc(currentRole)} to do in state ${esc(shown)}.</p>`;
 }
 const surplus=Number(d.surplus||0);
 const otherAsset=asset.code==="MANAUSD"?"USDC":"MANAUSD";
 const sweepPanel=(["Funded","Disputed","Released","Refunded","Settled"].includes(d.state))?`<div class="sweep-panel"><h3>Nothing stuck</h3><p class="muted">Extra money sent to this escrow by mistake is surplus. Sweep returns it to the sender only. Locked deal money is never touched.</p><p>Surplus now <strong>${esc(fmtBal(surplus))} ${esc(asset.code)}</strong></p><div class="action-stack">${d.state==="Funded"&&currentRole==="sender"&&hasSenderKey?`<button id="extra-btn" class="ghost form-btn">Send extra 25 ${esc(asset.code)} by mistake, demo</button>`:""}<button id="sweep-btn" class="ghost form-btn" ${surplus>0?"":"disabled"}>Sweep surplus back to sender</button><button id="sweep-other-btn" class="ghost form-btn">Sweep wrong asset, ${esc(otherAsset)}, back to sender</button></div></div>`:"";
 $("deal-action").innerHTML=action+sweepPanel;
 $("deal-hashes").innerHTML=hashRow("Creation hash",d.hash)+hashRow("Accept hash",d.acceptHash)+hashRow("Reject hash",d.rejectHash)+hashRow("Deposit hash",d.depositHash)+hashRow("Issuer clawback hash",d.clawbackHash)+hashRow("Release refused hash",d.releaseRefusedHash)+hashRow("Cure top up hash",d.cureHash)+hashRow("Release hash",d.releaseHash)+hashRow("Dispute hash",d.disputeHash)+(d.votes||[]).map(v=>hashRow("Referee "+v.referee+" vote hash, recipient "+(v.bps/100)+"%",v.hash)).join("")+hashRow("Settlement hash",d.settleHash)+hashRow("Timeout settlement hash",d.timeoutHash)+hashRow("Extra sent by mistake hash",d.extraHash)+hashRow("Sweep hash",d.sweepHash)+hashRow("Wrong asset sweep hash",d.sweepOtherHash)+hashRow("Claim pending hash",d.claimPendingHash);
 $("deal-receipt").innerHTML=(d.state==="Settled"||d.state==="Refunded")?`<div class="receipt"><h3>Final receipt</h3><p class="muted">Checkable on Stellar testnet. Split, addresses and hashes below.</p>
 <p><span>Settled by</span><strong>${d.settleOutcome&&d.settleOutcome.via==="timeout"?"Timeout rule, referees stayed silent":"Referee panel, two matching votes"}</strong></p>
 <p><span>Recipient paid</span><strong>${esc(d.settleOutcome?d.settleOutcome.recipientPaid:"")} ${esc(asset.code)}</strong></p>
 <p><span>Sender paid back</span><strong>${esc(d.settleOutcome?d.settleOutcome.senderPaid:"")} ${esc(asset.code)}</strong></p>
 <p><span>Referees paid</span><strong>0 ${esc(asset.code)}</strong></p>
 <p><span>Sender address</span><strong>${fullAddrLink(d.sender||wallet.publicKey)}</strong></p>
 <p><span>Recipient address</span><strong>${fullAddrLink(d.recipient)}</strong></p>
 <p><span>Escrow contract address</span><strong>${fullAddrLink(d.escrow)}</strong></p>
 <p><span>Escrow balance now</span><strong>${esc(d.escrowBalance||"0")} ${esc(asset.code)}</strong></p>
 <p><span>Settlement hash</span><strong>${hashLink(d.settleHash||d.timeoutHash)}</strong></p></div>`
 :d.state==="Released"?`<div class="receipt"><h3>Final receipt</h3><p class="muted">Checkable on Stellar testnet. Amounts, addresses and hashes below.</p>
 <p><span>Paid to recipient</span><strong>${esc(d.releaseOutcome?d.releaseOutcome.paid:d.amount)} ${esc(asset.code)}</strong></p>
 <p><span>Release outcome</span><strong>Code ${esc(d.releaseOutcome?d.releaseOutcome.code:0)}, shortfall ${esc(d.releaseOutcome?d.releaseOutcome.shortfall:0)} ${esc(asset.code)}</strong></p>
 ${d.clawbackHash?`<p><span>Issuer clawed back</span><strong>${esc(d.clawbackAmount)} ${esc(asset.code)}</strong></p><p><span>Cure top up</span><strong>${esc(d.cureAmount||d.shortfall)} ${esc(asset.code)}</strong></p>`:""}
 <p><span>Sender address</span><strong>${fullAddrLink(d.sender||wallet.publicKey)}</strong></p>
 <p><span>Recipient address</span><strong>${fullAddrLink(d.recipient)}</strong></p>
 <p><span>Escrow contract address</span><strong>${fullAddrLink(d.escrow)}</strong></p>
 <p><span>Escrow balance now</span><strong>${esc(d.escrowBalance||"0")} ${esc(asset.code)}</strong></p>
 ${d.recipientBalance?`<p><span>Recipient balance now</span><strong>${fmtBal(d.recipientBalance)} ${esc(asset.code)}</strong></p>`:""}
 <p><span>Release hash</span><strong>${hashLink(d.releaseHash)}</strong></p></div>`:"";
 const ab=$("accept-btn"); if(ab)ab.addEventListener("click",acceptDeal);
 const jb=$("reject-btn"); if(jb)jb.addEventListener("click",rejectDeal);
 const db=$("deposit-btn"); if(db)db.addEventListener("click",depositDeal);
 const rb=$("release-btn"); if(rb)rb.addEventListener("click",()=>releaseDeal("sender"));
 const cb=$("claim-btn"); if(cb)cb.addEventListener("click",()=>releaseDeal("recipient"));
 const kb=$("clawback-btn"); if(kb)kb.addEventListener("click",clawbackDemo);
 const ub=$("cure-btn"); if(ub)ub.addEventListener("click",cureDeal);
 const xb=$("dispute-btn"); if(xb)xb.addEventListener("click",openDispute);
 const vb=$("vote-btn"); if(vb){let ref=votePick.referee;const slider=$("split-slider");
  const paint=()=>{const pct=Number(slider.value);votePick={escrow:d.escrow,referee:ref,pct};$("split-recipient").textContent=pct+"%";$("split-sender").textContent=(100-pct)+"%";$("split-amounts").textContent="On "+d.amount+" "+asset.code+": recipient "+unitsText(parseUnits(d.amount)*BigInt(pct)/100n)+" "+asset.code+", sender back "+unitsText(parseUnits(d.amount)*BigInt(100-pct)/100n)+" "+asset.code+", referees 0.";vb.textContent="Vote as referee "+ref+", recipient "+pct+"%"};
  slider.addEventListener("input",paint);paint();
  document.querySelectorAll(".referee-pick").forEach(b=>b.addEventListener("click",()=>{ref=Number(b.dataset.referee);document.querySelectorAll(".referee-pick").forEach(x=>x.classList.toggle("active",x===b));paint()}));
  vb.addEventListener("click",()=>voteDeal(ref,Number(slider.value)*100));}
 const eb=$("expire-btn"); if(eb)eb.addEventListener("click",expireDispute);
 const cpb=$("claim-pending-btn"); if(cpb)cpb.addEventListener("click",claimPending);
 const sb=$("sweep-btn"); if(sb)sb.addEventListener("click",()=>sweepDeal(false));
 const sob=$("sweep-other-btn"); if(sob)sob.addEventListener("click",()=>sweepDeal(true));
 const exb=$("extra-btn"); if(exb)exb.addEventListener("click",sendExtra);
}
async function refreshDealOnchain(){
 const d=deals[currentDeal]; if(!d||!wallet)return;
 const refreshEscrow=d.escrow;
 try{
  const [st,bal,shortU,cureDl,terms,disputeDl,surplusU]=await Promise.all([readContract(d.escrow,"get_state"),readContract(d.escrow,"get_balance"),readContract(d.escrow,"get_shortfall"),readContract(d.escrow,"get_cure_deadline"),readContract(d.escrow,"get_terms"),readContract(d.escrow,"get_dispute_deadline").catch(()=>0),readContract(d.escrow,"get_surplus").catch(()=>0)]);
  if(Number(disputeDl)>0)d.disputeDeadline=Number(disputeDl);
  d.surplus=unitsText(surplusU);
  try{d.pendingRecipient=unitsText(await readContract(d.escrow,"get_pending_recipient"));d.pendingSender=unitsText(await readContract(d.escrow,"get_pending_sender"));}catch{d.pendingRecipient=d.pendingRecipient||"0";d.pendingSender=d.pendingSender||"0"}
  try{const account=await rpc.getAccount(wallet.publicKey);const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET}).addOperation(new StellarSdk.Contract(terms&&terms.arbiter?terms.arbiter:ARBITER).call("get_dispute",StellarSdk.nativeToScVal(d.escrow,{type:"address"}))).setTimeout(60).build();const sim=await rpc.simulateTransaction(tx);if(!StellarSdk.rpc.Api.isSimulationError(sim)){const dis=StellarSdk.scValToNative(sim.result.retval);if(dis&&dis.votes){const known={};(d.votes||[]).forEach(v=>known[v.referee]=v);d.votes=Object.entries(dis.votes).map(([a,bps])=>{const n=REFEREES.indexOf(a)+1;return{referee:n||a,bps:Number(bps),hash:known[n]?known[n].hash:null}}).sort((x,y)=>(Number(x.referee)||99)-(Number(y.referee)||99));}}}catch{}
  d.state=stateNames[Number(st)]||d.state; d.escrowBalance=unitsText(bal);
  if(BigInt(shortU)>0n)d.shortfall=unitsText(shortU);
  if(Number(cureDl)>0)d.cureDeadline=Number(cureDl);
  if(terms&&terms.deadline)d.deadline=Number(terms.deadline);
  if(terms&&terms.arbiter){d.arbiter=terms.arbiter;try{d.referees=await readContract(terms.arbiter,"get_referees")}catch{}}
  try{const ra=await server.loadAccount(d.recipient);const asset=dealAsset(d);const rb2=ra.balances.find(b=>b.asset_code===asset.code&&b.asset_issuer===asset.issuer);if(rb2)d.recipientBalance=rb2.balance;}catch{}
  save(); renderDeals();
  if(currentEscrow===refreshEscrow&&deals[currentDeal]&&deals[currentDeal].escrow===refreshEscrow&&!$("view-deal").hidden)renderDeal();
 }catch{}
 refresh().then(()=>{if(currentEscrow===refreshEscrow&&deals[currentDeal]&&deals[currentDeal].escrow===refreshEscrow&&!$("view-deal").hidden)renderDeal()});
}
function dealStage(stage,label){
 $("deal-progress").hidden=false; $("deal-status").textContent=label;
 const order=["sign","send","confirm","done"]; const idx=order.indexOf(stage);
 document.querySelectorAll("[data-dstep]").forEach(li=>{const j=order.indexOf(li.dataset.dstep);li.className=j<idx?"done":(j===idx?"active":"")});
}
async function acceptDeal(){
 const d=deals[currentDeal]; const btn=$("accept-btn"); btn.disabled=true;
 try{
  dealStage("sign","Accepting deal...");
  const out=await invoke(d.escrow,"accept",[],signerForAddress(d.recipient),s=>dealStage(s,{sign:"Signing accept...",send:"Sending accept to Stellar testnet...",confirm:"Confirming accept..."}[s]));
  d.acceptHash=out.hash; d.state="Accepted"; save(); dealStage("done","Recipient accepted. Sender can deposit now.");
  renderDeals(); renderDeal(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Accept failed. Try again."); btn.disabled=false;}
}
async function rejectDeal(){
 const d=deals[currentDeal]; const btn=$("reject-btn"); if(btn)btn.disabled=true;
 const ab=$("accept-btn"); if(ab)ab.disabled=true;
 try{
  dealStage("sign","Rejecting deal...");
  const out=await invoke(d.escrow,"reject",[],signerForAddress(d.recipient),s=>dealStage(s,{sign:"Signing reject...",send:"Sending reject to Stellar testnet...",confirm:"Confirming reject..."}[s]));
  d.rejectHash=out.hash; d.cancelledBy="recipient"; d.state="Cancelled"; save();
  dealStage("done","Deal rejected. No money moved. Sender cannot deposit.");
  renderDeals(); renderDeal(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Reject failed. Try again."); if(btn)btn.disabled=false; if(ab)ab.disabled=false;}
}
async function depositDeal(){
 const d=deals[currentDeal]; const btn=$("deposit-btn"); btn.disabled=true;
 try{
  const asset=dealAsset(d);
  await refresh();
  if(Number(assetBalance(asset.code))<Number(d.amount)){
   dealStage("sign","Deposit blocked. Your "+asset.code+" balance is "+fmtBal(assetBalance(asset.code))+", this deal needs "+d.amount+" "+asset.code+".");
   btn.disabled=false; return;
  }
  dealStage("sign","Sender depositing "+d.amount+" "+asset.code+"...");
  const out=await invoke(d.escrow,"deposit",[],signerForAddress(d.sender||wallet.publicKey),s=>dealStage(s,{sign:"Signing deposit...",send:"Sending deposit to Stellar testnet...",confirm:"Confirming deposit..."}[s]));
  d.depositHash=out.hash; d.state="Funded"; d.escrowBalance=d.amount; save();
  dealStage("done","Deposit confirmed. Money locked in escrow.");
  await refresh(); renderDeals(); renderDeal(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Deposit failed. Try again."); btn.disabled=false;}
}
async function releaseDeal(role){
 const d=deals[currentDeal]; const asset=dealAsset(d);
 const btn=$(role==="recipient"?"claim-btn":"release-btn"); if(btn)btn.disabled=true;
 try{
  dealStage("sign",(role==="recipient"?"Recipient claiming ":"Sender releasing ")+d.amount+" "+asset.code+"...");
  const caller=role==="recipient"?d.recipient:(d.sender||wallet.publicKey);
  const kp=role==="recipient"?signerForAddress(d.recipient):signerForAddress(d.sender||wallet.publicKey); if(!kp)throw new Error("Wallet for this role is not in this browser.");
  const addr=a=>StellarSdk.nativeToScVal(a,{type:"address"});
  const out=await invoke(d.escrow,"release",[addr(caller)],kp,s=>dealStage(s,{sign:"Signing release...",send:"Sending release to Stellar testnet...",confirm:"Confirming release..."}[s]));
  const o=out.value||{}; const code=Number(o.code), paid=unitsText(o.paid||0), shortfall=unitsText(o.shortfall||0);
  if(code===0){
   d.releaseHash=out.hash; d.releaseOutcome={code,paid,shortfall}; d.state="Released"; d.escrowBalance="0"; save();
   dealStage("done","Released "+paid+" "+asset.code+" to recipient. Shortfall 0.");
  }else if(code===1){
   d.releaseRefusedHash=out.hash; d.shortfall=shortfall; d.state="Cure"; save();
   dealStage("done","Release refused. Shortfall "+shortfall+" "+asset.code+". Paid 0. Cure window open.");
  }else{
   d.releaseRefusedHash=out.hash; save();
   dealStage("done",code===2?"Release refused. Recipient is frozen by the issuer. Paid 0.":"Release refused. Escrow is frozen by the issuer. Paid 0.");
  }
  await refresh(); renderDeals(); renderDeal(); refreshDealOnchain(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Release failed. Try again."); if(btn)btn.disabled=false;}
}
async function clawbackDemo(){
 const d=deals[currentDeal]; const btn=$("clawback-btn"); btn.disabled=true;
 try{
  const units=parseUnits(d.amount)*30n/100n, amt=unitsText(units);
  dealStage("sign","Issuer clawing back "+amt+" MANAUSD from escrow...");
  const res=await fetch(FUND_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"clawback",escrow:d.escrow,amountUnits:units.toString(),dealAmountUnits:parseUnits(d.amount).toString()})});
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error(data.error||"Clawback demo failed. Try again.");
  d.clawbackHash=data.hash; d.clawbackAmount=amt;
  d.escrowBalance=unitsText(parseUnits(d.amount)-units); save();
  dealStage("done","Issuer clawed back "+amt+" MANAUSD. Escrow holds "+d.escrowBalance+" MANAUSD. Try release.");
  renderDeals(); renderDeal(); refreshDealOnchain(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Clawback demo failed. Try again."); btn.disabled=false;}
}
async function cureDeal(){
 const d=deals[currentDeal]; const asset=dealAsset(d); const btn=$("cure-btn"); btn.disabled=true;
 try{
  await refresh();
  if(Number(assetBalance(asset.code))<Number(d.shortfall)){
   dealStage("sign","Cure blocked. Your "+asset.code+" balance is "+fmtBal(assetBalance(asset.code))+", cure needs "+d.shortfall+" "+asset.code+".");
   btn.disabled=false; return;
  }
  dealStage("sign","Sender curing shortfall "+d.shortfall+" "+asset.code+"...");
  const out=await invoke(d.escrow,"top_up",[StellarSdk.nativeToScVal(parseUnits(d.shortfall),{type:"i128"})],signerForAddress(d.sender||wallet.publicKey),s=>dealStage(s,{sign:"Signing cure top up...",send:"Sending cure to Stellar testnet...",confirm:"Confirming cure..."}[s]));
  d.cureHash=out.hash; d.cureAmount=d.shortfall; d.state="Funded"; d.escrowBalance=d.amount; d.cureDeadline=null; save();
  dealStage("done","Cured. Escrow back to "+d.amount+" "+asset.code+". Release can pay in full now.");
  await refresh(); renderDeals(); renderDeal(); refreshDealOnchain(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Cure failed. Try again."); btn.disabled=false;}
}
document.querySelectorAll("#view-deal .role").forEach(b=>b.addEventListener("click",()=>{currentRole=b.dataset.role;renderDeal()}));
$("success-open").addEventListener("click",()=>openDeal(0));

/* Funded judge wallet: sponsor failure first, real Stellar testnet transactions.
   Judge keys are separate from the full app own wallet and stay in this browser. */
let judge=load("mana-judge-proof",null);
let judgeBusy=false;
let ownWalletExisted=!!(wallet&&wallet.publicKey&&wallet.funded!==false);
const judgeStages=["ready","locked","clawed","refused","cured","done"];
function saveJudge(){localStorage.setItem("mana-judge-proof",JSON.stringify(judge))}
function judgeStatus(text){$("judge-status").textContent=text}
function judgeHashRow(label,hash){return hash?`<p><span>${esc(label)}</span>${hashLink(hash)}</p>`:""}
function renderJudge(){
 const ready=!!(judge&&judge.senderFunded&&judge.recipientReady);
 const stage=judge&&judge.stage||"preparing";document.querySelector(".wallet-card").dataset.stage=stage;
 $("judge-ready").textContent=ready?"Ready to test":"Preparing";
 $("judge-ready").classList.toggle("preparing",!ready);
 $("judge-balance").textContent=judge&&judge.senderBalance!==undefined?fmtBal(judge.senderBalance):"...";
 $("judge-usdc").textContent=judge&&judge.senderUsdc!==undefined?fmtBal(judge.senderUsdc):"...";
 if(judge&&judge.sender){
  $("judge-sender").textContent=short(judge.sender.publicKey);
  $("judge-sender").href=explorerAccount(judge.sender.publicKey);
  $("judge-copy").dataset.copy=judge.sender.publicKey;
 }
 if(judge&&judge.recipient){
  $("judge-recipient").textContent=short(judge.recipient.publicKey);
  $("judge-recipient").href=explorerAccount(judge.recipient.publicKey);
 }
 const doneThrough={preparing:-1,ready:-1,locking:-1,locked:0,clawing:0,clawed:1,refusing:1,refused:2,curing:2,cured:3,releasing:3,done:4}[stage]??-1;
 const activeStep={locking:"lock",clawing:"claw",refusing:"refuse",curing:"cure",releasing:"paid"}[stage];
 document.querySelectorAll("[data-jstep]").forEach((li,i)=>{
  li.classList.toggle("done",i<=doneThrough);
  li.classList.toggle("active",li.dataset.jstep===activeStep);
 });
 $("jr-claw").textContent=judge&&judge.clawbackHash?"30 MANAUSD":"—";
 $("jr-shortfall").textContent=judge&&judge.refusedHash?"30 MANAUSD (paid 0)":"—";
 $("jr-cure").textContent=judge&&judge.cureHash?"30 MANAUSD":"—";
 $("jr-paid").textContent=judge&&judge.releaseHash?"100 MANAUSD":"—";
 $("jr-escrow").textContent=(judge&&judge.escrowBalance!==undefined?judge.escrowBalance:"0")+" MANAUSD";
 $("judge-receipt-state").textContent=stage==="done"?"Confirmed":ready?"Live proof":"After proof";
 const hashes=judge?judgeHashRow("Escrow creation hash",judge.createHash)+judgeHashRow("Recipient accept hash",judge.acceptHash)+judgeHashRow("Deposit lock hash",judge.depositHash)+judgeHashRow("Issuer clawback hash",judge.clawbackHash)+judgeHashRow("Release refused hash",judge.refusedHash)+judgeHashRow("Cure top up hash",judge.cureHash)+judgeHashRow("Release paid hash",judge.releaseHash):"";
 $("judge-hashes").innerHTML=hashes||`<p class="muted">Proof hashes will show here as each transaction confirms.</p>`;
 const btn=$("judge-run");
 btn.disabled=!ready||judgeBusy;
 btn.textContent=!ready?"Preparing funded wallet...":judgeBusy?"Running live proof...":stage==="done"?"Run clawback proof again":stage==="ready"?"Run clawback proof":"Continue clawback proof";
 if(judge&&judge.status)judgeStatus(judge.status);
}
async function judgeBalances(){
 if(!judge||!judge.sender)return;
 try{
  const [senderAcct,recipientAcct]=await Promise.all([
   server.loadAccount(judge.sender.publicKey),
   judge.recipient?server.loadAccount(judge.recipient.publicKey).catch(()=>null):Promise.resolve(null)
  ]);
  const m=senderAcct.balances.find(b=>b.asset_code==="MANAUSD"&&b.asset_issuer===ISSUER);
  const u=senderAcct.balances.find(b=>b.asset_code==="USDC"&&b.asset_issuer===USDC_ISSUER);
  judge.senderBalance=m?m.balance:"0";
  judge.senderUsdc=u?u.balance:"0";
  if(recipientAcct){
   const r=recipientAcct.balances.find(b=>b.asset_code==="MANAUSD"&&b.asset_issuer===ISSUER);
   judge.recipientBalance=r?r.balance:"0";
  }
  saveJudge();
 }catch{}
 renderJudge();
}
async function prepareJudgeRecipient(kp){
 await ensureAccountAndTrustlines(kp,null);
}

async function claimJudgePair(){
 const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),6000);
 try{
  const res=await fetch(FUND_URL,{method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({action:"judge-claim"}),signal:ctrl.signal});
  const data=await res.json().catch(()=>({}));
  if(!res.ok||!data.sender||!data.recipient)return false;
  judge={stage:"ready",sender:data.sender,recipient:data.recipient,
   senderFunded:true,recipientReady:true,escrowBalance:"0",
   senderBalance:data.senderBalance||"1000",senderUsdc:data.senderUsdc||"0",recipientBalance:"0",
   status:"Funded test wallet ready. Run the clawback proof."};
  saveJudge();
  return true;
 }catch{return false}finally{clearTimeout(timer)}
}
async function prepareJudge(){
 if(judgeBusy)return;
 if((!judge||!judge.senderFunded||!judge.recipientReady)&&(!judge||!judge.escrow)&&(!judge||!judge.createHash)){
  judgeBusy=true;renderJudge();
  const claimed=await claimJudgePair();
  judgeBusy=false;
  if(claimed){renderJudge();judgeBalances();return}
 }
 if(!judge||!judge.sender||!judge.recipient){
  const senderKp=StellarSdk.Keypair.random(),recipientKp=StellarSdk.Keypair.random();
  judge={stage:"preparing",sender:{publicKey:senderKp.publicKey(),secret:senderKp.secret()},
   recipient:{publicKey:recipientKp.publicKey(),secret:recipientKp.secret()},
   senderFunded:false,recipientReady:false,escrowBalance:"0",
   status:"Preparing your funded test wallet on Stellar testnet..."};
  saveJudge();
 }
 if(judge.senderFunded&&judge.recipientReady){
  if(!judgeStages.includes(judge.stage)){resetJudgeProof();judge.status="Funded test wallet ready. Run the clawback proof.";saveJudge();}
  renderJudge();await judgeBalances();return;
 }
 judgeBusy=true;judge.stage="preparing";
 judge.status="Preparing your funded test wallet on Stellar testnet...";
 saveJudge();renderJudge();
 try{
  const jobs=[];
  if(!judge.senderFunded)jobs.push((async()=>{
   const funded=await fundWallet(StellarSdk.Keypair.fromSecret(judge.sender.secret),null,false);
   judge.senderFundingHash=funded.hash;judge.senderPoolHash=funded.poolHash;
   judge.senderPoolError=funded.poolError;judge.senderFunded=true;saveJudge();renderJudge();
  })());
  if(!judge.recipientReady)jobs.push((async()=>{
   await prepareJudgeRecipient(StellarSdk.Keypair.fromSecret(judge.recipient.secret));
   judge.recipientReady=true;saveJudge();renderJudge();
  })());
  await Promise.all(jobs);
  judge.stage="ready";
  judge.status="Funded test wallet ready. Run the clawback proof.";
  saveJudge();
 }catch(e){
  judge.status=(e.message||"Funded wallet preparation failed.")+" Reload to try again.";
  saveJudge();
 }finally{
  judgeBusy=false;renderJudge();await judgeBalances();
 }
}
function resetJudgeProof(){
 ["escrow","createHash","acceptHash","depositHash","clawbackHash","refusedHash","cureHash","releaseHash"].forEach(k=>delete judge[k]);
 judge.stage="ready";judge.escrowBalance="0";judge.error=null;
}
async function ensureJudgeSenderBalance(){
 await judgeBalances();
 if(Number(judge.senderBalance||0)>=130)return;
 judge.status="Funding a fresh test wallet for the next proof...";renderJudge();
 if(await claimJudgePair()){renderJudge();judgeBalances();return}
 const kp=StellarSdk.Keypair.random();
 judge.sender={publicKey:kp.publicKey(),secret:kp.secret()};
 judge.senderFunded=false;saveJudge();
 const funded=await fundWallet(kp,null,false);
 judge.senderFundingHash=funded.hash;judge.senderPoolHash=funded.poolHash;
 judge.senderPoolError=funded.poolError;judge.senderFunded=true;saveJudge();
 await judgeBalances();
}
async function runJudgeProof(){
 if(judgeBusy||!judge||!judge.senderFunded||!judge.recipientReady)return;
 judgeBusy=true;judge.error=null;renderJudge();
 const senderKp=()=>StellarSdk.Keypair.fromSecret(judge.sender.secret);
 const recipientKp=()=>StellarSdk.Keypair.fromSecret(judge.recipient.secret);
 const addr=a=>StellarSdk.nativeToScVal(a,{type:"address"});
 try{
  if(judge.stage==="done")resetJudgeProof();
  if(judge.stage==="ready"){
   await ensureJudgeSenderBalance();
   judge.stage="locking";judge.status="Locking 100 MANAUSD in a fresh escrow...";saveJudge();renderJudge();
  }
  if(judge.stage==="locking"){
   if(!judge.escrow){
    const salt=crypto.getRandomValues(new Uint8Array(32));
    const out=await invoke(FACTORY,"create_escrow",[
     addr(judge.sender.publicKey),addr(judge.recipient.publicKey),addr(ARBITER),addr(SAC),
     StellarSdk.nativeToScVal(parseUnits("100"),{type:"i128"}),
     StellarSdk.nativeToScVal(86400n,{type:"u64"}),
     StellarSdk.nativeToScVal(BigInt(Math.floor(Date.now()/1000)+7*86400),{type:"u64"}),
     StellarSdk.nativeToScVal(0,{type:"u32"}),
     StellarSdk.nativeToScVal(86400n,{type:"u64"}),
     StellarSdk.nativeToScVal(2,{type:"u32"}),
     StellarSdk.xdr.ScVal.scvBytes(salt)
    ],senderKp());
    judge.escrow=String(out.value);judge.createHash=out.hash;saveJudge();renderJudge();
   }
   if(!judge.acceptHash){
    judge.status="Recipient accepting the deal...";renderJudge();
    const out=await invoke(judge.escrow,"accept",[],recipientKp());
    judge.acceptHash=out.hash;saveJudge();renderJudge();
   }
   if(!judge.depositHash){
    judge.status="Sender depositing 100 MANAUSD. Money locking...";renderJudge();
    const out=await invoke(judge.escrow,"deposit",[],senderKp());
    judge.depositHash=out.hash;saveJudge();
   }
   judge.stage="locked";judge.escrowBalance="100";
   judge.status="Locked 100 MANAUSD. Issuer clawing back 30...";saveJudge();renderJudge();
  }
  if(judge.stage==="locked"){
   judge.stage="clawing";saveJudge();renderJudge();
   const res=await fetch(FUND_URL,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({action:"clawback",escrow:judge.escrow,amountUnits:parseUnits("30").toString(),dealAmountUnits:parseUnits("100").toString()})});
   const data=await res.json().catch(()=>({}));
   if(!res.ok)throw new Error(data.error||"Issuer clawback failed. Try again.");
   judge.clawbackHash=data.hash;judge.stage="clawed";judge.escrowBalance="70";
   judge.status="Issuer clawed back 30. Escrow holds 70. Trying release...";saveJudge();renderJudge();
  }
  if(judge.stage==="clawed"){
   judge.stage="refusing";saveJudge();renderJudge();
   const out=await invoke(judge.escrow,"release",[addr(judge.sender.publicKey)],senderKp());
   const o=out.value||{};
   if(Number(o.code)!==1||unitsText(o.paid||0)!=="0"||unitsText(o.shortfall||0)!=="30")
    throw new Error("Release did not refuse with shortfall 30 and paid 0.");
   judge.refusedHash=out.hash;judge.stage="refused";judge.escrowBalance="70";
   judge.status="Release refused. Shortfall 30. Paid 0. Sender curing 30...";saveJudge();renderJudge();
  }
  if(judge.stage==="refused"){
   judge.stage="curing";saveJudge();renderJudge();
   const out=await invoke(judge.escrow,"top_up",[StellarSdk.nativeToScVal(parseUnits("30"),{type:"i128"})],senderKp());
   judge.cureHash=out.hash;judge.stage="cured";judge.escrowBalance="100";
   judge.status="Cured 30. Escrow back to 100. Releasing to recipient...";saveJudge();renderJudge();
  }
  if(judge.stage==="cured"){
   judge.stage="releasing";saveJudge();renderJudge();
   const out=await invoke(judge.escrow,"release",[addr(judge.sender.publicKey)],senderKp());
   const o=out.value||{};
   if(Number(o.code)!==0||unitsText(o.paid||0)!=="100"||unitsText(o.shortfall||0)!=="0")
    throw new Error("Final release did not pay the full 100.");
   judge.releaseHash=out.hash;judge.stage="done";judge.escrowBalance="0";
   judge.status="Recipient paid 100 MANAUSD. Escrow balance 0. Receipt confirmed on Stellar testnet.";
   saveJudge();renderJudge();
  }
 }catch(e){
  const resume={locking:"locking",clawing:"locked",refusing:"clawed",curing:"refused",releasing:"cured"}[judge.stage];
  if(resume)judge.stage=resume;
  judge.error=e.message||"Proof failed. Try again.";
  judge.status=judge.error+" Continue the proof to retry this step.";
  saveJudge();
 }finally{
  judgeBusy=false;renderJudge();await judgeBalances();
 }
}
async function openFullApp(){
 const btn=$("judge-full-app"),status=$("judge-full-status");
 if(wallet&&wallet.publicKey&&(ownWalletExisted||wallet.funded)){showHome();return;}
 btn.disabled=true;
 try{
  if(!wallet||!wallet.publicKey){
   const kp=StellarSdk.Keypair.random();
   wallet={publicKey:kp.publicKey(),secret:kp.secret(),balance:"0",usdcBalance:"0",hasUsdcTrustline:true,funded:false};
   save();
  }
  status.textContent="Creating your own wallet in this browser and funding it...";
  const funded=await fundWallet(StellarSdk.Keypair.fromSecret(wallet.secret),null,true);
  wallet.balance="1000";wallet.fundingHash=funded.hash;wallet.poolHash=funded.poolHash;wallet.poolError=funded.poolError;
  wallet.poolClaimed=!!(funded.poolHash||funded.poolAlready);wallet.funded=true;ownWalletExisted=true;
  if(funded.poolHash)wallet.usdcBalance="4";
  save();status.textContent="";showHome();
  if(funded.poolError)setUsdcStatus(funded.poolError);
 }catch(e){
  status.textContent=(e.message||"Own wallet creation failed.")+" Tap again to retry with the wallet saved in this browser.";
 }finally{btn.disabled=false}
}
$("judge-run").addEventListener("click",runJudgeProof);
$("judge-full-app").addEventListener("click",openFullApp);
renderJudge();
prepareJudge().catch(()=>{});
