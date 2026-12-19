import { createRuntime } from "../../src/runtime";
import { hookSecureNamespace } from "../../wow/native-hooks";
import { protect } from "../../wow/protect";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;
declare const TestScopeApi: { Buy(this: void, id: number, amount: number): void };
loadstring(`
local count = 0
TestScopeApi = {Buy=function() end}
function hooksecurefunc(ns,key,run)
    count=count+1
    assert(count==1)
    local f=ns[key]
    ns[key]=function(...) f(...) run(...) end
end
`)();
const runtime=createRuntime(()=>()=>{},undefined,protect);
const first=runtime.scope();
let hits=0;
function changed(this: void,id: number,amount: number) {
    if(id!==765||amount!==2) error("Namespace hooks received an extra receiver");
    hits++;
}
function check(this: void,count: number) { if(hits!==count) error("Wrong listener count"); }
if(!hookSecureNamespace(TestScopeApi,"Buy",changed,first).ok) error("Failed to hook");
TestScopeApi.Buy(765,2);
check(1);
first.dispose();
TestScopeApi.Buy(765,2);
check(1);
const owner=runtime.scope();
const next=hookSecureNamespace(TestScopeApi,"Buy",changed,owner);
if(!next.ok) error("Remount failed");
TestScopeApi.Buy(765,2);
check(2);
next.value();
TestScopeApi.Buy(765,2);
check(2);
owner.dispose();
