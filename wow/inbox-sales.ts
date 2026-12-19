import { ownedArray, type OwnedReadonlyArray } from "../src/owned-collections";
import { fail, type Result } from "../src/result";
import { api, isSecret, reveal } from "./native";
import { protect } from "./protect";

/** A final seller invoice with money still attached. All amounts are totals in copper. */
export interface InboxSale {
    readonly name: string;
    readonly quantity: number;
    readonly gross: number;
    readonly fee: number;
    readonly deposit: number;
    readonly payout: number;
    readonly daysLeft: number;
    /** Position in this loaded snapshot only. Never persist as an invoice identity. */
    readonly inboxIndex?: number;
}

/** Read the loaded part of an open inbox. Never requests mail, opens attachments or takes funds.
 * Only final seller invoices with readable, reconcilable amounts are returned. The client
 * does not provide a stable mail ID or a sale timestamp in these fields. */
export function readInboxSales(this: void): Result<OwnedReadonlyArray<InboxSale>> {
    const count = api.GetInboxNumItems;
    const header = api.GetInboxHeaderInfo;
    const invoice = api.GetInboxInvoiceInfo;
    if (count === undefined || header === undefined || invoice === undefined) return fail("Inbox invoices are unavailable");
    return protect(() => {
        const rows = ownedArray<InboxSale>();
        const [loaded] = count();
        const size = reveal(loaded) ?? 0;
        for (let i = 1; i <= size; i++) {
            const [, , , , rawMoney, , rawDays, , , returned] = header(i);
            const payout = reveal(rawMoney);
            const daysLeft = reveal(rawDays);
            if (payout === undefined || payout <= 0 || daysLeft === undefined || isSecret(returned) || returned) continue;
            const [type, item, , bid, , rawDeposit, consignment, , , , countItems] = invoice(i);
            if (reveal(type) !== "seller") continue;
            const name = reveal(item);
            const gross = reveal(bid);
            const deposit = reveal(rawDeposit);
            const fee = reveal(consignment);
            const quantity = reveal(countItems);
            if (name === undefined || name === "" || gross === undefined || gross <= 0 || deposit === undefined ||
                fee === undefined || quantity === undefined || quantity <= 0 || gross + deposit - fee !== payout) continue;
            rows.push({ name, quantity, gross, fee, deposit, payout, daysLeft, inboxIndex: i });
        }
        return rows;
    });
}
