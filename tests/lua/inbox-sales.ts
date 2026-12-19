import { readInboxSales } from "../../wow/inbox-sales";

declare function error(this: void, message: string): never;
declare function loadstring(this: void, source: string): (this: void) => void;

if (readInboxSales().ok) error("Absent mail API");
loadstring(`
local secret = {}
function issecretvalue(value) return value == secret end
function GetInboxNumItems() return 12, 150 end
function GetInboxHeaderInfo(i)
    assert(i <= 12)
    return nil,nil,secret,secret,i==5 and 0 or i==6 and secret or 975,0,i==7 and secret or 29.5,nil,false,i==8
end
function GetInboxInvoiceInfo(i)
    assert(i~=5 and i~=6 and i~=7 and i~=8)
    if i == 2 then return "buyer" end
    if i == 3 then return "seller_temp_invoice" end
    if i == 4 then return end
    return "seller", i==9 and secret or "Silverleaf", secret, i==10 and 999 or 1000, 1300, 25, i==11 and secret or 50, 0,0,0, i==12 and secret or 10
end
`)();
const read = readInboxSales();
if (!read.ok || read.value.length !== 1) error("Only final, paid, consistent and readable seller invoices");
const sale = read.value[0];
if (sale.inboxIndex !== 1) error("Current mailbox index");
if (sale.name !== "Silverleaf" || sale.quantity !== 10 || sale.gross !== 1000 || sale.payout !== 975 || sale.fee !== 50 || sale.deposit!==25 || sale.daysLeft!==29.5) error("Invoice fields");
loadstring("function GetInboxHeaderInfo() error('mailbox closed') end")();
if (readInboxSales().ok) error("Unexpected native failures are contained");
