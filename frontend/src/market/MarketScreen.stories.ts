import type { Meta, StoryObj } from "@storybook/vue3-vite";
import { computed, onUnmounted, shallowRef } from "vue";
import MarketScreen from "./MarketScreen.vue";
import type { MarketStatus } from "./client.ts";
import { demoReply, demoStatus } from "./demo.ts";
import type { Snapshot } from "./economy.ts";
import type { Connection, Session, Trouble } from "./session.ts";

type State = "live" | "official" | "stale" | "connecting" | Exclude<Trouble, "">;
const roads = async () => (await (await fetch("/jeju.json")).json()).nodes;

/** The demo world behind a server in the wanted state. */
function session(state: State): Session {
  const status: MarketStatus = demoStatus();
  if (state === "official") for (const key of ["production", "shipping", "companyFleet"] as const) status.capabilities[key] = { available: false, observedAt: null };
  const on = state === "live" || state === "official" || state === "stale";
  const connection = shallowRef<Connection>(on ? { base: "demo:", serverId: status.serverId, status, trouble: "" } : { base: "", serverId: "", trouble: state });
  if (state === "stale") {
    const timer = setTimeout(() => { connection.value = { ...connection.value, trouble: "offline" }; }, 1500);
    onUnmounted(() => clearTimeout(timer));
  }
  return {
    demo: true, connection,
    request: computed(() => async (path: string) => {
      const reply = await demoReply(path, roads);
      if (state === "official" && path === "dedicated") {
        const frame = reply as Snapshot;
        delete frame.Ledger;
        delete frame.ProductionObservedAt;
        for (const p of Object.values(frame.Points)) delete p.Entity;
        for (const o of frame.Orders) { delete o.CargoKey; delete o.ClimbCm; o.Distance = 0; }
      }
      return new Response(JSON.stringify(reply));
    }),
  };
}
const frame = (await demoReply("dedicated", async () => [])) as Snapshot;
const find = (name: string) => Object.entries(frame.Points).find(([, p]) => p.Name === name)?.[0];

const meta = {
  title: "Market/Screen",
  parameters: { layout: "fullscreen" },
  argTypes: { state: { control: false }, start: { control: false }, hosted: { control: false } },
  render: (args) => ({
    components: { MarketScreen },
    setup: () => ({ session: session(args.state), start: args.start, hosted: args.hosted }),
    template: '<MarketScreen :session="session" :start="start" :hosted="hosted" />',
  }),
} satisfies Meta<{ state: State; start: string; hosted?: boolean }>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Jobs: Story = { args: { state: "live", start: "jobs" } };
export const Job: Story = { args: { state: "live", start: "jobs/job/" + frame.Orders.find((o) => o.Qty > 2 && o.Distance > 2e6)?.ID } };
export const Sites: Story = { args: { state: "live", start: "sites" } };
export const StoppedSite: Story = { args: { state: "live", start: "sites/site/" + find("Ansan Raven Factory") } };
export const HostedJob: Story = { args: { ...Job.args, hosted: true } };
export const HostedSite: Story = { args: { ...StoppedSite.args, hosted: true } };
export const Drivers: Story = { args: { state: "live", start: "drivers" } };
export const StuckTruck: Story = { args: { state: "live", start: "drivers/driver/" + encodeURIComponent("ai:DEMO:14") } };
export const WithoutServerMod: Story = { args: { state: "official", start: "jobs" } };
export const LostConnection: Story = { args: { state: "stale", start: "jobs" } };
export const Connecting: Story = { args: { state: "connecting", start: "jobs" } };
export const Offline: Story = { args: { state: "offline", start: "jobs" } };
export const NoServerSetUp: Story = { args: { state: "unconfigured", start: "jobs" } };
export const OtherVersion: Story = { args: { state: "incompatible", start: "jobs" } };
