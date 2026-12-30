import type { Meta, StoryObj } from "@storybook/vue3-vite";
import Toast from "./Toast.vue";
const meta = { component: Toast, title: "Map/Toast" } satisfies Meta<
  typeof Toast
>;
export default meta;
export const Error: StoryObj<typeof meta> = {
  args: {
    error: true,
    message: "Set the waypoint from the map on the game PC.",
  },
};
export const Confirmation: StoryObj<typeof meta> = {
  args: { message: "Destination set: Jeju Harbor Gas Station" },
};
