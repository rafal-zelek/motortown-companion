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
