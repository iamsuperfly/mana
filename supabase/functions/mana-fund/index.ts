
// Mana test money funding. Issuer secret lives in Supabase Edge
// Function secrets as MANA_ISSUER_SECRET, never in this repo.
// Sends 1000 MANAUSD test money once per wallet address.
import * as StellarSdk from "npm:@stellar/stellar-sdk@17.5.0";
const ISSUER="GDSAAANA337M2MZ6OGBJHZAACWQHK7ZVPTJH5RZGIZ2NKLNBCGVLLRSO";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
function json(body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}})}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return json({error:"POST only"},405);
 try{
  const {address}=await req.json();
  if(!address||!/^G[A-Z2-7]{55}$/.test(address))return json({error:"Valid Stellar address needed"},400);
  const secret=Deno.env.get("MANA_ISSUER_SECRET");
  if(!secret)return json({error:"Funding is not configured"},500);
  const server=new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
  const acct=await server.loadAccount(address).catch(()=>null);
  if(!acct)return json({error:"Wallet not funded with test XLM yet"},400);
  const bal=acct.balances.find((b:any)=>b.asset_code==="MANAUSD"&&b.asset_issuer===ISSUER);
  if(!bal)return json({error:"MANAUSD trustline missing"},400);
  if(Number(bal.balance)>=1000)return json({ok:true,already:true,balance:bal.balance});
  const issuer=StellarSdk.Keypair.fromSecret(secret);
  if(issuer.publicKey()!==ISSUER)return json({error:"Funding is not configured"},500);
  const source=await server.loadAccount(ISSUER);
  const tx=new StellarSdk.TransactionBuilder(source,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
   .addOperation(StellarSdk.Operation.payment({destination:address,asset:new StellarSdk.Asset("MANAUSD",ISSUER),amount:"1000"}))
   .setTimeout(60).build();
  tx.sign(issuer);
  const result=await server.submitTransaction(tx);
  return json({ok:true,hash:result.hash,amount:"1000"});
 }catch(e){return json({error:"Funding failed. Try again."},500)}
});
