<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { label, orderFlowId, pickupStock, type Snapshot } from "./economy";

type Order = Snapshot["Orders"][number];
const props = defineProps<{ frame: Snapshot; historyAvailable:boolean; recipeRoutes: Set<string>; site: string; cargo: string; search: string; now: number }>();
defineEmits<{ inspect: [order: Order]; history: [id:number] }>();
const sort = ref("pay");
const availability = ref("available");
const limit = ref(15);
const stockedOnly = defineModel<boolean>("stockedOnly", { required: true });
const stock = (order: Order) => pickupStock(props.frame.Points[order.From], order.CargoKey);
watch(() => [props.site, props.cargo, props.search, sort.value, availability.value, stockedOnly.value], () => { limit.value = 15; });
const fmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const money = (value: number | undefined) => value === undefined ? "Unreported" : fmt.format(value) + " cr";
const siteName = (id: string) => props.frame.Points[id]?.Name || id;
const rows = computed(() => {
  const search = props.search.trim().toLowerCase();
  const result = props.frame.Orders.filter(o =>
    (!props.site || props.site === o.From || props.site === o.To) &&
    (!props.cargo || props.cargo === o.Key || props.cargo === o.CargoKey) &&
    (!stockedOnly.value || (stock(o) ?? 0) > 0) &&
    (availability.value === "all" || o.Qty > 0) &&
    (!search || [String(o.ID), "#" + o.ID, siteName(o.From), siteName(o.To), o.Key,
      o.CargoKey && label(o.CargoKey)].some(value => value?.toLowerCase().includes(search)))
  ).map(order => {
    const base = order.Contract?.basePayment;
    const km = order.Distance > 0 ? order.Distance / 100000 : undefined;
    const perKm = base !== undefined && km ? base / km : undefined;
    return { order, base, km, perKm };
  });
  const score = (r: typeof result[number]) => sort.value === "distance" ? -(r.km ?? Infinity)
    : sort.value === "rate" ? r.perKm ?? -Infinity : r.base ?? -Infinity;
  return result.sort((a,b) => score(b) - score(a) || a.order.ID - b.order.ID);
});
const ledger = computed(() => props.frame.Ledger && props.now / 1000 - props.frame.Ledger.observedAt <= 40
  ? props.frame.Ledger : undefined);
</script>
<template>
  <details class="orders">
    <summary>Delivery orders · {{ rows.length }}</summary>
    <div class="choices">
      <label>Rank by
        <select v-model="sort">
          <option value="pay">Highest base payment</option>
          <option value="rate">Highest base per route km</option>
          <option value="distance">Shortest route</option>
        </select>
      </label>
      <label>Show <select v-model="availability"><option value="available">Available</option><option value="all">All orders</option></select></label>
    </div>
    <label class="stock-filter"><input v-model="stockedOnly" type="checkbox"> Only with stock at pickup</label>
    <p>Base payment is the server’s quote. Bonuses and operating costs can change what you earn.</p>
    <p v-if="!rows.length">No orders match the current filters.</p>
    <article v-for="{order, base, km, perKm} in rows.slice(0,limit)" :key="order.ID">
      <div class="line"><strong>#{{ order.ID }} · {{ order.CargoKey ? label(order.CargoKey) : label(order.Key) }}</strong>
        <span>{{ money(base) }} base</span></div>
      <div>{{ siteName(order.From) }} → {{ siteName(order.To) }}</div>
      <small>{{ order.Qty >= 0 ? order.Qty + " available" : "Availability unreported" }}<template v-if="order.Contract"> of {{ order.Contract.total }}</template>
        · {{ km ? (km < 1 ? fmt.format(km * 1000) + ' m' : fmt.format(km) + ' km') + ' route' : 'Route distance unreported' }}
        <template v-if="perKm !== undefined"> · {{ fmt.format(perKm) }} base cr/km</template></small>
      <small v-if="order.CargoKey">Pickup stock: {{ stock(order) ?? "unreported" }} · {{ label(order.Key) }}<template v-if="order.TariffPerKm !== undefined"> · Cargo tariff {{ fmt.format(order.TariffPerKm) }} cr/km</template></small>
      <div class="order-actions"><button v-if="historyAvailable" @click="$emit('history',order.ID)">History</button>
      <button v-if="order.Qty > 0 && recipeRoutes.has(orderFlowId(order))" @click="$emit('inspect',order)">Show route</button></div>
    </article>
    <button v-if="rows.length > limit" @click="limit += 30">Show more · {{ rows.length - limit }} remaining</button>
  </details>
  <details class="receipts">
    <summary>Delivery earnings</summary>
    <h4>Player delivery rewards</h4>
    <p v-if="!ledger">Waiting for delivery telemetry.</p>
    <p v-else-if="!ledger.playerRewards?.length">No cargo reward has been observed since recording began.</p>
    <div v-for="(reward,index) in ledger?.playerRewards" :key="reward.at + '/' + index" class="line receipt">
      <time>{{ new Date(reward.at * 1000).toLocaleString() }}</time>
      <strong>{{ reward.amounts.map(money).join(' · ') }}</strong>
    </div>
    <h4>Company cargo payments</h4>
    <p v-if="!ledger || ledger.companyCount === null">Company delivery ledger unavailable.</p>
    <p v-else-if="!ledger.receipts.length">{{ ledger.companyCount === 0 ? 'No companies on this server.' : 'No cargo delivery payments in the retained company ledger.' }}</p>
    <template v-else>
      <p>Booked cargo delivery payments across all companies. The ledger does not identify a route or order.</p>
      <div v-for="r in ledger.receipts" class="line receipt" :key="r.company + '/' + r.sequence">
        <span>{{ ledger.companies[r.company] || r.company }} · #{{ r.sequence }}</span><strong>{{ money(r.paid) }}</strong>
      </div>
    </template>
  </details>
</template>
<style scoped>
details{border-top:1px solid #d5e0e6;padding:8px 0;color:#203446}
h4{margin:8px 0 2px}
summary{cursor:pointer;font-size:14px;font-weight:700}
.choices,.line{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.choices{margin-top:10px;flex-wrap:wrap}
.stock-filter{display:flex;align-items:center;margin-top:8px}
label,small,p{font-size:12px;color:#496077}
label{display:grid;gap:3px}
select,button{font:inherit;border:1px solid #bdcdd5;border-radius:6px;padding:4px 7px;background:white;color:#174e59}
article{display:grid;gap:4px;border-top:1px solid #dce5e8;padding:8px 0;font-size:13px}
.order-actions{display:flex;gap:6px}
article button{justify-self:start}
.line span:last-child{white-space:nowrap;font-variant-numeric:tabular-nums}
.receipt{padding:4px 0;font-size:13px}
</style>
