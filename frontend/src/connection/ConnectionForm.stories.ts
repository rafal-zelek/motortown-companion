import type { Meta, StoryObj } from "@storybook/vue3-vite";
import ConnectionForm from "./ConnectionForm.vue";
const meta = {
  component: ConnectionForm,
  title: "Connection/Settings",
} satisfies Meta<typeof ConnectionForm>;
export default meta;
export const Listening: StoryObj<typeof meta> = {
  args: {
    listening: true,
    gameAvailable: true,
    value: { bind: "0.0.0.0", port: 33330, source: "" },
  },
};
export const Connected: StoryObj<typeof meta> = {
  args: { ...Listening.args!, sender: "192.0.2.1" },
};
