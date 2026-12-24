// Mana test money funding and clawback demo. Issuer secret lives in
// Supabase Edge Function secrets as MANA_ISSUER_SECRET, never in repo.
// Default action sends 1000 MANAUSD test money once per wallet address.
// Clawback action simulates issuer clawback of exactly 30 percent of a
// locked MANAUSD escrow deal, for the demo. Vote action signs one
// referee vote for the judge demo panel, referee secrets live in
// Supabase secrets as MANA_REFEREE1_SECRET and so on. Pool action
// sends exactly 4 test USDC once per main wallet address from the
// prefunded pool, pool secret in Supabase as MANA_POOL_SECRET.
// Judge pool action hands one pre-funded sender and recipient pair
// from a server side pool so the first screen is ready at once.
// Pool secrets live only in the database table, service role only.
// Testnet only.
import * as StellarSdk from "npm:@stellar/stellar-sdk@17.5.0";
const ISSUER="GDSAAANA337M2MZ6OGBJHZAACWQHK7ZVPTJH5RZGIZ2NKLNBCGVLLRSO";
const SAC="CDSR64XMIJJKYDPQ7ZDGSY4J3NDBWV77RRPZ2EQIAEYBHBLXZOJEZ2RR";
const POOL="GA2CJMDVWMMQUZTGSMVH27QZS4U7HPWATBLXKB7TCLAQ5Q5REQ4ZPK5B";
const USDC_ISSUER="GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const ARBITER="CBHSYXVNLTMHYFRKG4Z3E2D7PDL4E5VOTMYZGFTTA2RF6SIJPWFEUFCV";
const ARBITERS=[ARBITER,"CCJCJ5ESZ4SU6LRETMDC2YTGECNHE77UT3I4RCXVR5HBAX25EJGYVS4X","CBXQ7VVCDRGF4RZUAR46Y3JYPJBNEA4IDJ36534OT2ZIK2DODW3ZSE6G"];
const REFEREES=["GC334CANC7QQ2KMHR3ROSHRTRR6JPZNTK6QTCGWDLHPN46LXSR5FKLZW","GA2ORXRD7ETDRSXZEPWOCUB6GQP36HWVTSEGED637XYC4XEWFHZ23A55","GBSYNHJQZBRJW3WESHUA3TKNMFACMW4TKC3XB6QP7HFHTFJL3QRIN7NC"];
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
function json(body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}})}
const rpc=new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
async function readContract(contractId:string,method:string,source:string){
 const account=await rpc.getAccount(source);
 const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
  .addOperation(new StellarSdk.Contract(contractId).call(method)).setTimeout(60).build();
 const sim=await rpc.simulateTransaction(tx);
 if(StellarSdk.rpc.Api.isSimulationError(sim))throw new Error(sim.error);
 return StellarSdk.scValToNative(sim.result.retval);
}
async function readContractArgs(contractId:string,method:string,args:any[],source:string){
 const account=await rpc.getAccount(source);
 const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
  .addOperation(new StellarSdk.Contract(contractId).call(method,...args)).setTimeout(60).build();
 const sim=await rpc.simulateTransaction(tx);
 if(StellarSdk.rpc.Api.isSimulationError(sim))throw new Error(sim.error);
 return StellarSdk.scValToNative(sim.result.retval);
}
async function invokeAs(contractId:string,method:string,args:any[],signer:any){
 const account=await rpc.getAccount(signer.publicKey());
 const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
  .addOperation(new StellarSdk.Contract(contractId).call(method,...args)).setTimeout(120).build();
 const sim=await rpc.simulateTransaction(tx);
 if(StellarSdk.rpc.Api.isSimulationError(sim))throw new Error(sim.error);
 const assembled=StellarSdk.rpc.assembleTransaction(tx,sim).build();
 const op=assembled.operations[0] as any;
 if(op.auth&&op.auth.length){
  const validUntil=(await rpc.getLatestLedger()).sequence+100;
  for(let i=0;i<op.auth.length;i++){
   const entry=op.auth[i],cred=typeof entry.credentials==="function"?entry.credentials():entry.credentials;
   const name=cred&&cred.switch?cred.switch().name:cred&&cred.type;
   if(name==="sorobanCredentialsSourceAccount")continue;
   op.auth[i]=await StellarSdk.authorizeEntry(entry,signer,validUntil,StellarSdk.Networks.TESTNET);
  }
 }
 assembled.sign(signer);
 const sent=await rpc.sendTransaction(assembled);
 if(sent.status==="ERROR")throw new Error("Send failed");
 let got=await rpc.getTransaction(sent.hash);
 const pollDeadline=Date.now()+120000;
 while(got.status==="NOT_FOUND"){
  if(Date.now()>=pollDeadline)throw new Error("Transaction was not confirmed within 120 seconds: "+sent.hash);
  await new Promise(r=>setTimeout(r,2000));got=await rpc.getTransaction(sent.hash);
 }
 if(got.status!=="SUCCESS")throw new Error("Transaction failed: "+got.status);
 return {hash:sent.hash,value:got.returnValue?StellarSdk.scValToNative(got.returnValue):null};
}

