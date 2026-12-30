import type { Meta, StoryObj } from "@storybook/vue3-vite";
import PlaceCard from "./PlaceCard.vue";
const meta = { component: PlaceCard, title: "Map/Place" } satisfies Meta<
  typeof PlaceCard
>;
export default meta;
export const Factory: StoryObj<typeof meta> = {
  args: {
    p: {
      x: 0,
      y: 0,
      k: "industry",
      name: "Jeju Bakery",
      produces: ["Bread"],
      accepts: ["Flour", "Milk"],
      src: "",
    },
    selected: true,
  },
};
export const Unreachable: StoryObj<typeof meta> = {
  args: { ...(Factory.args as Required<typeof Factory>["args"]), offline: true },
};
