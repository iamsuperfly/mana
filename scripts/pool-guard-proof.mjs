import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "node:fs"; import path from "node:path"; import {fileURLToPath} from "node:url";
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.join(here,"..");
const stateFile=path.join(root,"testnet-state.json");const state=JSON.parse(fs.readFileSync(stateFile,"utf8"));
const FUND="https://regcmnrlrohjnwquatgd.supabase.co/functions/v1/mana-fund";
const POOL="GA2CJMDVWMMQUZTGSMVH27QZS4U7HPWATBLXKB7TCLAQ5Q5REQ4ZPK5B";
const USDC=new StellarSdk.Asset("USDC","GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5");
const server=new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
async function claim(address){const r=await fetch(FUND,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"pool-claim",address})});return{status:r.status,body:await r.json().catch(()=>({}))}}
state.review2Fixes=state.review2Fixes||{};
if(!state.review2Fixes.poolGuard){
 const kp=StellarSdk.Keypair.random();
 const keyFile=path.join(root,".keys","pool-guard-test.json");
 fs.writeFileSync(keyFile,JSON.stringify({publicKey:kp.publicKey(),secretKey:kp.secret()},null,2),{mode:0o600});
 fs.writeFileSync(keyFile.replace(".json",".backup.json"),JSON.stringify({publicKey:kp.publicKey(),secretKey:kp.secret()},null,2),{mode:0o600});
 await fetch("https://friendbot.stellar.org?addr="+kp.publicKey());
 const acct=await server.loadAccount(kp.publicKey());
 const tx=new StellarSdk.TransactionBuilder(acct,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
  .addOperation(StellarSdk.Operation.changeTrust({asset:USDC})).setTimeout(60).build();
 tx.sign(kp);const trust=await server.submitTransaction(tx);
 const first=await claim(kp.publicKey());
 const second=await claim(kp.publicKey());
 const after=await server.loadAccount(kp.publicKey());
 const pool=await server.loadAccount(POOL);
 state.review2Fixes.poolGuard={
  address:kp.publicKey(),trustlineHash:trust.hash,firstStatus:first.status,firstHash:first.body.hash,
  secondStatus:second.status,secondError:second.body.error,
  balance:after.balances.find(b=>b.asset_code==="USDC")?.balance,
  poolBalance:pool.balances.find(b=>b.asset_code==="USDC")?.balance,
  markers:Object.keys(pool.data_attr||{}).length,
  backfillHash:"81016284e1de6178ed91f319ecdf07cc9a6dff25f9b4bdb3baf3a7f783cb53a5",
  backfilledClaimants:21,supabaseVersion:8,
 };
 fs.writeFileSync(stateFile,JSON.stringify(state,null,2)+"\n");
}
console.log(JSON.stringify(state.review2Fixes.poolGuard,null,2));
