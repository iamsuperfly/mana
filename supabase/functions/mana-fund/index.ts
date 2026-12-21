// Mana test money funding and clawback demo. Issuer secret lives in
// Supabase Edge Function secrets as MANA_ISSUER_SECRET, never in repo.
// Default action sends 1000 MANAUSD test money once per wallet address.
// Clawback action simulates issuer clawback of exactly 30 percent of a
// locked MANAUSD escrow deal, for the demo. Vote action signs one
// referee vote for the judge demo panel, referee secrets live in
// Supabase secrets as MANA_REFEREE1_SECRET and so on. Testnet only.
import * as StellarSdk from "npm:@stellar/stellar-sdk@17.5.0";
const ISSUER="GDSAAANA337M2MZ6OGBJHZAACWQHK7ZVPTJH5RZGIZ2NKLNBCGVLLRSO";
const SAC="CDSR64XMIJJKYDPQ7ZDGSY4J3NDBWV77RRPZ2EQIAEYBHBLXZOJEZ2RR";
const ARBITER="CBXQ7VVCDRGF4RZUAR46Y3JYPJBNEA4IDJ36534OT2ZIK2DODW3ZSE6G";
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
 while(got.status==="NOT_FOUND"){await new Promise(r=>setTimeout(r,2000));got=await rpc.getTransaction(sent.hash)}
 if(got.status!=="SUCCESS")throw new Error("Transaction failed: "+got.status);
 return {hash:sent.hash,value:got.returnValue?StellarSdk.scValToNative(got.returnValue):null};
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
   if(String(terms.arbiter)!==ARBITER)return json({error:"This deal does not use the Mana referee panel"},400);
   if(Math.floor(Date.now()/1000)>Number(deadline))return json({error:"Dispute window has closed. Settle by the agreed timeout rule."},400);
   const addr=(a:string)=>StellarSdk.nativeToScVal(a,{type:"address"});
   const dispute=await readContractArgs(ARBITER,"get_dispute",[addr(escrow)],ISSUER);
   if(!dispute)return json({error:"No dispute is open on this deal"},400);
   if(dispute.decided)return json({error:"Dispute already decided"},400);
   const out=await invokeAs(ARBITER,"vote",[addr(escrow),addr(refKp.publicKey()),StellarSdk.nativeToScVal(bps,{type:"u32"})],refKp);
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
 }catch(e){return json({error:"Request failed. Try again."},500)}
});
