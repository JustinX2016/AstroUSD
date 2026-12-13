import type { PriceBundle } from "../types.js";

export const NOW = 1_800_000_000;

export function bundle(over: Partial<PriceBundle> = {}): PriceBundle {
  return {
    feed_id: "GNOT/USD",
    decimals: 8,
    median_price: 150_000_000,
    median_timestamp: NOW - 5,
    signer_count: 3,
    threshold: 3,
    quorum_met: true,
    observations: [],
    packed_observations: "150000000,1799999995,aa,bb;150000001,1799999996,cc,dd",
    ...over,
  };
}

// Output shape of por_v2.ExportPoRJSON() (gno/r/astrooracle/por_v2/por.gno).
export const POR_JSON =
  '{"chain_id":"onyx-1","block_height":123456,"block_time":1800000000,"threshold":3,"signer_count":4,"reserves":[' +
  '{"reserve_id":"IBCUSDC_BRIDGE","asset_symbol":"ibcUSDC","custodian":"Union-ZK-IBC-Demo","asset_type":"BRIDGED","decimals":6,"min_backing_bps":10000,"max_age_sec":300,"mint_cap_scaled":0,"manual_paused":false,"auto_paused":false,"mint_allowed":true,"has_attestation":true,"reserves_scaled":1000000000000,"liabilities_scaled":1000000000000,"nav_scaled":0,"backing_ratio_bps":10000,"timestamp":1799999900,"block_height":123400,"round_id":7,"signer_count":3},' +
  '{"reserve_id":"WETH_BRIDGE","asset_symbol":"wETH","custodian":"Union-ZK-IBC-Demo","asset_type":"BRIDGED","decimals":6,"min_backing_bps":10000,"max_age_sec":300,"mint_cap_scaled":18446744073709551615,"manual_paused":false,"auto_paused":true,"mint_allowed":false,"has_attestation":true,"reserves_scaled":920000000000,"liabilities_scaled":1000000000000,"nav_scaled":0,"backing_ratio_bps":9200,"timestamp":1799999950,"block_height":123450,"round_id":8,"signer_count":3}' +
  "]}";