const JUDGE_POOL_TARGET=10;
const JUDGE_POOL_LOW=6;
const JUDGE_REFILL_BATCH=2;
function serviceHeaders(){
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)throw new Error("Judge pool is not configured");
 return {url,key,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"}};
}
async function poolRpc(name:string){
 const {url,headers}=serviceHeaders();
 const res=await fetch(url+"/rest/v1/rpc/"+name,{method:"POST",headers,body:"{}"});
 if(!res.ok)throw new Error("Judge pool request failed");
 return await res.json().catch(()=>null);
}
async function judgeReadyCount(){
 const {url,headers}=serviceHeaders();
 const res=await fetch(url+"/rest/v1/mana_judge_pool?select=id&status=eq.ready&limit=1",{headers:{...headers,Prefer:"count=exact"}});
 if(!res.ok)throw new Error("Judge pool count failed "+res.status+" "+(await res.text()).slice(0,200));
 const range=res.headers.get("content-range")||"";
 const total=Number(range.split("/")[1]);
 return Number.isFinite(total)?total:0;
}
async function friendbotFund(server:any,publicKey:string){
 for(let attempt=0;attempt<3;attempt++){
  if(await server.loadAccount(publicKey).catch(()=>null))return;
  const res=await fetch("https://friendbot.stellar.org/?addr="+encodeURIComponent(publicKey)).catch(()=>null);
  if(res&&res.ok)return;
  if(await server.loadAccount(publicKey).catch(()=>null))return;
  await new Promise(r=>setTimeout(r,1500*(attempt+1)));
 }
 throw new Error("Friendbot funding failed");
}
async function addTrustlines(server:any,kp:any){
 let acct:any=null;
 for(let attempt=0;attempt<3;attempt++){
  acct=await server.loadAccount(kp.publicKey()).catch(()=>null);
  if(acct)break;
  await new Promise(r=>setTimeout(r,1000*(attempt+1)));
 }
 if(!acct)throw new Error("Account not found after Friendbot");
 const hasMana=acct.balances.some((b:any)=>b.asset_code==="MANAUSD"&&b.asset_issuer===ISSUER);
 const hasUsdc=acct.balances.some((b:any)=>b.asset_code==="USDC"&&b.asset_issuer===USDC_ISSUER);
 if(hasMana&&hasUsdc)return;
 const builder=new StellarSdk.TransactionBuilder(acct,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET});
 if(!hasMana)builder.addOperation(StellarSdk.Operation.changeTrust({asset:new StellarSdk.Asset("MANAUSD",ISSUER)}));
 if(!hasUsdc)builder.addOperation(StellarSdk.Operation.changeTrust({asset:new StellarSdk.Asset("USDC",USDC_ISSUER)}));
 const tx=builder.setTimeout(60).build();
 tx.sign(kp);
 await server.submitTransaction(tx);
}
async function prepareJudgePair(server:any,pair:{sender:any,recipient:any}){
 await Promise.all([friendbotFund(server,pair.sender.publicKey()),friendbotFund(server,pair.recipient.publicKey())]);
 await Promise.all([addTrustlines(server,pair.sender),addTrustlines(server,pair.recipient)]);
 return pair;
}
async function refillJudgePool(issuer:any){
 const leased=await poolRpc("claim_mana_judge_refill");
 if(leased!==true)return {created:0,skipped:true};
 try{
  const ready=await judgeReadyCount();
  const need=Math.min(JUDGE_POOL_TARGET-ready,JUDGE_POOL_TARGET);
  if(need<=0)return {created:0,ready};
  const server=new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
  const candidates=Array.from({length:need},()=>({sender:StellarSdk.Keypair.random(),recipient:StellarSdk.Keypair.random()}));
  const readyPairs:{sender:any,recipient:any}[]=[];
  for(let i=0;i<candidates.length;i+=JUDGE_REFILL_BATCH){
   const batch=candidates.slice(i,i+JUDGE_REFILL_BATCH);
   const settled=await Promise.allSettled(batch.map(pair=>prepareJudgePair(server,pair)));
   for(const result of settled){
    if(result.status==="fulfilled")readyPairs.push(result.value);
   }
  }
  if(readyPairs.length===0)throw new Error("All judge pair preparations failed");
  const source=await server.loadAccount(ISSUER);
  const builder=new StellarSdk.TransactionBuilder(source,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET});
  for(const pair of readyPairs)builder.addOperation(StellarSdk.Operation.payment({destination:pair.sender.publicKey(),asset:new StellarSdk.Asset("MANAUSD",ISSUER),amount:"1000"}));
  const tx=builder.setTimeout(60).build();
  tx.sign(issuer);
  await server.submitTransaction(tx);
  const {url,headers}=serviceHeaders();
  const rows=readyPairs.map(pair=>({sender_public:pair.sender.publicKey(),sender_secret:pair.sender.secret(),recipient_public:pair.recipient.publicKey(),recipient_secret:pair.recipient.secret()}));
  const res=await fetch(url+"/rest/v1/mana_judge_pool",{method:"POST",headers:{...headers,Prefer:"return=minimal"},body:JSON.stringify(rows)});
  if(!res.ok)throw new Error("Judge pool insert failed");
  return {created:readyPairs.length,failed:need-readyPairs.length,ready:ready+readyPairs.length};
 }finally{
  await poolRpc("release_mana_judge_refill").catch(()=>null);
 }
}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return json({error:"POST only"},405);
 try{
  const body=await req.json();
  const secret=Deno.env.get("MANA_ISSUER_SECRET");
  if(!secret)return json({error:"Funding is not configured"},500);
  const issuer=StellarSdk.Keypair.fromSecret(secret);
  if(issuer.publicKey()!==ISSUER)return json({error:"Funding is not configured"},500);

  if(body.action==="judge-claim"){
   const rows=await poolRpc("claim_mana_judge_pair");
   const row=Array.isArray(rows)?rows[0]:null;
   if(!row||!row.sender_public){
    const refill=refillJudgePool(issuer).catch(e=>console.error("judge refill failed",e));
    // @ts-ignore EdgeRuntime is provided by Supabase
    if(typeof EdgeRuntime!=="undefined")EdgeRuntime.waitUntil(refill);
    return json({error:"Judge pool is refilling"},503);
   }
   if(Number(row.ready_left)<JUDGE_POOL_LOW){
    const refill=refillJudgePool(issuer).catch(e=>console.error("judge refill failed",e));
    // @ts-ignore EdgeRuntime is provided by Supabase
    if(typeof EdgeRuntime!=="undefined")EdgeRuntime.waitUntil(refill);
   }
   return json({ok:true,
    sender:{publicKey:row.sender_public,secret:row.sender_secret},
    recipient:{publicKey:row.recipient_public,secret:row.recipient_secret},
    senderBalance:"1000",senderUsdc:"0"});
  }
  if(body.action==="judge-refill"){
   try{
    const out=await refillJudgePool(issuer);
    return json({ok:true,...out,ready:await judgeReadyCount()});
   }catch(e){return json({error:"Judge refill failed: "+(e&&e.message?e.message:String(e))},500)}
  }
  if(body.action==="pool-claim"){
   const {address}=body;
   if(!address||!/^G[A-Z2-7]{55}$/.test(address)||address===POOL)return json({error:"Valid Stellar address needed"},400);
   const poolSecret=Deno.env.get("MANA_POOL_SECRET");
   if(!poolSecret)return json({error:"USDC pool is not configured. Use the Circle faucet on the home screen."},503);
   const poolKp=StellarSdk.Keypair.fromSecret(poolSecret);
   if(poolKp.publicKey()!==POOL)return json({error:"USDC pool is not configured. Use the Circle faucet on the home screen."},503);
   const server=new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
   const acct=await server.loadAccount(address).catch(()=>null);
   if(!acct)return json({error:"Wallet not funded with test XLM yet"},400);
   const bal=acct.balances.find((b:any)=>b.asset_code==="USDC"&&b.asset_issuer===USDC_ISSUER);
   if(!bal)return json({error:"USDC trustline missing. Add the USDC trustline first."},400);
   const poolAcct=await server.loadAccount(POOL);
   // Durable one claim guard on the pool account itself. The claim
   // transaction writes a manageData marker keyed by SHA-256 of the
   // claimant address in the same transaction as the payment, so the
   // guard survives beyond any Horizon payment history page limit.
   const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(address));
   const claimKey=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
   if(poolAcct.data_attr&&poolAcct.data_attr[claimKey])return json({error:"This wallet already claimed its 4 test USDC from the pool. Use the Circle faucet for more."},409);
   if(Number(bal.balance)>=4)return json({ok:true,already:true,balance:bal.balance,amount:"0"});
   // Legacy claims made before markers existed: bounded history scan
   // as a fallback. Prior claimants are backfilled with markers.
   let page=await server.payments().forAccount(POOL).limit(200).order("desc").call();
   for(let i=0;i<5&&page;i++){
    const prior=page.records.find((r:any)=>r.type==="payment"&&r.from===POOL&&r.to===address&&r.asset_code==="USDC"&&r.asset_issuer===USDC_ISSUER&&Number(r.amount)===4);
    if(prior)return json({error:"This wallet already claimed its 4 test USDC from the pool. Use the Circle faucet for more."},409);
    if(!page.records.length)break;
    page=await page.next().catch(()=>null);
   }
   const poolBal=poolAcct.balances.find((b:any)=>b.asset_code==="USDC"&&b.asset_issuer===USDC_ISSUER);
   if(!poolBal||Number(poolBal.balance)<4)return json({error:"USDC pool is empty. Use the Circle faucet on the home screen, select Stellar testnet, paste your sender address."},503);
   const tx=new StellarSdk.TransactionBuilder(poolAcct,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
    .addOperation(StellarSdk.Operation.payment({destination:address,asset:new StellarSdk.Asset("USDC",USDC_ISSUER),amount:"4"}))
    .addOperation(StellarSdk.Operation.manageData({name:claimKey,value:address}))
    .addMemo(StellarSdk.Memo.text("mana-pool"))
    .setTimeout(60).build();
   tx.sign(poolKp);
   const result=await server.submitTransaction(tx);
   return json({ok:true,hash:result.hash,amount:"4",poolBalance:(Number(poolBal.balance)-4).toFixed(7)});
  }
  if(body.action==="vote"){
   const {escrow,referee,recipientBps}=body;
   if(!escrow||!/^C[A-Z2-7]{55}$/.test(escrow))return json({error:"Valid escrow contract address needed"},400);
   const idx=Number(referee)-1;
   if(![0,1,2].includes(idx))return json({error:"Referee must be 1, 2 or 3"},400);
   const bps=Number(recipientBps);
   if(!Number.isInteger(bps)||bps<0||bps>10000||bps%100!==0)return json({error:"Split must be a whole percent, 0 to 100"},400);
   const refSecret=Deno.env.get("MANA_REFEREE"+(idx+1)+"_SECRET");
   if(!refSecret)return json({error:"Referee voting is not configured"},500);
   const refKp=StellarSdk.Keypair.fromSecret(refSecret);
   if(refKp.publicKey()!==REFEREES[idx])return json({error:"Referee voting is not configured"},500);
   const [state,terms,deadline]=await Promise.all([
    readContract(escrow,"get_state",ISSUER),
    readContract(escrow,"get_terms",ISSUER),
    readContract(escrow,"get_dispute_deadline",ISSUER),
   ]);
   if(Number(state)!==4)return json({error:"No dispute is open on this deal"},400);
   if(!ARBITERS.includes(String(terms.arbiter)))return json({error:"This deal does not use the Mana referee panel"},400);
   if(Math.floor(Date.now()/1000)>Number(deadline))return json({error:"Dispute window has closed. Settle by the agreed timeout rule."},400);
   const addr=(a:string)=>StellarSdk.nativeToScVal(a,{type:"address"});
   const dispute=await readContractArgs(String(terms.arbiter),"get_dispute",[addr(escrow)],ISSUER);
   if(!dispute)return json({error:"No dispute is open on this deal"},400);
   if(dispute.decided)return json({error:"Dispute already decided"},400);
   const out=await invokeAs(String(terms.arbiter),"vote",[addr(escrow),addr(refKp.publicKey()),StellarSdk.nativeToScVal(bps,{type:"u32"})],refKp);
   return json({ok:true,hash:out.hash,decided:out.value===true,referee:idx+1,refereeAddress:refKp.publicKey(),recipientBps:bps});
  }
  if(body.action==="clawback"){
   const {escrow,amountUnits,dealAmountUnits}=body;
   if(!escrow||!/^C[A-Z2-7]{55}$/.test(escrow))return json({error:"Valid escrow contract address needed"},400);
   let amount:bigint,deal:bigint;
   try{amount=BigInt(amountUnits);deal=BigInt(dealAmountUnits)}catch{return json({error:"Valid amounts needed"},400)}
   if(amount<=0n||deal<=0n||amount!==deal*30n/100n)return json({error:"Clawback demo is exactly 30 percent of the deal"},400);
   const [state,balance,terms]=await Promise.all([
    readContract(escrow,"get_state",ISSUER),
    readContract(escrow,"get_balance",ISSUER),
    readContract(escrow,"get_terms",ISSUER),
   ]);
   if(Number(state)!==2)return json({error:"Deal must be locked before clawback demo"},400);
   if(String(terms.token)!==SAC)return json({error:"Clawback demo runs on MANAUSD only"},400);
   if(BigInt(terms.amount)!==deal)return json({error:"Deal amount does not match escrow terms"},400);
   if(BigInt(balance)<deal)return json({error:"Escrow balance is already short"},400);
   const addr=(a:string)=>StellarSdk.nativeToScVal(a,{type:"address"});
   const out=await invokeAs(SAC,"clawback",[addr(escrow),StellarSdk.nativeToScVal(amount,{type:"i128"})],issuer);
   return json({ok:true,hash:out.hash,amountUnits:amount.toString()});
  }
  const {address}=body;
  if(!address||!/^G[A-Z2-7]{55}$/.test(address))return json({error:"Valid Stellar address needed"},400);
  const server=new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
  const acct=await server.loadAccount(address).catch(()=>null);
  if(!acct)return json({error:"Wallet not funded with test XLM yet"},400);
  const bal=acct.balances.find((b:any)=>b.asset_code==="MANAUSD"&&b.asset_issuer===ISSUER);
  if(!bal)return json({error:"MANAUSD trustline missing"},400);
  if(Number(bal.balance)>=1000)return json({ok:true,already:true,balance:bal.balance});
  const source=await server.loadAccount(ISSUER);
  const tx=new StellarSdk.TransactionBuilder(source,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
   .addOperation(StellarSdk.Operation.payment({destination:address,asset:new StellarSdk.Asset("MANAUSD",ISSUER),amount:"1000"}))
   .setTimeout(60).build();
  tx.sign(issuer);
  const result=await server.submitTransaction(tx);
  return json({ok:true,hash:result.hash,amount:"1000"});
 }catch(e){console.error("mana-fund request failed",e);return json({error:"Request failed. Try again."},500)}
});
