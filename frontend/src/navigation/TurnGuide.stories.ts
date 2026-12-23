import type { Meta, StoryObj } from "@storybook/vue3-vite";
import TurnGuide from "./TurnGuide.vue";
const meta = {
  component: TurnGuide,
  title: "Navigation/Approach",
} satisfies Meta<typeof TurnGuide>;
export default meta;
export const Right: StoryObj<typeof meta> = {
  args: {
    label: "Turn right",
    side: "right",
    distance: 125,
    lanes: [
      { directions: ["straight", "left"], selected: false },
      { directions: ["straight", "right"], selected: true },
    ],
  },
};
export const Left: StoryObj<typeof meta> = {
  args: {
    label: "Turn left",
    side: "left",
    distance: 30,
    lanes: [
      { directions: ["left"], selected: true },
      { directions: ["right"], selected: false },
    ],
  },
};
export const UTurn: StoryObj<typeof meta> = {
  args: { label: "Make a U-turn", side: "uturn", distance: 7 },
};
