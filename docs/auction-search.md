# Auction searches

Use auctionSearchReady and auctionKeyReady before sendAuctionSearch. Keys use id, level, suffix and pet, with zeroes for plain materials. Calls do not schedule retries. Keep one query in flight and release the queue on combat, timeout or auction close.

Match item or commodity updates to the pending key. Only call requestAuctionPage for incomplete results when the throttle permits. A ready response means recheck auctionSearchComplete immediately. Only readAuctionBuyouts on complete results can replace a saved quote. Cancel pending work on disposal.
