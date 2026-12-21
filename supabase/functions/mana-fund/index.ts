// Mana test money funding and clawback demo. Issuer secret lives in
// Supabase Edge Function secrets as MANA_ISSUER_SECRET, never in repo.
// Default action sends 1000 MANAUSD test money once per wallet address.
// Clawback action simulates issuer clawback of exactly 30 percent of a
// locked MANAUSD escrow deal, for the demo. Testnet only.
import * as StellarSdk from "npm:@stellar/stellar-sdk@17.5.0";
const ISSUER="GDSAAANA337M2MZ6OGBJHZAACWQHK7ZVPTJH5RZGIZ2NKLNBCGVLLRSO";
const SAC="CDSR64XMIJJKYDPQ7ZDGSY4J3NDBWV77RRPZ2EQIAEYBHBLXZOJEZ2RR";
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
async function invokeIssuer(contractId:string,method:string,args:any[],issuer:any){
 const account=await rpc.getAccount(ISSUER);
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
   op.auth[i]=await StellarSdk.authorizeEntry(entry,issuer,validUntil,StellarSdk.Networks.TESTNET);
  }
 }
 assembled.sign(issuer);
 const sent=await rpc.sendTransaction(assembled);
 if(sent.status==="ERROR")throw new Error("Send failed");
 let got=await rpc.getTransaction(sent.hash);
 while(got.status==="NOT_FOUND"){await new Promise(r=>setTimeout(r,2000));got=await rpc.getTransaction(sent.hash)}
 if(got.status!=="SUCCESS")throw new Error("Transaction failed: "+got.status);
 return sent.hash;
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
   const hash=await invokeIssuer(SAC,"clawback",[addr(escrow),StellarSdk.nativeToScVal(amount,{type:"i128"})],issuer);
   return json({ok:true,hash,amountUnits:amount.toString()});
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
