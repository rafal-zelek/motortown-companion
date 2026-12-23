import type { Meta, StoryObj } from "@storybook/vue3-vite";
import PoiSelector from "./PoiSelector.vue";
const meta = {
  component: PoiSelector,
  title: "Map/Points of interest",
} satisfies Meta<typeof PoiSelector>;
export default meta;
export const Services: StoryObj<typeof meta> = {
  args: { modelValue: ["fuel", "ev", "bus"] },
};

export const Pickup: StoryObj<typeof meta> = {
  args: {
    modelValue: ["cargo"],
    cargo: { storage: "Box", exports: "", accepts: "" },
    places: [
      {
        name: "Market",
        k: "cargo",
        x: 0,
        y: 0,
        src: "Example",
        produces: ["Cheese Box"],
        accepts: ["Milk"],
      },
    ],
  },
};
