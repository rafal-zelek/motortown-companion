import type { Meta, StoryObj } from "@storybook/vue3-vite";
import SearchPanel from "./SearchPanel.vue";
import { findPlaces } from "./search";
const meta = { component: SearchPanel, title: "Map/Search" } satisfies Meta<
  typeof SearchPanel
>;
export default meta;
type Story = StoryObj<typeof meta>;
const places = [
  { k: "industry", x: 90000, y: 0, name: "Industry · SinChang GasStation" },
  { k: "bus", x: 20000, y: 0, name: "Joil Gas Station" },
  { k: "bus", x: 20000, y: 4000, name: "Joil Gas Station" },
  { k: "fuel", x: 400000, y: 0, name: "Jeju Harbor Gas Station" },
].map((p) => ({ ...p, src: "" }));
const shared = { chips: true, category: "", limit: 3 };
export const Categories: Story = {
  args: { ...shared, listing: false, results: [] },
};
export const Results: Story = {
  args: {
    ...shared,
    listing: true,
    results: findPlaces(places, { query: "gas", from: [0, 0] }),
  },
};
